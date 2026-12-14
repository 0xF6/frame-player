//! The two native modules of plugins, on both platforms.
//!
//! `native:plugins` is the page's: the list, the installation, the viewer's decisions, the code to
//! run. `native:pluginapi` is the one native module a plugin's isolate is granted: its stores and its
//! secrets. Each refuses the other's callers, whatever the page granted: a native module is granted
//! whole, so a mistake in one list there would otherwise hand every plugin the switches of all.
//!
//! **Who is asking comes from Skathi, never from an argument.** The page names an isolate after its
//! plugin's id (`host/isolator.ts`), [`skathi::Caller`] carries that name, and the record of that
//! plugin (`plugins::Store`) is asked on every call: a plugin switched off a moment ago has nothing
//! left here even while its isolate still runs.
//!
//! Everything touches the disk or the system's secret store, so everything is a `#[task]`. A keychain
//! that prompts (a development build) holds one of Skathi's four workers until it is answered: a Rust
//! function cannot hand back a promise to settle from a thread of its own.
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Once;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use crate::plugins::{self, manifest::Permission, state::Level, Store};

fn value<T: Serialize>(of: T) -> Value {
    serde_json::to_value(of).unwrap_or(Value::Null)
}

fn page_only(caller: &skathi::Caller) -> Result<Store, String> {
    match caller {
        skathi::Caller::App => Ok(Store::of_app()),
        skathi::Caller::Isolate { .. } => Err("native:plugins is the player's own".into()),
    }
}

fn plugin(caller: skathi::Caller) -> Result<(Store, String), String> {
    match caller {
        skathi::Caller::Isolate { name, .. } => Ok((Store::of_app(), name)),
        skathi::Caller::App => Err("native:pluginapi is for plugins".into()),
    }
}

/// A word of the API as its type reads it: `"process"`, `"storage.synced"`.
fn word<T: serde::de::DeserializeOwned>(text: String) -> Result<T, String> {
    serde_json::from_value(Value::String(text)).map_err(|e| e.to_string())
}

