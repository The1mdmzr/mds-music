//! Finds speakers on the home network, works out their brand, and controls the ones that allow it.
//!
//! Spotify marks some speakers "restricted" (Sonos especially): it shows what they play but
//! refuses play/pause/skip/volume from apps. Many speakers take those commands themselves over
//! the local network (UPnP), so a linked speaker gets them sent straight to it instead.
//! Nothing leaves the home network and none of it goes through Spotify.

use serde::Serialize;
use std::collections::HashSet;
use std::net::UdpSocket;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Debug)]
pub struct Speaker {
    /// "sonos" (full control), "upnp" (may work), or "none" (found, but can't be controlled from here)
    kind: String,
    name: String,
    brand: String,
    model: String,
    ip: String,
    /// full control URLs for generic UPnP speakers
    avt: String,
    rc: String,
}

const BRANDS: &[(&str, &str)] = &[
    ("sonos", "Sonos"), ("bose", "Bose"), ("heos", "Denon HEOS"), ("denon", "Denon"), ("marantz", "Marantz"),
    ("yamaha", "Yamaha"), ("musiccast", "Yamaha"), ("chromecast", "Google"), ("google", "Google"), ("nest", "Google"),
    ("amazon", "Amazon"), ("echo", "Amazon"), ("samsung", "Samsung"), ("lg electronics", "LG"), ("lge", "LG"),
    ("sony", "Sony"), ("harman", "JBL / Harman"), ("jbl", "JBL"), ("bang & olufsen", "Bang & Olufsen"), ("b&o", "Bang & Olufsen"),
    ("bluesound", "Bluesound"), ("linkplay", "LinkPlay"), ("wiim", "WiiM"), ("devialet", "Devialet"), ("philips", "Philips"),
    ("polk", "Polk"), ("klipsch", "Klipsch"), ("onkyo", "Onkyo"), ("pioneer", "Pioneer"), ("roku", "Roku"),
    ("naim", "Naim"), ("cambridge", "Cambridge Audio"), ("teufel", "Teufel"), ("libratone", "Libratone"),
];

fn brand_of(text: &str) -> Option<&'static str> {
    let t = text.to_lowercase();
    BRANDS.iter().find(|(k, _)| t.contains(k)).map(|(_, b)| *b)
}

fn tag(xml: &str, name: &str) -> String {
    let open = format!("<{name}>");
    xml.split(&open)
        .nth(1)
        .and_then(|r| r.split(&format!("</{name}>")).next())
        .map(|v| v.replace("&amp;", "&").trim().to_string())
        .unwrap_or_default()
}

fn origin(url: &str) -> Option<String> {
    let rest = url.strip_prefix("http://")?;
    Some(format!("http://{}", rest.split('/').next()?))
}

/// Only addresses inside a home network (192.168.x, 10.x, 172.16-31.x, 169.254.x). Speaker
/// answers and linked speakers are checked against this, so nothing can point Sonquell at the internet.
fn is_lan_url(url: &str) -> bool {
    let Some(host) = url.strip_prefix("http://").and_then(|r| r.split(['/', ':']).next()) else { return false };
    match host.parse::<std::net::Ipv4Addr>() {
        Ok(ip) => ip.is_private() || ip.is_link_local(),
        Err(_) => false,
    }
}

fn agent(secs: u64) -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(secs)).build()
}

/// Every UPnP device description URL that answers a network-wide search.
fn ssdp_locations() -> Vec<String> {
    let mut seen = HashSet::new();
    let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else { return vec![] };
    let _ = sock.set_read_timeout(Some(Duration::from_millis(300)));
    for st in ["ssdp:all", "urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:device:ZonePlayer:1"] {
        let msg = format!("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {st}\r\n\r\n");
        let _ = sock.send_to(msg.as_bytes(), "239.255.255.250:1900");
    }
    let end = Instant::now() + Duration::from_millis(2800);
    let mut buf = [0u8; 4096];
    while Instant::now() < end {
        if let Ok((n, _)) = sock.recv_from(&mut buf) {
            for line in String::from_utf8_lossy(&buf[..n]).lines() {
                if let Some(v) = line.split_once(':').filter(|(k, _)| k.trim().eq_ignore_ascii_case("location")).map(|(_, v)| v.trim().to_string()) {
                    if v.starts_with("http://") {
                        seen.insert(v);
                    }
                }
            }
        }
    }
    let mut v: Vec<String> = seen.into_iter().collect();
    v.sort();
    v.truncate(60);
    v
}

fn describe(location: &str) -> Option<Speaker> {
    if !is_lan_url(location) {
        return None;
    }
    let xml = agent(2).get(location).call().ok()?.into_string().ok()?;
    let dev_type = tag(&xml, "deviceType").to_lowercase();
    let name = tag(&xml, "friendlyName");
    let manufacturer = tag(&xml, "manufacturer");
    let model = tag(&xml, "modelName");
    let ip = origin(location)?.trim_start_matches("http://").split(':').next()?.to_string();
    let brand = brand_of(&format!("{manufacturer} {model} {name}"));
    let mut avt = String::new();
    let mut rc = String::new();
    let base = origin(location)?;
    for svc in xml.split("<service>").skip(1) {
        let t = tag(svc, "serviceType");
        let mut url = tag(svc, "controlURL");
        if url.is_empty() {
            continue;
        }
        if !url.starts_with("http") {
            url = format!("{base}{}{url}", if url.starts_with('/') { "" } else { "/" });
        }
        if !is_lan_url(&url) {
            continue;
        }
        if t.contains("AVTransport") && avt.is_empty() {
            avt = url;
        } else if t.contains(":RenderingControl") && rc.is_empty() {
            rc = url;
        }
    }
    let is_renderer = dev_type.contains("mediarenderer") || dev_type.contains("zoneplayer") || !avt.is_empty();
    // keep speakers and things that play audio; skip routers, printers, NAS boxes, etc.
    if !is_renderer && brand.is_none() {
        return None;
    }
    let brand = brand.unwrap_or(if manufacturer.is_empty() { "Unknown brand" } else { "" });
    let brand = if brand.is_empty() { manufacturer.clone() } else { brand.to_string() };
    let kind = if brand == "Sonos" { "sonos" } else if !avt.is_empty() { "upnp" } else { "none" };
    Some(Speaker { kind: kind.into(), name, brand, model, ip, avt, rc })
}

