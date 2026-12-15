//! The catalog's index: every listed plugin with the address, the size and the hash of the one version
//! that was reviewed, signed, at the site's address ([`INDEX_URL`], beside it `index.json.sig`).
//!
//! The entries are `plugins/<id>.json` in the player's repository; the site builds the index from them
//! and CI signs it (`scripts/plugin-index.mjs`), with a key of its own, never the update feed's: losing or
//! leaking one must not touch the other. The signature is the update feed's scheme
//! (`update::signed_message`) with the channel [`CHANNEL`], so a feed's signature is never an index's.
//!
//! **"From the catalog" is earned here and nowhere else**: a package is the catalog's when the index this
//! copy verified names its id with these very files (its hash). A link, a page or a package that says so
//! itself counts for nothing.
//!
//! An index is never older than the newest this copy has seen (`sequence`, kept in the data folder), so an
//! old index with an entry since withdrawn cannot be served again in its place.
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::Deserialize;

use crate::update::{parse_keys, verify_feed};

/// Where the player reads the index. `FPUI_PLUGIN_INDEX_URL` replaces it (a test of a signed index of
/// one's own, with `FPUI_PLUGIN_INDEX_KEY`).
pub const INDEX_URL: &str = "https://frameplayer.app/plugins/index.json";

/// What the signature is for, after the update feed's domain: never a channel of the feed.
pub const CHANNEL: &str = "plugins-catalog";

/// The public keys an index may be signed with: `../plugin-index-keys.txt`, the format of
/// `update-keys.txt`. Until the owner puts the key there, it has none, and no index verifies.
const KEYS: &str = include_str!("../../plugin-index-keys.txt");

/// An index is a few hundred bytes a plugin.
const MAX_INDEX: u64 = 1 << 20;
const MAX_SIG: u64 = 1024;
/// How long a verified index is used before it is asked for again.
const FRESH: Duration = Duration::from_secs(10 * 60);

/// One listed plugin, as the player needs it. The index carries more (the repository, the licence, the
/// category, the commit); a field this player does not know is ignored.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Entry {
    pub id: String,
    pub version: String,
    /// The package's address in its author's release.
    pub package: String,
    pub size: u64,
    /// `sha256:<hex>`: the player's hash of its files.
    pub hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Index {
    pub format: u32,
    /// Grows with every index the site publishes.
    pub sequence: u64,
    pub plugins: Vec<Entry>,
}

/// The index in `bytes`, if one of `keys` signed it (`sig`) and it is not older than `seen`.
pub fn read(bytes: &[u8], sig: &str, keys: &[[u8; 32]], seen: u64) -> Result<Index, String> {
    verify_feed(CHANNEL, bytes, sig, keys).map_err(|_| "the catalog's index is not signed by a key this player trusts".to_string())?;
    let index: Index = serde_json::from_slice(bytes).map_err(|e| format!("the catalog's index cannot be read: {e}"))?;
    if index.format != 1 {
        return Err(format!("the catalog's index is of format {}, which this player cannot read: update the player", index.format));
    }
    if index.sequence < seen {
        return Err("the catalog's index is older than one this player has seen".into());
    }
    Ok(index)
}

fn keys() -> Result<Vec<[u8; 32]>, String> {
    match std::env::var("FPUI_PLUGIN_INDEX_KEY") {
        Ok(k) if !k.trim().is_empty() => parse_keys(&k),
        _ => parse_keys(KEYS),
    }
}

fn index_url() -> String {
    std::env::var("FPUI_PLUGIN_INDEX_URL").ok().filter(|v| !v.trim().is_empty()).unwrap_or_else(|| INDEX_URL.into())
}

fn seen_file() -> PathBuf {
    crate::commands::data_dir().join("plugin-index.seq")
}

fn seen() -> u64 {
    std::fs::read_to_string(seen_file()).ok().and_then(|t| t.trim().parse().ok()).unwrap_or(0)
}

fn cached() -> MutexGuard<'static, Option<(Instant, Index)>> {
    static CACHED: Mutex<Option<(Instant, Index)>> = Mutex::new(None);
    CACHED.lock().unwrap_or_else(|e| e.into_inner())
}

