//! The catalog's index: every listed plugin with the address, the size and the hash of the one version
//! that was reviewed, signed, at the site's address ([`INDEX_URL`], beside it `index.json.sig`).
//!
//! The entries are `plugins/<id>.json` in the player's repository; the site builds the index from them
//! and CI signs it (`scripts/plugin-index.mjs`), with a key of its own, never the update feed's: losing or
//! leaking one must not touch the other. The signature is the update feed's kind (ed25519 over a fixed
//! prefix and the bytes exactly as served, 128 hex digits in `index.json.sig`) with a prefix of its own,
//! [`DOMAIN`], so a feed's signature is never an index's, whichever key made it.
//!
//! **"From the catalog" is earned here and nowhere else**: a package is the catalog's when the index this
//! copy verified names its id with these very files (its hash). A link, a page or a package that says so
//! itself counts for nothing.
//!
//! An index is never older than the newest this copy has seen (`sequence`, kept in the data folder), so an
//! old index with an entry since withdrawn cannot be served again in its place.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use base64::Engine;
use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};

use super::failure::{Failure, Kind};
use crate::update::parse_keys;

/// Where the player reads the index. `FPUI_PLUGIN_INDEX_URL` replaces it (a test of a signed index of
/// one's own, with `FPUI_PLUGIN_INDEX_KEY`).
pub const INDEX_URL: &str = "https://frameplayer.app/plugins/index.json";

/// What the signature covers before the index's own bytes: not the update feed's (`update::DOMAIN`).
pub const DOMAIN: &[u8] = b"FramePlayer2 plugin index v1\n";

/// The public keys an index may be signed with: `../plugin-index-keys.txt`, the format of
/// `update-keys.txt`. Until the owner puts the key there, it has none, and no index verifies.
const KEYS: &str = include_str!("../../plugin-index-keys.txt");

/// An index is a few hundred bytes a plugin. The site refuses to build or sign a longer one
/// (`MAX_INDEX_BYTES`, plugins/tools/index-file.mjs, whose tests read this line).
const MAX_INDEX: u64 = 1 << 20;
const MAX_SIG: u64 = 1024;
/// An author's picture: a small square, published by the site beside the index.
const MAX_AVATAR: u64 = 64 * 1024;
/// How long a verified index is used before it is asked for again.
const FRESH: Duration = Duration::from_secs(10 * 60);
/// All of a catalog link's card, the picture included: as long as a download may take.
const CARD_TIME: Duration = Duration::from_secs(90);
/// The longest wait for another player's lock on the catalog's sequence ([`floor_lock`]).
const FLOOR_WAIT: Duration = Duration::from_secs(5);

/// One listed plugin, as the player needs it. The index carries more (the repository, the licence, the
/// commit); a field this player does not know is ignored.
///
/// What the first question of a `?catalog=` link shows comes from here and nothing else: the words are
/// the package's own (the catalog's check holds the entry to them), the picture the site's.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Entry {
    pub id: String,
    pub version: String,
    /// The package's address in its author's release.
    pub package: String,
    pub size: u64,
    /// `sha256:<hex>`: the player's hash of its files.
    pub hash: String,
    #[serde(default)]
    pub name: String,
    /// The name in the package's languages, by language; `name` where one has none.
    #[serde(default)]
    pub names: BTreeMap<String, String>,
    /// The package's description, by language.
    #[serde(default)]
    pub description: BTreeMap<String, String>,
    #[serde(default)]
    pub author: Option<String>,
    /// The manifest's glyph: SVG path data, which the page holds to path data again before drawing it.
    #[serde(default)]
    pub glyph: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default, rename = "userHosts")]
    pub user_hosts: bool,
    #[serde(default)]
    pub avatar: Option<Avatar>,
}

/// The author's picture beside the index: its place relative to the index's address and the hash of
/// its bytes, so the signature covers it too.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Avatar {
    pub path: String,
    pub hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Index {
    pub format: u32,
    /// Grows with every index the site publishes.
    pub sequence: u64,
    pub plugins: Vec<Entry>,
}

