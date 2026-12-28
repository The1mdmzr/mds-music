// Sonquell: a custom Spotify client using the official Spotify Web API and Web Playback SDK.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const appWindow = window.__TAURI__.window.getCurrentWindow();

const REDIRECT = "http://127.0.0.1:8888/callback";
const SCOPES = [
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-library-read",
  "user-library-modify",
  "playlist-modify-public",
  "playlist-modify-private",
  "user-read-private",
  "user-read-email",
  "user-read-recently-played",
  "streaming",
].join(" ");

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- storage ----------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
  del(key) { try { localStorage.removeItem(key); } catch {} },
};

// true when this PC already used the app before this launch (so a new version = an update)
const hadUsedBefore = localStorage.getItem("settings") !== null;

// Shown once after updating. Newest first; add an entry with every release.
const CHANGELOG = {
  "0.8.4": [
    "Fixed: the song timer jumping back to 0 every few seconds on devices where Spotify's position gets stuck",
    "Fixed: Add to queue opened Spotify after any error. Now it only does that in a friend's Jam, on Free, or on a speaker Spotify locks",
    "Party tab shows the Jam you're in: whose it is, for how long and what's playing, even after a restart. Invites copied from Sonquell carry your name",
    "Far fewer Spotify requests while music plays in the Spotify app on this PC",
    "Play, pause and skip keep working during a rate limit when music is on this PC",
    "New song names show up instantly when Spotify plays on this PC",
    "Fireplace: closing Sonquell puts your music volume back, and the fire holds still while you're in a full-screen game",
  ],
  "0.8.3": [
    "Christmas theme: pine green with red and gold, a string of twinkling lights under the title bar, and a festive visualizer",
    "New Snow background: falls faster with the music and sparkles on the hi-hats (any theme can use it)",
    "Fireplace (the flame button in the title bar, Christmas theme): a full-screen crackling fire, your music turned down underneath it, and three frames on the wall with the visualizer, the song and the lyrics",
  ],
  "0.8.2": [
    "Adding to the queue in a friend's Jam (or on Free): Spotify still has to do the adding, but Sonquell now tells you where to click, notices the moment the song is in the queue, hides Spotify again and brings you back",
    "Your Client ID is hidden except its last 5 characters until you press Show (Settings > Account), and in the connection check and More people too",
    "Jam invite links are hidden until you press Show, so nobody watching your stream can join your Jam. Copy still copies the whole link",
    "The connection check no longer shows your country or device names",
  ],
  "0.8.1": [
    "Stream tab rebuilt: live preview inside Settings, Mirror visualizer, card see-through, corners, scrolling long titles, and show / dim / hide when paused",
    "Stream performance settings of its own: overlay frame rate (30 or 60), visualizer detail and movement",
    "Stream overlay: the visualizer no longer freezes for seconds at a time while you're alt-tabbed or in a game (some streaming apps pause the page's animation when they're in the background)",
  ],
  "0.8.0": [
    "Stream overlay hardened: survives broken, huge and flooding requests (tested with hundreds of bad ones), and a viewer that stops reading can't tie it up",
    "Turning off Hide Spotify window can no longer accidentally show another app's window",
  ],
  "0.7.9": [
    "Security: the build that makes Sonquell's updates now uses locked, exact versions of its tools",
  ],
  "0.7.8": [
    "Update log in Settings > Updates: every version's changes, newest first",
    "Security: speaker controls only ever go to addresses inside your home network",
    "Security: settings codes from friends can only set sensible values",
    "The stream overlay limits how many viewers can connect at once",
  ],
  "0.7.7": [
    "Security: the stream overlay only answers your own PC by name, so a website can't peek at what you're playing",
    "Security: Sonquell only loads code and data from Spotify, the lyrics site and itself",
    "Updated libraries with known security fixes",
  ],
  "0.7.6": [
    "Song changes show up almost instantly when Spotify plays on this PC (Sonquell watches the Spotify app's window title, no extra requests until it changes)",
    "Checks every 3 seconds again while Sonquell is on screen and playing",
  ],
  "0.7.5": [
    "The next song shows up within about a second of the last one ending, even when Sonquell is in the background (it could take 3-9 seconds)",
  ],
  "0.7.4": [
    "Lyrics: found for many more songs (titles like \"- Remastered\", \"(feat. …)\" or \"Song / Part 2\" now match), picks the version with the right length",
    "Lyrics: no more endless \"Loading lyrics…\"; a failed load shows Try again instead of sticking as \"No lyrics found\" until restart",
    "Log in works again right away if you closed the browser mid-login (it used to say port 8888 was in use for 5 minutes)",
    "Device list explains Sonos and other restricted speakers instead of just greying them out",
    "Hide Spotify window recognises a freshly started Spotify within seconds",
    "Full-screen visualizer: the app behind it stops drawing, saving GPU",
    "Progress bar moves more cheaply",
  ],
  "0.7.3": [
    "Fixed the full-screen visualizer showing the app through it with some styles (Ribbon, Bars, Circle, Particles)",
  ],
  "0.7.2": [
    "Removed the \"Stop checking Spotify while minimized\" switch. It always stops, as before",
  ],
  "0.7.1": [
    "New Optimization tab in Settings: frame rates, background behavior and quality switches all in one place",
  ],
  "0.7.0": [
    "New Speakers section in Settings: scan your network, see each speaker's brand, and link one. When Spotify says \"restricted device\" (Sonos especially), skip, pause and volume go straight to the linked speaker over your Wi-Fi. Nothing is linked by default",
  ],
  "0.6.9": [
    "Separate frame rates for the visualizer and the moving background (Settings > Visualizer). The background now defaults to 30 fps",
    "High quality visuals is now four separate switches in Settings > Visualizer: full-resolution background, soft glow on Ribbon, soft-focus lyrics and smooth drift. All off by default",
  ],
  "0.6.8": [
    "New setting: High quality visuals (Settings > Visualizer). Full-resolution background, softer glow and lyrics, smoother drift. Off by default because it uses a lot more GPU",
  ],
  "0.6.7": [
    "If Md's shared app is full or out of requests, Sonquell now shows a \"You can still use Sonquell\" screen that walks you through making your own free Spotify app",
  ],
  "0.6.6": [
    "Rate limit fix: asks Spotify for its real wait on the exact request it refused, and the connection check now shows what Spotify said",
  ],
  "0.6.5": [
    "Sonquell uses a new Spotify app, so everyone needs to log in again once (Settings > Account)",
  ],
  "0.6.4": [
    "When Spotify's rate limit hits, Sonquell now shows Spotify's real wait time and stays quiet until it's over, even if you restart it, instead of retrying every 30 seconds",
  ],
  "0.6.3": [
    "No more tray icon: the close button quits Sonquell, minimize goes to the taskbar. \"Start with Windows\" is removed",
    "Stops asking Spotify anything while minimized with nothing playing, so it stops eating the shared request limit",
    "Fixed a loop that could ask Spotify every half second at the end of a song",
    "Lighter on the GPU: the background drift, visualizer glow, lyrics and stream overlay redraw much less",
    "Song popups no longer stack up when you skip fast",
  ],
  "0.6.2": [
    "Your Spotify login is now stored encrypted by Windows",
    "Added a user agreement and privacy policy (Settings > Backup > Terms and privacy). You'll be asked to agree once",
    "Recently played from search now clears after a day, and logging out removes your Spotify info from Sonquell",
  ],
  "0.6.1": [
    "Back to how 0.5.14 worked (the no-login mode from 0.6.0 is removed)",
  ],
  "0.5.14": [
    "Uses about half as many Spotify requests, so you and friends on the same Client ID hit \"rate limit\" errors much less. Song changes still show up right away",
  ],
  "0.5.13": [
    "Sonquell now notices on its own when you're in a friend's Jam (even if you joined from Spotify), and remembers it after a restart",
  ],
  "0.5.12": [
    "Fixed: adding songs while you're a guest in a friend's Jam silently did nothing. Sonquell now knows you're a guest and sends the song to Spotify so you can add it there",
    "Party tab shows when you're in a friend's Jam, with an \"I left the Jam\" button",
  ],
  "0.5.11": [
    "Biggest GPU fix yet: the blurred album-art background was being re-blurred on every screen refresh. It's now blurred once per song",
  ],
  "0.5.10": [
    "Big GPU fix: the progress bar was redrawing on every screen refresh (up to 169 times a second), which made the glass blur redraw too. Now 30 times a second, and 4 in the background",
  ],
  "0.5.9": [
    "More reliable switch to the lighter background mode when you click into another app",
  ],
  "0.5.8": [
    "Even less GPU while you're in another app: the frosted glass switches to solid panels until you come back",
  ],
  "0.5.7": [
    "Uses less GPU: the background is drawn at half size, Sonquell drops to 20 fps while you're in another app, and the visualizer pauses while a game is full screen",
    "New switches for this in Settings > Visualizer > More options",
  ],
  "0.5.6": [
    "5 moving backgrounds: Waves, Aurora, Stars, Bokeh and Grid (Settings > Appearance). They move with the music",
    "Fixed the Party tab spilling out of the tab bar when the window is narrow",
  ],
  "0.5.5": [
    "New startup animation with the Sonquell logo. Click to skip, or turn it off in Settings > Appearance",
  ],
  "0.5.4": [
    "Fixed the stream overlay visualizer being choppy, especially in TikTok LIVE Studio. It now updates about 30 times a second",
  ],
  "0.5.3": [
    "Separate overlay links for OBS and TikTok LIVE Studio in Settings > Stream",
    "Overlay now fills its source exactly, no more cropping, and stays sharp at any size",
    "Smoother, nicer overlay visualizer",
  ],
  "0.5.1": [
    "Customize the stream overlay in Settings > Stream: Card, Pill or Tall layout, bars or wave visualizer, colors, size, spinning record cover, and show or hide each part",
    "Overlay changes show up on stream right away",
  ],
  "0.5.0": [
    "Stream overlay for OBS and TikTok LIVE Studio: cover, song, length and visualizer (Settings > Stream)",
    "Song popup: a spinning record with the song name shows in the corner when the song changes",
    "Device switcher: click \"Playing on…\" under the player to move music to your phone, Xbox or speaker",
    "Synced lyrics over the full-screen visualizer",
    "Mini player styles: Full, Bar or Square (Settings > Appearance)",
  ],
  "0.4.3": [
    "Shows that music and info come from Spotify, with an Open in Spotify link",
    "Open in Spotify added to the right-click menu",
    "Settings > Account: button to fully remove Sonquell's access from your Spotify account",
  ],
  "0.4.2": [
    "Calmer visualizer: drums still lift it, but it no longer slams to the top",
    "Valley is now one rolling landscape with the bass in the middle, no more split or walls",
    "Album art glow stays on and swells with the melody instead of flashing on drums",
  ],
  "0.4.1": [
    "Visualizer now hits on the beat: kicks, snares and hi-hats each show up",
    "Each instrument's range moves on its own instead of everything blurring together",
    "Simpler settings: extra options are tucked under More options",
    "Fixed sliders in settings looking half filled",
  ],
  "0.4.0": [
    "New settings menu with sections, search, and reset buttons",
    "Visualizer can listen to Spotify only, so game and Discord sounds don't move it",
    "7 new visualizer styles: Bars, Mirror, Circle, Wave line, Particles, Terrain, Retro",
    "Visualizer color palettes, including Rainbow and your own custom color",
    "4 new themes: Synthwave, Forest, Blood moon, Album",
    "Album art glows with the beat",
    "Full screen button in the visualizer's bottom-right corner",
    "Custom accent color, glass blur, sensitivity, and pause-in-background options",
    "Export and import your setup to share with friends",
  ],
  "0.3.8": [
    "Fixed: adding to the queue in a friend's Jam now opens the song in Spotify so you can add it there",
    "Free accounts can add to the queue the same way",
  ],
  "0.3.7": [
    "New Sonquell logo",
    "If you still have the old \"Mds Music\" app, uninstall it in Settings > Apps",
  ],
  "0.3.6": [
    "Md's Music is now Sonquell",
    "After this update, uninstall the old \"Mds Music\" entry in Settings > Apps",
  ],
  "0.3.5": [
    "New: Start with Windows (opens quietly in the tray)",
    "Fixed: opening the app again no longer starts a second copy",
    "Fixed: automatic updates only install when the app starts, never mid-song",
  ],
  "0.3.4": [
    "Updates now open a normal installer window, so you can see each step",
    "If an update fails, a button takes you straight to the download",
  ],
  "0.3.3": [
    "Fixed: the mini player can be dragged again after the first move",
    "Fixed: Start a Jam now brings Spotify to the front instead of opening it minimized",
  ],
  "0.3.2": [
    "Mini player: drag it anywhere, it remembers where you left it",
    "Mini player: volume, mute and like buttons",
    "Mini player stays on top of other always-on-top windows",
    "New mute button next to the volume",
  ],
  "0.3.1": [
    "Add more people: a step-by-step guide in Settings to get 5 more spots with your own Spotify app",
    "One button copies the download link and your Client ID to send to friends",
  ],
  "0.3.0": [
    "Free mode: friends with normal Spotify (no Premium) can use Sonquell",
    "Play, pause, next and previous work on free accounts",
    "Clicking a song on a free account opens it in Spotify",
  ],
  "0.2.1": [
    "This What's new card, shown once after every update",
    "Updates now arrive automatically, no more reinstalling",
  ],
};

const SHARED_CLIENT_ID = "9ca2dfa6f8784173983429d356f88b5d"; // Md's own app (5 people)
// the old shared app, retired in 0.6.5 so copies that never updated stop using up the request limit
const OLD_SHARED_IDS = ["e00e1e4f136e47569601afd3c9d04cde"];
const DOWNLOAD_URL = "https://github.com/The1mdmzr/mds-music/releases/latest";
const settings = Object.assign(
  { clientId: SHARED_CLIENT_ID, openSpotify: true, visualizer: true, bgWave: true, glow: true, frosted: true, fpsViz: 60, fpsBg: 30, theme: "glass", vizStyle: "valley", builtIn: false, clipboard: true, hideSpotify: true, autoUpdate: true, freeMode: false, linkedSpeaker: null,
    beatGlow: true, blur: 18, accentMode: "album", accentColor: "#be78ff", audioSource: "spotify", vizColors: "album", vizCustom: "#be78ff", gain: 100, pauseBg: false, ecoBg: true, gamePause: true, hqBg: false, hqGlow: false, hqLyrics: false, hqDrift: false,
    overlay: false, ovLayout: "card", ovViz: "bars", ovArt: true, ovSpin: false, ovArtist: true, ovBar: true, ovBg: true, ovColorMode: "album", ovColor: "#be78ff", ovScale: 100,
    ovSee: 0, ovCorners: "normal", ovMarquee: true, ovPaused: "show", ovFps: 60, ovBars: 28, ovMotion: "normal", 
    songPopup: true, splash: true, bgStyle: "waves", fullLyrics: true, miniStyle: "full" },
  store.get("settings", {})
);
if ((settings.v || 0) < 2) { settings.builtIn = false; settings.v = 2; }
// one frame rate for everything became two (visualizer, background)
if ("fps60" in settings) { settings.fpsViz = settings.fps60 ? 60 : 30; delete settings.fps60; store.set("settings", settings); }
// 0.6.8 had one "High quality visuals" switch; it's four separate ones now
delete settings.idlePollStop;
if ("hqVisuals" in settings) { const on = !!settings.hqVisuals; delete settings.hqVisuals; settings.hqBg = settings.hqGlow = settings.hqLyrics = settings.hqDrift = on; store.set("settings", settings); }
let movedApp = false;
if (OLD_SHARED_IDS.includes(settings.clientId)) { settings.clientId = SHARED_CLIENT_ID; movedApp = true; store.set("settings", settings); }
if (["mirror", "line", "terrain", "retro"].includes(settings.vizStyle)) settings.vizStyle = "bars";
if (["toxic", "ember", "ocean", "mono"].includes(settings.vizColors)) settings.vizColors = "album";
const saveSettings = () => store.set("settings", settings);
// Which settings each section's "Reset to default" puts back.
const SECTION_DEFAULTS = {
  appearance: { theme: "glass", bgStyle: "waves", splash: true, songPopup: true, miniStyle: "full", beatGlow: true, blur: 18, accentMode: "album", accentColor: "#be78ff", bgWave: true, glow: true, frosted: true },
  visualizer: { visualizer: true, fullLyrics: true, audioSource: "spotify", vizStyle: "valley", vizColors: "album", vizCustom: "#be78ff", gain: 100 },
  optimization: { fpsViz: 60, fpsBg: 30, ecoBg: true, pauseBg: false, gamePause: true, hqBg: false, hqGlow: false, hqLyrics: false, hqDrift: false },
  stream: { ovLayout: "card", ovViz: "bars", ovArt: true, ovSpin: false, ovArtist: true, ovBar: true, ovBg: true, ovColorMode: "album", ovColor: "#be78ff", ovScale: 100, ovSee: 0, ovCorners: "normal", ovMarquee: true, ovPaused: "show", ovFps: 60, ovBars: 28, ovMotion: "normal" },
  playback: { freeMode: false, hideSpotify: true, openSpotify: true, clipboard: true, builtIn: false },
  speakers: { linkedSpeaker: null },
};
const hexToRgb = (h) => { const n = parseInt(String(h).replace("#", ""), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
saveSettings();
let auth = null; // { access, refresh, expires } — loaded encrypted from disk at startup (initAuth)
// The login is kept encrypted by Windows (Spotify's terms require tokens encrypted at rest).
async function saveAuth() {
  try { await invoke("secure_save", { name: "auth", value: JSON.stringify(auth) }); store.del("auth"); }
  catch { /* not on Windows / dev preview: fall back to normal storage */ store.set("auth", auth); }
}
async function initAuth() {
  try {
    const saved = await invoke("secure_load", { name: "auth" });
    if (saved) auth = JSON.parse(saved);
  } catch {}
  // move a login saved by an older version into the encrypted file
  const old = store.get("auth", null);
  if (!auth && old) { auth = old; await saveAuth(); }
  else if (old) store.del("auth");
  // switched to the new shared app: the old login (and old rate-limit wait) belong to the old one
  if (movedApp) {
    auth = null;
    store.del("auth");
    await invoke("secure_delete", { name: "auth" }).catch(() => {});
    rateLimitedUntil = 0; store.del("rateLimitedUntil");
    setTimeout(() => toast("Sonquell moved to a new Spotify app. Log in again from Settings > Account"), 1500);
  }
}

// ---------- toast ----------
let toastTimer;
function toast(msg, action) {
  const el = $("toast");
  el.replaceChildren(document.createTextNode(msg));
  if (action) {
    const b = document.createElement("button");
    b.className = "toast-btn";
    b.textContent = action.label;
    b.addEventListener("click", () => { el.classList.remove("show"); action.run(); });
    el.append(b);
  }
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), action ? 8000 : 3500);
}

