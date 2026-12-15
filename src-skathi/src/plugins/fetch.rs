//! What the player downloads for a plugin: the package a link names
//! (`frameplayer2://plugin/install?url=…&hash=sha256:…`) or the catalog's entry for an id
//! (`?catalog=<id>`), and the catalog's index itself ([`super::index`]).
//!
//! A link is a surface any web page can aim at, so nothing here runs on the link's word. The page asks
//! the viewer first and calls this only after their press; then:
//!
//! - **HTTPS only, at every hop.** An address with a user name or a password is refused, and so is a
//!   redirect to plain HTTP or to anything but HTTPS. At most [`MAX_HOPS`] redirects.
//! - **Public addresses only, at every hop.** A name is resolved here and only a public address it
//!   leads to is dialled (`gate::public_address`, the rule Skathi holds a plugin's `fetch` to); digits
//!   are held to the same rule. A web page cannot make the player send a request into the viewer's own
//!   network.
//! - **No cookies, no proxy, no credentials**: the request says nothing of the viewer.
//! - **At most [`MAX_PACKAGE`]**, the size the host reads a package to (`package.rs`), and within
//!   [`TIME`] in all.
//! - **The hash is the link's, or the signed index's, and it is checked before the viewer sees the
//!   sheet**: a file that is not the one promised is deleted and refused. Installing then goes by the hash
//!   the viewer was shown, as for a file (`Store::install_fetched`).
//!
//! One download at a time, and one waiting to be installed: a second link while one is on its way is
//! refused, and a new download drops the one before it.
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use rand::Rng as _;
use reqwest::Url;
use serde::Serialize;

use super::gate::public_address;
use super::package::{Package, MAX_ARCHIVE};
use super::state::Source;
use super::{index, Info, Store};

/// A package is read to this size and no further (`package.rs`).
pub const MAX_PACKAGE: u64 = MAX_ARCHIVE;
const MAX_HOPS: usize = 5;
/// All of a download, every hop included.
const TIME: Duration = Duration::from_secs(90);
const DIAL_TIME: Duration = Duration::from_secs(15);

/// How the link names the package's hash: the player's own hash of its files (`Package::hash`), with
/// the name of the function before it so that another can follow.
pub const HASH_PREFIX: &str = "sha256:";