/// What is signed: [`DOMAIN`], then the index exactly as served.
pub fn signed_message(bytes: &[u8]) -> Vec<u8> {
    [DOMAIN, bytes].concat()
}

/// Whether one of `keys` signed `bytes`; `sig` is 128 hex digits, whitespace around them allowed.
fn signed(bytes: &[u8], sig: &str, keys: &[[u8; 32]]) -> bool {
    let sig = sig.trim();
    if sig.len() != 128 {
        return false;
    }
    let Some(sig) = (0..128).step_by(2).map(|i| u8::from_str_radix(sig.get(i..i + 2)?, 16).ok()).collect::<Option<Vec<u8>>>() else { return false };
    let message = signed_message(bytes);
    keys.iter().any(|k| ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, k).verify(&message, &sig).is_ok())
}

/// The index in `bytes`, if one of `keys` signed it (`sig`) and it is not older than `seen`.
pub fn read(bytes: &[u8], sig: &str, keys: &[[u8; 32]], seen: u64) -> Result<Index, Failure> {
    let unverified = |detail: String| Failure::new(Kind::CatalogUnverified, detail);
    if !signed(bytes, sig, keys) {
        return Err(unverified("the catalog's index is not signed by a key this player trusts".into()));
    }
    // The format first: a later one may have none of this format's fields, and is still a later one.
    #[derive(Deserialize)]
    struct Format {
        format: u32,
    }
    let cannot_read = |e: serde_json::Error| unverified(format!("the catalog's index cannot be read: {e}"));
    let Format { format } = serde_json::from_slice(bytes).map_err(cannot_read)?;
    if format != 1 {
        return Err(Failure::new(Kind::CatalogOutdated, format!("the catalog's index is of format {format}, which this player cannot read: update the player")));
    }
    let index: Index = serde_json::from_slice(bytes).map_err(cannot_read)?;
    if index.sequence < seen {
        return Err(unverified("the catalog's index is older than one this player has seen".into()));
    }
    Ok(index)
}

fn keys() -> Result<Vec<[u8; 32]>, Failure> {
    match std::env::var("FPUI_PLUGIN_INDEX_KEY") {
        Ok(k) if !k.trim().is_empty() => parse_keys(&k),
        _ => parse_keys(KEYS),
    }
    .map_err(|e| Failure::new(Kind::CatalogUnverified, format!("the catalog's keys: {e}")))
}

/// What a failed download of the index (`sig`: of its signature) is to the viewer. Not there, not
/// reached, not answering, too slow: the catalog is not available now. A signature missing beside an
/// index that is there, or a file larger than an index is: there is an index, and it cannot be believed.
fn catalog_kind(failure: &Failure, sig: bool) -> Kind {
    match failure.kind {
        Kind::TooLarge { .. } => Kind::CatalogUnverified,
        Kind::Refused { status: 404 | 410, .. } if sig => Kind::CatalogUnverified,
        _ => Kind::CatalogUnavailable,
    }
}

/// The catalog does not list `id`.
pub fn not_listed(id: &str) -> Failure {
    Failure::new(Kind::NotListed { id: id.to_string() }, format!("the plugin catalog does not list {id}"))
}

fn index_url() -> String {
    std::env::var("FPUI_PLUGIN_INDEX_URL").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| INDEX_URL.into())
}

fn seen_file() -> PathBuf {
    crate::commands::data_dir().join("plugin-index.seq")
}

/// The highest sequence this copy has taken, from `file`: 0 where nothing was ever written down, and an
/// error where something was and cannot be read now or is not a number. Taken for 0, a file another
/// program holds would let an index the player already left behind count again.
fn seen_at(file: &Path) -> Result<u64, Failure> {
    let unread = |e: String| Failure::new(Kind::CatalogUnavailable, format!("the plugin catalog's last sequence cannot be read: {e}"));
    match super::disk::read(file).map_err(|e| unread(e.to_string()))? {
        None => Ok(0),
        Some(bytes) => String::from_utf8_lossy(&bytes).trim().parse().map_err(|e: std::num::ParseIntError| unread(e.to_string())),
    }
}