// ---------- auth (PKCE) ----------
const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Clicking Log in again (say the browser tab was closed) starts over; the older wait is cancelled.
let loginTry = 0;
async function login() {
  if (!termsAccepted()) return showTerms();
  const mine = ++loginTry;
  if (!settings.clientId) { toast("Paste your Client ID first"); clientIdShown = true; renderClientId(); $("clientId").focus(); return; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const url = "https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: settings.clientId,
    response_type: "code",
    redirect_uri: REDIRECT,
    code_challenge_method: "S256",
    code_challenge: challenge,
    scope: SCOPES,
    state,
  });

  $("btnLogin").textContent = "Waiting…";
  try {
    const q = new URLSearchParams(await invoke("spotify_login", { authUrl: url }));
    if (q.get("error")) throw new Error("Spotify said: " + q.get("error"));
    if (q.get("state") !== state) throw new Error("Login check failed, try again");
    await tokenRequest({
      grant_type: "authorization_code",
      code: q.get("code"),
      redirect_uri: REDIRECT,
      client_id: settings.clientId,
      code_verifier: verifier,
    });
    toast("Logged in");
    await onLoggedIn();
  } catch (e) {
    if (mine === loginTry) toast(String(e.message || e)); // an older, replaced login says nothing
  } finally {
    if (mine === loginTry) renderAccount();
  }
}

async function tokenRequest(params) {
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(j.error_description || j.error || "Token request failed");
    err.code = j.error;
    throw err;
  }
  auth = {
    access: j.access_token,
    refresh: j.refresh_token || auth?.refresh,
    scope: j.scope || auth?.scope || "",
    expires: Date.now() + (j.expires_in - 60) * 1000,
  };
  await saveAuth();
}

let refreshing = null;
async function accessToken() {
  if (!auth) throw new Error("Not logged in");
  if (Date.now() > auth.expires) {
    refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: auth.refresh, client_id: settings.clientId })
      // only sign out when Spotify says the login is no longer valid, not on a network blip
      .catch((e) => { if (e.code === "invalid_grant" || e.code === "invalid_client") logout(); throw e; })
      .finally(() => (refreshing = null));
    await refreshing;
  }
  return auth.access;
}

function logout() {
  auth = null;
  me = null;
  store.del("auth");
  invoke("secure_delete", { name: "auth" }).catch(() => {});
  // remove Spotify info kept from this account (Spotify's terms: delete on disconnect)
  recents.tracks = []; store.set("recents", recents);
  likedCache.clear();
  renderAccount();
}

// ---------- user agreement + privacy policy (required by Spotify's Developer Terms) ----------
const TERMS_VERSION = 1;
const termsAccepted = () => store.get("termsAccepted", 0) >= TERMS_VERSION;
function showTerms(viewOnly = false) {
  const m = $("termsModal");
  m.classList.toggle("view-only", viewOnly || termsAccepted());
  m.classList.add("open");
}

// ---------- API ----------
// Spotify limits how many requests an app makes. On a 429 every call pauses for as long as Spotify asks.
// The wait is saved, so reopening Sonquell doesn't ask again (and extend the block) before it's over.
let rateLimitedUntil = store.get("rateLimitedUntil", 0), rateToastShown = 0, waitProbedAt = 0;
let lastLimitInfo = store.get("lastLimitInfo", null); // what Spotify said the last time it refused
function fmtWait(secs) {
  if (secs > 5400) { const h = Math.floor(secs / 3600), m = Math.ceil((secs % 3600) / 60); return m ? `${h} h ${m} min` : `${h} h`; }
  return secs > 90 ? Math.ceil(secs / 60) + " min" : secs + "s";
}
function rateLimitError() {
  const secs = Math.ceil((rateLimitedUntil - Date.now()) / 1000);
  const err = new Error(`Spotify rate limit hit, try again in ${fmtWait(secs)}`);
  err.status = 429;
  return err;
}
async function api(path, { method = "GET", query, body } = {}, retried = false) {
  if (Date.now() < rateLimitedUntil) throw rateLimitError();
  const url = new URL("https://api.spotify.com/v1" + path);
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  const headers = { Authorization: "Bearer " + (await accessToken()) };
  if (body) headers["Content-Type"] = "application/json";
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });

  if (r.status === 401 && !retried && auth) { auth.expires = 0; return api(path, { method, query, body }, true); }
  if (r.status === 429) {
    let wait = Number(r.headers.get("Retry-After")) || 0;
    // the page can't see Spotify's real wait, so ask the Rust side for it (at most once a minute)
    if (!wait && Date.now() - waitProbedAt > 60000) {
      waitProbedAt = Date.now();
      try {
        // same request again from the Rust side, which can read Spotify's wait time and reason
        const probe = JSON.parse(await invoke("spotify_wait", { token: headers.Authorization.slice(7), path: url.pathname.replace(/^\/v1/, "") + url.search }));
        wait = Number(probe.wait) || 0;
        lastLimitInfo = probe;
        store.set("lastLimitInfo", { ...probe, at: Date.now() });
      } catch {}
    }
    wait = Math.max(5, wait || 60);
    rateLimitedUntil = Date.now() + wait * 1000;
    store.set("rateLimitedUntil", rateLimitedUntil);
    if (wait >= 600) offerOwnApp(`Md's shared Spotify app has used up its requests for now (about ${fmtWait(wait)} left). That's a Spotify limit on his app, not a problem with your account.`);
    const err = rateLimitError();
    if (Date.now() - rateToastShown > 20000) { rateToastShown = Date.now(); toast(err.message); }
    throw err;
  }
  if (r.status === 204 || r.status === 202) return null;
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) {
    // Spotify sometimes answers 403 with plain text (e.g. "the user may not be registered"), so keep it
    const plain = !j && text && text.length < 300 ? text.trim() : "";
    const err = new Error(j?.error?.message || plain || `Spotify error ${r.status}`);
    err.path = path;
    err.status = r.status;
    err.reason = j?.error?.reason;
    if (r.status === 403 && /not be registered|not registered|user not approved/i.test(err.message))
      offerOwnApp("Md's shared Spotify app only allows 5 people and you aren't one of them, so Spotify won't let it play for you.");
    throw err;
  }
  return j;
}

// ---------- connection check (shows exactly what Spotify allows for this account) ----------
async function runDiagnostics() {
  const box = $("diagOut");
  box.hidden = false;
  box.replaceChildren();
  const lines = [];
  const add = (ok, label, detail) => {
    const row = document.createElement("div");
    row.className = "diag-row " + (ok === true ? "ok" : ok === false ? "bad" : "info");
    const mark = document.createElement("b"); mark.textContent = ok === true ? "\u2713" : ok === false ? "\u2717" : "\u2022";
    const t = document.createElement("span"); t.textContent = label + (detail ? `: ${detail}` : "");
    row.append(mark, t);
    box.append(row);
    lines.push(`${ok === true ? "OK " : ok === false ? "ERR" : "   "} ${label}${detail ? ": " + detail : ""}`);
  };
  if (!auth) { add(false, "Not logged in"); return; }
  add(null, "Client ID", maskId(settings.clientId));
  if (lastLimitInfo) {
    const mins = lastLimitInfo.at ? Math.round((Date.now() - lastLimitInfo.at) / 60000) : "?";
    add(null, "Last Spotify refusal", `${mins} min ago · status ${lastLimitInfo.status} · wait ${lastLimitInfo.wait ?? "not given"} · ${String(lastLimitInfo.body || "").replace(/\s+/g, " ").slice(0, 200) || "no message"}`);
  }
  if (Date.now() < rateLimitedUntil) add(false, "Paused for Spotify's limit", fmtWait(Math.ceil((rateLimitedUntil - Date.now()) / 1000)) + " left");
  add(null, "Permissions granted", auth.scope ? auth.scope.split(" ").length + " (" + (auth.scope.includes("streaming") ? "incl. streaming" : "no streaming") + ")" : "unknown, log in again");
  const tests = [
    // device types only, no names or country: this list may end up on someone's stream
    ["Account", "/me", (j) => `works · ${j.product === "premium" ? "Premium" : j.product ? "Free" : "plan hidden"}`],
    ["Devices", "/me/player/devices", (j) => (j.devices?.length ? `${j.devices.length} open: ` + j.devices.map((d) => d.type).join(", ") : "none open (open Spotify)")],
    ["Playback state", "/me/player", (j) => (j ? (j.item?.name || "nothing playing") + " on a " + (j.device?.type || "device").toLowerCase() : "nothing playing")],
    ["Search", "/search?q=drake&type=track&limit=1", (j) => (j.tracks?.items?.length ? "works" : "no results")],
    ["Playlists", "/me/playlists?limit=1", (j) => `${j.total ?? 0} playlists`],
    ["Liked songs", "/me/tracks?limit=1", (j) => `${j.total ?? 0} liked`],
    ["Recently played", "/me/player/recently-played?limit=1", () => "works"],
  ];
  for (const [label, path, describe] of tests) {
    const [p, qs] = path.split("?");
    const query = qs ? Object.fromEntries(new URLSearchParams(qs)) : undefined;
    try { add(true, label, describe(await api(p, { query }))); }
    catch (e) { add(false, label, `${e.status || ""} ${e.message}${e.reason ? " [" + e.reason + "]" : ""}`.trim()); }
  }
  const copy = document.createElement("button");
  copy.className = "pill";
  copy.textContent = "Copy report";
  copy.style.marginTop = "8px";
  copy.addEventListener("click", () => copyText(lines.join("\n"), "Report copied, paste it to Claude"));
  box.append(copy);
}

// ---------- updates ----------
let pendingUpdate = null, installing = false;

async function checkForUpdate({ manual = false, startup = false } = {}) {
  if (installing) return;
  if (manual) $("updateStatus").textContent = "checking…";
  try {
    pendingUpdate = await invoke("check_update");
  } catch (e) {
    if (manual) $("updateStatus").textContent = "couldn't check (" + String(e).slice(0, 60) + ")";
    return;
  }
  if (!pendingUpdate) {
    $("btnUpdate").hidden = true;
    if (manual) $("updateStatus").textContent = "up to date";
    return;
  }
  $("updateStatus").textContent = `v${pendingUpdate.version} available`;
  $("btnUpdate").textContent = `Update to v${pendingUpdate.version}`;
  $("btnUpdate").hidden = false;
  // only install by itself right after launch, never in the middle of listening
  if (settings.autoUpdate && startup) installUpdate();
}

async function installUpdate() {
  if (installing || !pendingUpdate) return;
  installing = true;
  const b = $("btnUpdate");
  b.hidden = false;
  b.disabled = true;
  b.textContent = "Downloading update…";
  toast(`Downloading v${pendingUpdate.version}. An installer window opens next: let it finish, then open Sonquell again.`);
  try {
    await invoke("install_update"); // the app closes and restarts from here
  } catch (e) {
    installing = false;
    b.disabled = false;
    b.textContent = "Retry update";
    toast("Update failed: " + String(e).slice(0, 120), { label: "Download it", run: () => invoke("open_spotify_link", { url: DOWNLOAD_URL }).catch(() => {}) });
  }
}

listen("update-progress", (e) => {
  const [got, total] = e.payload || [];
  if (total) $("btnUpdate").textContent = `Downloading ${Math.min(100, Math.round((got / total) * 100))}%`;
});

function showWhatsNew(version) {
  const items = CHANGELOG[version] || ["Bug fixes and improvements"];
  $("wnTitle").textContent = `Sonquell v${version}`;
  const list = $("wnList");
  list.replaceChildren();
  for (const t of items) { const li = document.createElement("li"); li.textContent = t; list.append(li); }
  $("whatsNew").classList.add("open");
}

// ---------- more people (each Premium owner can make their own Spotify app) ----------
function renderPeopleStatus() {
  const own = settings.clientId && settings.clientId !== SHARED_CLIENT_ID;
  $("peopleStatus").replaceChildren();
  const b = document.createElement("b");
  b.textContent = own ? "Your own Spotify app" : "Md's shared app";
  $("peopleStatus").append("Using: ", b, own ? ` (${maskId(settings.clientId)})` : " (5 people max)");
  $("ppReset").hidden = !own;
}

function openPeople(rescueWhy) {
  // opened because the shared app can't be used right now: lead with the way out
  const rescue = typeof rescueWhy === "string";
  $("ppRescue").hidden = !rescue;
  $("ppHint").hidden = rescue;
  $("ppTitle").textContent = rescue ? "Use your own Spotify app" : "More people";
  if (rescue) $("ppRescueWhy").textContent = rescueWhy;
  renderPeopleStatus();
  $("ppClientId").value = settings.clientId !== SHARED_CLIENT_ID ? settings.clientId : "";
  $("peopleModal").classList.add("open");
}

// When Md's shared app is full or out of requests, show how to keep going with your own app.
// Only for people on the shared app, and at most every few hours so it never nags.
function offerOwnApp(why) {
  if (settings.clientId !== SHARED_CLIENT_ID) return;
  if (Date.now() - store.get("ownAppOfferAt", 0) < 3 * 3600 * 1000) return;
  if (document.querySelector(".modal-backdrop.open")) return; // don't cover another screen
  store.set("ownAppOfferAt", Date.now());
  openPeople(why);
}

// The Client ID is kept hidden except its last 5 characters until you press Show.
let clientIdShown = false;
const maskId = (id) => (id ? "•".repeat(Math.max(0, id.length - 5)) + id.slice(-5) : "");
// links people could use (a Jam invite lets anyone join and add to your queue): short dots + the end
const maskLink = (link) => (link ? "••••••••••••" + link.slice(-5) : "");
// A value kept hidden on screen (in case you're streaming) with a Show / Hide button; Copy copies it all.
function secretRow(value, copyMsg, copyValue = value) {
  const row = el("div", "invite");
  const span = el("span", null, maskLink(value));
  const show = el("button", "pill", "Show");
  let open = false;
  show.addEventListener("click", () => { open = !open; span.textContent = open ? value : maskLink(value); show.textContent = open ? "Hide" : "Show"; });
  const copy = el("button", "pill", "Copy");
  copy.addEventListener("click", () => copyText(copyValue, copyMsg));
  row.append(span, show, copy);
  return row;
}
function renderClientId() {
  const inp = $("clientId");
  const show = clientIdShown || !settings.clientId;
  inp.value = show ? settings.clientId : maskId(settings.clientId);
  inp.readOnly = !show;
  inp.classList.toggle("masked", !show);
  $("btnShowClientId").textContent = clientIdShown ? "Hide" : "Show";
  $("btnShowClientId").hidden = !settings.clientId;
}

async function switchClientId(id) {
  settings.clientId = id;
  saveSettings();
  // a different app has its own limit, so the old wait doesn't apply
  rateLimitedUntil = 0; store.del("rateLimitedUntil");
  renderClientId();
  logout();
  renderPeopleStatus();
  toast("Switched app. Log in to finish");
  await login();
}

function bindPeople() {
  $("btnMorePeople").addEventListener("click", () => openPeople());
  $("btnOwnApp").addEventListener("click", () => openPeople("If Sonquell can't play because Md's shared Spotify app is full or out of requests, you can make your own app and keep going."));
  $("btnClosePeople").addEventListener("click", () => $("peopleModal").classList.remove("open"));
  $("peopleModal").addEventListener("click", (e) => { if (e.target.id === "peopleModal") $("peopleModal").classList.remove("open"); });
  $("ppOpenDash").addEventListener("click", () => invoke("open_spotify_link", { url: "https://developer.spotify.com/dashboard" }).catch((e) => toast(String(e))));
  $("ppCopyUri").addEventListener("click", () => copyText(REDIRECT, "Redirect URI copied"));
  $("ppUseId").addEventListener("click", () => {
    const id = $("ppClientId").value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) { toast("A Client ID is 32 letters and numbers. Copy it from the app's page"); return; }
    if (id === settings.clientId) { toast("Already using that Client ID"); return; }
    switchClientId(id);
  });
  $("ppCopyShare").addEventListener("click", () => copyText(
    `Sonquell: ${DOWNLOAD_URL}\nDownload the -setup.exe, install it, open Settings > Add more people…, paste this Client ID in step 3 and log in:\n${settings.clientId}`,
    "Copied, paste it to your friends"
  ));
  $("ppReset").addEventListener("click", () => switchClientId(SHARED_CLIENT_ID));
}

// ---------- devices ----------
async function pickDevice() {
  const j = await api("/me/player/devices");
  const list = (j?.devices || []).filter((d) => !d.is_restricted);
  const d = list.find((x) => x.is_active) || list.find((x) => x.type === "Computer") || list[0];
  return d?.id || null;
}

async function ensureDevice() {
  if (settings.builtIn && sdk.deviceId) return sdk.deviceId;
  if (player.deviceId) return player.deviceId;
  let id = await pickDevice();
  if (id) return id;
  if (settings.openSpotify) {
    toast("Opening Spotify…");
    await invoke("open_spotify").catch(() => {});
    for (let i = 0; i < 10 && !id; i++) { await sleep(2500); id = await pickDevice(); }
    if (id) return id;
  }
  throw new Error("No Spotify device found. Open Spotify on your PC or phone.");
}

async function play(body, fromUser = true) {
  if (fromUser) {
    lastUserAction = Date.now();
    sdk.autoSkips = [];
    sdk.wantedUri = body?.uris?.[0] || null;
  }
  if (settings.freeMode) return freePlay(body);
  try {
    const id = await ensureDevice();
    await api("/me/player/play", { method: "PUT", query: { device_id: id }, body });
    pollSoon(500);
  } catch (e) {
    if (isPremiumErr(e)) { enterFreeMode(); return freePlay(body); }
    toast(e.message);
  }
}

