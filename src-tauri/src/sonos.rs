//! Direct control of Sonos speakers on the home network.
//!
//! Spotify marks Sonos speakers as "restricted": its Web API shows what they play but refuses
//! play/pause/skip/volume. Sonos speakers take those commands themselves over the local network
//! (the same UPnP interface the Sonos app uses), so Sonquell sends them there instead.
//! Nothing leaves the home network and none of it goes through Spotify.

use std::net::UdpSocket;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Clone, Debug)]
struct Zone {
    name: String,        // room name, e.g. "Living Room"
    coordinator: String, // ip of the speaker that runs this group
    members: Vec<String>, // room names in the group
}

static CACHE: Mutex<Option<(Instant, Vec<Zone>)>> = Mutex::new(None);

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(4)).build()
}

/// Finds any one Sonos speaker with an SSDP search (returns its ip).
fn find_any_speaker() -> Option<String> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.set_read_timeout(Some(Duration::from_millis(700))).ok()?;
    let msg = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: urn:schemas-upnp-org:device:ZonePlayer:1\r\n\r\n";
    for _ in 0..3 {
        let _ = sock.send_to(msg.as_bytes(), "239.255.255.250:1900");
        let mut buf = [0u8; 2048];
        let end = Instant::now() + Duration::from_millis(1500);
        while Instant::now() < end {
            match sock.recv_from(&mut buf) {
                Ok((n, from)) => {
                    let text = String::from_utf8_lossy(&buf[..n]).to_lowercase();
                    if text.contains("sonos") || text.contains("zoneplayer") {
                        return Some(from.ip().to_string());
                    }
                }
                Err(_) => break,
            }
        }
    }
    None
}