/// Writes `sequence` down whole (beside the file, then moved over it), before any index of it is used.
fn keep_seen(file: &Path, sequence: u64) -> Result<(), Failure> {
    super::disk::write(file, sequence.to_string().as_bytes())
        .map_err(|e| Failure::new(Kind::CatalogUnavailable, format!("the plugin catalog's sequence cannot be written down: {e}")))
}

fn cached() -> MutexGuard<'static, Option<(Instant, Index)>> {
    static CACHED: Mutex<Option<(Instant, Index)>> = Mutex::new(None);
    CACHED.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether the index held since `at` may still be used: read in the last minutes, and not below the
/// floor in `file`. Another player on the same data folder may have taken a later index meanwhile (one
/// with an entry withdrawn) and raised the floor; the copy held here would then go on offering, and
/// calling the catalog's, what the profile has already seen withdrawn, until it went stale. A floor that
/// cannot be read is no reason to trust the copy either: the index is fetched, and refused as `take`
/// refuses it.
fn still_current(at: Instant, index: &Index, file: &Path) -> bool {
    at.elapsed() < FRESH && seen_at(file).is_ok_and(|floor| floor <= index.sequence)
}

/// The index, verified: the one read in the last minutes, unless another player took a later one since,
/// or a new one.
pub async fn current() -> Result<Index, Failure> {
    let held = cached().as_ref().map(|(at, index)| (*at, index.clone()));
    if let Some((at, index)) = held {
        // Off the runtime: a read of the plugins folder tries again for a while (`disk::read`).
        let file = seen_file();
        if let Ok(Some(index)) = tokio::task::spawn_blocking(move || still_current(at, &index, &file).then_some(index)).await {
            return Ok(index);
        }
    }
    fn address(e: impl std::fmt::Display) -> Failure {
        Failure::new(Kind::CatalogUnavailable, format!("the catalog's address: {e}"))
    }
    let url = Url::parse(&index_url()).map_err(address)?;
    let sig_url = Url::parse(&format!("{url}.sig")).map_err(address)?;
    let unread = |sig: bool| {
        move |f: Failure| {
            let kind = catalog_kind(&f, sig);
            f.with_kind(kind).within("the plugin catalog cannot be read")
        }
    };
    let bytes = super::fetch::get(&url, MAX_INDEX).await.map_err(unread(false))?;
    let sig = super::fetch::get(&sig_url, MAX_SIG).await.map_err(unread(true))?;
    // One at a time from the floor's reading to the cache: two reads that overlap would otherwise each
    // check against the same floor, and the older could write its sequence and its index over the newer's.
    static TAKING: Mutex<()> = Mutex::new(());
    let (sig, keys, file) = (String::from_utf8_lossy(&sig).into_owned(), keys()?, seen_file());
    // Off the runtime: the wait for another player's lock is a blocking one, and a caller's deadline
    // (`card`'s) must be able to give up on it rather than stand behind it. A wait given up on ends by
    // itself within `FLOOR_WAIT`, and what it then writes is a verified index's.
    tokio::task::spawn_blocking(move || {
        let _taking = TAKING.lock().unwrap_or_else(|e| e.into_inner());
        let index = take(&file, &bytes, &sig, &keys)?;
        *cached() = Some((Instant::now(), index.clone()));
        Ok(index)
    })
    .await
    .map_err(|e| Failure::new(Kind::CatalogUnavailable, format!("the plugin catalog's sequence: {e}")))?
}