// ---------- built-in player (Spotify Web Playback SDK) ----------
// Makes this app its own Spotify Connect device, so the Spotify app doesn't need to run.
const sdk = { player: null, deviceId: null, loading: false, failed: false, lastUri: null, lastState: null, autoSkips: [] };
let lastUserAction = 0;

// Turn the built-in player off and continue the same song in the Spotify app.
async function failOver(why) {
  if (sdk.failed) return;
  sdk.failed = true;
  const st = sdk.lastState;
  const firstUri = sdk.autoSkips.length ? null : st?.track_window?.current_track?.uri;
  const wanted = sdk.wantedUri || firstUri;
  try { sdk.player?.disconnect(); } catch {}
  sdk.player = null;
  sdk.deviceId = null;
  sdk.loading = false;
  settings.builtIn = false;
  saveSettings();
  $("optBuiltIn").checked = false;
  toast(`In-app playback doesn't work on this PC (${why}). Switched to the Spotify app.`);
  if (wanted) await play({ uris: [wanted] }, false);
}

function startBuiltInPlayer() {
  if (!settings.builtIn || !auth || sdk.player || sdk.loading || sdk.failed) return;
  if (auth.scope && !auth.scope.includes("streaming")) {
    toast("Log in again to turn on the built-in player", { label: "Log in", run: () => { logout(); login(); } });
    return;
  }
  sdk.loading = true;
  window.onSpotifyWebPlaybackSDKReady = () => {
    const p = new Spotify.Player({
      name: "Sonquell",
      getOAuthToken: (cb) => accessToken().then(cb).catch(() => {}),
      volume: player.volume / 100,
    });
    const fail = (why) => failOver(why);
    p.addListener("ready", ({ device_id }) => { sdk.deviceId = device_id; sdk.loading = false; });
    p.addListener("not_ready", () => { sdk.deviceId = null; });
    p.addListener("initialization_error", ({ message }) => fail(message));
    p.addListener("authentication_error", () => {
      sdk.player = null; sdk.loading = false;
      toast("Log in again to turn on the built-in player", { label: "Log in", run: () => { logout(); login(); } });
    });
    p.addListener("account_error", () => fail("Premium required"));
    p.addListener("playback_error", ({ message }) => fail(message || "playback error"));
    // Songs skipping by themselves = the copy-protection licence failed on this PC.
    p.addListener("player_state_changed", (st) => {
      const uri = st?.track_window?.current_track?.uri;
      if (!uri) return;
      sdk.lastState = st;
      if (uri !== sdk.lastUri) {
        sdk.lastUri = uri;
        if (Date.now() - lastUserAction > 2500) sdk.autoSkips.push(Date.now());
        sdk.autoSkips = sdk.autoSkips.filter((t) => Date.now() - t < 10000);
        if (sdk.autoSkips.length >= 3) fail("songs kept skipping");
      }
    });
    p.connect();
    sdk.player = p;
  };
  const tag = document.createElement("script");
  tag.src = "https://sdk.scdn.co/spotify-player.js";
  tag.onerror = () => { sdk.loading = false; sdk.failed = true; };
  document.head.append(tag);
}

// The browser engine only allows audio after a click, so unlock it on the first one.
document.addEventListener("pointerdown", () => sdk.player?.activateElement?.(), { once: true, capture: true });

// ---------- Jams (joined through the Spotify app; Spotify has no API for Jams) ----------
const JAM_RE = /https:\/\/(?:open\.spotify\.com\/socialsession\/[A-Za-z0-9_-]+|spotify\.link\/[A-Za-z0-9_-]+)[^\s"]*/;
const parseJam = (text) => JAM_RE.exec(text || "")?.[0] || null;
// Invites copied from Sonquell read "MD's Jam on Spotify: https://…", so a friend's Sonquell knows whose it is
const inviteText = (link) => (me?.display_name ? `${me.display_name}'s Jam on Spotify: ${link}` : link);
const inviteName = (text) => /(?:^|\n)\s*([^\n]{1,40}?)['’]s Jam on Spotify:/.exec(text || "")?.[1].trim() || "";
let rehideTimer;

// a link filled in for you (from the clipboard) stays hidden until Show; one you type or paste is yours to see
let jamValue = "", jamShown = true;
function renderJamLink() {
  $("jamLink").value = jamShown ? jamValue : maskLink(jamValue);
  $("jamLink").readOnly = !jamShown;
  $("btnShowJam").hidden = !jamValue;
  $("btnShowJam").textContent = jamShown ? "Hide" : "Show";
}
function openJamModal(link = "") {
  jamValue = link; jamShown = !link;
  renderJamLink();
  $("jamSteps").hidden = true;
  $("btnJoinJam").textContent = "Join Jam";
  $("jamModal").classList.add("open");
  setTimeout(() => $("jamLink").focus(), 50);
}
function closeJamModal() { $("jamModal").classList.remove("open"); }

// Opens a Jam in the Spotify app (shown for a while so its Join button can be pressed). Returns true on success.
async function openJamInSpotify(link, name = "") {
  clearTimeout(rehideTimer);
  await invoke("set_hide_spotify", { on: false }).catch(() => {});
  try {
    const id = await invoke("resolve_jam", { url: link });
    await invoke("open_spotify_link", { url: `spotify:socialsession:${id}` });
    setTimeout(() => invoke("show_spotify").catch(() => {}), 1200);
  } catch (e) { toast(String(e)); finishJam(); return false; }
  name ||= party.history.find((h) => h.link === link)?.name || "";
  party.history = [{ link, name, at: Date.now() }, ...party.history.filter((h) => h.link !== link)].slice(0, 5);
  store.set("jamHistory", party.history);
  setJamGuest(true, link, name);
  rehideTimer = setTimeout(finishJam, 90000);
  return true;
}

async function joinJam() {
  const text = (jamShown ? $("jamLink").value : jamValue).trim(), link = parseJam(text);
  if (!link) { toast("Paste a Jam link (open.spotify.com/socialsession/… or spotify.link/…)"); return; }
  $("btnJoinJam").textContent = "Opening…";
  if (!(await openJamInSpotify(link, inviteName(text)))) { $("btnJoinJam").textContent = "Join Jam"; return; }
  $("jamSteps").hidden = false;
  $("btnJoinJam").textContent = "I'm in";
  $("btnJoinJam").onclick = () => { closeJamModal(); finishJam(); };
}

function finishJam() {
  clearTimeout(rehideTimer);
  party.hosting = false;
  $("btnJoinJam").onclick = null;
  if (settings.hideSpotify) invoke("set_hide_spotify", { on: true }).catch(() => {});
  pollSoon(800);
}

// ---------- Spotify links ----------
const LINK_RE = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(track|album|playlist|artist)[/:]([A-Za-z0-9]{22})/;
function parseLink(text) {
  const m = LINK_RE.exec(text || "");
  return m ? { type: m[1], id: m[2], uri: `spotify:${m[1]}:${m[2]}` } : null;
}

async function openLink(link) {
  if (!auth) { toast("Log in first"); return; }
  if (link.type === "track") await play({ uris: [link.uri] });
  else await play({ context_uri: link.uri });
  toast(`Playing the ${link.type} from your link`);
}

let lastClipboard = "";
async function checkClipboard() {
  if (!settings.clipboard || !auth) return;
  const text = await invoke("read_clipboard").catch(() => null);
  if (!text || text === lastClipboard) return;
  lastClipboard = text;
  const link0 = parseJam(text), cur = currentJam();
  if (link0 && link0 === cur?.link) return; // the Jam we're already in
  if (link0 && (party.hosting || (cur?.role === "host" && !cur.link))) {
    // this is the invite for the Jam we're hosting
    setJamHost(link0);
    toast("Jam invite ready", { label: "Copy", run: () => copyText(inviteText(link0), "Invite copied, paste it to your friends") });
    return;
  }
  if (link0) {
    const who = inviteName(text);
    toast(who ? `Invite to ${who}'s Jam copied` : "Jam link copied", { label: "Join", run: () => { switchTab("party"); joinFromParty(text); } });
    return;
  }
  const link = parseLink(text);
  if (!link || link.uri === player.item?.uri) return;
  toast(`Spotify ${link.type} link copied`, { label: "Play", run: () => openLink(link) });
}

async function shareCurrent() {
  if (!player.item) { toast("Nothing playing to share"); return; }
  const url = `https://open.spotify.com/track/${player.item.uri.split(":").pop()}`;
  try {
    await navigator.clipboard.writeText(url);
    lastClipboard = url; // don't offer our own link back
    toast("Song link copied, paste it to a friend");
  } catch { toast(url); }
}

// ---------- playback state ----------
const player = { item: null, playing: false, progress: 0, duration: 0, at: performance.now(), volume: 50, deviceId: null, deviceName: "", deviceType: "", restricted: false };
let pollTimer = null, pollBusy = false, pollAgain = false, pollIdle = false;
let endChecks = { uri: null, n: 0 }; // quick re-checks used up at the end of the current song
// ---------- the Spotify app on this PC ----------
// Its window title is "Artist - Song" while playing and "Spotify Premium" when paused, and changes the
// moment the music does. Spotify's web API lags a second or more behind, so the title comes first and
// the web fills in the art. It also means there's no need to keep asking while music plays here.
let localTitle = "", localSong = null; // localSong: { artist, name } while the app is playing
let titleWatch = { uri: null, n: 0 }; // quick checks left until the web API agrees with the title
let previewOn = false; // the shown song name came from the title, the web hasn't caught up yet
const plainText = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
function readTitle(raw) {
  localTitle = String(raw || "");
  const line = localTitle.split("\n").find((l) => l.includes(" - "));
  const i = line ? line.indexOf(" - ") : -1;
  localSong = i > 0 ? { artist: line.slice(0, i).trim(), name: line.slice(i + 3).trim() } : null;
}
const titleHas = (item) => !!localSong && !!item && plainText(localSong.artist + localSong.name).includes(plainText(item.name));
const limited = () => Date.now() < rateLimitedUntil;
// music is (or was last) playing in the Spotify app here, so its title and the media keys apply
const isLocal = () => !!localTitle && !player.restricted && (player.deviceType === "Computer" || (limited() && !player.deviceType));
// playing here and the title agrees: changes announce themselves
const localWatch = () => player.playing && isLocal() && titleHas(player.item);
// Does the web API's answer match what the Spotify app already shows? A late answer is ignored for a few seconds.
function titleSettled(p) {
  if (p && p.device?.type !== "Computer") return true;
  if (!localSong) return !p?.is_playing;
  if (!p?.is_playing) return false;
  return titleHas(p.item) || (titleWatch.n <= 5 && !!p.item && p.item.uri !== titleWatch.uri);
}
function onTitle(raw) {
  readTitle(raw);
  if (!auth) return;
  if (isLocal()) {
    if (player.playing !== !!localSong) { player.progress = currentProgress(); player.at = performance.now(); player.playing = !!localSong; }
    if (localSong && !titleHas(player.item)) {
      if (limited()) {
        // no art or length until Spotify answers again, so don't show the old song's
        player.item = null; player.progress = 0; player.duration = 0;
        for (const c of [$("coverA"), $("coverB")]) c.classList.remove("on");
        $("coverEmpty").hidden = false;
      }
      previewOn = true;
      swapText($("trackTitle"), localSong.name);
      swapText($("trackArtist"), localSong.artist);
    } else if (previewOn && player.item) endPreview();
    renderPlayer();
  }
  titleWatch = { uri: player.item?.uri || null, n: 8 };
  pollSoon(250);
}
function endPreview() {
  previewOn = false;
  if (player.item) { swapText($("trackTitle"), player.item.name); swapText($("trackArtist"), artistsOf(player.item)); }
}
listen("spotify-title", (e) => onTitle(e.payload));
invoke("spotify_titles").then(readTitle).catch(() => {});

// Some devices make Spotify report the same position over and over (often 0) while the song plays on.
// Then Sonquell keeps its own clock instead of jumping back at every check.
const clock = { uri: null, last: null, stuck: false, sonosAt: 0 };
function applyProgress(p) {
  const uri = p.item?.uri || null, rep = p.progress_ms;
  const same = uri === clock.uri;
  const now = currentProgress(); // before anything changes
  if (same && (rep == null || rep === clock.last) && player.playing) {
    clock.stuck = true;
    player.progress = now; player.at = performance.now();
    if (p.is_playing) sonosClock(uri);
  } else if (!(same && rep === clock.last && clock.stuck)) { // paused while stuck: stay where we are
    clock.stuck = false;
    player.progress = rep || 0; player.at = performance.now();
  }
  clock.uri = uri; clock.last = rep ?? null;
}
// a linked Sonos knows its real position
async function sonosClock(uri) {
  if (!player.restricted || linkedForNow()?.kind !== "sonos" || Date.now() - clock.sonosAt < 10000) return;
  clock.sonosAt = Date.now();
  const secs = await invoke("sonos_position", { room: player.deviceName }).catch(() => null);
  if (typeof secs !== "number" || player.item?.uri !== uri || !clock.stuck) return;
  if (Math.abs(secs * 1000 - currentProgress()) > 1500) { player.progress = secs * 1000; player.at = performance.now(); }
}

// minimized counts as hidden (WebView2 doesn't always tell the page it's minimized)
let minimized = false;
const isHidden = () => document.hidden || minimized;

// Every action that changes playback asks for one quick check; several clicks in a row still make one request.
function pollSoon(ms = 400) {
  if (!auth) return;
  pollIdle = false;
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, ms);
}
// Coming back to Sonquell after it sat idle: check right away.
function wakePoll() {
  if (pollIdle && auth && !isHidden()) pollSoon(0);
}

async function poll() {
  if (!auth) return;
  // one request at a time; a check asked for meanwhile runs right after this one
  if (pollBusy) { pollAgain = true; return; }
  pollBusy = true;
  try {
    const p = await api("/me/player");
    if (titleWatch.n > 0 && titleSettled(p)) titleWatch.n = 0;
    if (titleWatch.n > 0) {
      // the web is still behind the Spotify app: skip this answer
    } else if (!p) {
      player.playing = false;
      player.deviceId = null;
      player.deviceName = "";
    } else {
      applyProgress(p);
      player.playing = p.is_playing;
      player.deviceType = p.device?.type || "";
      player.deviceId = p.device?.id || null;
      player.deviceName = p.device?.name || "";
      player.restricted = !!p.device?.is_restricted;
      player.shuffle = !!p.shuffle_state;
      player.repeat = p.repeat_state || "off";
      if (p.device && typeof p.device.volume_percent === "number" && !volumeDragging) player.volume = p.device.volume_percent;
      if (p.item && p.item.uri !== player.item?.uri) setTrack(p.item);
      else if (!p.item && p.currently_playing_type !== "track") player.item = player.item; // ads/podcasts: keep last
      player.duration = p.item?.duration_ms || player.duration;
      if (typeof Fireplace !== "undefined") Fireplace.recover();
    }
    if (previewOn && !titleWatch.n) endPreview();
  } catch {}
  pollBusy = false;
  renderPlayer();
  pushOverlay();
  // Every Sonquell on the same Client ID shares one Spotify request limit, so ask as little as
  // possible: the progress bar fills the gaps itself, and a check is timed for the end of the song
  // so the next one still shows up right away.
  clearTimeout(pollTimer);
  // Minimized (or hidden) with nothing playing and no stream overlay: stop asking entirely.
  // Opening the window or pressing anything starts it again.
  if (isHidden() && !player.playing && !overlayLive) { pollIdle = true; return; }
  // playing in the Spotify app on this PC: song changes and pauses announce themselves, so every 15 s is
  // plenty. Anything else (phone, Sonos, Xbox) is checked every 3 s while on screen.
  let delay = isHidden() && !overlayLive ? 20000 : localWatch() ? 15000 : !player.playing ? (appFocused ? 10000 : 15000) : appFocused ? 3000 : overlayLive ? 5000 : 9000;
  let endCheck = false;
  // still waiting for the song (or play/pause) the Spotify app already switched to
  if (titleWatch.n > 0) {
    titleWatch.n--; delay = Math.min(delay, 500); endCheck = true;
  }
  if (player.playing && player.duration) {
    const left = player.duration - currentProgress();
    if (left > 5000) endChecks.n = 0; // a song on repeat gets its quick checks again next time round
    if (endCheck) { /* already checking quickly */ } else if (left > 0) {
      // land just after the song ends, so the next one shows up right away
      if (left + 350 < delay) { delay = Math.max(700, left + 350); endCheck = true; }
    } else if (endChecks.uri === player.item?.uri ? endChecks.n < 4 : true) {
      // the song should be over but Spotify still reports it (it often lags a second or two):
      // look again every second, a few times only, instead of waiting a full 5-9 s
      if (endChecks.uri !== player.item?.uri) endChecks = { uri: player.item?.uri, n: 0 };
      endChecks.n++;
      delay = 1000; endCheck = true;
    } else if (clock.stuck) { player.progress = 0; player.at = performance.now(); } // on repeat, with no position to go by
  }
  if (!endCheck) delay += Math.random() * 600; // spread friends' requests out a little
  if (pollAgain) { pollAgain = false; delay = 400; }
  if (Date.now() < rateLimitedUntil) delay = Math.max(delay, rateLimitedUntil - Date.now() + 500);
  pollTimer = setTimeout(poll, delay);
}

function artistsOf(track) { return (track.artists || []).map((a) => a.name).join(", "); }
function bestImage(images, min = 300) {
  if (!images?.length) return "";
  const sorted = [...images].sort((a, b) => (a.width || 0) - (b.width || 0));
  return (sorted.find((i) => (i.width || 0) >= min) || sorted[sorted.length - 1]).url;
}

let bgFront = 0, coverFront = 0;
function swapText(el, text) {
  if (el.textContent === text) return;
  el.textContent = text;
  el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
}
function setTrack(item) {
  player.item = item;
  previewOn = false;
  const art = bestImage(item.album?.images, 600);
  swapText($("trackTitle"), item.name);
  swapText($("trackArtist"), artistsOf(item));
  if (art) {
    const covers = [$("coverA"), $("coverB")];
    const nextCover = covers[1 - coverFront], oldCover = covers[coverFront];
    nextCover.onload = () => {
      nextCover.classList.add("on");
      oldCover.classList.remove("on");
      $("coverEmpty").hidden = true;
    };
    nextCover.src = art;
    coverFront = 1 - coverFront;
    $("vizInfoArt").src = bestImage(item.album?.images, 200) || art;
    const layers = [$("bgA"), $("bgB")];
    const next = 1 - bgFront;
    const small = bestImage(item.album?.images, 200) || art;
    blurredArt(small).then((url) => {
      layers[next].style.backgroundImage = `url("${url}")`;
      layers[next].classList.add("on");
      layers[bgFront].classList.remove("on");
      bgFront = next;
    });
    tintFrom(small);
  }
  $("vizInfoTitle").textContent = item.name;
  $("vizInfoSub").textContent = `${artistsOf(item)}${item.album?.name ? " / " + item.album.name : ""}`;
  if (lyricsOpen) showLyrics();
  if (vizFull && settings.fullLyrics) loadFullLyrics();
  songPopup(item);
  renderLike();
  refreshLike(item);
  markCurrent();
  if (view.tab === "queue" || view.tab === "party") refreshQueueSoon(900);
}

// ---------- device switcher ----------
const DEVICE_ICONS = {
  Computer: '<path d="M4 5h16v10H4zM9 19h6M12 15v4"/>',
  Smartphone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  Speaker: '<rect x="6" y="3" width="12" height="18" rx="2"/><circle cx="12" cy="14" r="3"/><circle cx="12" cy="7.5" r="1"/>',
  TV: '<rect x="3" y="5" width="18" height="12" rx="1"/><path d="M8 20h8"/>',
  GameConsole: '<path d="M7 9h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14 14h-4l-1.6 1.8A3 3 0 0 1 3 14v-1a4 4 0 0 1 4-4Z"/><path d="M8 11v3M6.5 12.5h3"/>',
};
async function openDevices(ev) {
  ev.stopPropagation();
  const menu = $("deviceMenu");
  if (menu.classList.contains("open")) return menu.classList.remove("open");
  if (settings.freeMode) return needsPremium("Switching devices");
  menu.replaceChildren(Object.assign(document.createElement("div"), { className: "pop-title", textContent: "Play on" }));
  menu.classList.add("open");
  let list = [];
  try { list = (await api("/me/player/devices"))?.devices || []; } catch (e) { toast(e.message); }
  if (!list.length) {
    menu.append(Object.assign(document.createElement("div"), { className: "dev-empty", textContent: "No devices found. Open Spotify on your phone, Xbox or speaker first" }));
    return;
  }
  for (const d of list) {
    const b = document.createElement("button");
    b.className = "dev-row" + (d.is_active ? " active" : "");
    b.innerHTML = `<svg viewBox="0 0 24 24">${DEVICE_ICONS[d.type] || DEVICE_ICONS.Speaker}</svg><span></span>`;
    b.querySelector("span").textContent = d.name;
    // Spotify won't move music to these from apps, but a linked speaker is still controlled from here
    const l = settings.linkedSpeaker;
    const linked = d.is_restricted && !!l && (l.kind === "sonos" || sameName(l.name, d.name));
    if (d.is_restricted) {
      b.classList.add("restricted");
      const note = document.createElement("small");
      note.textContent = linked ? (d.is_active ? "Controlled through Speakers" : "Start it from your phone, then control it here") : "Start it from its own app";
      b.querySelector("span").append(note);
    }
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      menu.classList.remove("open");
      if (d.is_restricted) {
        return toast(d.is_active ? (linked ? `Playing on ${d.name}. Skip, pause and volume go straight to it` : `Spotify won't let apps control ${d.name}. Link it in Settings > Speakers`)
          : `Spotify won't let apps move music to ${d.name}. Start it from your phone or its app${linked ? ", then control it here" : ""}`);
      }
      try {
        await api("/me/player", { method: "PUT", body: { device_ids: [d.id], play: player.playing } });
        player.deviceId = d.id; player.deviceName = d.name; renderPlayer();
        toast(`Playing on ${d.name}`);
        pollSoon(1200);
      } catch (err) { toast(err.message); }
    });
    menu.append(b);
  }
}
document.addEventListener("click", () => $("deviceMenu")?.classList.remove("open"));

