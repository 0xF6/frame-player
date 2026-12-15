#!/usr/bin/env node
// Checks catalog entries the way the pull request's workflow does (.github/workflows/plugins.yml):
//
//   node plugins/tools/check.mjs plugins/org.example.shelf.json      # an author, before opening the PR
//   node plugins/tools/check.mjs --changed BASE_SHA                   # CI: every entry the PR adds or changes
//   node plugins/tools/check.mjs --fill plugins/org.example.shelf.json  # writes what the entry takes from its package
//
// For each entry: its schema and file name; then the package is downloaded (HTTPS at every hop, at most
// 16 MiB), its size and the player's hash of its files compared, its plugin.json compared with the
// entry; then the release is rebuilt from `commit` with the plugin kit (`fp-plugin pack`) and must give
// the same hash. In CI it also checks who may open the PR (plugins/README.md, "Getting listed"). It
// writes what a reviewer reads to `--comment <file>` and exits 1 if anything is wrong.
//
// What it runs of the author's: their sources go through the kit's bundler, and `npm ci --ignore-scripts`
// installs their dependencies with no install scripts. CI runs it on `pull_request`, with a token that
// can read and nothing else, and no secrets.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { CARD, MAX_PACKAGE, cardOf, commentFor, entryProblems, manifestProblems, readPackage } from './catalog.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APPROVED = 'plugin-approved';
const MAX_HOPS = 5;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { changed: { type: 'string' }, comment: { type: 'string' }, 'no-rebuild': { type: 'boolean' }, fill: { type: 'boolean' } },
});

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();

/** SemVer precedence (semver.org, 11), build metadata ignored: which of two versions is later. */
export function compareVersions(a, b) {
  const split = (v) => {
    const core = v.split('+', 1)[0];
    const dash = core.indexOf('-');
    return dash < 0 ? [core, null] : [core.slice(0, dash), core.slice(dash + 1)];
  };
  const [ma, pa] = split(a);
  const [mb, pb] = split(b);
  const na = ma.split('.').map(Number);
  const nb = mb.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (na[i] !== nb[i]) return na[i] - nb[i];
  if (pa === null || pb === null) return pa !== null ? -1 : pb !== null ? 1 : 0;
  const ia = pa.split('.');
  const ib = pb.split('.');
  for (let i = 0; i < Math.max(ia.length, ib.length); i++) {
    if (ia[i] === undefined) return -1;
    if (ib[i] === undefined) return 1;
    const da = /^\d+$/.test(ia[i]);
    const db = /^\d+$/.test(ib[i]);
    if (da && db) {
      const d = BigInt(ia[i]) - BigInt(ib[i]);
      if (d !== 0n) return d < 0n ? -1 : 1;
    } else if (da !== db) {
      return da ? -1 : 1;
    } else if (ia[i] !== ib[i]) {
      return ia[i] < ib[i] ? -1 : 1;
    }
  }
  return 0;
}