/// Reads the index against the floor kept in `file` and raises the floor to it, under a lock of the
/// file's (`plugin-index.lock` beside it) that other processes respect too: two players on one data
/// folder (a development build beside the installed one, a second copy the single instance did not
/// catch: `SK_SINGLE_INSTANCE=0`, `open -n`) would otherwise both read the same floor, and the slower
/// would write its lower sequence over the higher one the other had taken.
fn take(file: &Path, bytes: &[u8], sig: &str, keys: &[[u8; 32]]) -> Result<Index, Failure> {
    let _held = floor_lock(file)?;
    let seen = seen_at(file)?;
    let index = read(bytes, sig, keys, seen)?;
    // Written down before it is used: an index taken and not written down would let the one before it
    // count again once the cache or the player is gone.
    if index.sequence > seen {
        keep_seen(file, index.sequence)?;
    }
    Ok(index)
}

/// The lock between processes over the floor in `file`, held while the file is open. One that cannot be
/// had refuses the catalog, as a floor that cannot be read does: unguarded, the floor could go down.
/// Another player holds it for a read and a write of a few bytes; one that has held it for
/// [`FLOOR_WAIT`] is stopped, and the catalog is refused well inside the viewer's deadline
/// ([`CARD_TIME`], the download's) instead of waiting for it to go on.
fn floor_lock(file: &Path) -> Result<std::fs::File, Failure> {
    let path = file.with_extension("lock");
    let unlocked = |e: String| Failure::new(Kind::CatalogUnavailable, format!("the plugin catalog's sequence cannot be locked: {e}"));
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| unlocked(e.to_string()))?;
    }
    let lock = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(&path).map_err(|e| unlocked(e.to_string()))?;
    super::disk::lock_within(&lock, FLOOR_WAIT).map_err(|e| unlocked(e.to_string()))?;
    Ok(lock)
}

/// The listed version of the plugin `id`; None for one the catalog does not list.
pub async fn entry(id: &str) -> Result<Option<Entry>, Failure> {
    Ok(current().await?.plugins.into_iter().find(|e| e.id == id))
}

/// The first question of a `?catalog=<id>` link: what the signed index says of the plugin, and its
/// author's picture from beside the index when it has the index's hash. Nothing is asked of the
/// plugin's author or of anybody but the site before the viewer presses.
pub async fn card(id: &str) -> Result<Value, Failure> {
    // One deadline for the card, the viewer waiting on a question that is not up yet: the index and its
    // signature, then the picture in whatever time is left, and without it when there is none.
    let deadline = tokio::time::Instant::now() + CARD_TIME;
    let late = || Failure::new(Kind::CatalogUnavailable, "the plugin catalog took too long to answer");
    let Some(entry) = tokio::time::timeout_at(deadline, entry(id)).await.map_err(|_| late())?? else {
        return Err(not_listed(id));
    };
    let avatar = match &entry.avatar {
        Some(a) => tokio::time::timeout_at(deadline, avatar(a)).await.ok().and_then(Result::ok),
        None => None,
    };
    Ok(json!({
        "id": entry.id,
        "version": entry.version,
        "name": entry.name,
        "names": entry.names,
        "description": entry.description,
        "author": entry.author,
        "glyph": entry.glyph,
        "category": entry.category,
        "hosts": entry.hosts,
        "userHosts": entry.user_hosts,
        "avatar": avatar,
    }))
}

/// The picture at `path` beside the index, as `{mime, data}` (base64), if it has `hash` and is a PNG or
/// a WebP of at most [`MAX_AVATAR`].
async fn avatar(a: &Avatar) -> Result<Value, String> {
    let index = Url::parse(&index_url()).map_err(|e| e.to_string())?;
    let url = beside(&index, &a.path)?;
    let bytes = super::fetch::get(&url, MAX_AVATAR).await.map_err(|f| f.detail)?;
    avatar_of(&bytes, &a.hash)
}

/// `path` under the index's own folder, never anywhere else.
fn beside(index: &Url, path: &str) -> Result<Url, String> {
    if path.is_empty() || path.starts_with('/') || path.contains("..") || path.contains(':') || path.contains('?') || path.contains('#') || path.contains('\\') {
        return Err("not a picture beside the index".into());
    }
    let url = index.join(path).map_err(|e| e.to_string())?;
    let folder = index.join(".").map_err(|e| e.to_string())?;
    if url.origin() != index.origin() || !url.path().starts_with(folder.path()) {
        return Err("not a picture beside the index".into());
    }
    Ok(url)
}