// ---------- stream overlay + song popup ----------
let lastAccent = [190, 120, 255], overlayLive = false, popupReady = false;
function pushOverlay() {
  if (!settings.overlay) return;
  const it = player.item;
  const data = it ? {
    uri: it.uri, title: it.name, artist: artistsOf(it), art: bestImage(it.album?.images, 300),
    progress: Math.round(currentProgress()), duration: player.duration, playing: player.playing,
    accent: settings.accentMode === "custom" ? hexToRgb(settings.accentColor) : lastAccent.map(Math.round),
  } : null;
  invoke("overlay_track", { json: JSON.stringify(data) }).catch(() => {});
}
const OV_SIZES = { card: [560, 160], pill: [420, 84], tall: [320, 430] };
function ovPreview(on) {
  $("ovPreviewBox").hidden = !on;
  $("btnOvPreview").textContent = on ? "Hide" : "Show";
  $("ovPreview").src = on ? "http://127.0.0.1:8899/overlay" : "about:blank";
}
function pushOverlayStyle() {
  const style = {
    layout: settings.ovLayout, viz: settings.ovViz, art: settings.ovArt, spin: settings.ovSpin, artist: settings.ovArtist,
    bar: settings.ovBar, bg: settings.ovBg, scale: settings.ovScale,
    see: settings.ovSee, corners: settings.ovCorners, marquee: settings.ovMarquee, paused: settings.ovPaused,
    fps: settings.ovFps, bars: settings.ovBars, motion: settings.ovMotion,
    color: settings.ovColorMode === "custom" ? hexToRgb(settings.ovColor) : null,
  };
  invoke("overlay_style", { json: JSON.stringify(style) }).catch(() => {});
  const [w, h] = OV_SIZES[settings.ovLayout] || OV_SIZES.card;
  $("ovSizeHint").textContent = `${w * 2} x ${h * 2}`;
}
setInterval(async () => {
  if (!settings.overlay) { overlayLive = false; return; }
  const was = overlayLive;
  overlayLive = await invoke("overlay_active").catch(() => false);
  if (overlayLive && !was && pollIdle) pollSoon(0);
}, 4000);
function songPopup(item) {
  // skip the song that's already on when the app opens, and when you're looking at Sonquell
  if (!popupReady) { popupReady = true; return; }
  if (!settings.songPopup || (appFocused && !isHidden())) return;
  const data = { title: item.name, artist: artistsOf(item), art: bestImage(item.album?.images, 64) };
  invoke("show_popup", { json: JSON.stringify(data) }).catch(() => {});
}

// Blur the cover once into a tiny picture for the background. Blurring it live with CSS meant the
// GPU redid a huge blur on every screen refresh while the background drifted.
function blurredArt(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 96;
        const g = c.getContext("2d");
        g.filter = "blur(9px)";
        g.drawImage(img, -24, -24, 144, 144);
        resolve(c.toDataURL("image/jpeg", 0.85));
      } catch { resolve(url); }
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
}

// Average colour of the cover, used for the wave and accent colour.
function tintFrom(url) {
  if (settings.accentMode === "custom") return;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 16;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 16, 16);
      const d = ctx.getImageData(0, 0, 16, 16).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
        const w = 1 + (max - min) / 32; // favour colourful pixels
        r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w;
      }
      let col = [r / n, g / n, b / n];
      const peak = Math.max(...col, 1);
      col = col.map((v) => Math.round(Math.min(255, (v / peak) * 235))); // brighten
      Viz.setColor(col);
      lastAccent = col;
      document.documentElement.style.setProperty("--accent", `rgb(${col.join(",")})`);
      pushOverlay();
    } catch {}
  };
  img.src = url;
}

// ---------- player UI ----------
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
let seeking = false, volumeDragging = false;

function currentProgress() {
  return Math.min(player.duration, player.progress + (player.playing ? performance.now() - player.at : 0));
}

function renderModes() {
  $("btnShuffle").classList.toggle("on", !!player.shuffle);
  $("btnShuffle").title = player.shuffle ? "Shuffle: on" : "Shuffle: off";
  const r = player.repeat || "off";
  $("btnRepeat").classList.toggle("on", r !== "off");
  $("btnRepeat").classList.toggle("track", r === "track");
  $("btnRepeat").title = r === "track" ? "Repeat: this song" : r === "context" ? "Repeat: on" : "Repeat: off";
}

async function toggleShuffle() {
  if (settings.freeMode) return needsPremium("Shuffle from here");
  const next = !player.shuffle;
  player.shuffle = next; renderModes();
  try { await api("/me/player/shuffle", { method: "PUT", query: { state: next } }); }
  catch (e) { player.shuffle = !next; renderModes(); toast(e.message); }
  if (view.tab === "queue" || view.tab === "party") refreshQueueSoon(700);
}

async function cycleRepeat() {
  if (settings.freeMode) return needsPremium("Repeat from here");
  const order = ["off", "context", "track"];
  const prev = player.repeat || "off";
  const next = order[(order.indexOf(prev) + 1) % 3];
  player.repeat = next; renderModes();
  try { await api("/me/player/repeat", { method: "PUT", query: { state: next } }); }
  catch (e) { player.repeat = prev; renderModes(); toast(e.message); }
}

function renderPlayer() {
  renderModes();
  $("btnPlay").classList.toggle("playing", player.playing);
  if (!volumeDragging) setVolumeUI(player.volume);
  $("deviceLabel").textContent = player.deviceName ? `Playing on ${player.deviceName}` : "Choose a device";
  if (!player.item && !previewOn) {
    swapText($("trackTitle"), "Nothing playing");
    $("trackArtist").textContent = "\u00a0";
  }
}

function setVolumeUI(v) {
  $("btnMute").classList.toggle("muted", v === 0);
  $("btnMute").title = v === 0 ? "Unmute" : "Mute";
  $("volume").value = v;
  $("volume").style.setProperty("--val", v + "%");
  $("volPct").textContent = v + "%";
}

// Progress bar runs on the display's refresh rate so it glides instead of stepping.
let lastNow = "", lastTotal = "";
// Moves the progress bar between polls. It used to run on every screen refresh (169 times a second
// on a 169 Hz monitor), and each move made Windows redo the frosted blur. Now it's 30 times a
// second while you're looking, 4 times a second in the background.
let lastPct = -1;
function tickProgress() {
  if (!seeking && !isHidden()) {
    const pos = currentProgress();
    const pct = player.duration ? (pos / player.duration) * 100 : 0;
    if (Math.abs(pct - lastPct) > 0.02) {
      lastPct = pct;
      $("progressFill").style.transform = `scaleX(${pct / 100})`;
      $("progressKnob").style.transform = `translateX(${pct}%)`;
    }
    const now = fmt(pos), total = fmt(player.duration);
    if (now !== lastNow) $("timeNow").textContent = lastNow = now;
    if (total !== lastTotal) $("timeTotal").textContent = lastTotal = total;
    if (lyricsOpen) syncLyrics(pos);
    if (vizFull && settings.fullLyrics) syncFullLyrics(pos);
  }
  setTimeout(tickProgress, isHidden() ? 1000 : appFocused || vizFull || mini ? 33 : 250);
}

// ---------- Free mode (normal Spotify, no Premium) ----------
// Spotify's API only lets Premium accounts control playback. On free accounts the app
// presses media keys for the Spotify app instead, and opens songs in Spotify to play them.
const isPremiumErr = (e) => e?.reason === "PREMIUM_REQUIRED" || (e?.status === 403 && /premium/i.test(e?.message || ""));

function enterFreeMode() {
  if (settings.freeMode) return;
  settings.freeMode = true;
  saveSettings();
  $("optFree").checked = true;
  applyAppearance();
  toast("Free Spotify account: switched to Free mode (play, pause and skip still work)");
}

function needsPremium(what) {
  toast(`${what} needs Spotify Premium`);
}

async function mediaKey(key) {
  try { await invoke("media_key", { key }); } catch (e) { toast(String(e)); }
  pollSoon(700);
}

// Opens a song, album or playlist in the Spotify app, which can play it on any account.
let freeRehide;
async function freePlay(body) {
  const uri = body?.uris?.[0] || body?.offset?.uri || body?.context_uri;
  if (!uri) return;
  clearTimeout(freeRehide);
  await invoke("set_hide_spotify", { on: false }).catch(() => {});
  try {
    await invoke("open_spotify_link", { url: uri });
    setTimeout(() => invoke("show_spotify").catch(() => {}), 1200);
  } catch (e) { toast(String(e)); return; }
  toast("Opened in Spotify. Press play there if it doesn't start");
  freeRehide = setTimeout(() => { if (settings.hideSpotify) invoke("set_hide_spotify", { on: true }).catch(() => {}); }, 25000);
  pollSoon(1500);
}

// ---------- speakers Spotify won't let apps control (Sonos) ----------
// Returns true when the press was handled here (sent to the speaker, or explained), so Spotify isn't asked.
let restrictedHintAt = 0;
const sameName = (a, b) => { a = String(a || "").toLowerCase().split(" + ")[0].trim(); b = String(b || "").toLowerCase().split(" + ")[0].trim(); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
// the linked speaker, if it's the one Spotify says is playing (any Sonos room counts once a Sonos is linked)
function linkedForNow() {
  const l = settings.linkedSpeaker;
  if (!l) return null;
  return l.kind === "sonos" || sameName(l.name, player.deviceName) ? l : null;
}
async function viaSpeaker(action, value) {
  if (!player.restricted || settings.freeMode) return false;
  const l = linkedForNow();
  if (!l) {
    if (Date.now() - restrictedHintAt > 15000) {
      restrictedHintAt = Date.now();
      toast(`Spotify won't let apps control "${player.deviceName}". Link it in Settings > Speakers`, { label: "Open", run: () => openSettingsSection("speakers") });
    }
    return true;
  }
  const send = (room) => invoke("speaker_command", { kind: l.kind, room, avt: l.avt || "", rc: l.rc || "", action, value: value ?? null });
  try { await send(l.kind === "sonos" ? player.deviceName : l.name); }
  catch (e) {
    // Spotify's name for a Sonos group may not match a room; fall back to the room that was linked
    if (l.kind === "sonos" && !sameName(l.name, player.deviceName)) { try { await send(l.name); return true; } catch {} }
    toast(String(e));
  }
  return true;
}

let speakersFound = [];
const SPK_NOTE = { sonos: "Can be controlled", upnp: "Might work: some only take buttons for music they started", none: "Can't be controlled from here. Use its own app" };
function renderSpeakers() {
  const l = settings.linkedSpeaker;
  $("spkStatus").textContent = l ? `Linked: ${l.name} (${l.brand})` : "Nothing linked";
  const list = speakersFound.length ? speakersFound : l ? [l] : [];
  $("spkList").innerHTML = "";
  for (const s of list) {
    const linked = !!l && l.kind === s.kind && l.name === s.name && l.ip === s.ip;
    const row = document.createElement("div");
    row.className = "spk-row" + (linked ? " linked" : "");
    const now = player.deviceName && sameName(s.name, player.deviceName) ? ' · <span class="spk-now">Playing now</span>' : "";
    row.innerHTML = `<div class="spk-text"><b></b><span><i></i>${now}</span><span class="spk-note"></span></div>`;
    row.querySelector("b").textContent = s.name || "Unnamed speaker";
    row.querySelector("i").textContent = s.model && s.model.toLowerCase().startsWith(String(s.brand).toLowerCase().split(" ")[0]) ? s.model : [s.brand, s.model].filter(Boolean).join(" ");
    row.querySelector(".spk-note").textContent = SPK_NOTE[s.kind] || "";
    if (s.kind !== "none") {
      const b = document.createElement("button");
      b.className = "pill" + (linked ? "" : " go");
      b.textContent = linked ? "Unlink" : "Link";
      b.addEventListener("click", () => {
        updateSetting("linkedSpeaker", linked ? null : { kind: s.kind, name: s.name, brand: s.brand, model: s.model, ip: s.ip, avt: s.avt, rc: s.rc });
        toast(linked ? "Speaker unlinked" : `Linked ${s.name}. Skip, pause and volume go straight to it when Spotify won't`);
        renderSpeakers();
      });
      row.appendChild(b);
    }
    $("spkList").appendChild(row);
  }
}
async function scanSpeakers() {
  const btn = $("btnSpkScan");
  btn.disabled = true; btn.textContent = "Scanning…";
  $("spkStatus").textContent = "Looking on your network (a few seconds)…";
  try { speakersFound = await invoke("speakers_scan"); renderSpeakers(); }
  catch (e) { speakersFound = []; renderSpeakers(); $("spkStatus").textContent = String(e); }
  btn.disabled = false; btn.textContent = "Scan";
}
function openSettingsSection(sec) {
  $("settings").classList.add("open");
  document.querySelector(`#setNav button[data-sec="${sec}"]`)?.click();
}

// While Spotify's web API is refusing requests, the PC's media keys still work on the Spotify app here.
const useKeys = () => limited() && isLocal();
async function togglePlay() {
  lastUserAction = Date.now();
  if (useKeys()) return mediaKey("playpause"); // the window title reports back what happened
  if (settings.freeMode) { player.playing = !player.playing; renderPlayer(); return mediaKey("playpause"); }
  if (player.restricted) {
    const pausing = player.playing;
    if (linkedForNow()) { player.progress = currentProgress(); player.at = performance.now(); player.playing = !pausing; renderPlayer(); }
    await viaSpeaker(pausing ? "pause" : "play");
    return pollSoon(1500);
  }
  try {
    if (player.playing) {
      player.progress = currentProgress(); player.at = performance.now(); player.playing = false; renderPlayer();
      await api("/me/player/pause", { method: "PUT" });
    } else {
      const id = await ensureDevice();
      player.at = performance.now(); player.playing = true; renderPlayer();
      await api("/me/player/play", { method: "PUT", query: { device_id: id } });
    }
  } catch (e) {
    if (isPremiumErr(e)) { enterFreeMode(); return mediaKey("playpause"); }
    if (e.status === 429 && useKeys()) return mediaKey("playpause");
    toast(e.message);
  }
  pollSoon(400);
}

async function skip(dir) {
  lastUserAction = Date.now();
  if (settings.freeMode || useKeys()) return mediaKey(dir > 0 ? "next" : "prev");
  if (await viaSpeaker(dir > 0 ? "next" : "previous")) return pollSoon(1500);
  try { await api(dir > 0 ? "/me/player/next" : "/me/player/previous", { method: "POST" }); }
  catch (e) {
    if (isPremiumErr(e)) { enterFreeMode(); return mediaKey(dir > 0 ? "next" : "prev"); }
    if (e.status === 429 && useKeys()) return mediaKey(dir > 0 ? "next" : "prev");
    toast(e.message);
  }
  pollSoon(400);
}

function bindSeek() {
  const bar = $("progressBar");
  const pctAt = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  const show = (p) => {
    $("progressFill").style.transform = `scaleX(${p})`;
    $("progressKnob").style.transform = `translateX(${p * 100}%)`;
    $("timeNow").textContent = fmt(p * player.duration);
  };
  bar.addEventListener("pointerdown", (e) => {
    if (!player.duration) return;
    seeking = true; bar.classList.add("drag"); bar.setPointerCapture(e.pointerId); show(pctAt(e));
  });
  bar.addEventListener("pointermove", (e) => { if (seeking) show(pctAt(e)); });
  bar.addEventListener("pointerup", async (e) => {
    if (!seeking) return;
    const ms = Math.round(pctAt(e) * player.duration);
    player.progress = ms; player.at = performance.now();
    seeking = false; bar.classList.remove("drag");
    if (settings.freeMode) { needsPremium("Jumping to a spot in the song"); pollSoon(300); return; }
    if (await viaSpeaker("seek", Math.round(ms / 1000))) return pollSoon(1500);
    try { await api("/me/player/seek", { method: "PUT", query: { position_ms: ms } }); }
    catch (err) { if (isPremiumErr(err)) { enterFreeMode(); needsPremium("Jumping to a spot in the song"); } else toast(err.message); }
  });
}

let volTimer;
function bindVolume() {
  const v = $("volume");
  v.addEventListener("input", () => {
    volumeDragging = true;
    player.volume = +v.value;
    v.style.setProperty("--val", v.value + "%");
    $("volPct").textContent = v.value + "%";
    clearTimeout(volTimer);
    volTimer = setTimeout(async () => {
      if (settings.freeMode) { volumeDragging = false; needsPremium("Volume control from here"); return; }
      if (await viaSpeaker("volume", player.volume)) { volumeDragging = false; return; }
      try { await api("/me/player/volume", { method: "PUT", query: { volume_percent: player.volume } }); }
      catch (e) {
        if (isPremiumErr(e)) { enterFreeMode(); needsPremium("Volume control from here"); }
        else toast(e.reason === "VOLUME_CONTROL_DISALLOW" ? "This device doesn't allow volume control" : e.message);
      }
      volumeDragging = false;
    }, 250);
  });
}

// ---------- lyrics (from LRCLIB, a free open lyrics database) ----------
let lyricsOpen = false, lyricsLines = [], lyricsIndex = -1, lyricsFor = null, userScrollUntil = 0;
const lyricsCache = new Map();

function parseLrc(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const words = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) out.push({ t: (Number(m[1]) * 60 + Number(m[2])) * 1000, text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}

// Titles on Spotify often carry extras LRCLIB doesn't have: "- Remastered 2011", "(feat. X)", "[Live]", "- Radio Edit"
function cleanTitle(t) {
  return String(t || "")
    .replace(/\s+-\s+.*$/, "")                              // "Song - Remastered 2009", "Song - Live at ..."
    .replace(/\s*[([](feat|ft|with|prod)\.?\s[^)\]]*[)\]]/gi, "") // "(feat. X)", "[with Y]"
    .replace(/\s*[([][^)\]]*(remaster|version|edit|mix|live|mono|stereo|deluxe|bonus|explicit|clean)[^)\]]*[)\]]/gi, "")
    .replace(/\s*\/\s*/g, "/")                               // "Weird Fishes / Arpeggi" -> "Weird Fishes/Arpeggi"
    .trim();
}