/// Scans the network and returns the speakers found. Sonos shows up as rooms (groups included).
#[tauri::command(async)]
pub fn speakers_scan() -> Result<Vec<Speaker>, String> {
    let locs = ssdp_locations();
    let handles: Vec<_> = locs.into_iter().map(|l| std::thread::spawn(move || describe(&l))).collect();
    let mut found: Vec<Speaker> = handles.into_iter().filter_map(|h| h.join().ok().flatten()).collect();

    // Sonos: one entry per room/group rather than one per box (and no hidden surrounds/subs)
    if found.iter().any(|s| s.kind == "sonos") {
        found.retain(|s| s.kind != "sonos");
        if let Ok(rooms) = crate::sonos::rooms_detailed() {
            for (name, ip) in rooms {
                found.push(Speaker { kind: "sonos".into(), name, brand: "Sonos".into(), model: String::new(), ip, avt: String::new(), rc: String::new() });
            }
        }
    }
    // one entry per device (some answer the search several times)
    let mut seen = HashSet::new();
    found.retain(|s| seen.insert(format!("{}|{}", s.ip, s.name)));
    found.sort_by(|a, b| (a.kind == "none").cmp(&(b.kind == "none")).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    if found.is_empty() {
        return Err("No speakers found. Is the PC on the same Wi-Fi as them? Windows may also need to allow Sonquell on the network".into());
    }
    Ok(found)
}

fn soap(url: &str, service: &str, action: &str, args: &str) -> Result<(), String> {
    let body = format!(
        "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:{action} xmlns:u=\"urn:schemas-upnp-org:service:{service}:1\">{args}</u:{action}></s:Body></s:Envelope>"
    );
    match agent(4)
        .post(url)
        .set("Content-Type", "text/xml; charset=\"utf-8\"")
        .set("SOAPACTION", &format!("\"urn:schemas-upnp-org:service:{service}:1#{action}\""))
        .send_string(&body)
    {
        Ok(_) => Ok(()),
        Err(ureq::Error::Status(_, _)) => Err("The speaker refused that. It may only take these buttons for music it started itself".into()),
        Err(e) => Err(format!("Couldn't reach the speaker: {e}")),
    }
}

/// Sends a button press to a linked speaker. Sonos goes through its own group handling;
/// other speakers get standard UPnP commands.
#[tauri::command(async)]
pub fn speaker_command(kind: String, room: String, avt: String, rc: String, action: String, value: Option<u32>) -> Result<String, String> {
    match kind.as_str() {
        "sonos" => crate::sonos::sonos_command(room, action, value),
        "upnp" => {
            if !is_lan_url(&avt) {
                return Err("This speaker can't be controlled from here".into());
            }
            let i = "<InstanceID>0</InstanceID>";
            match action.as_str() {
                "play" => soap(&avt, "AVTransport", "Play", &format!("{i}<Speed>1</Speed>")),
                "pause" => soap(&avt, "AVTransport", "Pause", i),
                "next" => soap(&avt, "AVTransport", "Next", i),
                "previous" => soap(&avt, "AVTransport", "Previous", i),
                "seek" => {
                    let s = value.unwrap_or(0);
                    soap(&avt, "AVTransport", "Seek", &format!("{i}<Unit>REL_TIME</Unit><Target>{}:{:02}:{:02}</Target>", s / 3600, (s / 60) % 60, s % 60))
                }
                "volume" if is_lan_url(&rc) => soap(&rc, "RenderingControl", "SetVolume", &format!("{i}<Channel>Master</Channel><DesiredVolume>{}</DesiredVolume>", value.unwrap_or(0).min(100))),
                "volume" => Err("This speaker doesn't take volume from here".into()),
                _ => Err("Unknown speaker command".into()),
            }
            .map(|_| room)
        }
        _ => Err("This brand can't be controlled from here. Use its own app or your phone".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brands() {
        assert_eq!(brand_of("Sonos, Inc. Sonos One"), Some("Sonos"));
        assert_eq!(brand_of("Google Inc. Chromecast Audio"), Some("Google"));
        assert_eq!(brand_of("Denon HEOS 1"), Some("Denon HEOS"));
        assert_eq!(brand_of("Netgear Router"), None);
        assert!(is_lan_url("http://192.168.1.20:1400/MediaRenderer/AVTransport/Control"));
        assert!(is_lan_url("http://10.0.0.5/x"));
        assert!(!is_lan_url("http://8.8.8.8/x"));
        assert!(!is_lan_url("http://evil.com/x"));
        assert!(!is_lan_url("https://192.168.1.2/x"));
        assert_eq!(tag("<root><friendlyName>Kitchen &amp; Bar</friendlyName></root>", "friendlyName"), "Kitchen & Bar");
    }
}
