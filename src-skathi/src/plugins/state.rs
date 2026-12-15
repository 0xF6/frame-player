//! What the viewer decided about each plugin, kept by the host in `plugins/state.json`: whether it
//! is on, which package they approved (by its hash, with the hosts and the permissions that package
//! named), which addresses of their own they let it reach, at which level it runs, where it came
//! from, and the names of the secrets it keeps.
//!
//! The host keeps this, not the page's storage, because the host is what enforces it: a request
//! of a plugin is answered from this record alone, so nothing the page or a package on disk says
//! later widens what was approved.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::manifest::{parse_host_rule, Manifest, Permission};
use super::access::Access;
use super::disk;

pub const MAX_ORIGINS: usize = 8;
pub const MAX_SECRETS: usize = 16;

/// The isolate a plugin runs in, in Skathi's names: a VM of its own in the player's process, or a
/// process of its own for a plugin the viewer does not trust.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    #[default]
    Vm,
    Process,
}

/// Where a package was installed from. Updates will need it (a file has nowhere to ask), and so will
/// the viewer's other devices. A file's name and not its path: the folder says nothing to either.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Source {
    /// A `.fpplugin` file, or a folder copied as one.
    File { name: String },
    /// Run from its author's folder and never copied (developer mode).
    Dev { path: PathBuf },
    /// Downloaded from the address a link named (`frameplayer2://plugin/install?url=…&hash=…`), and
    /// installed only because its files had the hash the link carried.
    Link { url: String },
    /// Downloaded from the address the signed catalog index gives for its id, its files those the index
    /// names by their hash (`plugins/index.rs`).
    Catalog { url: String },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Record {
    pub enabled: bool,
    /// The hash of the package the viewer approved; empty for one they have not.
    pub approved: String,
    /// The approved package's `hosts` and `userHosts`.
    pub hosts: Vec<String>,
    pub user_hosts: bool,
    /// What the plugin may use now: what the approved package requires, and those of its optional
    /// permissions the viewer said yes to.
    pub permissions: Vec<Permission>,
    pub level: Level,
    /// Null only for a folder put into the plugins folder by hand.
    pub source: Option<Source>,
    /// Addresses the viewer granted: `scheme://host:port`, as [`normal_origin`] writes them.
    pub origins: Vec<String>,
    /// The names of the secrets kept for the plugin: neither system store lists its items, and
    /// removing a plugin has to remove them.
    pub secrets: Vec<String>,
}

impl Record {
    pub fn may(&self, permission: Permission) -> bool {
        self.permissions.contains(&permission)
    }

    /// The author's folder of a plugin in developer mode.
    pub fn dev(&self) -> Option<&Path> {
        match &self.source {
            Some(Source::Dev { path }) => Some(path),
            _ => None,
        }
    }

    /// What the plugin may reach: nothing without `net`.
    pub fn access(&self) -> Access {
        if !self.may(Permission::Net) {
            return Access::default();
        }
        let dev = self.dev().is_some();
        Access { hosts: self.hosts.iter().filter_map(|h| parse_host_rule(h, dev).ok()).collect(), origins: self.origins.clone() }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub plugins: BTreeMap<String, Record>,
    /// Plugins removed whose stores and secrets (by name) are not known to be deleted yet. Nothing new
    /// is installed under such an id.
    pub leaving: BTreeMap<String, Vec<String>>,
}

impl State {
    /// The record as it is on disk. No file is a state with no plugin approved, and so is one that is
    /// not a record, once it is kept beside it. A file that is there and cannot be read now (another
    /// program holds it) is an error: taken for an empty state, the next change would write that over
    /// what the viewer decided about every plugin.
    pub fn load(file: &Path) -> Result<State, String> {
        let Some(bytes) = disk::read(file).map_err(|e| format!("reading the plugins' state: {e}"))? else {
            return Ok(State::default());
        };
        serde_json::from_slice(&bytes).or_else(|e| {
            eprintln!("[plugins] the state was not readable and begins empty: {e}");
            disk::keep_broken(file).map_err(|e| format!("the plugins' state is broken and could not be put aside: {e}"))?;
            Ok(State::default())
        })
    }

    pub fn save(&self, file: &Path) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        disk::write(file, &bytes).map_err(|e| format!("saving the plugins' state: {e}"))
    }

    /// Whether the plugin may act at all: on, and running the very package that was approved.
    pub fn active(&self, id: &str) -> Option<&Record> {
        self.plugins.get(id).filter(|r| r.enabled && !r.approved.is_empty())
    }

    /// Records the viewer's approval of a package. A grant to an address stays only while the
    /// package still says it asks for such addresses, and a yes to an optional permission while it is
    /// still asked for.
    pub fn approve(&mut self, manifest: &Manifest, hash: &str) {
        let record = self.plugins.entry(manifest.id.clone()).or_default();
        record.approved = hash.to_string();
        record.hosts = manifest.hosts.clone();
        record.user_hosts = manifest.user_hosts;
        record.permissions = manifest.permissions.iter().filter(|p| !p.optional || record.permissions.contains(&p.name)).map(|p| p.name).collect();
        if !manifest.user_hosts {
            record.origins.clear();
        }
    }
}