// One lyrics site request with a time limit. Returns { ok, status, json } and never throws.
async function lrclib(path, params) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://lrclib.net/api/${path}?` + new URLSearchParams(params), { signal: ctl.signal });
    return { ok: r.ok, status: r.status, json: r.ok ? await r.json() : null };
  } catch { return { ok: false, status: 0, json: null }; }
  finally { clearTimeout(timer); }
}

const lyricsPending = new Map(); // the panel and full-screen lyrics share one request per song
function fetchLyrics(item) {
  if (lyricsCache.has(item.uri)) return Promise.resolve(lyricsCache.get(item.uri));
  if (lyricsPending.has(item.uri)) return lyricsPending.get(item.uri);
  const p = findLyrics(item).finally(() => lyricsPending.delete(item.uri));
  lyricsPending.set(item.uri, p);
  return p;
}

async function findLyrics(item) {
  if (item.type === "episode") return { none: "No lyrics for podcasts" };
  const artist = item.artists?.[0]?.name || "";
  const secs = Math.round((item.duration_ms || 0) / 1000);
  const title = item.name || "", clean = cleanTitle(title);
  const usable = (j) => j && (j.syncedLyrics || j.plainLyrics || j.instrumental);
  let failed = false; // a request that didn't get an answer (offline, slow, site down) – don't remember "no lyrics"
  const tryGet = async (name) => {
    const r = await lrclib("get", { track_name: name, artist_name: artist, album_name: item.album?.name || "", duration: secs });
    if (!r.ok && r.status !== 404) failed = true;
    return usable(r.json) ? r.json : null;
  };
  let j = await tryGet(title);
  if (!j && clean && clean !== title) j = await tryGet(clean);
  if (!j) {
    // search, then take the closest length (a different-length match is usually another version), synced first
    const r = await lrclib("search", { track_name: clean || title, artist_name: artist });
    if (!r.ok) failed = true;
    const list = (Array.isArray(r.json) ? r.json : []).filter((x) => usable(x) && (!secs || !x.duration || Math.abs(x.duration - secs) <= 8));
    list.sort((a, b) => (!!b.syncedLyrics - !!a.syncedLyrics) || Math.abs((a.duration || secs) - secs) - Math.abs((b.duration || secs) - secs));
    j = list[0] || null;
  }
  const res = j?.instrumental ? { instrumental: true }
    : j?.syncedLyrics ? { synced: parseLrc(j.syncedLyrics) }
    : j?.plainLyrics ? { plain: j.plainLyrics }
    : failed ? { error: true }
    : null;
  if (!res?.error) {
    lyricsCache.set(item.uri, res);
    if (lyricsCache.size > 60) lyricsCache.delete(lyricsCache.keys().next().value);
  }
  return res;
}

// Settings > Updates: every version's changes, newest first; the installed one is open and marked
async function renderUpdateLog() {
  const now = await invoke("app_version").catch(() => "");
  const num = (v) => v.split(".").map(Number);
  const versions = Object.keys(CHANGELOG).sort((a, b) => { const x = num(a), y = num(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
  const box = $("updateLog");
  box.innerHTML = "";
  versions.forEach((v, i) => {
    const d = document.createElement("details");
    if (v === now || (!versions.includes(now) && i === 0)) d.open = true;
    const sum = document.createElement("summary");
    sum.textContent = "Version " + v;
    if (v === now) sum.append(el("span", "ul-now", "Installed"));
    const ul = document.createElement("ul");
    for (const line of CHANGELOG[v]) ul.append(el("li", null, line));
    d.append(sum, ul);
    box.append(d);
  });
}

function lyricsMessage(text) {
  const box = $("lyricsLines");
  box.className = "lyrics-lines";
  box.replaceChildren();
  const m = document.createElement("div");
  m.className = "lyrics-msg";
  m.textContent = text;
  box.append(m);
}

async function showLyrics() {
  const item = player.item;
  lyricsLines = []; lyricsIndex = -1;
  if (!item) { lyricsMessage("Play something to see lyrics"); return; }
  lyricsFor = item.uri;
  lyricsMessage("Loading lyrics…");
  const res = await fetchLyrics(item);
  if (lyricsFor !== item.uri || !lyricsOpen) return;
  const box = $("lyricsLines");
  if (!res) return lyricsMessage("No lyrics found for this song");
  if (res.none) return lyricsMessage(res.none);
  if (res.error) {
    lyricsMessage("Couldn't load lyrics. Check your connection");
    const b = document.createElement("button");
    b.className = "pill"; b.textContent = "Try again";
    b.addEventListener("click", showLyrics);
    $("lyricsLines").firstChild.append(document.createElement("br"), b);
    return;
  }
  if (res.instrumental) return lyricsMessage("Instrumental");
  if (res.synced && !res.synced.length) return lyricsMessage("No lyrics found for this song");
  box.replaceChildren();
  if (res.synced) {
    box.className = "lyrics-lines";
    lyricsLines = res.synced;
    lyricsLines.forEach((l, i) => {
      const d = document.createElement("div");
      d.className = "ly";
      d.textContent = l.text || "\u266a";
      d.addEventListener("click", async () => {
        player.progress = l.t; player.at = performance.now();
        if (settings.freeMode) return needsPremium("Jumping to a lyric");
        if (await viaSpeaker("seek", Math.round(l.t / 1000))) return;
        try { await api("/me/player/seek", { method: "PUT", query: { position_ms: Math.round(l.t) } }); } catch (e) { toast(e.message); }
      });
      box.append(d);
    });
    $("lyricsScroll").scrollTop = 0;
  } else {
    box.className = "lyrics-lines plain";
    for (const line of res.plain.split(/\r?\n/)) {
      const d = document.createElement("div");
      d.className = "ly";
      d.textContent = line || "\u00a0";
      box.append(d);
    }
  }
}

function syncLyrics(pos) {
  if (!lyricsLines.length) return;
  let i = -1;
  for (let k = 0; k < lyricsLines.length && lyricsLines[k].t <= pos + 200; k++) i = k;
  if (i === lyricsIndex) return;
  lyricsIndex = i;
  const els = $("lyricsLines").children;
  for (let k = 0; k < els.length; k++) {
    els[k].classList.toggle("now", k === i);
    els[k].classList.toggle("past", k < i);
  }
  if (i >= 0 && Date.now() > userScrollUntil) {
    const el = els[i], sc = $("lyricsScroll");
    sc.scrollTo({ top: el.offsetTop - sc.clientHeight / 2 + el.offsetHeight / 2, behavior: "smooth" });
  }
}

function toggleLyrics() {
  lyricsOpen = !lyricsOpen;
  $("btnLyrics").classList.toggle("on", lyricsOpen);
  $("lyrics").hidden = !lyricsOpen;
  document.querySelector(".player").classList.toggle("show-lyrics", lyricsOpen);
  if (lyricsOpen) showLyrics();
}

// ---------- full-screen visualizer ----------
let vizFull = false;
async function setVizFull(on) {
  if (on === vizFull) return;
  vizFull = on;
  const card = $("vizCard");
  // frosted panels trap fixed elements, so the card moves to <body> while full screen
  if (on) document.body.append(card); else document.querySelector(".stage").append(card);
  card.classList.toggle("full", on);
  // nothing behind full screen gets drawn while it's covered
  document.body.classList.toggle("viz-full", on);
  applyAppearance();
  $("vizLyrics").hidden = !(on && settings.fullLyrics);
  if (on && settings.fullLyrics) loadFullLyrics();
  try { await appWindow.setFullscreen(on); } catch {}
}

// Big synced lyrics over the full-screen visualizer.
let fullLyr = { uri: null, lines: [], i: -2 };
async function loadFullLyrics() {
  const item = player.item;
  fullLyr = { uri: item?.uri || null, lines: [], i: -2 };
  $("vlCur").textContent = ""; $("vlNext").textContent = "";
  if (!item) return;
  const res = await fetchLyrics(item).catch(() => null);
  if (fullLyr.uri !== item.uri) return;
  fullLyr.lines = res?.synced || [];
  // the lyrics site didn't answer: try again in a bit while this song is still on full screen
  if (res?.error) setTimeout(() => { if (vizFull && settings.fullLyrics && player.item?.uri === item.uri) loadFullLyrics(); }, 15000);
}
function syncFullLyrics(pos) {
  const L = fullLyr.lines;
  if (!L.length) return;
  let i = -1;
  for (let k = 0; k < L.length && L[k].t <= pos + 250; k++) i = k;
  if (i === fullLyr.i) return;
  fullLyr.i = i;
  const cur = i >= 0 ? L[i].text : "", next = L[i + 1]?.text || "";
  $("vlCur").textContent = cur;
  $("vlNext").textContent = next;
  $("vlCur").animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 500, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
}

// ---------- recent searches ----------
const recents = Object.assign({ queries: [], tracks: [] }, store.get("recents", {}));
// Spotify's terms don't allow keeping song info for long, so recently played from search clears after a day
const RECENT_TTL = 24 * 3600 * 1000;
function pruneRecents() {
  const before = recents.tracks.length;
  recents.tracks = recents.tracks.filter((t) => t.at && Date.now() - t.at < RECENT_TTL);
  if (recents.tracks.length !== before) store.set("recents", recents);
}
pruneRecents();
function remember(query, track) {
  if (query) recents.queries = [query, ...recents.queries.filter((q) => q.toLowerCase() !== query.toLowerCase())].slice(0, 8);
  if (track) {
    const slim = {
      uri: track.uri, name: track.name, type: "track", duration_ms: track.duration_ms,
      artists: (track.artists || []).map((a) => ({ name: a.name })),
      album: { images: [{ url: bestImage(track.album?.images, 64), width: 64 }] },
      at: Date.now(),
    };
    recents.tracks = [slim, ...recents.tracks.filter((t) => t.uri !== track.uri)].slice(0, 20);
  }
  store.set("recents", recents);
}

function sectionTitle(text, actionText, action) {
  const d = document.createElement("div");
  d.className = "recent-title";
  const span = document.createElement("span");
  span.textContent = text;
  d.append(span);
  if (actionText) {
    const b = document.createElement("button");
    b.textContent = actionText;
    b.addEventListener("click", action);
    d.append(b);
  }
  return d;
}

function renderRecents() {
  pruneRecents();
  clearList();
  if (!recents.queries.length && !recents.tracks.length) { setFoot("Search for a song or artist"); return; }
  setFoot("");
  const list = $("list");
  if (recents.queries.length) {
    list.append(sectionTitle("Recent searches", "Clear", () => { recents.queries = []; recents.tracks = []; store.set("recents", recents); renderRecents(); }));
    const chips = document.createElement("div");
    chips.className = "chips";
    recents.queries.forEach((q, i) => {
      const c = document.createElement("button");
      c.className = "chip";
      c.style.animationDelay = i * 30 + "ms";
      c.textContent = q;
      c.addEventListener("click", () => { $("searchInput").value = q; view.query = q; runSearch(); });
      chips.append(c);
    });
    list.append(chips);
  }
  if (recents.tracks.length) {
    list.append(sectionTitle("Recently played from search"));
    appendTracks(recents.tracks, (_t, index) => play({ uris: view.tracks.slice(index, index + 50).map((x) => x.uri) }));
  }
}

// ---------- like + add to playlist ----------
const likedCache = new Map();
const hasScope = (sc) => !auth?.scope || auth.scope.split(" ").includes(sc);
function needsRelogin(what) {
  toast(`Log in again to ${what}`, { label: "Log in", run: () => { logout(); login(); } });
}

function renderLike() {
  const liked = player.item ? likedCache.get(player.item.uri) === true : false;
  $("btnLike").classList.toggle("liked", liked);
  $("btnLike").title = liked ? "Remove from Liked Songs" : "Like";
}

async function refreshLike(item) {
  if (!item || likedCache.has(item.uri)) { renderLike(); return; }
  try {
    const j = await api("/me/library/contains", { query: { uris: item.uri } });
    likedCache.set(item.uri, Array.isArray(j) && j[0] === true);
  } catch {}
  if (player.item?.uri === item.uri) renderLike();
}

async function toggleLike(track) {
  const item = track && track.uri ? track : player.item;
  if (!item) { toast("Nothing playing"); return; }
  if (!hasScope("user-library-modify")) return needsRelogin("like songs");
  const was = likedCache.get(item.uri) === true;
  likedCache.set(item.uri, !was);
  renderLike();
  if (!was) { $("btnLike").classList.remove("pop"); void $("btnLike").offsetWidth; $("btnLike").classList.add("pop"); }
  try {
    await api("/me/library", { method: was ? "DELETE" : "PUT", query: { uris: item.uri } });
    toast(was ? "Removed from Liked Songs" : "Added to Liked Songs");
    if (view.tab === "liked") loadLiked();
  } catch (e) {
    likedCache.set(item.uri, was);
    renderLike();
    e.status === 403 ? needsRelogin("like songs") : toast(e.message);
  }
}

let myPlaylists = null, myPlaylistsAt = 0;
async function loadMyPlaylists() {
  if (myPlaylists && Date.now() - myPlaylistsAt < 60000) return myPlaylists;
  const out = [];
  for (let offset = 0; offset < 200; offset += 50) {
    const j = await api("/me/playlists", { query: { limit: 50, offset } });
    out.push(...(j.items || []).filter((p) => p && (p.owner?.id === me?.id || p.collaborative)));
    if (!j.next) break;
  }
  myPlaylists = out; myPlaylistsAt = Date.now();
  return out;
}

function closeAddMenu() { $("addMenu").classList.remove("open"); $("btnAdd").classList.remove("open"); }

let addTarget = null; // the song the playlist menu adds
async function openAddMenu(track) {
  if ($("addMenu").classList.contains("open") && !track) { closeAddMenu(); return; }
  addTarget = track || player.item;
  if (!addTarget) { toast("Nothing playing"); return; }
  $("addTitle").textContent = track ? `Add "${track.name}" to playlist` : "Add to playlist";
  if (!hasScope("playlist-modify-private")) return needsRelogin("add songs to playlists");
  $("addMenu").classList.add("open");
  $("btnAdd").classList.add("open");
  const list = $("addList");
  list.replaceChildren(Object.assign(document.createElement("div"), { className: "pop-msg", textContent: "Loading…" }));
  try {
    const pls = await loadMyPlaylists();
    list.replaceChildren();
    if (!pls.length) list.append(Object.assign(document.createElement("div"), { className: "pop-msg", textContent: "No playlists of yours yet. Create one above." }));
    for (const pl of pls) {
      const b = document.createElement("button");
      b.className = "pop-item";
      const art = bestImage(pl.images, 64);
      const img = document.createElement(art ? "img" : "div");
      if (art) { img.src = art; img.alt = ""; } else img.className = "ph";
      const name = document.createElement("span");
      name.textContent = pl.name;
      b.append(img, name);
      b.addEventListener("click", () => addToPlaylist(pl));
      list.append(b);
    }
  } catch (e) { list.replaceChildren(Object.assign(document.createElement("div"), { className: "pop-msg", textContent: e.message })); }
}

async function addToPlaylist(pl) {
  const item = addTarget || player.item;
  if (!item) return;
  closeAddMenu();
  try {
    await api(`/playlists/${pl.id}/items`, { method: "POST", body: { uris: [item.uri] } });
    toast(`Added to ${pl.name}`);
  } catch (e) { e.status === 403 ? needsRelogin("add songs to playlists") : toast(e.message); }
}

async function createPlaylistAndAdd() {
  const name = $("newPlName").value.trim();
  if (!name) { $("newPlName").focus(); return; }
  try {
    const pl = await api("/me/playlists", { method: "POST", body: { name, public: false } });
    $("newPlName").value = "";
    myPlaylists = null;
    await addToPlaylist(pl);
  } catch (e) { e.status === 403 ? needsRelogin("create playlists") : toast(e.message); }
}

// ---------- right-click menu for songs ----------
function showMenu(ev, title, items) {
  ev.preventDefault();
  ev.stopPropagation();
  const m = $("ctxMenu");
  m.replaceChildren();
  if (title) { const h = document.createElement("div"); h.className = "ctx-head"; h.textContent = title; m.append(h); }
  for (const it of items) {
    const b = document.createElement("button");
    b.textContent = it.label;
    b.addEventListener("click", (e) => { e.stopPropagation(); m.classList.remove("open"); it.run(); });
    m.append(b);
  }
  m.classList.add("open");
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(ev.clientX, innerWidth - w - 8) + "px";
  m.style.top = Math.min(ev.clientY, innerHeight - h - 8) + "px";
}
document.addEventListener("click", () => $("ctxMenu").classList.remove("open"));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("ctxMenu").classList.remove("open"); });

async function trackMenu(ev, track) {
  const liked = likedCache.get(track.uri);
  showMenu(ev, `${track.name} · ${artistsOf(track)}`, [
    { label: "Play now", run: () => play({ uris: [track.uri] }) },
    { label: "Add to queue", run: () => addToQueue(track) },
    { label: liked ? "Remove from Liked Songs" : "Like", run: () => toggleLike(track) },
    { label: "Add to playlist…", run: () => openAddMenu(track) },
    { label: "Open in Spotify", run: () => invoke("open_spotify_link", { url: `https://open.spotify.com/track/${track.uri.split(":").pop()}` }).catch((e) => toast(String(e))) },
    { label: "Copy song link", run: () => copyText(`https://open.spotify.com/track/${track.uri.split(":").pop()}`, "Song link copied") },
  ]);
  if (liked === undefined) {
    // find out in the background so the label is right next time
    api("/me/library/contains", { query: { uris: track.uri } }).then((j) => likedCache.set(track.uri, Array.isArray(j) && j[0] === true)).catch(() => {});
  }
}

async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); lastClipboard = text; toast(msg); } catch { toast(text); }
}