/// The index, verified: the one read in the last minutes, or a new one.
pub async fn current() -> Result<Index, String> {
    if let Some((at, index)) = cached().as_ref() {
        if at.elapsed() < FRESH {
            return Ok(index.clone());
        }
    }
    let url = Url::parse(&index_url()).map_err(|e| format!("the catalog's address: {e}"))?;
    let sig_url = Url::parse(&format!("{url}.sig")).map_err(|e| format!("the catalog's address: {e}"))?;
    let bytes = super::fetch::get(&url, MAX_INDEX).await?;
    let sig = super::fetch::get(&sig_url, MAX_SIG).await?;
    let index = read(&bytes, &String::from_utf8_lossy(&sig), &keys()?, seen())?;
    if index.sequence > seen() {
        // Not being able to write it down makes no index acceptable that was not before.
        let _ = std::fs::write(seen_file(), index.sequence.to_string());
    }
    *cached() = Some((Instant::now(), index.clone()));
    Ok(index)
}

/// The listed version of the plugin `id`; None for one the catalog does not list.
pub async fn entry(id: &str) -> Result<Option<Entry>, String> {
    Ok(current().await?.plugins.into_iter().find(|e| e.id == id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::update::signed_message;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    /// A key for the tests alone, made from a fixed seed: never one an installed copy trusts.
    fn test_key() -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&[7u8; 32]).unwrap()
    }

    fn sign(key: &Ed25519KeyPair, channel: &str, bytes: &[u8]) -> String {
        key.sign(&signed_message(channel, bytes)).as_ref().iter().map(|b| format!("{b:02x}")).collect()
    }

    fn public(key: &Ed25519KeyPair) -> [u8; 32] {
        key.public_key().as_ref().try_into().unwrap()
    }

    const INDEX: &str = r#"{"format":1,"sequence":5,"generated":"2026-12-15T00:00:00Z","plugins":[{"id":"org.example.shelf","name":"Shelf","version":"1.2.0","package":"https://plugins.example.com/org.example.shelf-1.2.0.fpplugin","size":4096,"hash":"sha256:00","category":"tool"}]}"#;

    #[test]
    fn an_index_counts_only_with_its_own_signature() {
        let key = test_key();
        let keys = [public(&key)];
        let index = read(INDEX.as_bytes(), &sign(&key, CHANNEL, INDEX.as_bytes()), &keys, 0).unwrap();
        assert_eq!(index.plugins[0].id, "org.example.shelf");
        assert_eq!(index.plugins[0].size, 4096);
        // The update feed's signature over the same bytes is not an index's.
        assert!(read(INDEX.as_bytes(), &sign(&key, "osx-arm64-stable", INDEX.as_bytes()), &keys, 0).is_err());
        // One byte changed.
        let changed = INDEX.replace("1.2.0\",\"package", "1.1.0\",\"package");
        assert!(read(changed.as_bytes(), &sign(&key, CHANNEL, INDEX.as_bytes()), &keys, 0).is_err());
        // Another key.
        let other = Ed25519KeyPair::from_seed_unchecked(&[8u8; 32]).unwrap();
        assert!(read(INDEX.as_bytes(), &sign(&other, CHANNEL, INDEX.as_bytes()), &keys, 0).is_err());
        // No key at all: what a build has until the owner puts one in plugin-index-keys.txt.
        assert!(read(INDEX.as_bytes(), &sign(&key, CHANNEL, INDEX.as_bytes()), &[], 0).is_err());
    }

    #[test]
    fn an_older_index_is_not_taken_again() {
        let key = test_key();
        let sig = sign(&key, CHANNEL, INDEX.as_bytes());
        assert!(read(INDEX.as_bytes(), &sig, &[public(&key)], 5).is_ok());
        assert!(read(INDEX.as_bytes(), &sig, &[public(&key)], 6).unwrap_err().contains("older"));
    }

    #[test]
    fn a_later_format_is_said_to_need_a_later_player() {
        let key = test_key();
        let text = INDEX.replace("\"format\":1", "\"format\":2");
        let error = read(text.as_bytes(), &sign(&key, CHANNEL, text.as_bytes()), &[public(&key)], 0).unwrap_err();
        assert!(error.contains("update the player"), "{error}");
    }

    #[test]
    fn the_built_in_keys_parse() {
        // Empty until the owner adds the catalog's key; a line that is not a key fails here, not in a release.
        parse_keys(KEYS).unwrap();
    }
}