/** The bytes at `url`: HTTPS at every hop, at most `cap`. */
async function download(url, cap) {
  let at = new URL(url);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (at.protocol !== 'https:' || at.username || at.password) throw new Error(`${at.host}: only HTTPS, with no name or password in the address`);
    const answer = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'frameplayer-catalog-check' } });
    if (answer.status >= 300 && answer.status < 400) {
      const next = answer.headers.get('location');
      if (!next) throw new Error(`${at.host} leads nowhere`);
      at = new URL(next, at);
      continue;
    }
    if (!answer.ok) throw new Error(`${at.host} answered ${answer.status}`);
    if (Number(answer.headers.get('content-length') ?? 0) > cap) throw new Error(`the file is larger than ${cap} bytes`);
    const chunks = [];
    let size = 0;
    for await (const chunk of answer.body) {
      size += chunk.length;
      if (size > cap) throw new Error(`the file is larger than ${cap} bytes`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new Error(`${at.host} leads on and on`);
}

/** The GitHub REST API, read-only, with the workflow's token when there is one. */
async function github(path) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'frameplayer-catalog-check' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const answer = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status} for ${path}`);
  return answer.json();
}

/** The listing issue a pull request names in its description: `Listing: #12`. */
export function listingOf(body) {
  const found = [...String(body ?? '').matchAll(/^\s*Listing:\s*#(\d{1,7})\s*$/gim)].map((m) => Number(m[1]));
  return new Set(found).size === 1 ? found[0] : null;
}

/** Who may open this PR for this entry (plugins/README.md). Problems as lines. */
async function approvalProblems(entry, was) {
  const author = process.env.PR_AUTHOR;
  const repository = process.env.GITHUB_REPOSITORY;
  if (!author || !repository) return { problems: [], notes: ['Not a pull request: who may list it was not checked.'] };
  const problems = [];
  const notes = [];
  if (was) {
    if (!(was.maintainers ?? []).some((m) => m.toLowerCase() === author.toLowerCase())) {
      problems.push(`@${author} is not among the listed maintainers of ${entry.id}: a maintainer of the catalog decides`);
    }
    if (was.repository !== entry.repository) problems.push('the repository changed: a maintainer of the catalog decides');
    if (JSON.stringify(was.maintainers) !== JSON.stringify(entry.maintainers)) notes.push('⚠️ The maintainers change.');
    if (compareVersions(entry.version, was.version) <= 0 && entry.hash !== was.hash) problems.push(`version ${entry.version} is not later than the listed ${was.version}`);
    return { problems, notes };
  }
  const number = listingOf(process.env.PR_BODY);
  if (!number) return { problems: ['a new entry names its approved issue in the description, on a line of its own: `Listing: #<number>`'], notes };
  if (entry.listing !== number) problems.push(`the entry's \`listing\` is ${entry.listing ?? 'missing'}, the description names #${number}`);
  let issue;
  try {
    issue = await github(`/repos/${repository}/issues/${number}`);
  } catch (e) {
    return { problems: [...problems, `issue #${number} cannot be read: ${e.message}`], notes };
  }
  if (issue.pull_request) problems.push(`#${number} is a pull request, not a "List a plugin" issue`);
  if (!(issue.labels ?? []).some((l) => (typeof l === 'string' ? l : l.name) === APPROVED)) problems.push(`issue #${number} is not approved (no \`${APPROVED}\` label)`);
  if (issue.user?.login?.toLowerCase() !== author.toLowerCase()) problems.push(`issue #${number} was opened by @${issue.user?.login}, the pull request by @${author}`);
  const body = String(issue.body ?? '');
  if (!body.includes(entry.id)) problems.push(`issue #${number} does not name the id ${entry.id}`);
  if (!body.toLowerCase().includes(entry.repository.toLowerCase())) problems.push(`issue #${number} does not name the repository ${entry.repository}`);
  if (!(entry.maintainers ?? []).some((m) => m.toLowerCase() === author.toLowerCase())) problems.push(`@${author} is not among the entry's maintainers`);
  return { problems, notes };
}

/** Whether `commit` is `of` or comes before it. */
function isAncestor(commit, of) {
  try {
    execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', commit, of], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The kit at `commit` of this repository, its dependencies installed, in a folder of its own. */
function kitAt(commit, work) {
  const dir = join(work, `kit-${commit.slice(0, 12)}`);
  if (existsSync(dir)) return dir;
  git(['-C', repo, 'cat-file', '-e', `${commit}^{commit}`]);
  execFileSync('sh', ['-c', `git -C "$0" archive "$1" src-skathi/plugin-kit | tar -x -C "$2"`, repo, commit, work], { stdio: 'inherit' });
  execFileSync('mv', [join(work, 'src-skathi', 'plugin-kit'), dir]);
  execFileSync('bun', ['install', '--frozen-lockfile', '--ignore-scripts'], { cwd: dir, stdio: 'inherit' });
  return dir;
}

/** The package rebuilt from the entry's commit with the kit; its hash. */
function rebuilt(entry, kit, work) {
  const tags = git(['ls-remote', entry.repository, `refs/tags/${entry.tag}`, `refs/tags/${entry.tag}^{}`]);
  const lines = tags.split('\n').filter(Boolean).map((l) => l.split('\t'));
  const peeled = lines.find(([, ref]) => ref.endsWith('^{}')) ?? lines[0];
  if (!peeled) throw new Error(`the repository has no tag ${entry.tag}`);
  if (peeled[0] !== entry.commit) throw new Error(`the tag ${entry.tag} is at ${peeled[0].slice(0, 12)}, the entry says ${entry.commit.slice(0, 12)}`);
  const src = join(work, `src-${entry.id}`);
  git(['init', '-q', src]);
  git(['-C', src, 'fetch', '-q', '--depth', '1', entry.repository, entry.commit]);
  git(['-C', src, 'checkout', '-q', 'FETCH_HEAD']);
  const folder = join(src, entry.folder ?? '.');
  const manifest = existsSync(join(folder, 'package.json')) ? JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) : null;
  if (manifest && Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length) {
    if (!existsSync(join(folder, 'package-lock.json'))) throw new Error('the plugin has dependencies and no package-lock.json: a rebuild cannot be the same bytes without it');
    execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: folder, stdio: 'inherit' });
  }
  const out = join(work, `out-${entry.id}`);
  execFileSync(process.execPath, [join(kit, 'bin', 'fp-plugin.mjs'), 'pack', folder, '--out', out], { stdio: 'inherit' });
  const file = readdirSync(out).find((f) => f.endsWith('.fpplugin'));
  return readPackage(readFileSync(join(out, file))).hash;
}

async function checkEntry(path, base, work) {
  const fileName = basename(path);
  const problems = [];
  const notes = [];
  let entry;
  try {
    entry = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    return { entry: { id: fileName, version: '?' }, was: null, problems: [`not JSON: ${e.message}`], notes };
  }
  problems.push(...entryProblems(entry, fileName));
  let was = null;
  if (base) {
    try {
      was = JSON.parse(git(['-C', repo, 'show', `${base}:plugins/${fileName}`]));
    } catch {
      was = null;
    }
  }
  if (problems.length) return { entry, was, problems, notes };
  const approval = await approvalProblems(entry, was);
  problems.push(...approval.problems);
  notes.push(...approval.notes);
  try {
    const bytes = await download(entry.package, Math.min(entry.size, MAX_PACKAGE));
    if (bytes.length !== entry.size) problems.push(`the package is ${bytes.length} bytes, the entry says ${entry.size}`);
    const pack = readPackage(bytes);
    if (pack.hash !== entry.hash) problems.push(`the package's files hash to ${pack.hash}, the entry says ${entry.hash}`);
    problems.push(...manifestProblems(entry, pack.manifest, pack.files));
  } catch (e) {
    problems.push(`the package: ${e.message}`);
  }
  if (values['no-rebuild']) {
    notes.push('The package was not rebuilt (`--no-rebuild`).');
  } else {
    try {
      const kitCommit = entry.kit ?? base ?? git(['-C', repo, 'rev-parse', 'HEAD']);
      // The kit that rebuilds is a merged one: a commit only the pull request has would be its own
      // judge of what the release is.
      if (entry.kit && base && !isAncestor(entry.kit, base)) throw new Error(`the kit commit ${entry.kit.slice(0, 12)} is not on the base branch`);
      const hash = rebuilt(entry, kitAt(kitCommit, work), work);
      if (hash === entry.hash) notes.push(`✅ Rebuilt from ${entry.commit.slice(0, 12)} with the kit at ${kitCommit.slice(0, 12)}: the same files.`);
      else problems.push(`rebuilt from ${entry.commit.slice(0, 12)} with the kit at ${kitCommit.slice(0, 12)}, the files hash to ${hash}: the release is not that source`);
    } catch (e) {
      problems.push(`the rebuild: ${e.message.split('\n')[0]}`);
    }
  }
  return { entry, was, problems, notes };
}

/**
 * `--fill`: the entry's fields that are its package's — the version, the API, the hosts and
 * permissions, the size, the hash and the card's words — written from the package at `package`, so an
 * author does not copy them by hand. What only a person can say (the summary, the category, what the
 * source is, the release's tag and commit) is left as it is.
 */
async function fill(path) {
  const entry = JSON.parse(readFileSync(path, 'utf8'));
  const bytes = await download(entry.package, MAX_PACKAGE);
  const pack = readPackage(bytes);
  const m = pack.manifest;
  const card = cardOf(m, pack.files);
  const out = { ...entry, version: m.version, api: m.api ?? 1, size: bytes.length, hash: pack.hash, hosts: m.hosts ?? [], userHosts: !!m.userHosts };
  out.permissions = (m.permissions ?? []).map((p) => (typeof p === 'string' ? p : p?.name));
  for (const key of CARD) {
    if (card[key] === undefined) delete out[key];
    else out[key] = card[key];
  }
  writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${path}: written from ${entry.package}`);
}

async function main() {
  if (values.fill) {
    for (const path of positionals) await fill(resolve(path));
    return;
  }
  let paths = positionals;
  const base = values.changed ?? null;
  if (base) {
    // Every path that is there after the change, whatever git would call it: with rename detection a
    // renamed entry is an `R` and a filter of `AM` passes it unchecked. Only a deletion is left out.
    const changed = git(['-C', repo, 'diff', '--name-only', '--no-renames', '--diff-filter=d', `${base}...HEAD`, '--', 'plugins/*.json']).split('\n').filter(Boolean);
    paths = changed.filter((p) => dirname(p) === 'plugins').map((p) => join(repo, p));
  }
  const work = mkdtempSync(join(tmpdir(), 'fp-catalog-'));
  const results = [];
  try {
    for (const path of paths) results.push(await checkEntry(path, base, work));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const failed = results.some((r) => r.problems.length);
  const comment = [
    '<!-- plugin-catalog-check -->',
    results.length ? results.map(commentFor).join('\n\n---\n\n') : 'No catalog entry is added or changed here.',
    '',
    '_This comment is written by the catalog check; the review is a person’s. Nothing reaches viewers before a merge._',
  ].join('\n');
  if (values.comment) writeFileSync(values.comment, comment);
  console.log(comment);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(`check: ${e.message}`);
    process.exit(1);
  });
}