// ---------- queue ----------
let queueData = null, queueTimer = null;
// In a friend's Jam, Spotify accepts "add to queue" from other apps but quietly ignores it,
// so songs go through the Spotify app instead. Joining from Sonquell marks you as a guest
// until you leave it, host your own, or 8 hours pass.
// Spotify tells apps nothing about Jams, so this is what Sonquell knows itself: { role, name, link, at }
let jam = store.get("jam", null);
const JAM_MAX = 8 * 3600 * 1000;
const currentJam = () => (jam && Date.now() - jam.at < JAM_MAX ? jam : null);
const inFriendsJam = () => currentJam()?.role === "guest";
function setJam(j) { jam = j; if (j) store.set("jam", j); else store.del("jam"); if (view.tab === "party") renderParty(); }
function setJamGuest(on, link = null, name = "") {
  if (!on) return setJam(null);
  const cur = currentJam(), same = cur?.role === "guest" && (!link || cur.link === link);
  setJam({ role: "guest", link: link || (same ? cur.link : null), name: name || (same ? cur.name : ""), at: same ? cur.at : Date.now() });
}
function setJamHost(link) {
  const cur = currentJam(), same = cur?.role === "host";
  setJam({ role: "host", name: "", link: link || (same ? cur.link : null), at: same ? cur.at : Date.now() });
}

async function addToQueue(track) {
  if (settings.freeMode || inFriendsJam()) return queueInSpotify(track);
  try {
    // No device_id first: lets Spotify put it in whatever session is playing (your own or a Jam you host)
    try { await api("/me/player/queue", { method: "POST", query: { uri: track.uri } }); }
    catch (e) {
      if (e.status !== 404) throw e; // 404: nothing is active yet, so name a device
      await api("/me/player/queue", { method: "POST", query: { uri: track.uri, device_id: await ensureDevice() } });
    }
  } catch (e) {
    if (isPremiumErr(e)) { enterFreeMode(); return queueInSpotify(track); }
    if (player.restricted && e.status === 403) return queueInSpotify(track); // Sonos and the like: only Spotify's app can
    return toast(`Couldn't add "${track.name}": ${e.message}`);
  }
  // Make sure it really landed, since Spotify can say OK and drop it. The queue it reports can lag, so look twice.
  for (const wait of [900, 1800]) {
    await sleep(wait);
    const q = await fetchQueue();
    const list = q?.queue || [];
    // can't read it, or it's too long to show everything: take Spotify's word for it
    if (!q || q.error || list.length >= 20 || [q.currently_playing, ...list].some((t) => t?.uri === track.uri)) {
      toast(`Added "${track.name}" to the queue`);
      if (view.tab === "queue" || view.tab === "party") refreshQueueSoon(600);
      return;
    }
  }
  // Dropped: that's what happens as a guest in a friend's Jam. Ask instead of assuming.
  toast(`Spotify didn't queue "${track.name}". In a friend's Jam?`, { label: "Yes, add it", run: () => { setJamGuest(true); queueInSpotify(track); } });
}

async function queueInSpotify(track) {
  // Spotify only lets its own app add songs to a Jam you joined (and needs Premium otherwise), so hand off
  // to Spotify for this one song, then come straight back the moment it's in the queue.
  clearTimeout(freeRehide);
  await invoke("set_hide_spotify", { on: false }).catch(() => {});
  try {
    await invoke("open_spotify_link", { url: track.uri });
    setTimeout(() => invoke("show_spotify").catch(() => {}), 1200);
  } catch (e) { return toast(String(e)); }
  toast(`In Spotify: click ⋯ next to "${track.name}", then Add to queue. Sonquell comes back once it's added`);
  watchHandoff(track);
}

// Checks the queue every 3 s. When the song shows up: hide Spotify, bring Sonquell back, say so.
// If it never shows (or the queue can't be read), Spotify is hidden again after 30 s.
let handoff = null;
function watchHandoff(track) {
  clearTimeout(handoff?.timer);
  const started = Date.now();
  // if it was already queued before, wait for one more copy of it
  const count = (q) => (q?.queue || []).filter((t) => t?.uri === track.uri).length;
  const before = queueData && !queueData.error ? count(queueData) : 0;
  const done = (added) => {
    clearTimeout(handoff?.timer); handoff = null;
    if (settings.hideSpotify) invoke("set_hide_spotify", { on: true }).catch(() => {});
    if (added) {
      invoke("focus_main").catch(() => {});
      toast(`Added "${track.name}" to the queue`);
      if (view.tab === "queue" || view.tab === "party") refreshQueueSoon(300);
    }
  };
  const check = async () => {
    const q = await fetchQueue();
    if (q && !q.error && count(q) > before) return done(true);
    if (q?.error || Date.now() - started > 27000) {
      // can't tell (or gave up watching): put Spotify away a bit later, like before
      handoff = { timer: setTimeout(() => done(false), Math.max(0, 30000 - (Date.now() - started))) };
      return;
    }
    handoff = { timer: setTimeout(check, 3000) };
  };
  handoff = { timer: setTimeout(check, 4000) };
}

async function fetchQueue() {
  try { queueData = await api("/me/player/queue"); } catch (e) { queueData = { error: e.message }; }
  return queueData;
}
function refreshQueueSoon(ms = 500) {
  clearTimeout(queueTimer);
  queueTimer = setTimeout(async () => {
    await fetchQueue();
    if (view.tab === "queue") renderQueue($("list"));
    if (view.tab === "party") renderParty(true);
  }, ms);
}

// Renders "Now playing" + "Next up" into a container. Returns rows appended.
function renderQueue(box, { limit = 30, clear = true } = {}) {
  if (clear) { box.replaceChildren(); view.tracks = []; }
  const q = queueData;
  if (!q) { setFoot("Loading…"); return; }
  if (q.error) { setFoot(q.error); return; }
  setFoot("");
  const section = (t) => { const d = document.createElement("div"); d.className = "q-section"; d.textContent = t; box.append(d); };
  if (q.currently_playing) {
    section("Now playing");
    const row = trackRow(q.currently_playing, () => {});
    row.classList.add("current");
    box.append(row);
  }
  const next = (q.queue || []).filter((t) => t && t.type === "track").slice(0, limit);
  section(next.length ? "Next up" : "Nothing queued. Right-click any song and choose Add to queue");
  next.forEach((t, i) => {
    const row = trackRow(t, () => play({ uris: [t.uri] }));
    const num = document.createElement("span");
    num.className = "q-num";
    num.textContent = i + 1;
    row.prepend(num);
    row.title = "Click to play now, right-click for more";
    row.style.setProperty("--i", Math.min(i, 18));
    box.append(row);
  });
}

async function loadQueue() {
  clearList();
  setFoot("Loading…");
  await fetchQueue();
  if (view.tab === "queue") renderQueue($("list"));
}

// ---------- recently played ----------
async function loadRecent() {
  clearList();
  setFoot("Loading…");
  try {
    const j = await api("/me/player/recently-played", { query: { limit: 50 } });
    if (view.tab !== "recent") return;
    // drop back-to-back repeats of the same song
    const tracks = [];
    for (const it of j.items || []) if (it?.track && tracks[tracks.length - 1]?.uri !== it.track.uri) tracks.push(it.track);
    appendTracks(tracks, (_t, index) => play({ uris: view.tracks.slice(index, index + 50).map((x) => x.uri) }));
    setFoot(view.tracks.length ? "" : "Nothing played recently");
  } catch (e) {
    if (e.status === 401 || e.status === 403) { setFoot("Log in again to see recently played"); needsRelogin("see recently played"); }
    else setFoot(e.message);
  }
}

// ---------- party (Jams) ----------
const party = { hosting: false, history: store.get("jamHistory", []), joining: false };

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

async function hostJam() {
  setJamGuest(false);
  party.hosting = true;
  clearTimeout(rehideTimer);
  await invoke("show_spotify").catch((e) => toast(String(e)));
  rehideTimer = setTimeout(finishJam, 180000);
  renderParty();
}

async function joinFromParty(link) {
  const l = parseJam(link || ""), name = inviteName(link);
  if (!l) { toast("Paste a Jam link (open.spotify.com/socialsession/… or spotify.link/…)"); return; }
  party.joining = true;
  renderParty();
  if (!(await openJamInSpotify(l, name))) party.joining = false;
  renderParty();
}

const ago = (at) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + " min" : ""}`.trim() : `${Math.round(m / 1440)} d`; };

// The Jam you're in right now: whose it is, for how long, what's playing.
function jamCard(j) {
  const c = el("div", "party-card jam-now");
  const h = el("h4"); h.append(el("span", "live-dot"), j.role === "host" ? "You're hosting a Jam" : j.name ? `In ${j.name}'s Jam` : "In a friend's Jam");
  c.append(h);
  const t = ago(j.at);
  c.append(el("p", null, (t === "just now" ? "Started just now" : `For ${t}`) + (player.item ? ` · ${player.item.name} by ${artistsOf(player.item)}` : "")));
  if (j.role === "guest" && !j.name) {
    const who = el("input", "jam-who"); who.placeholder = "Whose Jam is it?"; who.maxLength = 40; who.spellcheck = false;
    const save = () => {
      const name = who.value.trim();
      if (!name || currentJam() !== j) return;
      const past = party.history.find((x) => x.link === j.link);
      if (past) { past.name = name; store.set("jamHistory", party.history); }
      setJam({ ...j, name });
    };
    who.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
    who.addEventListener("change", save);
    c.append(who);
  }
  if (j.role === "host") {
    if (j.link) c.append(secretRow(j.link, "Invite copied, paste it to your friends", inviteText(j.link)));
    else c.append(el("p", null, "Copy the invite link in Spotify and it shows up here."));
  } else c.append(el("p", null, "Add to queue opens the song in Spotify, because Spotify only takes a guest's songs from its own app."));
  const row = el("div", "party-row jam-btns");
  if (j.role === "guest" && j.link) {
    const again = el("button", "pill", "Rejoin");
    again.addEventListener("click", () => joinFromParty(j.link));
    row.append(again);
  }
  const left = el("button", "pill", j.role === "host" ? "I ended it" : "I left");
  left.title = "Only clears it here. Leave the Jam itself in Spotify";
  left.addEventListener("click", () => setJam(null));
  row.append(left);
  c.append(row);
  return c;
}

function renderParty(auto = false) {
  if (view.tab !== "party") return;
  const box = $("list");
  // a background refresh mustn't wipe what you're typing
  if (auto && document.activeElement?.tagName === "INPUT" && box.contains(document.activeElement)) return;
  const keep = box.querySelector("#partyJoinInput")?.value || "";
  box.replaceChildren();
  setFoot("");

  const hero = el("div", "party-hero");
  const orbs = el("div", "orbs");
  for (const [l, t, s] of [[30, 20, 60], [60, 50, 44], [10, 60, 36]]) {
    const o = el("span"); o.style.left = l + "px"; o.style.top = t + "px"; o.style.width = o.style.height = s + "px"; o.style.animationDelay = -l / 10 + "s"; orbs.append(o);
  }
  hero.append(orbs, el("h3", null, "Party"), el("p", null, "Listen together with Spotify Jam. Everyone hears the same songs and can add to the queue."));
  box.append(hero);

  const j = currentJam();
  if (j) box.append(jamCard(j));

  // host
  const host = el("div", "party-card");
  const hh = el("h4"); if (party.hosting) hh.append(el("span", "live-dot")); hh.append(party.hosting ? "Hosting a Jam" : "Host a Jam");
  host.append(hh);
  if (!party.hosting) {
    host.append(el("p", null, "Spotify opens so you can start the Jam, then hides again."));
    const b = el("button", "pill go", "Start a Jam");
    b.addEventListener("click", hostJam);
    host.append(b);
  } else {
    const steps = el("div", "party-steps");
    for (const [n, t] of [["1", "In Spotify, click the Jam button (people icon) by the song"], ["2", "Choose Start a Jam, then copy the invite link"], ["3", "Come back here: the link is picked up automatically"]]) {
      const d = el("div"); d.append(el("b", null, n), el("span", null, t)); steps.append(d);
    }
    host.append(steps);
    const row = el("div", "party-row"); row.style.marginTop = "10px";
    const done = el("button", "pill", "Done, hide Spotify");
    done.addEventListener("click", () => { finishJam(); setJamHost(); });
    row.append(done);
    host.append(row);
  }
  box.append(host);

  // join
  const join = el("div", "party-card");
  join.style.animationDelay = "60ms";
  join.append(el("h4", null, "Join a friend's Jam"), el("p", null, party.joining ? "Spotify opened the Jam. Press Join there, then press I'm in." : "Paste the invite link they sent you."));
  const row = el("div", "party-row");
  const input = el("input"); input.id = "partyJoinInput"; input.placeholder = "https://spotify.link/…"; input.value = keep; input.spellcheck = false; input.autocomplete = "off";
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") joinFromParty(input.value); });
  const go = el("button", "pill go", party.joining ? "I'm in" : "Join");
  go.addEventListener("click", () => {
    if (party.joining) { party.joining = false; finishJam(); renderParty(); }
    else joinFromParty(input.value);
  });
  row.append(input, go);
  join.append(row);
  box.append(join);

  // queue
  const qc = el("div", "party-card");
  qc.style.animationDelay = "120ms";
  qc.append(el("h4", null, "Up next"));
  const qbox = el("div");
  qc.append(qbox);
  box.append(qc);
  if (queueData) renderQueue(qbox, { limit: 8 }); else { qbox.append(el("p", null, "Loading…")); refreshQueueSoon(50); }

  // recent jams
  if (party.history.length) {
    const hc = el("div", "party-card");
    hc.style.animationDelay = "180ms";
    hc.append(el("h4", null, "Recent Jams"));
    for (const h of party.history) {
      const r = el("div", "jam-hist");
      const when = ago(h.at);
      r.append(el("span", null, (h.name ? `${h.name}'s Jam · ` : "") + (when === "just now" ? when : when + " ago")));
      const again = el("button", "pill", "Rejoin");
      again.addEventListener("click", () => joinFromParty(h.link));
      r.append(again);
      hc.append(r);
    }
    box.append(hc);
  }
}

