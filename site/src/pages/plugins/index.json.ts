/*
  The catalog's index, which Frame Player 2 reads at this address (src-skathi/src/plugins/index.rs):
  every listed entry, built by the same function the catalog's tools use (plugins/tools/index-file.mjs).
  The Site workflow signs the built file before it deploys it (`index.json.sig`, by
  src-skathi/scripts/plugin-index.mjs); a build without the key — a preview, a fork, a local one —
  has an index no player accepts.

  `sequence` is the build's time in seconds: it only grows, and the player refuses an index older
  than the last it took, so an old signed index served again changes nothing.

  An entry's `avatar` is its repository owner's picture beside the index (scripts/plugin-avatars.mjs),
  by path and hash, so the signature covers the picture too; without one there is none.
*/
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { APIRoute } from 'astro'
import { indexOf } from '../../../../plugins/tools/index-file.mjs'
import { listedPlugins } from '../../plugins.ts'

export const GET: APIRoute = async () => {
  const now = new Date()
  const entries = (await listedPlugins()).map((p) => ({ ...p.data, ...avatarOf(p.data.repository) }))
  const body = indexOf(entries, Math.floor(now.getTime() / 1000), now.toISOString().replace(/\.\d+Z$/, 'Z'))
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

/** The repository owner's picture as the index names it, when the build fetched one. */
function avatarOf(repository: string): { avatar?: { path: string; hash: string } } {
  const owner = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\//.exec(repository)?.[1]?.toLowerCase()
  if (!owner) return {}
  const file = resolve(process.cwd(), 'public', 'plugins', 'avatars', `${owner}.webp`)
  if (!existsSync(file)) return {}
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  return { avatar: { path: `avatars/${owner}.webp`, hash: `sha256:${hash}` } }
}