/// Deletes a partition, or empties it while something holds it, or leaves it to
/// [`sweep_partitions`]. A file held for a moment is waited for, as in `plugins::disk`.
fn drop_partition(id: &str) {
    let gone = skathi::isolate_partition(id).and_then(|partition| {
        for _ in 0..9 {
            if partition.delete().is_ok() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        partition.delete().or_else(|_| partition.clear(None))
    });
    if let Err(e) = gone {
        eprintln!("[plugins] {id}: its partition is left for later: {e}");
    }
}

/// Deletes the partitions of plugins that are not here any more. Without it a plugin installed again
/// would find the session cookies of the one that was removed. With an unreadable state nothing is
/// known to be gone, and nothing goes.
fn sweep_partitions(store: &Store) {
    let (Ok(kept), Ok(found)) = (store.ids(), skathi::isolate_partitions()) else { return };
    found.iter().filter(|id| !kept.contains(*id)).for_each(|id| drop_partition(id));
}

#[derive(Default)]
pub struct PluginsModule;

#[skathi::module]
impl PluginsModule {
    /// Every plugin, as `plugins::Info`; an error while the state cannot be read.
    #[task]
    pub fn list(&self, caller: skathi::Caller) -> Result<Value, String> {
        let store = page_only(&caller)?;
        static SWEPT: Once = Once::new();
        SWEPT.call_once(|| {
            store.tidy();
            sweep_partitions(&store);
        });
        store.list().map(value)
    }

    /// The package at `path` (a `.fpplugin` file or a folder), looked at and not installed:
    /// `{plugin, installed}`.
    #[task]
    pub fn inspect(&self, caller: skathi::Caller, path: String) -> Result<Value, String> {
        page_only(&caller)?.inspect(Path::new(&path)).map(value)
    }

    /// Installs the package at `path` if it is still the one inspected (`hash`).
    #[task]
    pub fn install(&self, caller: skathi::Caller, path: String, hash: String) -> Result<Value, String> {
        let store = page_only(&caller)?;
        sweep_partitions(&store);
        store.install(Path::new(&path), &hash).map(value)
    }

    /// Runs a plugin from its author's folder (developer mode).
    #[task]
    pub fn dev_folder(&self, caller: skathi::Caller, path: String) -> Result<Value, String> {
        let store = page_only(&caller)?;
        sweep_partitions(&store);
        store.dev_folder(Path::new(&path)).map(value)
    }

    /// Switches a plugin on (approving the files `hash` names) or off.
    #[task]
    pub fn set_enabled(&self, caller: skathi::Caller, id: String, on: bool, hash: String) -> Result<Value, String> {
        page_only(&caller)?.set_enabled(&id, on, &hash).map(value)
    }

    /// `vm` or `process`, for the next isolate.
    #[task]
    pub fn set_level(&self, caller: skathi::Caller, id: String, level: String) -> Result<(), String> {
        page_only(&caller)?.set_level(&id, word::<Level>(level)?)
    }

    /// The viewer's answer about an optional permission.
    #[task]
    pub fn set_permission(&self, caller: skathi::Caller, id: String, permission: String, on: bool) -> Result<(), String> {
        page_only(&caller)?.set_permission(&id, word::<Permission>(permission)?, on)
    }

    /// Removes a plugin with its stores, its secrets, its grants and its partition. The page has
    /// ended its isolate first. A partition somebody holds does not keep the plugin: it goes later.
    #[task]
    pub fn remove(&self, caller: skathi::Caller, id: String) -> Result<(), String> {
        page_only(&caller)?.remove(&id)?;
        drop_partition(&id);
        Ok(())
    }

    /// The code of a plugin that is on: `{main, locales, hash}`.
    #[task]
    pub fn source(&self, caller: skathi::Caller, id: String) -> Result<Value, String> {
        page_only(&caller)?.source(&id).map(value)
    }

    /// Grants a plugin an address the viewer agreed to; the addresses it has afterwards.
    #[task]
    pub fn grant_origin(&self, caller: skathi::Caller, id: String, address: String) -> Result<Vec<String>, String> {
        page_only(&caller)?.grant_origin(&id, &address)
    }

    #[task]
    pub fn revoke_origin(&self, caller: skathi::Caller, id: String, origin: String) -> Result<Vec<String>, String> {
        page_only(&caller)?.revoke_origin(&id, &origin)
    }

    /// The `Cookie` header the plugin's own requests to `url` would carry, for mpv to open a stream
    /// with; null for none. Only for an address the plugin may reach.
    #[task]
    pub fn cookie_header(&self, caller: skathi::Caller, id: String, url: String) -> Result<Option<String>, String> {
        page_only(&caller)?.may_reach(&id, &url)?;
        Ok(skathi::isolate_partition(&id)?.cookies.header_for(&url))
    }

    /// Where the plugin's pictures are asked for (`plugins::gate`): the picture's address follows,
    /// percent-encoded.
    #[task]
    pub fn pictures(&self, caller: skathi::Caller, id: String) -> Result<String, String> {
        plugins::gate::pictures(&page_only(&caller)?, &id)
    }

    /// The proxy one film of the plugin's is opened through, for mpv's `http-proxy`.
    #[task]
    pub fn film_proxy(&self, caller: skathi::Caller, id: String) -> Result<String, String> {
        let store = page_only(&caller)?;
        crate::logs::plugin_film_opens();
        plugins::gate::film(&store, &id)
    }

    /// Blanks in mpv's log what a plugin's film carried (`values`, and its `url`) and every address
    /// written since a plugin's film was first opened.
    #[task]
    pub fn blank_log(&self, caller: skathi::Caller, mut values: Vec<String>, url: String) -> Result<(), String> {
        page_only(&caller)?;
        values.push(url);
        crate::logs::blank_in_mpv_log(&values)
    }

    /// Why pictures and films of the plugin's were refused since the last time this was asked.
    #[task]
    pub fn refusals(&self, caller: skathi::Caller, id: String) -> Result<Vec<String>, String> {
        page_only(&caller)?;
        Ok(plugins::gate::take_notes(&id))
    }

    /// What this build decodes: `{video, audio, subtitle}`, FFmpeg's codec names.
    #[task]
    pub fn capabilities(&self, caller: skathi::Caller) -> Result<Value, String> {
        page_only(&caller)?;
        Ok(value(plugins::capabilities()))
    }
}

#[derive(Default)]
pub struct PluginApiModule;

#[skathi::module]
impl PluginApiModule {
    /// The text kept under `key`; null for none. `synced`: the store meant for every device.
    #[task]
    pub fn store_get(&self, caller: skathi::Caller, synced: bool, key: String) -> Result<Option<String>, String> {
        let (store, id) = plugin(caller)?;
        store.store_get(&id, synced, &key)
    }

    #[task]
    pub fn store_set(&self, caller: skathi::Caller, synced: bool, key: String, value: String) -> Result<(), String> {
        let (store, id) = plugin(caller)?;
        store.store_set(&id, synced, &key, value)
    }

    #[task]
    pub fn store_remove(&self, caller: skathi::Caller, synced: bool, key: String) -> Result<(), String> {
        let (store, id) = plugin(caller)?;
        store.store_remove(&id, synced, &key)
    }

    #[task]
    pub fn store_all(&self, caller: skathi::Caller, synced: bool) -> Result<BTreeMap<String, String>, String> {
        let (store, id) = plugin(caller)?;
        store.store_all(&id, synced)
    }

    #[task]
    pub fn secret_get(&self, caller: skathi::Caller, key: String) -> Result<Option<String>, String> {
        let (store, id) = plugin(caller)?;
        store.secret_get(&id, &key)
    }

    #[task]
    pub fn secret_set(&self, caller: skathi::Caller, key: String, value: String) -> Result<(), String> {
        let (store, id) = plugin(caller)?;
        store.secret_set(&id, &key, &value)
    }

    #[task]
    pub fn secret_remove(&self, caller: skathi::Caller, key: String) -> Result<(), String> {
        let (store, id) = plugin(caller)?;
        store.secret_remove(&id, &key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_module_refuses_the_others_callers() {
        let isolate = || skathi::Caller::Isolate { id: 1, name: "org.example.shelf".into() };
        assert!(page_only(&skathi::Caller::App).is_ok());
        assert!(page_only(&isolate()).is_err());
        assert!(plugin(skathi::Caller::App).is_err());
        assert_eq!(plugin(isolate()).unwrap().1, "org.example.shelf");
    }

    #[test]
    fn a_word_is_its_types_or_an_error() {
        assert_eq!(word::<Level>("process".into()), Ok(Level::Process));
        assert_eq!(word::<Permission>("storage.synced".into()), Ok(Permission::StorageSynced));
        assert!(word::<Level>("realm".into()).is_err());
    }
}