// ---------- mini player ----------
let mini = null; // saved window size/position while in mini mode
const MINI_SIZES = { full: { w: 460, h: 150, min: [360, 130] }, bar: { w: 400, h: 64, min: [300, 56] }, square: { w: 240, h: 240, min: [170, 170] } };
function applyMiniClass() {
  document.body.classList.toggle("mini-bar", settings.miniStyle === "bar");
  document.body.classList.toggle("mini-square", settings.miniStyle === "square");
}
async function resizeMini() {
  if (!mini) return;
  const { LogicalSize } = window.__TAURI__.dpi;
  applyMiniClass();
  const sz = MINI_SIZES[settings.miniStyle] || MINI_SIZES.full;
  try { await appWindow.setMinSize(new LogicalSize(sz.min[0], sz.min[1])); await appWindow.setSize(new LogicalSize(sz.w, sz.h)); } catch {}
}
async function toggleMini() {
  const { LogicalSize, PhysicalSize, PhysicalPosition } = window.__TAURI__.dpi;
  try {
    if (!mini) {
      if (await appWindow.isMaximized()) await appWindow.unmaximize();
      mini = { size: await appWindow.innerSize(), pos: await appWindow.outerPosition() };
      document.body.classList.add("mini");
      applyMiniClass();
      const sz = MINI_SIZES[settings.miniStyle] || MINI_SIZES.full;
      await appWindow.setMinSize(new LogicalSize(sz.min[0], sz.min[1]));
      await appWindow.setSize(new LogicalSize(sz.w, sz.h));
      await invoke("set_pinned", { on: true });
      const savedPos = store.get("miniPos", null);
      if (savedPos) {
        await appWindow.setPosition(new PhysicalPosition(savedPos.x, savedPos.y));
      } else {
        const mon = await window.__TAURI__.window.currentMonitor();
        if (mon) {
          const scale = mon.scaleFactor || 1;
          const sz2 = MINI_SIZES[settings.miniStyle] || MINI_SIZES.full;
          const w = sz2.w * scale, h = sz2.h * scale, margin = 24 * scale;
          const area = mon.workArea || { position: mon.position, size: mon.size };
          await appWindow.setPosition(new PhysicalPosition(
            Math.round(area.position.x + area.size.width - w - margin),
            Math.round(area.position.y + area.size.height - h - margin)
          ));
        }
      }
    } else {
      const saved = mini;
      mini = null;
      // remember where the mini player was dragged to
      try { const p = await appWindow.outerPosition(); store.set("miniPos", { x: p.x, y: p.y }); } catch {}
      await invoke("set_pinned", { on: false });
      await appWindow.setMinSize(new LogicalSize(780, 500));
      await appWindow.setSize(new PhysicalSize(saved.size.width, saved.size.height));
      await appWindow.setPosition(new PhysicalPosition(saved.pos.x, saved.pos.y));
      document.body.classList.remove("mini", "mini-bar", "mini-square");
    }
  } catch (e) {
    toast("Mini player: " + (e?.message || e));
  }
  requestAnimationFrame(moveTabIndicator);
}

// drag the mini player from anywhere that isn't a control
document.addEventListener("mousedown", (e) => {
  if (!mini || e.button !== 0 || e.detail > 1) return; // single left-click only (double-click would maximize)
  if (e.target.closest("button, input, .bar, a")) return;
  e.preventDefault();
  appWindow.startDragging().catch(() => {});
});
document.addEventListener("dblclick", (e) => { if (mini) e.preventDefault(); });

// mute toggles between 0 and the last volume
let volBeforeMute = 50;
async function toggleMute() {
  if (settings.freeMode) return needsPremium("Volume control from here");
  const target = player.volume > 0 ? 0 : volBeforeMute || 50;
  if (player.volume > 0) volBeforeMute = player.volume;
  player.volume = target;
  setVolumeUI(target);
  try { await api("/me/player/volume", { method: "PUT", query: { volume_percent: target } }); }
  catch (e) { if (isPremiumErr(e)) { enterFreeMode(); needsPremium("Volume control from here"); } else toast(e.message); }
}

// ---------- library list ----------
const view = { tab: "search", query: "", next: null, tracks: [], playlist: null };

function trackRow(track, onClick) {
  const row = document.createElement("div");
  row.className = "row";
  row.dataset.uri = track.uri;
  const art = bestImage(track.album?.images, 64);
  const img = document.createElement(art ? "img" : "div");
  if (art) { img.src = art; img.loading = "lazy"; img.alt = ""; } else img.className = "ph";
  const txt = document.createElement("div");
  txt.className = "txt";
  const name = document.createElement("div"); name.className = "name"; name.textContent = track.name;
  const by = document.createElement("div"); by.className = "by"; by.textContent = artistsOf(track);
  txt.append(name, by);
  const dur = document.createElement("div"); dur.className = "dur"; dur.textContent = fmt(track.duration_ms);
  row.append(img, txt, dur);
  row.addEventListener("click", onClick);
  row.addEventListener("contextmenu", (e) => trackMenu(e, track));
  return row;
}

function djRow() {
  const row = document.createElement("div");
  row.className = "row";
  const art = document.createElement("div");
  art.className = "dj-art";
  art.textContent = "DJ";
  const txt = document.createElement("div");
  txt.className = "txt";
  const name = document.createElement("div"); name.className = "name"; name.textContent = "DJ";
  const by = document.createElement("div"); by.className = "by"; by.textContent = "Spotify's AI DJ (beta: may not start from here)";
  txt.append(name, by);
  row.append(art, txt);
  row.addEventListener("click", () => play({ context_uri: "spotify:playlist:37i9dQZF1EYkqdzj48dyYq" }));
  return row;
}

function playlistRow(pl) {
  const row = document.createElement("div");
  row.className = "row";
  const art = bestImage(pl.images, 64);
  const img = document.createElement(art ? "img" : "div");
  if (art) { img.src = art; img.loading = "lazy"; img.alt = ""; } else img.className = "ph";
  const txt = document.createElement("div");
  txt.className = "txt";
  const name = document.createElement("div"); name.className = "name"; name.textContent = pl.name;
  const by = document.createElement("div"); by.className = "by"; by.textContent = pl.owner?.display_name || "";
  txt.append(name, by);
  row.append(img, txt);
  row.addEventListener("click", () => openPlaylist(pl));
  return row;
}

function markCurrent() {
  const uri = player.item?.uri;
  for (const r of document.querySelectorAll(".row[data-uri]")) r.classList.toggle("current", r.dataset.uri === uri);
}

function setFoot(text) { $("listFoot").textContent = text; }
function clearList() { $("list").replaceChildren(); view.tracks = []; view.next = null; }

function addMoreButton(loader) {
  const b = document.createElement("button");
  b.className = "pill more";
  b.textContent = "Load more";
  b.addEventListener("click", () => { b.remove(); loader(); });
  $("list").append(b);
}

function appendTracks(tracks, playFn) {
  let shown = 0;
  tracks.forEach((t) => {
    if (!t || t.is_local || t.type !== "track") return;
    const index = view.tracks.length;
    view.tracks.push(t);
    const row = trackRow(t, () => playFn(t, index));
    row.style.setProperty("--i", Math.min(shown++, 18));
    $("list").append(row);
  });
  markCurrent();
}

// Search
let searchTimer;
async function runSearch(more = false) {
  if (!auth) return;
  const q = view.query.trim();
  if (parseJam(q) && !more) { $("searchInput").value = ""; view.query = ""; renderRecents(); openJamModal(parseJam(q)); return; }
  const link = parseLink(q);
  if (link && !more) { clearList(); setFoot(""); $("searchInput").value = ""; view.query = ""; openLink(link); renderRecents(); return; }
  if (!more) clearList();
  if (!q) { renderRecents(); return; }
  setFoot("Searching…");
  try {
    const offset = more ? view.tracks.length : 0;
    const j = await api("/search", { query: { q, type: "track", limit: 10, offset } });
    if (q !== view.query.trim() || view.tab !== "search") return;
    appendTracks(j.tracks?.items || [], (t) => { remember(q, t); play({ uris: [t.uri] }); });
    setFoot(view.tracks.length ? "" : "No results");
    if (j.tracks?.next) addMoreButton(() => runSearch(true));
  } catch (e) { setFoot(e.message); }
}

// Liked songs
async function loadLiked(more = false) {
  if (!more) { clearList(); setFoot("Loading…"); }
  try {
    const j = await api("/me/tracks", { query: { limit: 50, offset: more ? view.tracks.length : 0 } });
    if (view.tab !== "liked") return;
    appendTracks((j.items || []).map((x) => x.track), (_t, index) => {
      const uris = view.tracks.slice(index, index + 100).map((x) => x.uri);
      play({ uris });
    });
    setFoot(view.tracks.length ? "" : "No liked songs");
    if (j.next) addMoreButton(() => loadLiked(true));
  } catch (e) { setFoot(e.message); }
}

// Playlists
async function loadPlaylists(more = false) {
  if (!more) { clearList(); view.playlists = 0; setFoot("Loading…"); }
  try {
    const j = await api("/me/playlists", { query: { limit: 50, offset: more ? view.playlists : 0 } });
    if (view.tab !== "playlists" || view.playlist) return;
    if (!more) $("list").append(djRow());
    let shown = 0;
    for (const pl of j.items || []) {
      if (!pl) continue;
      const row = playlistRow(pl);
      row.style.setProperty("--i", Math.min(shown++, 18));
      $("list").append(row);
      view.playlists++;
    }
    setFoot(view.playlists ? "" : "No playlists");
    if (j.next) addMoreButton(() => loadPlaylists(true));
  } catch (e) { setFoot(e.message); }
}

async function openPlaylist(pl, more = false) {
  view.playlist = pl;
  $("listHeader").hidden = false;
  $("listTitle").textContent = pl.name;
  if (!more) { clearList(); setFoot("Loading…"); }
  try {
    const j = await api(`/playlists/${pl.id}/items`, { query: { limit: 50, offset: more ? view.tracks.length : 0 } });
    if (view.playlist !== pl) return;
    appendTracks((j.items || []).map((x) => x.item || x.track), (t) =>
      play({ context_uri: pl.uri, offset: { uri: t.uri } })
    );
    setFoot(view.tracks.length ? "" : "Empty playlist");
    if (j.next) addMoreButton(() => openPlaylist(pl, true));
  } catch (e) {
    setFoot(e.status === 403 || e.status === 404
      ? "Spotify only lets apps list songs in playlists you own. Press Play to play it anyway."
      : e.message);
  }
}

function moveTabIndicator() {
  const active = document.querySelector(".tab.active");
  if (!active) return;
  $("tabInd").style.width = active.offsetWidth + "px";
  $("tabInd").style.transform = `translateX(${active.offsetLeft}px)`;
}

function switchTab(tab) {
  view.tab = tab;
  view.playlist = null;
  for (const b of document.querySelectorAll(".tab")) b.classList.toggle("active", b.dataset.tab === tab);
  moveTabIndicator();
  setTimeout(moveTabIndicator, 180);
  setTimeout(moveTabIndicator, 450); // labels animate open, so follow them
  $("searchBox").hidden = tab !== "search";
  $("listHeader").hidden = true;
  if (!auth) { clearList(); setFoot("Log in from Settings to get started"); return; }
  if (tab === "search") runSearch();
  if (tab === "liked") loadLiked();
  if (tab === "playlists") loadPlaylists();
  if (tab === "recent") loadRecent();
  if (tab === "queue") loadQueue();
  if (tab === "party") { clearList(); renderParty(); }
}

// ---------- settings / account ----------
let me = null;

function renderAccount() {
  const loggedIn = !!auth;
  $("btnLogin").textContent = loggedIn ? "Sign out" : "Log in";
  $("accountName").textContent = loggedIn ? (me?.display_name || "Logged in") : "Not logged in";
  $("accountSub").textContent = loggedIn
    ? (me?.product === "premium" ? "Spotify Premium" : me ? "Spotify account" : "")
    : "Add your Client ID, then log in";
  if (!loggedIn) { sdk.player?.disconnect?.(); sdk.player = null; sdk.deviceId = null; sdk.loading = false; }
  const pic = me?.images?.length ? bestImage(me.images, 64) : "";
  $("avatar").hidden = !(loggedIn && pic);
  if (pic) $("avatar").src = pic;
}

async function onLoggedIn() {
  try { me = await api("/me"); } catch {}
  startBuiltInPlayer();
  renderAccount();
  switchTab(view.tab);
  pollSoon(0);
}

let appFocused = true, gameRunning = false;
setInterval(async () => {
  if (!settings.gamePause || appFocused) { if (gameRunning) { gameRunning = false; applyAppearance(); } return; }
  const g = !!(await invoke("fullscreen_app_running").catch(() => false));
  if (g !== gameRunning) { gameRunning = g; applyAppearance(); }
}, 3000);
function applyAppearance() {
  document.body.dataset.theme = settings.theme;
  document.body.classList.toggle("free", !!settings.freeMode);
  document.body.classList.toggle("no-glow", !settings.glow);
  document.body.classList.toggle("no-frost", !settings.frosted);
  document.body.classList.toggle("no-viz", !settings.visualizer);
  document.body.classList.toggle("no-bgwave", !settings.bgWave);
  document.body.classList.toggle("no-beatglow", !settings.beatGlow);
  document.body.style.setProperty("--blur", `${settings.blur}px`);
  for (const b of document.querySelectorAll(".theme-opt")) b.classList.toggle("active", b.dataset.theme === settings.theme);
  if (settings.accentMode === "custom") {
    const c = hexToRgb(settings.accentColor);
    Viz.setColor(c);
    document.documentElement.style.setProperty("--accent", `rgb(${c.join(",")})`);
  }
  Viz.setTheme(settings.theme);
  Viz.setStyle(settings.vizStyle);
  Viz.setPalette(settings.vizColors, hexToRgb(settings.vizCustom));
  Viz.setGain(settings.gain / 100);
  Viz.setBeatGlow(settings.beatGlow);
  Viz.setBgStyle(settings.bgStyle);
  Viz.setHQ({ bg: !!settings.hqBg, glow: !!settings.hqGlow, drift: !!settings.hqDrift });
  document.body.classList.toggle("hq-lyrics", !!settings.hqLyrics);
  document.body.classList.toggle("hq-drift", !!settings.hqDrift);
  for (const b of document.querySelectorAll("#bgStyles button")) b.classList.toggle("active", b.dataset.v === settings.bgStyle);
  $("vizCard").classList.toggle("gl", Viz.usesGL());
  for (const b of document.querySelectorAll("#vizStyles button")) b.classList.toggle("active", b.dataset.style === settings.vizStyle);
  for (const b of document.querySelectorAll("#vizColors button")) b.classList.toggle("active", b.dataset.pal === settings.vizColors);
  $("customRow").classList.toggle("on", settings.vizColors === "custom");
  $("customSw").style.background = settings.vizCustom;
  if (!settings.visualizer) setVizFull(false);
  // lighter while you're in another app, paused while a game is full screen
  const background = !appFocused && !vizFull;
  const eco = background && settings.ecoBg;
  Viz.setFps(eco ? { viz: 20, bg: 20 } : { viz: settings.fpsViz, bg: settings.fpsBg });
  // the frosted blur has to be redone every frame over a moving background, which is the most
  // expensive thing on screen: swap to solid panels while you're in another app
  document.body.classList.toggle("eco", background && !!settings.ecoBg);
  const paused = (settings.pauseBg && background) || (settings.gamePause && gameRunning && !vizFull) || minimized;
  Viz.setPaused(paused);
  document.body.classList.toggle("still", !!paused);
  const fireOpen = typeof Fireplace !== "undefined" && Fireplace.isOpen();
  Viz.configure({ background: settings.bgWave && !vizFull && !fireOpen, visualizer: settings.visualizer && !fireOpen });
  tellRust("set_audio_source", { spotifyOnly: settings.audioSource === "spotify" });
  tellRust("set_overlay", { on: !!settings.overlay });
  // audio capture only runs while something on screen uses it, and only as often as it's drawn
  const listening = (settings.visualizer || settings.bgWave || settings.beatGlow || fireOpen) && !isHidden() && !paused;
  tellRust("set_visualizer", { on: listening, fps: eco ? 20 : settings.visualizer ? settings.fpsViz : settings.fpsBg });
}
// Sends a setting to the Rust side only when it differs from what was last sent.
const sentToRust = {};
function tellRust(cmd, args) {
  const key = JSON.stringify(args);
  if (sentToRust[cmd] === key) return;
  sentToRust[cmd] = key;
  invoke(cmd, args).catch(() => { delete sentToRust[cmd]; });
}

// Range inputs fill up to their value (the CSS reads --val).
function fillRange(el) { el.style.setProperty("--val", `${((el.value - el.min) / (el.max - el.min || 1)) * 100}%`); }
function syncSettingsUI() {
  const toggles = settingsToggles();
  for (const [id, key] of Object.entries(toggles)) $(id).checked = !!settings[key];
  const seg = (id, v) => { for (const b of $(id).querySelectorAll("button")) b.classList.toggle("active", b.dataset.v === String(v)); };
  seg("accentMode", settings.accentMode);
  seg("audioSource", settings.audioSource);
  if (typeof renderSpeakers === "function") renderSpeakers();
  seg("fpsViz", settings.fpsViz);
  seg("fpsBg", settings.fpsBg);
  $("accentColor").value = settings.accentColor;
  $("accentColor").classList.toggle("off", settings.accentMode !== "custom");
  $("vizCustom").value = settings.vizCustom;
  $("optBlur").value = settings.blur; $("optBlurVal").textContent = `${settings.blur}px`;
  $("optGain").value = settings.gain; $("optGainVal").textContent = `${settings.gain}%`;
  fillRange($("optBlur")); fillRange($("optGain"));
  renderClientId();
  seg("miniStyle", settings.miniStyle);
  seg("ovLayout", settings.ovLayout); seg("ovViz", settings.ovViz); seg("ovColorMode", settings.ovColorMode);
  seg("ovCorners", settings.ovCorners); seg("ovPaused", settings.ovPaused); seg("ovFps", settings.ovFps); seg("ovBars", settings.ovBars); seg("ovMotion", settings.ovMotion);
  $("ovSee").value = settings.ovSee; $("ovSeeVal").textContent = `${settings.ovSee}%`; fillRange($("ovSee"));
  $("ovColor").value = settings.ovColor; $("ovColor").classList.toggle("off", settings.ovColorMode !== "custom");

  $("overlayBox").hidden = !settings.overlay;
}
const settingsToggles = () => ({ optFree: "freeMode", optAutoUpdate: "autoUpdate", optHideSpotify: "hideSpotify", optBuiltIn: "builtIn", optClipboard: "clipboard", optOpenSpotify: "openSpotify", optVisualizer: "visualizer", optBgWave: "bgWave", optGlow: "glow", optFrosted: "frosted", optBeatGlow: "beatGlow", optPauseBg: "pauseBg", optEcoBg: "ecoBg", optHqBg: "hqBg", optHqGlow: "hqGlow", optHqLyrics: "hqLyrics", optHqDrift: "hqDrift", optGamePause: "gamePause", optOverlay: "overlay", ovMarquee: "ovMarquee", ovArt: "ovArt", ovSpin: "ovSpin", ovArtist: "ovArtist", ovBar: "ovBar", ovBg: "ovBg", optSongPopup: "songPopup", optSplash: "splash", optFullLyrics: "fullLyrics" });