fn avatar_of(bytes: &[u8], hash: &str) -> Result<Value, String> {
    let digest = ring::digest::digest(&ring::digest::SHA256, bytes);
    let hex: String = digest.as_ref().iter().map(|b| format!("{b:02x}")).collect();
    if hash != format!("sha256:{hex}") {
        return Err("the picture is not the one the index names".into());
    }
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        return Err("the picture is not a PNG or a WebP".into());
    };
    Ok(json!({ "mime": mime, "data": base64::engine::general_purpose::STANDARD.encode(bytes) }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    /// A key for the tests alone, made from a fixed seed: never one an installed copy trusts.
    fn test_key() -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&[7u8; 32]).unwrap()
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn sign(key: &Ed25519KeyPair, bytes: &[u8]) -> String {
        hex(key.sign(&signed_message(bytes)).as_ref())
    }

    fn public(key: &Ed25519KeyPair) -> [u8; 32] {
        key.public_key().as_ref().try_into().unwrap()
    }

    const INDEX: &str = r#"{"format":1,"sequence":5,"generated":"2026-12-15T00:00:00Z","plugins":[{"id":"org.example.shelf","name":"Shelf","version":"1.2.0","package":"https://plugins.example.com/org.example.shelf-1.2.0.fpplugin","size":4096,"hash":"sha256:00","category":"tool"}]}"#;

    #[test]
    fn an_index_counts_only_with_its_own_signature() {
        let key = test_key();
        let keys = [public(&key)];
        let index = read(INDEX.as_bytes(), &sign(&key, INDEX.as_bytes()), &keys, 0).unwrap();
        assert_eq!(index.plugins[0].id, "org.example.shelf");
        assert_eq!(index.plugins[0].size, 4096);
        // The update feed's signature over the same bytes, by the same key, is not an index's.
        let feed = hex(key.sign(&crate::update::signed_message("osx-arm64-stable", INDEX.as_bytes())).as_ref());
        assert!(read(INDEX.as_bytes(), &feed, &keys, 0).is_err());
        assert!(read(INDEX.as_bytes(), &format!("  {}\n", sign(&key, INDEX.as_bytes())), &keys, 0).is_ok(), "the file's newline");
        // One byte changed.
        let changed = INDEX.replace("1.2.0\",\"package", "1.1.0\",\"package");
        assert!(read(changed.as_bytes(), &sign(&key, INDEX.as_bytes()), &keys, 0).is_err());
        // Another key.
        let other = Ed25519KeyPair::from_seed_unchecked(&[8u8; 32]).unwrap();
        assert!(read(INDEX.as_bytes(), &sign(&other, INDEX.as_bytes()), &keys, 0).is_err());
        // No key at all.
        assert!(read(INDEX.as_bytes(), &sign(&key, INDEX.as_bytes()), &[], 0).is_err());
    }

    #[test]
    fn a_picture_is_taken_only_from_beside_the_index_and_by_its_hash() {
        let index = Url::parse("https://frameplayer.app/plugins/index.json").unwrap();
        assert_eq!(beside(&index, "avatars/example.webp").unwrap().as_str(), "https://frameplayer.app/plugins/avatars/example.webp");
        for path in ["/avatars/x.webp", "../x.webp", "https://elsewhere.example/x.webp", "//elsewhere.example/x.webp", "avatars/x.webp?x", ""] {
            assert!(beside(&index, path).is_err(), "{path}");
        }
        let png = b"\x89PNG\r\n\x1a\nrest";
        let hash = |b: &[u8]| format!("sha256:{}", ring::digest::digest(&ring::digest::SHA256, b).as_ref().iter().map(|b| format!("{b:02x}")).collect::<String>());
        assert_eq!(avatar_of(png, &hash(png)).unwrap()["mime"], "image/png");
        assert!(avatar_of(png, &hash(b"other")).is_err());
        let svg = b"<svg xmlns='http://www.w3.org/2000/svg'/>";
        assert!(avatar_of(svg, &hash(svg)).is_err(), "only PNG and WebP");
    }

    #[test]
    fn an_entry_without_the_cards_words_is_still_an_entry() {
        let old = r#"{"id":"org.example.a","version":"1.0.0","package":"https://github.com/e/a/releases/download/v1/a.fpplugin","size":1,"hash":"sha256:00"}"#;
        let entry: Entry = serde_json::from_str(old).unwrap();
        assert!(entry.names.is_empty() && entry.avatar.is_none() && !entry.user_hosts);
    }

    #[test]
    fn the_players_are_built_with_a_key() {
        assert!(!parse_keys(KEYS).unwrap().is_empty(), "plugin-index-keys.txt has no key: no index would verify");
    }

    #[test]
    fn an_older_index_is_not_taken_again() {
        let key = test_key();
        let sig = sign(&key, INDEX.as_bytes());
        assert!(read(INDEX.as_bytes(), &sig, &[public(&key)], 5).is_ok());
        let older = read(INDEX.as_bytes(), &sig, &[public(&key)], 6).unwrap_err();
        assert_eq!(older.kind, Kind::CatalogUnverified);
        assert!(older.detail.contains("older"), "{}", older.detail);
    }

    #[test]
    fn the_last_sequence_is_never_taken_for_less_than_it_was() {
        let dir = crate::plugins::package::tests::temp_dir("seq");
        let file = dir.join("plugin-index.seq");
        assert_eq!(seen_at(&file), Ok(0), "nothing written down yet");
        keep_seen(&file, 6).unwrap();
        assert_eq!(seen_at(&file), Ok(6));
        std::fs::write(&file, "six").unwrap();
        assert!(seen_at(&file).is_err(), "a sequence that is not a number is not 0");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_held_index_goes_once_another_player_took_a_later_one() {
        let dir = crate::plugins::package::tests::temp_dir("seq-held");
        let file = dir.join("plugin-index.seq");
        let key = test_key();
        let index = read(INDEX.as_bytes(), &sign(&key, INDEX.as_bytes()), &[public(&key)], 0).unwrap();
        let now = Instant::now();
        assert!(still_current(now, &index, &file), "no floor written yet");
        keep_seen(&file, 5).unwrap();
        assert!(still_current(now, &index, &file), "the floor this copy wrote");
        // Another player on the same data folder took sequence 6, with an entry withdrawn.
        keep_seen(&file, 6).unwrap();
        assert!(!still_current(now, &index, &file), "held below the profile's floor");
        std::fs::write(&file, "six").unwrap();
        assert!(!still_current(now, &index, &file), "a floor that cannot be read");
        keep_seen(&file, 5).unwrap();
        if let Some(old) = now.checked_sub(FRESH) {
            assert!(!still_current(old, &index, &file), "stale");
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn another_process_taking_a_later_index_is_waited_for_and_never_written_under() {
        let dir = crate::plugins::package::tests::temp_dir("seq-lock");
        let file = dir.join("plugin-index.seq");
        let key = test_key();
        let sig = sign(&key, INDEX.as_bytes());
        let keys = [public(&key)];
        // Another player on the same data folder is taking an index of sequence 9: it holds the lock, by
        // a handle of its own, from its reading of the floor (0) to its writing of 9.
        let other = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(file.with_extension("lock")).unwrap();
        other.lock().unwrap();
        let ours = {
            let file = file.clone();
            std::thread::spawn(move || take(&file, INDEX.as_bytes(), &sig, &keys))
        };
        std::thread::sleep(Duration::from_millis(300));
        keep_seen(&file, 9).unwrap();
        drop(other);
        // Ours (sequence 5) read the floor only once the other had written 9: it is older, and 9 stands.
        let taken = ours.join().unwrap();
        assert_eq!(taken.map(|i| i.sequence).map_err(|f| f.kind), Err(Kind::CatalogUnverified));
        assert_eq!(seen_at(&file), Ok(9), "the floor never goes down");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn another_process_stopped_while_it_holds_the_lock_refuses_the_catalog_in_time() {
        let dir = crate::plugins::package::tests::temp_dir("seq-stopped");
        let file = dir.join("plugin-index.seq");
        let key = test_key();
        let sig = sign(&key, INDEX.as_bytes());
        let keys = [public(&key)];
        keep_seen(&file, 3).unwrap();
        // Another player stopped (a debugger, a suspended copy) between its reading and its writing.
        let stopped = std::fs::OpenOptions::new().create(true).truncate(false).write(true).open(file.with_extension("lock")).unwrap();
        stopped.lock().unwrap();
        let (done, answer) = std::sync::mpsc::channel();
        {
            let file = file.clone();
            std::thread::spawn(move || {
                let _ = done.send(take(&file, INDEX.as_bytes(), &sig, &keys).map(|i| i.sequence).map_err(|f| f.kind));
            });
        }
        let taken = answer.recv_timeout(FLOOR_WAIT * 3).expect("the wait for the lock ends after FLOOR_WAIT");
        assert_eq!(taken, Err(Kind::CatalogUnavailable));
        assert_eq!(seen_at(&file), Ok(3), "nothing written without the lock");
        drop(stopped);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_later_format_is_said_to_need_a_later_player() {
        let key = test_key();
        let text = INDEX.replace("\"format\":1", "\"format\":2");
        let error = read(text.as_bytes(), &sign(&key, text.as_bytes()), &[public(&key)], 0).unwrap_err();
        assert_eq!(error.kind, Kind::CatalogOutdated);
        assert!(error.detail.contains("update the player"), "{}", error.detail);
        // One with none of this format's fields is still a later one; this format without them is not one to believe.
        let later = r#"{"format":2,"sequence":6,"entries":[]}"#;
        assert_eq!(read(later.as_bytes(), &sign(&key, later.as_bytes()), &[public(&key)], 0).unwrap_err().kind, Kind::CatalogOutdated);
        let broken = r#"{"format":1,"sequence":6,"entries":[]}"#;
        assert_eq!(read(broken.as_bytes(), &sign(&key, broken.as_bytes()), &[public(&key)], 0).unwrap_err().kind, Kind::CatalogUnverified);
    }

    #[test]
    fn an_index_that_is_not_there_is_unavailable_and_one_that_is_wrong_unverified() {
        let failed = |kind: Kind| Failure::new(kind, "");
        let host = || "plugins.example.com".to_string();
        for status in [404, 410, 500, 503] {
            assert_eq!(catalog_kind(&failed(Kind::Refused { host: host(), status }), false), Kind::CatalogUnavailable, "{status}");
        }
        assert_eq!(catalog_kind(&failed(Kind::Unreachable { host: host() }), false), Kind::CatalogUnavailable);
        assert_eq!(catalog_kind(&failed(Kind::Slow { host: host() }), true), Kind::CatalogUnavailable);
        assert_eq!(catalog_kind(&failed(Kind::Refused { host: host(), status: 503 }), true), Kind::CatalogUnavailable);
        // An index that is there with no signature beside it, and a file too large to be one.
        assert_eq!(catalog_kind(&failed(Kind::Refused { host: host(), status: 404 }), true), Kind::CatalogUnverified);
        assert_eq!(catalog_kind(&failed(Kind::TooLarge { host: host(), mib: 1 }), false), Kind::CatalogUnverified);
        // A signature that fails, and contents that are not an index.
        let key = test_key();
        assert_eq!(read(INDEX.as_bytes(), &"0".repeat(128), &[public(&key)], 0).unwrap_err().kind, Kind::CatalogUnverified);
        let junk = b"not an index";
        assert_eq!(read(junk, &sign(&key, junk), &[public(&key)], 0).unwrap_err().kind, Kind::CatalogUnverified);
    }

    #[test]
    fn the_built_in_keys_parse() {
        // Empty until the owner adds the catalog's key; a line that is not a key fails here, not in a release.
        parse_keys(KEYS).unwrap();
    }
}