/// The 64 hex digits of a `sha256:<hex>` hash, lowercase; None for anything else.
pub fn parse_hash(text: &str) -> Option<String> {
    let hex = text.trim().strip_prefix(HASH_PREFIX)?;
    (hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then(|| hex.to_ascii_lowercase())
}

/// What a download may be fetched from: `https:`, a host, no user name or password, and digits only
/// when they are a public address. Checked for the first address and for every redirect.
pub fn checked_address(url: &Url) -> Result<(), String> {
    if url.scheme() != "https" {
        return Err("a plugin is downloaded over HTTPS only".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("an address with a name or a password in it is not downloaded from".into());
    }
    let host = url.host_str().filter(|h| !h.is_empty()).ok_or("an address without a host")?;
    if let Ok(ip) = host.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>() {
        if !public_address(ip) {
            return Err(format!("{host} is an address of a private network, which a plugin is never downloaded from"));
        }
    }
    Ok(())
}

/// Resolves a name to its public addresses and nothing else: reqwest dials what this gives.
struct PublicNames;

impl reqwest::dns::Resolve for PublicNames {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async move {
            let host = name.as_str().to_string();
            let found = tokio::net::lookup_host((host.as_str(), 0)).await.map_err(|_| format!("{host} was not found"))?;
            let good: Vec<SocketAddr> = found.filter(|a| public_address(a.ip())).collect();
            if good.is_empty() {
                return Err(format!("{host} leads to a private network, which a plugin is never downloaded from").into());
            }
            Ok(Box::new(good.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent("FramePlayer")
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .dns_resolver(Arc::new(PublicNames))
                .https_only(true)
                .connect_timeout(DIAL_TIME)
                .timeout(TIME)
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// The bytes at `url`, at most `cap` of them, every hop held to [`checked_address`].
pub async fn get(url: &Url, cap: u64) -> Result<Vec<u8>, String> {
    tokio::time::timeout(TIME, follow(client()?, url.clone(), cap, checked_address))
        .await
        .map_err(|_| format!("{} took too long", url.host_str().unwrap_or_default()))?
}

async fn follow(client: &reqwest::Client, mut url: Url, cap: u64, check: fn(&Url) -> Result<(), String>) -> Result<Vec<u8>, String> {
    let host = |url: &Url| url.host_str().unwrap_or_default().to_string();
    for _ in 0..=MAX_HOPS {
        check(&url)?;
        let mut answer = client.get(url.clone()).send().await.map_err(|e| format!("{}: {}", host(&url), cause(&e)))?;
        if answer.status().is_redirection() {
            let next = answer.headers().get("location").and_then(|v| v.to_str().ok()).and_then(|v| url.join(v).ok());
            url = next.ok_or_else(|| format!("{} leads nowhere", host(&url)))?;
            continue;
        }
        if !answer.status().is_success() {
            return Err(format!("{} answered {}", host(&url), answer.status().as_u16()));
        }
        if answer.content_length().is_some_and(|n| n > cap) {
            return Err(format!("the file at {} is larger than {} MiB", host(&url), cap.div_ceil(1 << 20)));
        }
        let mut bytes = Vec::new();
        while let Some(part) = answer.chunk().await.map_err(|e| format!("{}: {}", host(&url), cause(&e)))? {
            if (bytes.len() + part.len()) as u64 > cap {
                return Err(format!("the file at {} is larger than {} MiB", host(&url), cap.div_ceil(1 << 20)));
            }
            bytes.extend_from_slice(&part);
        }
        return Ok(bytes);
    }
    Err(format!("{} leads on and on", host(&url)))
}

/// The innermost reason of a failed request, which names no address.
fn cause(e: &reqwest::Error) -> String {
    let mut at: &dyn std::error::Error = e;
    while let Some(next) = at.source() {
        at = next;
    }
    at.to_string()
}

// ---- A download waiting for the viewer's answer ----

/// What a link asked for, after the viewer's press.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ask {
    /// `?url=<https>&hash=sha256:<hex>`.
    Link { url: String, hash: String },
    /// `?catalog=<id>`: the address, the size and the hash are the signed index's.
    Catalog { id: String },
}

/// A downloaded package, looked at and not installed: the consent sheet's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fetched {
    /// What [`install`] and [`forget`] are called with.
    pub ticket: String,
    pub plugin: Info,
    pub installed: Option<Info>,
    /// Its files are the ones the signed catalog index names for its id. Never a link's word.
    pub catalog: bool,
    /// Where it was downloaded from, as the link or the index gave it.
    pub url: String,
}

struct Waiting {
    ticket: String,
    file: PathBuf,
    source: Source,
}

fn waiting() -> MutexGuard<'static, Option<Waiting>> {
    static WAITING: Mutex<Option<Waiting>> = Mutex::new(None);
    WAITING.lock().unwrap_or_else(|e| e.into_inner())
}

static BUSY: AtomicBool = AtomicBool::new(false);

/// Where downloads wait: emptied at each new one, so nothing outlives a crash for long.
fn folder() -> PathBuf {
    crate::commands::cache_dir().join("plugin-downloads")
}

/// Downloads what `ask` names, checks it is the file promised and reads it as a package, for the
/// consent sheet. Refused while another download is on its way.
pub fn fetch(store: &Store, ask: Ask) -> Result<Fetched, String> {
    if BUSY.swap(true, Ordering::AcqRel) {
        return Err("another plugin is being downloaded".into());
    }
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            BUSY.store(false, Ordering::Release);
        }
    }
    let _done = Done;
    forget_all();
    crate::net_runtime::block_on(fetch_now(store, ask))
}

async fn fetch_now(store: &Store, ask: Ask) -> Result<Fetched, String> {
    // One deadline for all of it, the viewer waiting on a sheet they cannot close: the index, the
    // download, and the index again for a link's attribution, which gets only what time is left.
    let deadline = tokio::time::Instant::now() + TIME;
    let late = || "the plugin took too long to download".to_string();
    let (url, hash, size, catalog_id, bytes) = tokio::time::timeout_at(deadline, download(&ask)).await.map_err(|_| late())??;
    if size.is_some_and(|size| size != bytes.len() as u64) {
        return Err("the file is not the one the catalog lists: its size is another".into());
    }
    let package = Package::read_zip(&bytes)?;
    if package.hash() != hash {
        return Err("the file is not the one the link promised: its hash is another".into());
    }
    if catalog_id.as_ref().is_some_and(|id| *id != package.manifest.id) {
        return Err("the file is not the one the catalog lists: it is another plugin".into());
    }
    // A link's package is the catalog's when the signed index names these very files for its id.
    // Not said where the index does not answer in the time left: the install itself does not need it.
    let catalog = catalog_id.is_some()
        || tokio::time::timeout_at(deadline, index::entry(&package.manifest.id))
            .await
            .ok()
            .and_then(Result::ok)
            .flatten()
            .and_then(|e| parse_hash(&e.hash))
            .is_some_and(|listed| listed == hash);
    let ticket = format!("{:032x}", rand::rng().random::<u128>());
    let dir = folder();
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let file = dir.join(format!("{ticket}.fpplugin"));
    std::fs::write(&file, &bytes).map_err(|e| format!("{}: {e}", file.display()))?;
    let looked = store.inspect(&file);
    let inspection = match looked {
        Ok(inspection) => inspection,
        Err(e) => {
            let _ = std::fs::remove_file(&file);
            return Err(e);
        }
    };
    if inspection.installed.as_ref().is_some_and(|i| matches!(i.source, Some(Source::Dev { .. }))) {
        let _ = std::fs::remove_file(&file);
        return Err(format!("the plugin {} runs from a developer's folder: a link does not replace it", package.manifest.id));
    }
    let source = if catalog { Source::Catalog { url: url.clone() } } else { Source::Link { url: url.clone() } };
    *waiting() = Some(Waiting { ticket: ticket.clone(), file, source });
    Ok(Fetched { ticket, plugin: inspection.plugin, installed: inspection.installed, catalog, url })
}

/// What `ask` names, and its bytes: the address, the hash and, from the catalog, the size and the id.
async fn download(ask: &Ask) -> Result<(String, String, Option<u64>, Option<String>, Vec<u8>), String> {
    let (url, hash, size, catalog_id) = match ask {
        Ask::Link { url, hash } => (url.clone(), parse_hash(hash).ok_or("the link carries no hash of the plugin, or not one this player reads")?, None, None),
        Ask::Catalog { id } => {
            let entry = index::entry(id).await?.ok_or_else(|| format!("the plugin catalog does not list {id}"))?;
            let hash = parse_hash(&entry.hash).ok_or("the catalog's entry has no hash this player reads")?;
            (entry.package.clone(), hash, Some(entry.size), Some(entry.id.clone()))
        }
    };
    let address = Url::parse(&url).map_err(|e| format!("not an address: {e}"))?;
    let bytes = get(&address, size.unwrap_or(MAX_PACKAGE).min(MAX_PACKAGE)).await?;
    Ok((url, hash, size, catalog_id, bytes))
}

/// Installs the download `ticket` names, if it is still the package of the sheet (`hash`).
pub fn install(store: &Store, ticket: &str, hash: &str) -> Result<Info, String> {
    let Some(found) = waiting().take_if(|w| w.ticket == ticket) else { return Err("the download is gone: open the link again".into()) };
    let done = store.install_fetched(&found.file, hash, found.source);
    let _ = std::fs::remove_file(&found.file);
    done
}

/// The viewer said no: the download goes.
pub fn forget(ticket: &str) {
    if let Some(found) = waiting().take_if(|w| w.ticket == ticket) {
        let _ = std::fs::remove_file(found.file);
    }
}

fn forget_all() {
    waiting().take();
    let dir = folder();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Tickets of the downloads that wait, for the tests.
#[cfg(test)]
fn tickets() -> Vec<String> {
    waiting().iter().map(|w| w.ticket.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hash_is_the_players_with_its_name() {
        let hex = "ab".repeat(32);
        assert_eq!(parse_hash(&format!("sha256:{hex}")), Some(hex.clone()));
        assert_eq!(parse_hash(&format!("sha256:{}", hex.to_uppercase())), Some(hex.clone()));
        assert_eq!(parse_hash(&hex), None, "without the name of the function");
        assert_eq!(parse_hash(&format!("sha512:{hex}")), None);
        assert_eq!(parse_hash(&format!("sha256:{}", &hex[2..])), None);
        assert_eq!(parse_hash(&format!("sha256:{}zz", &hex[2..])), None);
    }

    #[test]
    fn only_https_to_a_public_address_without_credentials() {
        let ok = |s: &str| checked_address(&Url::parse(s).unwrap()).is_ok();
        assert!(ok("https://plugins.example.com/a.fpplugin"));
        assert!(ok("https://203.0.113.9/a.fpplugin") == public_address("203.0.113.9".parse().unwrap()));
        assert!(!ok("http://plugins.example.com/a.fpplugin"));
        assert!(!ok("ftp://plugins.example.com/a.fpplugin"));
        assert!(!ok("file:///etc/passwd"));
        assert!(!ok("https://user:pass@plugins.example.com/a.fpplugin"));
        assert!(!ok("https://user@plugins.example.com/a.fpplugin"));
        for private in ["https://127.0.0.1/a", "https://192.168.1.2/a", "https://10.0.0.1/a", "https://169.254.1.1/a", "https://[::1]/a", "https://[fd00::1]/a", "https://[::ffff:192.168.0.1]/a"] {
            assert!(!ok(private), "{private}");
        }
    }

    /// A server on the loopback that answers each request with what `answer` makes of its path.
    async fn server(answer: impl Fn(&str) -> Vec<u8> + Send + Sync + 'static) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = format!("http://{}", listener.local_addr().unwrap());
        let answer = Arc::new(answer);
        tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else { return };
                let answer = answer.clone();
                tokio::spawn(async move {
                    let mut head = vec![0u8; 4096];
                    let n = stream.read(&mut head).await.unwrap_or(0);
                    let text = String::from_utf8_lossy(&head[..n]).to_string();
                    let path = text.split_whitespace().nth(1).unwrap_or("/").to_string();
                    let _ = stream.write_all(&answer(&path)).await;
                });
            }
        });
        at
    }

    fn reply(status: &str, more: &str, body: &[u8]) -> Vec<u8> {
        let mut out = format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n{more}\r\n", body.len()).into_bytes();
        out.extend_from_slice(body);
        out
    }

    fn plain() -> reqwest::Client {
        reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap()
    }

    /// The loopback server's rule for the tests: plain HTTP to 127.0.0.1, and the hop checks otherwise.
    fn local(url: &Url) -> Result<(), String> {
        if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
            Ok(())
        } else {
            checked_address(url)
        }
    }

    #[test]
    fn a_redirect_is_followed_only_where_a_download_may_go() {
        crate::net_runtime::block_on(async {
            let at = server(|path| match path {
                "/one" => reply("302 Found", "location: /two\r\n", b""),
                "/two" => reply("200 OK", "", b"package"),
                "/away" => reply("302 Found", "location: http://plugins.example.com/x\r\n", b""),
                "/home" => reply("302 Found", "location: https://192.168.0.10/x\r\n", b""),
                "/loop" => reply("302 Found", "location: /loop\r\n", b""),
                "/big" => reply("200 OK", "", &[0u8; 2048]),
                _ => reply("404 Not Found", "", b""),
            })
            .await;
            let get = |path: &str, cap: u64| {
                let url = Url::parse(&format!("{at}{path}")).unwrap();
                async move { follow(&plain(), url, cap, local).await }
            };
            assert_eq!(get("/one", 1024).await.unwrap(), b"package");
            assert!(get("/away", 1024).await.unwrap_err().contains("HTTPS"));
            assert!(get("/home", 1024).await.unwrap_err().contains("private network"));
            assert!(get("/loop", 1024).await.unwrap_err().contains("on and on"));
            assert!(get("/big", 1024).await.unwrap_err().contains("larger"));
            assert!(get("/none", 1024).await.unwrap_err().contains("404"));
        });
    }

    #[test]
    fn a_link_without_a_hash_is_refused_before_anything_is_fetched() {
        let (store, _dir) = super::super::tests::store("fetch-nohash");
        let error = fetch(&store, Ask::Link { url: "https://plugins.example.com/a.fpplugin".into(), hash: "".into() }).unwrap_err();
        assert!(error.contains("no hash"), "{error}");
        let error = fetch(&store, Ask::Link { url: "http://plugins.example.com/a.fpplugin".into(), hash: format!("sha256:{}", "0".repeat(64)) }).unwrap_err();
        assert!(error.contains("HTTPS"), "{error}");
        assert!(tickets().is_empty());
    }

    #[test]
    fn a_ticket_installs_once() {
        let (store, _dir) = super::super::tests::store("fetch-ticket");
        assert!(install(&store, "nothing", "0").unwrap_err().contains("gone"));
        forget("nothing");
    }
}