/// An address a viewer may grant, in one spelling: `http://host:port` or `https://host:port`, the
/// port always written, no path, no user. Anything else is refused.
pub fn normal_origin(input: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(input.trim()).map_err(|e| format!("not an address: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("only http and https addresses".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("an address with a user name in it".into());
    }
    let host = url.host_str().filter(|h| !h.is_empty()).ok_or("an address without a host")?;
    let port = url.port_or_known_default().ok_or("an address without a port")?;
    Ok(format!("{}://{}:{}", url.scheme(), host.to_ascii_lowercase(), port))
}

/// A secret's name: what a key of the system's store can carry on both systems.
pub fn valid_secret_key(key: &str) -> bool {
    (1..=64).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(user_hosts: bool) -> Manifest {
        with(user_hosts, r#"{"name":"net"}"#)
    }

    fn with(user_hosts: bool, permissions: &str) -> Manifest {
        let text = format!(
            r#"{{"id":"org.example.shelf","name":"Shelf","version":"1.0.0","api":1,"hosts":["api.example.com"],"userHosts":{user_hosts},"permissions":[{permissions}]}}"#
        );
        Manifest::parse(text.as_bytes(), false).unwrap()
    }

    #[test]
    fn an_optional_permission_is_the_viewers_to_give_and_stays_while_it_is_asked_for() {
        let mut state = State::default();
        let optional = r#"{"name":"net"},{"name":"secrets","optional":true}"#;
        state.approve(&with(false, optional), "a");
        let record = state.plugins.get_mut("org.example.shelf").unwrap();
        assert!(record.may(Permission::Net) && !record.may(Permission::Secrets));
        record.permissions.push(Permission::Secrets);
        state.approve(&with(false, optional), "b");
        assert!(state.plugins["org.example.shelf"].may(Permission::Secrets));
        state.approve(&manifest(false), "c");
        assert_eq!(state.plugins["org.example.shelf"].permissions, [Permission::Net]);
    }

    #[test]
    fn a_record_reaches_nothing_without_the_permission() {
        let mut state = State::default();
        state.approve(&with(false, r#"{"name":"net","optional":true}"#), "a");
        assert!(state.plugins["org.example.shelf"].access().hosts.is_empty());
        state.approve(&manifest(false), "b");
        assert_eq!(state.plugins["org.example.shelf"].access().hosts.len(), 1);
    }

    #[test]
    fn a_plugin_acts_only_while_on_and_approved() {
        let mut state = State::default();
        assert!(state.active("org.example.shelf").is_none());
        state.approve(&manifest(true), "abc");
        assert!(state.active("org.example.shelf").is_none(), "approved is not on");
        state.plugins.get_mut("org.example.shelf").unwrap().enabled = true;
        let record = state.active("org.example.shelf").unwrap();
        assert_eq!((record.hosts.as_slice(), record.user_hosts), (["api.example.com".to_string()].as_slice(), true));
        state.plugins.get_mut("org.example.shelf").unwrap().approved.clear();
        assert!(state.active("org.example.shelf").is_none());
    }

    #[test]
    fn a_package_that_stops_asking_for_the_viewers_addresses_loses_them() {
        let mut state = State::default();
        state.approve(&manifest(true), "a");
        state.plugins.get_mut("org.example.shelf").unwrap().origins.push("http://192.168.1.20:8420".into());
        state.approve(&manifest(true), "b");
        assert_eq!(state.plugins["org.example.shelf"].origins.len(), 1);
        state.approve(&manifest(false), "c");
        assert!(state.plugins["org.example.shelf"].origins.is_empty());
    }

    #[test]
    fn the_state_survives_a_round_trip_and_a_broken_file_is_an_empty_state() {
        let dir = super::super::package::tests::temp_dir("state");
        let file = dir.join("state.json");
        let mut state = State::default();
        state.approve(&manifest(true), "abc");
        let record = state.plugins.get_mut("org.example.shelf").unwrap();
        record.level = Level::Process;
        record.source = Some(Source::File { name: "shelf.fpplugin".into() });
        state.save(&file).unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains(r#""level": "process""#) && text.contains(r#""kind": "file""#), "{text}");
        assert_eq!(State::load(&file).unwrap(), state);
        std::fs::write(&file, "{ not json").unwrap();
        assert_eq!(State::load(&file).unwrap(), State::default());
        assert_eq!(std::fs::read_to_string(dir.join("state.json.broken")).unwrap(), "{ not json");
        // What cannot be kept is not replaced: a folder is where it would go.
        std::fs::write(dir.join("other.json"), "{ not json").unwrap();
        std::fs::create_dir(dir.join("other.json.broken")).unwrap();
        assert!(State::load(&dir.join("other.json")).is_err());
        assert_eq!(std::fs::read_to_string(dir.join("other.json")).unwrap(), "{ not json");
        assert_eq!(State::load(&dir.join("missing.json")).unwrap(), State::default());
        // There and not readable: a folder stands for a file another program holds.
        std::fs::create_dir(dir.join("held.json")).unwrap();
        assert!(State::load(&dir.join("held.json")).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_origin_has_one_spelling() {
        assert_eq!(normal_origin("HTTPS://Media.Example.com/").unwrap(), "https://media.example.com:443");
        assert_eq!(normal_origin(" http://192.168.1.20:8420/web/index.html ").unwrap(), "http://192.168.1.20:8420");
        assert_eq!(normal_origin("http://[fd00::1]:8420").unwrap(), "http://[fd00::1]:8420");
        for bad in ["media.example.com", "ftp://example.com", "https://user:pw@example.com", "https://", "file:///etc/passwd", ""] {
            assert!(normal_origin(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_secret_has_a_plain_name() {
        assert!(valid_secret_key("token") && valid_secret_key("server.1_token-a"));
        for bad in ["", "Token", "a b", "a/b", &"a".repeat(65)] {
            assert!(!valid_secret_key(bad), "{bad}");
        }
    }
}
