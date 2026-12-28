// Fireplace: a cozy full-window scene with a crackling fire, your music turned down underneath it,
// and three framed pictures on the wall: the visualizer, the song, and the lyrics.
// Everything here is drawn and synthesized on the spot: no images, videos or sound files.
/* global store, listen, minimized, gameRunning, player, settings, currentProgress, fetchLyrics, api, viaSpeaker, invoke, toast, appWindow, applyAppearance, togglePlay, skip, isPremiumErr */
const Fireplace = (() => {
  const $ = (id) => document.getElementById(id);
  const root = $("fireplace");
  const fire = $("fpFire"), fg = fire.getContext("2d");
  const viz = $("fpViz"), vg = viz.getContext("2d");
  let open = false, raf = 0, lastFrame = 0, t = 0;

  // ---------------- the fire ----------------
  // flames are soft additive blobs that rise, shrink and cool from white-yellow to deep red
  const flames = [], sparks = [];
  let heat = 0.6, kick = 0;
  // two logs leaning on each other, one lying in front
  const logs = [
    { x: 0.42, y: 0.83, w: 0.4, h: 0.09, r: 0.12 },
    { x: 0.6, y: 0.82, w: 0.4, h: 0.09, r: -0.14 },
    { x: 0.5, y: 0.91, w: 0.56, h: 0.1, r: -0.02 },
  ];
  function spawnFlame(W, H) {
    const x = W * (0.24 + Math.random() * 0.52);
    flames.push({ x, y: H * (0.78 + Math.random() * 0.06), vx: (Math.random() - 0.5) * W * 0.0012, vy: -H * (0.0055 + Math.random() * 0.006) * (0.8 + heat * 0.5),
      r: W * (0.05 + Math.random() * 0.05) * (0.85 + heat * 0.35), life: 1, decay: 0.012 + Math.random() * 0.012, seed: Math.random() * 6.28 });
  }
  function flameColor(life, a) {
    // life 1 -> 0: white-yellow core, orange, red, gone
    const r = 255, gch = Math.round(70 + 170 * Math.pow(life, 1.4)), b = Math.round(20 + 120 * Math.pow(life, 3));
    return `rgba(${r},${gch},${b},${a})`;
  }
  function drawFire(dt) {
    const W = fire.width, H = fire.height;
    fg.globalCompositeOperation = "source-over";
    fg.clearRect(0, 0, W, H);
    // glowing bed of embers
    const bed = fg.createRadialGradient(W * 0.5, H * 0.9, 0, W * 0.5, H * 0.9, W * 0.42);
    bed.addColorStop(0, `rgba(255,120,40,${0.55 + heat * 0.25})`);
    bed.addColorStop(0.5, "rgba(170,40,10,0.35)");
    bed.addColorStop(1, "rgba(60,10,0,0)");
    fg.fillStyle = bed; fg.fillRect(0, 0, W, H);
    // flames
    const n = Math.round((2 + heat * 3 + kick * 4) * dt);
    for (let i = 0; i < n && flames.length < 140; i++) spawnFlame(W, H);
    fg.globalCompositeOperation = "lighter";
    for (let i = flames.length - 1; i >= 0; i--) {
      const f = flames[i];
      f.life -= f.decay * dt;
      if (f.life <= 0) { flames.splice(i, 1); continue; }
      f.x += (f.vx + Math.sin(t * 3 + f.seed) * W * 0.0009) * dt;
      f.y += f.vy * dt;
      // pull toward the middle as they rise, like a real flame tongue
      f.x += (W * 0.5 - f.x) * 0.012 * dt;
      const r = f.r * (0.35 + f.life * 0.75);
      const gr = fg.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      gr.addColorStop(0, flameColor(f.life, 0.55 * f.life));
      gr.addColorStop(0.45, flameColor(f.life * 0.7, 0.28 * f.life));
      gr.addColorStop(1, flameColor(0, 0));
      fg.fillStyle = gr;
      fg.beginPath(); fg.arc(f.x, f.y, r, 0, 6.283); fg.fill();
    }
    // sparks flying up
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= 0.02 * dt;
      if (s.life <= 0 || s.y < 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy *= 0.995;
      fg.fillStyle = `rgba(255,${180 + Math.round(60 * s.life)},90,${s.life})`;
      fg.fillRect(s.x, s.y, 2, 2);
    }
    // logs in front of the flames' base
    fg.globalCompositeOperation = "source-over";
    for (const l of logs) {
      fg.save();
      fg.translate(l.x * W, l.y * H); fg.rotate(l.r);
      const lw = l.w * W, lh = l.h * H;
      const wood = fg.createLinearGradient(0, -lh / 2, 0, lh / 2);
      wood.addColorStop(0, "#3a2416"); wood.addColorStop(0.5, "#24150c"); wood.addColorStop(1, "#120a05");
      fg.fillStyle = wood;
      fg.beginPath(); fg.roundRect(-lw / 2, -lh / 2, lw, lh, lh / 2); fg.fill();
      // glowing edge where the fire touches
      fg.globalCompositeOperation = "lighter";
      fg.fillStyle = `rgba(255,110,30,${0.18 + heat * 0.2})`;
      fg.beginPath(); fg.roundRect(-lw / 2, -lh / 2, lw, lh * 0.28, lh / 2); fg.fill();
      fg.globalCompositeOperation = "source-over";
      // cut ends
      fg.fillStyle = "#5a3a22";
      fg.beginPath(); fg.ellipse(lw / 2 - lh * 0.1, 0, lh * 0.2, lh * 0.48, 0, 0, 6.283); fg.fill();
      fg.restore();
    }
  }
  function sizeFire() {
    // half resolution: a fire is soft anyway, and this keeps it light on the GPU
    const r = fire.getBoundingClientRect();
    fire.width = Math.max(2, Math.round(r.width * 0.6)); fire.height = Math.max(2, Math.round(r.height * 0.6));
    const v = viz.getBoundingClientRect();
    viz.width = Math.max(2, Math.round(v.width * Math.min(2, devicePixelRatio || 1)));
    viz.height = Math.max(2, Math.round(v.height * Math.min(2, devicePixelRatio || 1)));
  }

  // ---------------- visualizer frame ----------------
  const N = 24;
  const target = new Array(N).fill(0), shown = new Array(N).fill(0);
  function feed(p) {
    if (!open || !p) return;
    if (p.bands) for (let i = 0; i < N; i++) target[i] = Math.min(1, p.bands[Math.floor((i / N) * p.bands.length)] || 0);
    if (p.kick) kick = 1;
    heat += ((p.level || 0) * 1.4 - heat) * 0.05;
  }
  function drawViz(dt) {
    const W = viz.width, H = viz.height;
    vg.clearRect(0, 0, W, H);
    const bw = W / N, gap = bw * 0.3;
    for (let i = 0; i < N; i++) {
      const k = target[i] > shown[i] ? 0.35 : 0.08;
      shown[i] += (target[i] - shown[i]) * (1 - Math.pow(1 - k, dt));
      const h = Math.max(H * 0.03, shown[i] * H * 0.9);
      // red, gold and green, like the lights
      const c = i % 3 === 0 ? "230,60,60" : i % 3 === 1 ? "255,205,110" : "70,200,110";
      vg.fillStyle = `rgba(${c},0.9)`;
      vg.beginPath(); vg.roundRect(i * bw + gap / 2, H - h, bw - gap, h, Math.min((bw - gap) / 2, 6)); vg.fill();
    }
  }

  // ---------------- song and lyrics frames ----------------
  let shownUri = null, shownPlaying = null, lyr = { uri: null, synced: [], plain: [], i: -2 };
  async function loadLyrics(item) {
    lyr = { uri: item.uri, synced: [], plain: [], i: -2 };
    $("fpLyCur").textContent = "…"; $("fpLyNext").textContent = "";
    const res = await fetchLyrics(item).catch(() => null);
    if (lyr.uri !== item.uri) return;
    lyr.synced = res?.synced || [];
    lyr.plain = res?.plain ? res.plain.split("\n").map((s) => s.trim()).filter(Boolean) : [];
    if (!lyr.synced.length && !lyr.plain.length) {
      $("fpLyCur").textContent = res?.instrumental ? "Instrumental" : "No lyrics for this one";
      $("fpLyNext").textContent = "";
    }
  }
  function updateSong() {
    const item = player.item;
    if ((item?.uri || null) !== shownUri) {
      shownUri = item?.uri || null;
      $("fpTitle").textContent = item?.name || "Nothing playing";
      $("fpArtist").textContent = item ? (item.artists || []).map((a) => a.name).join(", ") : "Play something cozy";
      const img = item?.album?.images?.[0]?.url;
      $("fpArt").style.backgroundImage = img ? `url("${img.replace(/"/g, "")}")` : "";
      if (item) loadLyrics(item);
      else { $("fpLyCur").textContent = ""; $("fpLyNext").textContent = ""; }
    }
    // play button shows pause while playing
    if (player.playing !== shownPlaying) {
      shownPlaying = player.playing;
      $("fpPlay").innerHTML = shownPlaying ? '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7Z"/></svg>';
    }
    const pos = currentProgress(), dur = player.duration || 1;
    $("fpProg").style.transform = `scaleX(${Math.min(1, pos / dur)})`;
    // lyrics: synced lines follow the song; plain ones move along with its progress
    let cur = "", next = "", i = -1;
    if (lyr.synced.length) {
      for (let k = 0; k < lyr.synced.length && lyr.synced[k].t <= pos + 250; k++) i = k;
      cur = i >= 0 ? lyr.synced[i].text : "♪"; next = lyr.synced[i + 1]?.text || "";
    } else if (lyr.plain.length) {
      i = Math.min(lyr.plain.length - 1, Math.floor((pos / dur) * lyr.plain.length));
      cur = lyr.plain[i]; next = lyr.plain[i + 1] || "";
    } else return;
    if (i === lyr.i) return;
    lyr.i = i;
    $("fpLyCur").textContent = cur || "♪";
    $("fpLyNext").textContent = next;
  }

  // ---------------- the room's flickering light ----------------
  let flick = 0;
  function updateLight(dt) {
    flick += ((Math.random() * 0.5 + heat * 0.5 + kick * 0.25) - flick) * 0.15 * dt;
    $("fpGlow").style.opacity = (0.55 + flick * 0.45).toFixed(3);
  }

  function frame(now) {
    if (!open) return;
    raf = requestAnimationFrame(frame);
    if (now - lastFrame < 32) return; // ~30 fps is plenty for a fire, and half the work
    // a game is full screen on another monitor (or we're minimized): hold the picture, keep the crackle
    if (minimized || (settings.gamePause && gameRunning)) { lastFrame = now; return; }
    const dt = Math.min(4, (now - (lastFrame || now - 33)) / 16.7);
    lastFrame = now; t += dt / 60;
    kick *= Math.pow(0.9, dt);
    drawFire(dt); drawViz(dt); updateLight(dt); updateSong();
  }

  // ---------------- crackling sound (made with Web Audio) ----------------
  let ac = null, master = null, crackleTimer = 0, roarGain = null;
  function noiseBuffer(seconds, brown) {
    const len = Math.floor(ac.sampleRate * seconds), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }
  function startSound() {
    ac = ac || new AudioContext();
    if (ac.state === "suspended") ac.resume();
    master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
    master.gain.linearRampToValueAtTime(fireVolume(), ac.currentTime + 1.5);
    // low roar of the fire
    const roar = ac.createBufferSource(); roar.buffer = noiseBuffer(5, true); roar.loop = true;
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 380;
    roarGain = ac.createGain(); roarGain.gain.value = 0.55;
    roar.connect(lp).connect(roarGain).connect(master); roar.start();
    // soft hiss of burning wood
    const hiss = ac.createBufferSource(); hiss.buffer = noiseBuffer(3, false); hiss.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2600; bp.Q.value = 0.6;
    const hg = ac.createGain(); hg.gain.value = 0.035;
    hiss.connect(bp).connect(hg).connect(master); hiss.start();
    master._sources = [roar, hiss];
    const burst = noiseBuffer(0.25, false);
    // the crackles: short, sharp, random pops, sometimes in little clusters
    const crackle = () => {
      if (!open || !ac) return;
      const pops = Math.random() < 0.18 ? 2 + Math.floor(Math.random() * 4) : 1;
      for (let k = 0; k < pops; k++) {
        const at = ac.currentTime + k * (0.02 + Math.random() * 0.07);
        const src = ac.createBufferSource(); src.buffer = burst;
        const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 900 + Math.random() * 3500;
        const g = ac.createGain();
        const peak = 0.12 + Math.random() * 0.5, len = 0.006 + Math.random() * 0.03;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0008, at + len);
        src.connect(hp).connect(g).connect(master);
        src.start(at, Math.random() * 0.2, len + 0.02);
        if (Math.random() < 0.5) sparkBurst();
      }
      // slow swells in the roar
      roarGain.gain.setTargetAtTime(0.4 + Math.random() * 0.35, ac.currentTime, 0.6);
      crackleTimer = setTimeout(crackle, 60 + Math.random() * Math.random() * 900);
    };
    crackle();
  }
  function stopSound() {
    clearTimeout(crackleTimer);
    if (!ac || !master) return;
    const m = master; master = null;
    m.gain.cancelScheduledValues(ac.currentTime);
    m.gain.setTargetAtTime(0, ac.currentTime, 0.25);
    setTimeout(() => { try { m._sources.forEach((s) => s.stop()); m.disconnect(); } catch {} }, 1200);
  }
  function sparkBurst() {
    const W = fire.width, H = fire.height;
    for (let i = 0; i < 3 + Math.random() * 5; i++)
      sparks.push({ x: W * (0.35 + Math.random() * 0.3), y: H * 0.75, vx: (Math.random() - 0.5) * W * 0.004, vy: -H * (0.006 + Math.random() * 0.012), life: 1 });
  }
  const fireVolume = () => (settings.fpFire ?? 70) / 100 * 0.9;

  // ---------------- music volume underneath ----------------
  let musicBefore = null, volTimer = 0;
  async function setMusic(pct) {
    if (settings.freeMode || musicBefore == null) return;
    const v = Math.round((musicBefore * pct) / 100);
    player.volume = v;
    store.set("fpRestore", { to: musicBefore, low: v }); // put back at the next start if we're cut off
    if (await viaSpeaker("volume", v)) return;
    try { await api("/me/player/volume", { method: "PUT", query: { volume_percent: v } }); }
    catch (e) { if (!isPremiumErr(e)) toast(e.message); }
  }

  // ---------------- open / close ----------------
  let hideTimer = 0;
  function showControls() {
    root.classList.add("show-ui");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => root.classList.remove("show-ui"), 2600);
  }
  async function openScene() {
    if (open) return;
    open = true;
    root.hidden = false;
    document.body.classList.add("fireplace-open");
    applyAppearance();
    requestAnimationFrame(() => { root.classList.add("on"); sizeFire(); });
    shownUri = undefined; shownPlaying = null; lastFrame = 0;
    raf = requestAnimationFrame(frame);
    $("fpFireVol").value = settings.fpFire ?? 70;
    $("fpMusicVol").value = settings.fpMusic ?? 30;
    startSound();
    // turn the music down so the fire is the main sound
    if (player.item && !settings.freeMode) {
      musicBefore = player.volume;
      invoke("set_close_grace", { on: true }).catch(() => {});
      setMusic(settings.fpMusic ?? 30);
    }
    else musicBefore = null;
    showControls();
    try { await appWindow.setFullscreen(true); } catch {}
    setTimeout(sizeFire, 300);
  }
  async function closeScene() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(raf);
    stopSound();
    root.classList.remove("on");
    setTimeout(() => { if (!open) root.hidden = true; }, 500);
    document.body.classList.remove("fireplace-open");
    applyAppearance();
    // music back to where it was
    clearTimeout(volTimer);
    if (musicBefore != null) { const v = musicBefore; musicBefore = null; await restoreVolume(v); }
    invoke("set_close_grace", { on: false }).catch(() => {});
    try { await appWindow.setFullscreen(false); } catch {}
  }
  async function restoreVolume(v) {
    player.volume = v;
    if (!(await viaSpeaker("volume", v))) {
      try { await api("/me/player/volume", { method: "PUT", query: { volume_percent: v } }); } catch { return; }
    }
    store.del("fpRestore");
  }
  // Sonquell was cut off with the fireplace open last time: put the music back, unless you've changed it since
  function recover() {
    const r = store.get("fpRestore", null);
    if (!r || open || !player.deviceId) return;
    if (player.volume === r.low) restoreVolume(r.to); else store.del("fpRestore");
  }
  // closing the window while the fireplace is open: volume back first, then quit
  listen("app-closing", async () => { await closeScene().catch(() => {}); invoke("quit_app").catch(() => {}); });

  $("btnFireplace").addEventListener("click", openScene);
  $("fpClose").addEventListener("click", closeScene);
  $("fpPlay").addEventListener("click", () => togglePlay());
  $("fpPrev").addEventListener("click", () => skip(-1));
  $("fpNext").addEventListener("click", () => skip(1));
  $("fpFireVol").addEventListener("input", () => {
    settings.fpFire = +$("fpFireVol").value; store.set("settings", settings);
    if (master) master.gain.setTargetAtTime(fireVolume(), ac.currentTime, 0.1);
  });
  $("fpMusicVol").addEventListener("input", () => {
    settings.fpMusic = +$("fpMusicVol").value; store.set("settings", settings);
    clearTimeout(volTimer); volTimer = setTimeout(() => setMusic(settings.fpMusic), 400);
  });
  root.addEventListener("mousemove", showControls);
  addEventListener("keydown", (e) => { if (open && e.key === "Escape") closeScene(); });
  addEventListener("resize", () => { if (open) sizeFire(); });

  return { isOpen: () => open, recover, feed, open: openScene, close: closeScene };
})();