fn unescape(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

fn attr(tag: &str, name: &str) -> Option<String> {
    let key = format!("{name}=\"");
    let start = tag.find(&key)? + key.len();
    let end = tag[start..].find('"')? + start;
    Some(unescape(&tag[start..end]))
}

fn ip_from_location(loc: &str) -> Option<String> {
    let rest = loc.strip_prefix("http://")?;
    Some(rest.split(':').next()?.to_string())
}

fn soap(ip: &str, path: &str, service: &str, action: &str, args: &str) -> Result<String, String> {
    let body = format!(
        "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:{action} xmlns:u=\"urn:schemas-upnp-org:service:{service}:1\">{args}</u:{action}></s:Body></s:Envelope>"
    );
    match agent()
        .post(&format!("http://{ip}:1400{path}"))
        .set("Content-Type", "text/xml; charset=\"utf-8\"")
        .set("SOAPACTION", &format!("\"urn:schemas-upnp-org:service:{service}:1#{action}\""))
        .send_string(&body)
    {
        Ok(r) => Ok(r.into_string().unwrap_or_default()),
        Err(ureq::Error::Status(code, r)) => {
            let text = r.into_string().unwrap_or_default();
            let upnp = text.split("<errorCode>").nth(1).and_then(|t| t.split('<').next()).unwrap_or("").to_string();
            Err(match upnp.as_str() {
                "701" | "711" | "714" => "The speaker says that isn't possible right now".into(),
                "" => format!("The speaker answered {code}"),
                c => format!("The speaker refused it (code {c})"),
            })
        }
        Err(e) => Err(format!("Couldn't reach the speaker: {e}")),
    }
}

/// Every room and which speaker runs its group, read from one speaker.
fn load_zones() -> Result<Vec<Zone>, String> {
    let ip = find_any_speaker().ok_or("No Sonos speaker found on this network. Is the PC on the same Wi-Fi?")?;
    let zones = parse_zones(&soap(&ip, "/ZoneGroupTopology/Control", "ZoneGroupTopology", "GetZoneGroupState", "")?);
    if zones.is_empty() {
        return Err("Found a Sonos but couldn't read its rooms".into());
    }
    Ok(zones)
}

fn parse_zones(raw: &str) -> Vec<Zone> {
    let xml = unescape(raw);
    let mut zones = Vec::new();
    for group in xml.split("<ZoneGroup ").skip(1) {
        let head = group.split('>').next().unwrap_or("");
        let Some(coord_id) = attr(head, "Coordinator") else { continue };
        let mut coord_ip = None;
        let mut coord_name = String::new();
        let mut members = Vec::new();
        for m in group.split("<ZoneGroupMember ").skip(1) {
            let tag = m.split('>').next().unwrap_or("");
            if attr(tag, "Invisible").as_deref() == Some("1") {
                continue; // bonded surrounds and subs
            }
            let name = attr(tag, "ZoneName").unwrap_or_default();
            if attr(tag, "UUID").as_deref() == Some(coord_id.as_str()) {
                coord_ip = attr(tag, "Location").and_then(|l| ip_from_location(&l));
                coord_name = name.clone();
            }
            if !name.is_empty() && !members.contains(&name) {
                members.push(name);
            }
        }
        if let Some(ip) = coord_ip {
            zones.push(Zone { name: coord_name, coordinator: ip, members });
        }
    }
    zones
}

fn zones(fresh: bool) -> Result<Vec<Zone>, String> {
    let mut c = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    if !fresh {
        if let Some((at, z)) = c.as_ref() {
            if at.elapsed() < Duration::from_secs(120) {
                return Ok(z.clone());
            }
        }
    }
    let z = load_zones()?;
    *c = Some((Instant::now(), z.clone()));
    Ok(z)
}

/// Spotify calls a group by one room's name (sometimes "Room + 1"); find the group that has it.
fn pick(zones: &[Zone], spotify_name: &str) -> Option<Zone> {
    let want = spotify_name.to_lowercase();
    let base = want.split(" + ").next().unwrap_or(&want).trim().to_string();
    zones
        .iter()
        .find(|z| z.name.to_lowercase() == base)
        .or_else(|| zones.iter().find(|z| z.members.iter().any(|m| m.to_lowercase() == base)))
        .or_else(|| zones.iter().find(|z| base.contains(&z.name.to_lowercase()) || z.name.to_lowercase().contains(&base)))
        .or_else(|| if zones.len() == 1 { zones.first() } else { None })
        .cloned()
}

fn run(z: &Zone, action: &str, value: Option<u32>) -> Result<(), String> {
    const AVT: &str = "/MediaRenderer/AVTransport/Control";
    let ip = z.coordinator.as_str();
    match action {
        "play" => soap(ip, AVT, "AVTransport", "Play", "<InstanceID>0</InstanceID><Speed>1</Speed>"),
        "pause" => soap(ip, AVT, "AVTransport", "Pause", "<InstanceID>0</InstanceID>"),
        "next" => soap(ip, AVT, "AVTransport", "Next", "<InstanceID>0</InstanceID>"),
        "previous" => soap(ip, AVT, "AVTransport", "Previous", "<InstanceID>0</InstanceID>"),
        "seek" => {
            let s = value.unwrap_or(0);
            let t = format!("{}:{:02}:{:02}", s / 3600, (s / 60) % 60, s % 60);
            soap(ip, AVT, "AVTransport", "Seek", &format!("<InstanceID>0</InstanceID><Unit>REL_TIME</Unit><Target>{t}</Target>"))
        }
        "volume" => soap(
            ip,
            "/MediaRenderer/GroupRenderingControl/Control",
            "GroupRenderingControl",
            "SetGroupVolume",
            &format!("<InstanceID>0</InstanceID><DesiredVolume>{}</DesiredVolume>", value.unwrap_or(0).min(100)),
        ),
        _ => return Err("Unknown speaker command".into()),
    }
    .map(|_| ())
}

/// Rooms (or groups) with the ip of the speaker that runs each, for the speaker scan.
pub fn rooms_detailed() -> Result<Vec<(String, String)>, String> {
    Ok(zones(true)?.into_iter().map(|z| (if z.members.len() > 1 { z.members.join(" + ") } else { z.name }, z.coordinator)).collect())
}

/// Lists the Sonos rooms on the network (for the "Find my Sonos" check in Settings).
#[tauri::command(async)]
pub fn sonos_rooms() -> Result<Vec<String>, String> {
    Ok(zones(true)?.into_iter().map(|z| if z.members.len() > 1 { z.members.join(" + ") } else { z.name }).collect())
}

/// Sends play / pause / next / previous / seek (seconds) / volume (0-100) to the Sonos room
/// Spotify reports as playing. Rooms are looked up again once if the first try fails
/// (speakers regrouped or changed address).
#[tauri::command(async)]
pub fn sonos_command(room: String, action: String, value: Option<u32>) -> Result<String, String> {
    let z = pick(&zones(false)?, &room).ok_or_else(|| format!("Couldn't find the Sonos room \"{room}\" on this network"))?;
    match run(&z, &action, value) {
        Ok(()) => Ok(z.name),
        Err(first) => {
            let z2 = pick(&zones(true)?, &room).ok_or(first.clone())?;
            if z2.coordinator == z.coordinator {
                return Err(first);
            }
            run(&z2, &action, value).map(|_| z2.name)
        }
    }
}

/// "0:03:25" -> 205 seconds (None for NOT_IMPLEMENTED and the like).
fn parse_time(t: &str) -> Option<u64> {
    let p: Option<Vec<u64>> = t.trim().split(':').map(|x| x.parse().ok()).collect();
    match p?.as_slice() {
        [h, m, s] => Some(h * 3600 + m * 60 + s),
        _ => None,
    }
}

/// How many seconds into the song the speaker is. Used when Spotify's own number is stuck.
#[tauri::command(async)]
pub fn sonos_position(room: String) -> Option<u64> {
    let z = pick(&zones(false).ok()?, &room)?;
    let xml = soap(&z.coordinator, "/MediaRenderer/AVTransport/Control", "AVTransport", "GetPositionInfo", "<InstanceID>0</InstanceID>").ok()?;
    parse_time(xml.split("<RelTime>").nth(1)?.split('<').next()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_position() {
        assert_eq!(parse_time("0:03:25"), Some(205));
        assert_eq!(parse_time("1:00:00"), Some(3600));
        assert_eq!(parse_time("NOT_IMPLEMENTED"), None);
        assert_eq!(parse_time(""), None);
    }
    #[test]
    fn reads_groups() {
        let raw = "<ZoneGroupState>&lt;ZoneGroups&gt;&lt;ZoneGroup Coordinator=&quot;RINCON_A&quot; ID=&quot;x&quot;&gt;&lt;ZoneGroupMember UUID=&quot;RINCON_A&quot; Location=&quot;http://192.168.1.20:1400/xml/device_description.xml&quot; ZoneName=&quot;Living Room&quot;/&gt;&lt;ZoneGroupMember UUID=&quot;RINCON_B&quot; Location=&quot;http://192.168.1.21:1400/x.xml&quot; ZoneName=&quot;Kitchen&quot;/&gt;&lt;ZoneGroupMember UUID=&quot;RINCON_S&quot; Location=&quot;http://192.168.1.22:1400/x.xml&quot; ZoneName=&quot;Living Room&quot; Invisible=&quot;1&quot;/&gt;&lt;/ZoneGroup&gt;&lt;ZoneGroup Coordinator=&quot;RINCON_C&quot;&gt;&lt;ZoneGroupMember UUID=&quot;RINCON_C&quot; Location=&quot;http://192.168.1.30:1400/x.xml&quot; ZoneName=&quot;Bedroom&quot;/&gt;&lt;/ZoneGroup&gt;&lt;/ZoneGroups&gt;</ZoneGroupState>";
        let z = parse_zones(raw);
        assert_eq!(z.len(), 2);
        assert_eq!(z[0].coordinator, "192.168.1.20");
        assert_eq!(z[0].members, vec!["Living Room", "Kitchen"]);
        assert_eq!(pick(&z, "Kitchen").unwrap().coordinator, "192.168.1.20");
        assert_eq!(pick(&z, "Living Room + 1").unwrap().coordinator, "192.168.1.20");
        assert_eq!(pick(&z, "bedroom").unwrap().coordinator, "192.168.1.30");
        assert!(pick(&z, "Garage").is_none());
    }
}