// Applies side effects for settings that talk to the Rust side.
function applySystemSettings(changed) {
  if (changed.includes("overlay")) { setTimeout(pushOverlay, 300); if (!settings.overlay && !$("ovPreviewBox").hidden) ovPreview(false); }
  if (changed.includes("miniStyle")) resizeMini();
  if (changed.some((k) => k.startsWith("ov"))) pushOverlayStyle();
  if (changed.includes("hideSpotify")) invoke("set_hide_spotify", { on: settings.hideSpotify }).catch(() => {});
  if (changed.includes("builtIn")) {
    if (settings.builtIn) { sdk.failed = false; startBuiltInPlayer(); }
    else { sdk.player?.disconnect(); sdk.player = null; sdk.deviceId = null; }
  }
  if (changed.includes("accentMode") && settings.accentMode === "album" && player.item) {
    const img = player.item.album?.images?.at(-1)?.url || player.item.album?.images?.[0]?.url;
    if (img) tintFrom(img);
  }
}
function updateSetting(key, value) {
  settings[key] = value; saveSettings(); applyAppearance(); applySystemSettings([key]); syncSettingsUI();
}

function showSection(name) {
  for (const b of document.querySelectorAll("#setNav button")) b.classList.toggle("active", b.dataset.sec === name);
  for (const sec of document.querySelectorAll(".set-sec")) sec.classList.toggle("active", sec.dataset.sec === name);
  $("setMain").scrollTop = 0;
}

function filterSettings() {
  const q = $("setSearch").value.trim().toLowerCase();
  const modal = document.querySelector(".settings-modal");
  modal.classList.toggle("searching", !!q);
  for (const d of modal.querySelectorAll("details.more")) { if (q) { d.dataset.was ??= d.open ? "1" : ""; d.open = true; } else if (d.dataset.was !== undefined) { d.open = !!d.dataset.was; delete d.dataset.was; } }
  let any = false;
  for (const sec of document.querySelectorAll(".set-sec")) {
    let hit = false;
    for (const item of sec.querySelectorAll(".set-item")) {
      const match = !q || (item.dataset.k + " " + item.textContent).toLowerCase().includes(q);
      item.classList.toggle("miss", !match);
      hit = hit || match;
    }
    sec.classList.toggle("miss", !hit);
    any = any || hit;
  }
  $("setEmpty").hidden = !q || any;
}

const EXPORT_KEYS = ["theme", "beatGlow", "blur", "accentMode", "accentColor", "bgWave", "glow", "frosted", "visualizer", "audioSource", "vizStyle", "vizColors", "vizCustom", "gain", "fpsViz", "fpsBg", "pauseBg"];
async function exportSettings() {
  const data = Object.fromEntries(EXPORT_KEYS.map((k) => [k, settings[k]]));
  const code = "SONQUELL-" + btoa(JSON.stringify(data));
  try { await navigator.clipboard.writeText(code); toast("Settings code copied. Send it to a friend"); }
  catch { $("importCode").value = code; toast("Couldn't copy. The code is in the import box, copy it from there"); }
}
function importSettings() {
  const raw = $("importCode").value.trim();
  try {
    if (!raw.startsWith("SONQUELL-")) throw 0;
    const data = JSON.parse(atob(raw.slice(9)));
    const changed = [];
    // a code from someone else: only sensible values get in
    const okVal = (k, v) => {
      if (typeof v !== typeof settings[k]) return false;
      if (k === "fpsViz" || k === "fpsBg") return v === 30 || v === 60;
      if (k === "ovFps") return v === 30 || v === 60;
      if (k === "ovBars") return [16, 28, 44].includes(v);
      if (k === "ovSee") return v >= 0 && v <= 80;
      if (k === "gain") return v >= 50 && v <= 200;
      if (k === "blur") return v >= 0 && v <= 40;
      if (k === "accentColor" || k === "vizCustom") return /^#[0-9a-f]{6}$/i.test(v);
      if (typeof v === "string") return v.length <= 40 && /^[\w-]+$/.test(v);
      return true;
    };
    for (const k of EXPORT_KEYS) if (k in data && okVal(k, data[k])) { settings[k] = data[k]; changed.push(k); }
    if (!changed.length) throw 0;
    saveSettings(); applyAppearance(); applySystemSettings(changed); syncSettingsUI();
    $("importCode").value = "";
    toast("Settings imported");
  } catch { toast("That code doesn't look right. Copy the whole thing, starting with SONQUELL-"); }
}
function resetSettings(sections) {
  const changed = [];
  for (const sec of sections) for (const [k, v] of Object.entries(SECTION_DEFAULTS[sec])) { settings[k] = v; changed.push(k); }
  saveSettings(); applyAppearance(); applySystemSettings(changed); syncSettingsUI();
}

function bindSettings() {
  const open = () => $("settings").classList.add("open");
  const close = () => { $("settings").classList.remove("open"); if (!$("ovPreviewBox").hidden) ovPreview(false); };
  $("btnSettings").addEventListener("click", open);
  $("btnCloseSettings").addEventListener("click", close);
  $("settings").addEventListener("click", (e) => { if (e.target.id === "settings") close(); });

  syncSettingsUI();
  $("clientId").addEventListener("input", () => { if ($("clientId").readOnly) return; settings.clientId = $("clientId").value.trim(); saveSettings(); });
  $("btnShowClientId").addEventListener("click", () => { clientIdShown = !clientIdShown; renderClientId(); if (clientIdShown) $("clientId").focus(); });
  // clicking the hidden field to paste a new ID shows it first
  $("clientId").addEventListener("focus", () => { if (!clientIdShown && !settings.clientId) { clientIdShown = true; renderClientId(); } });
  $("btnLogin").addEventListener("click", () => (auth ? (logout(), switchTab(view.tab)) : login()));

  for (const [id, key] of Object.entries(settingsToggles())) {
    $(id).addEventListener("change", () => updateSetting(key, $(id).checked));
  }
  for (const b of document.querySelectorAll(".theme-opt")) b.addEventListener("click", () => {
    updateSetting("theme", b.dataset.theme);
    // Christmas comes with snow, unless you've already picked a different background yourself
    if (b.dataset.theme === "christmas" && settings.bgStyle === "waves") { updateSetting("bgStyle", "snow"); toast("Let it snow. Change the background under Background style"); }
  });
  for (const b of document.querySelectorAll("#vizStyles button")) b.addEventListener("click", () => updateSetting("vizStyle", b.dataset.style));
  for (const b of document.querySelectorAll("#vizColors button")) b.addEventListener("click", () => updateSetting("vizColors", b.dataset.pal));
  for (const b of $("accentMode").querySelectorAll("button")) b.addEventListener("click", () => updateSetting("accentMode", b.dataset.v));
  for (const b of $("audioSource").querySelectorAll("button")) b.addEventListener("click", () => { updateSetting("audioSource", b.dataset.v); setTimeout(showAudioStatus, 2500); });
  for (const [id, key] of [["ovLayout", "ovLayout"], ["ovViz", "ovViz"], ["ovColorMode", "ovColorMode"], ["ovCorners", "ovCorners"], ["ovPaused", "ovPaused"], ["ovMotion", "ovMotion"]]) for (const b of $(id).querySelectorAll("button")) b.addEventListener("click", () => updateSetting(key, b.dataset.v));
  for (const id of ["ovFps", "ovBars"]) for (const b of $(id).querySelectorAll("button")) b.addEventListener("click", () => updateSetting(id, Number(b.dataset.v)));
  $("ovSee").addEventListener("input", () => updateSetting("ovSee", +$("ovSee").value));
  // live preview: only loaded while you're looking at it, so it isn't another viewer the rest of the time
  $("btnOvPreview").addEventListener("click", () => {
    if (!settings.overlay) return toast("Turn on the Now playing overlay first");
    ovPreview($("ovPreviewBox").hidden);
  });
  document.querySelectorAll("#setNav button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.sec !== "stream" && !$("ovPreviewBox").hidden) ovPreview(false); }));
  $("ovColor").addEventListener("input", () => updateSetting("ovColor", $("ovColor").value));
  pushOverlayStyle();
  for (const b of document.querySelectorAll("#bgStyles button")) b.addEventListener("click", () => updateSetting("bgStyle", b.dataset.v));
  for (const b of $("miniStyle").querySelectorAll("button")) b.addEventListener("click", () => updateSetting("miniStyle", b.dataset.v));
  $("btnCopyOverlay").addEventListener("click", () => copyText("http://127.0.0.1:8899/overlay", "Overlay link copied"));
  $("btnCopyOverlayTT").addEventListener("click", () => copyText("http://localtest.me:8899/overlay", "TikTok overlay link copied"));
  $("btnPreviewOverlay").addEventListener("click", () => invoke("open_spotify_link", { url: "http://127.0.0.1:8899/overlay" }).catch((e) => toast(String(e))));
  $("deviceLabel").addEventListener("click", openDevices);
  for (const id of ["fpsViz", "fpsBg"])
    for (const b of $(id).querySelectorAll("button")) b.addEventListener("click", () => updateSetting(id, Number(b.dataset.v)));
  $("accentColor").addEventListener("input", () => updateSetting("accentColor", $("accentColor").value));
  $("vizCustom").addEventListener("input", () => updateSetting("vizCustom", $("vizCustom").value));
  $("optBlur").addEventListener("input", () => updateSetting("blur", +$("optBlur").value));
  $("optGain").addEventListener("input", () => updateSetting("gain", +$("optGain").value));

  for (const b of document.querySelectorAll("#setNav button")) b.addEventListener("click", () => { $("setSearch").value = ""; filterSettings(); showSection(b.dataset.sec); if (b.dataset.sec === "visualizer") showAudioStatus(); });
  $("setSearch").addEventListener("input", filterSettings);
  for (const b of document.querySelectorAll(".sec-reset")) b.addEventListener("click", () => { resetSettings([b.dataset.reset]); toast("Back to default"); });
  $("btnResetAll").addEventListener("click", () => {
    if ($("btnResetAll").dataset.armed) { delete $("btnResetAll").dataset.armed; $("btnResetAll").textContent = "Reset all"; resetSettings(Object.keys(SECTION_DEFAULTS)); toast("All settings reset"); return; }
    $("btnResetAll").dataset.armed = "1"; $("btnResetAll").textContent = "Click again to confirm";
    setTimeout(() => { delete $("btnResetAll").dataset.armed; $("btnResetAll").textContent = "Reset all"; }, 4000);
  });
  $("btnExport").addEventListener("click", exportSettings);
  $("btnTermsAgree").addEventListener("click", () => { store.set("termsAccepted", TERMS_VERSION); $("termsModal").classList.remove("open"); toast("Thanks. You can log in from Settings > Account"); });
  $("btnTermsClose").addEventListener("click", () => { if (termsAccepted()) $("termsModal").classList.remove("open"); else toast("Sonquell needs you to agree before it can be used"); });
  $("btnTermsDecline").addEventListener("click", () => invoke("quit_app").catch(() => {}));
  $("btnShowTerms").addEventListener("click", () => showTerms(true));
  $("btnRemoveAccess").addEventListener("click", () => invoke("open_spotify_link", { url: "https://www.spotify.com/account/apps/" }).catch((e) => toast(String(e))));
  $("btnOpenInSpotify").addEventListener("click", () => {
    if (!player.item?.uri) return toast("Nothing playing");
    invoke("open_spotify_link", { url: `https://open.spotify.com/${player.item.uri.split(":")[1] || "track"}/${player.item.uri.split(":").pop()}` }).catch((e) => toast(String(e)));
  });
  $("btnImport").addEventListener("click", importSettings);
  $("importCode").addEventListener("keydown", (e) => { if (e.key === "Enter") importSettings(); });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (vizFull) setVizFull(false); else close();
  });
}

async function showAudioStatus() {
  const el = $("audioSrcStatus");
  if (settings.audioSource !== "spotify") { el.textContent = "Reacts to everything your PC plays"; return; }
  const st = await invoke("audio_source_status").catch(() => "");
  el.textContent = st === "spotify" ? "Listening to Spotify only"
    : st === "fallback" ? "Spotify isn't running, or this Windows version can't do it. Using all PC audio for now"
    : "Spotify only ignores games, Discord and other sounds";
}

// ---------- wiring ----------
function bindUI() {
  $("btnMin").addEventListener("click", () => appWindow.minimize());
  $("btnMax").addEventListener("click", () => appWindow.toggleMaximize());
  // closing quits Sonquell (and brings back a hidden Spotify window)
  $("btnClose").addEventListener("click", () => invoke("quit_app").catch(() => appWindow.close()));

  $("btnPlay").addEventListener("click", togglePlay);
  $("btnLyrics").addEventListener("click", toggleLyrics);
  $("btnShare").addEventListener("click", shareCurrent);
  $("btnDiag").addEventListener("click", runDiagnostics);
  $("btnSpkScan").addEventListener("click", scanSpeakers);
  renderSpeakers();
  $("btnUpdate").addEventListener("click", installUpdate);
  $("btnWnClose").addEventListener("click", () => $("whatsNew").classList.remove("open"));
  renderUpdateLog();
  $("whatsNew").addEventListener("click", (e) => { if (e.target.id === "whatsNew") $("whatsNew").classList.remove("open"); });
  $("btnCheckUpdate").addEventListener("click", async () => {
    await checkForUpdate({ manual: true });
    if (pendingUpdate) installUpdate();
  });
  $("btnShuffle").addEventListener("click", toggleShuffle);
  $("btnRepeat").addEventListener("click", cycleRepeat);
  $("btnMini").addEventListener("click", toggleMini);
  $("btnMute").addEventListener("click", toggleMute);
  $("btnJam").addEventListener("click", () => switchTab("party"));
  $("btnJoinJam").addEventListener("click", () => { if (!$("btnJoinJam").onclick) joinJam(); });
  $("btnCloseJam").addEventListener("click", () => { closeJamModal(); finishJam(); });
  $("jamModal").addEventListener("click", (e) => { if (e.target.id === "jamModal") { closeJamModal(); finishJam(); } });
  $("jamLink").addEventListener("keydown", (e) => { if (e.key === "Enter") joinJam(); });
  $("jamLink").addEventListener("input", () => { if (jamShown) jamValue = $("jamLink").value; $("btnShowJam").hidden = !jamValue; });
  $("btnShowJam").addEventListener("click", (e) => { e.preventDefault(); jamShown = !jamShown; renderJamLink(); });
  $("btnLike").addEventListener("click", () => toggleLike());
  $("btnAdd").addEventListener("click", (e) => { e.stopPropagation(); openAddMenu(); });
  // keep the queue fresh while it's on screen
  setInterval(() => { if (!isHidden() && (view.tab === "queue" || view.tab === "party")) refreshQueueSoon(0); }, 30000);
  $("addMenu").addEventListener("click", (e) => e.stopPropagation());
  $("btnNewPl").addEventListener("click", createPlaylistAndAdd);
  $("newPlName").addEventListener("keydown", (e) => { if (e.key === "Enter") createPlaylistAndAdd(); });
  document.addEventListener("click", closeAddMenu);
  addEventListener("focus", checkClipboard);
  $("btnVizFull").addEventListener("click", (e) => { e.stopPropagation(); setVizFull(!vizFull); });
  $("vizCard").addEventListener("dblclick", () => setVizFull(!vizFull));
  $("lyricsScroll").addEventListener("wheel", () => (userScrollUntil = Date.now() + 3000), { passive: true });
  $("btnNext").addEventListener("click", () => skip(1));
  $("btnPrev").addEventListener("click", () => skip(-1));
  bindSeek();
  bindVolume();

  for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => switchTab(b.dataset.tab));
  $("searchInput").addEventListener("input", (e) => {
    view.query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(), 350);
  });
  $("btnBack").addEventListener("click", () => switchTab("playlists"));
  $("btnPlayAll").addEventListener("click", () => view.playlist && play({ context_uri: view.playlist.uri }));

  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    if (e.code === "ArrowRight" && e.ctrlKey) skip(1);
    if (e.code === "ArrowLeft" && e.ctrlKey) skip(-1);
  });
  document.addEventListener("visibilitychange", () => { applyAppearance(); wakePoll(); });
  // Windows and the page both report focus; only react when it actually changes
  const setFocused = (on) => { if (appFocused === on) return; appFocused = on; applyAppearance(); if (on) wakePoll(); };
  listen("app-focus", (e) => setFocused(!!e.payload));
  listen("app-minimized", (e) => { minimized = !!e.payload; applyAppearance(); if (!minimized) wakePoll(); });
  addEventListener("focus", () => setFocused(true));
  addEventListener("blur", () => setFocused(false));
}

listen("spectrum", (e) => { Viz.feed(e.payload); if (typeof Fireplace !== "undefined") Fireplace.feed(e.payload); });
addEventListener("vizgl-lost", () => applyAppearance()); // GPU reset: swap to the 2D look
// startup: apply the Spotify-window setting
invoke("set_hide_spotify", { on: settings.hideSpotify }).catch(() => {});
delete settings.closeToTray; // the tray is gone
addEventListener("resize", moveTabIndicator);
// startup animation
if (settings.splash && !document.hidden) Splash.play();
bindUI();
bindSettings();
bindPeople();
applyAppearance();
renderAccount();
renderPlayer();
tickProgress();
requestAnimationFrame(moveTabIndicator);
invoke("app_version").then((v) => {
  $("appVersion").textContent = "v" + v;
  const seen = store.get("lastSeenVersion", null);
  store.set("lastSeenVersion", v);
  if (v !== seen && (seen || hadUsedBefore)) showWhatsNew(v);
}).catch(() => {});
// check shortly after start, then every 6 hours
setTimeout(() => checkForUpdate({ startup: true }), 8000);
setInterval(() => checkForUpdate(), 6 * 3600 * 1000);
// terms first, then load the encrypted login
if (!termsAccepted()) showTerms();
initAuth().then(() => {
  renderAccount();
  if (auth && Date.now() < rateLimitedUntil) toast(rateLimitError().message);
  if (auth) onLoggedIn();
  else { switchTab("search"); $("settings").classList.add("open"); }
});
