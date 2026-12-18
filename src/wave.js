// Two renderers on one animation loop:
//  - background: slow flowing ribbons behind the whole app
//  - card: PS3-style silk ribbon next to the cover, driven by the audio spectrum
const Viz = (() => {
  const BANDS = 48;
  const lv = { bass: 0, mid: 0, high: 0, level: 0 };
  const target = { bass: 0, mid: 0, high: 0, level: 0 };
  const bands = new Float32Array(BANDS);
  const bandTarget = new Float32Array(BANDS);
  let accent = [190, 120, 255];
  let accentShown = [190, 120, 255];
  let theme = "glass";
  let style = "valley";
  // the visualizer and the moving background each have their own frame rate
  let fps = 60, vizFps = 60, bgFps = 30, running = false, last = 0, t = 0, lastViz = 0, lastBg = 0;
  let palette = "album", custom = [190, 120, 255], gain = 1, beatGlow = true, paused = false;
  const PALETTES = {
    neon: [[0, 240, 255], [255, 0, 230], [255, 250, 60]],
    sunset: [[255, 122, 61], [255, 61, 119], [255, 193, 77]],
    ice: [[160, 232, 255], [90, 184, 255], [235, 248, 255]],
    toxic: [[125, 255, 77], [43, 255, 158], [217, 255, 61]],
    mono: [[255, 255, 255], [200, 200, 210], [140, 140, 150]],
    ember: [[255, 80, 40], [255, 160, 40], [255, 230, 150]],
    ocean: [[0, 120, 255], [0, 220, 200], [120, 255, 240]],
  };
  const glowEl = document.getElementById("coverGlow");
  // the album-art background drifts here, at the visualizer's frame rate. As a CSS animation it ran at
  // the monitor's full refresh rate and made the frosted panels redo their blur every refresh.
  const artLayers = [...document.querySelectorAll(".bg")];
  let lastDrift = "";
  // drum hits from the audio thread: jump to 1 on a hit, then fade
  const hit = { kick: 0, snare: 0, hat: 0 };
  const punch = () => Math.max(lv.bass * 0.6, hit.kick * 0.75);
  let harmony = 0;

  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const WHITE = [255, 255, 255];

  function look() {
    switch (theme) {
      case "xmb": return { blend: "lighter", fill: WHITE, line: WHITE, bgAlpha: 0.75, cardLine: WHITE, cardAlpha: 1 };
      case "midnight": return { blend: "lighter", fill: accentShown, line: mix(accentShown, WHITE, 0.4), bgAlpha: 0.55, cardLine: mix(accentShown, WHITE, 0.35), cardAlpha: 0.9 };
      case "frost": {
        const dark = accentShown.map((v) => v * 0.55);
        return { blend: "source-over", fill: accentShown, line: dark, bgAlpha: 0.5, cardLine: dark, cardAlpha: 0.85 };
      }
      // red and green with gold highlights, whatever the album art is
      case "christmas": return { blend: "lighter", fill: [210, 40, 52], fill2: [40, 170, 90], line: [255, 214, 140], bgAlpha: 0.9, cardLine: [255, 214, 140], cardAlpha: 1 };
      default: return { blend: "lighter", fill: accentShown, line: mix(accentShown, WHITE, 0.55), bgAlpha: 1, cardLine: mix(accentShown, WHITE, 0.6), cardAlpha: 1 };
    }
  }

  // ---------------- background ----------------
  const bg = { canvas: document.getElementById("wave"), on: true };
  bg.ctx = bg.canvas.getContext("2d");
  const ribbons = [
    { y: 0.62, amp: 0.07, f: 0.9, s: 0.35, ph: 0.0, th: 0.10, a: 0.35 },
    { y: 0.66, amp: 0.09, f: 0.7, s: 0.28, ph: 1.6, th: 0.14, a: 0.26 },
    { y: 0.60, amp: 0.05, f: 1.3, s: 0.45, ph: 3.1, th: 0.06, a: 0.32 },
    { y: 0.70, amp: 0.06, f: 1.1, s: 0.22, ph: 4.4, th: 0.18, a: 0.16 },
    { y: 0.64, amp: 0.04, f: 1.7, s: 0.55, ph: 2.2, th: 0.03, a: 0.42 },
  ];
  const sparks = Array.from({ length: 40 }, () => ({ x: Math.random(), y: 0.45 + Math.random() * 0.4, v: 0.2 + Math.random() * 0.8, p: Math.random() * 6.28 }));
  // drawn at half size and stretched by CSS: it's a soft glow, so it looks the same for a quarter of the work
  // background canvas resolution: half by default (a quarter of the pixels), full with High quality
  let BG_SCALE = 0.5, hqGlow = false, hqDrift = false;
  function sizeBg() { bg.w = bg.canvas.width = Math.max(2, Math.round(innerWidth * BG_SCALE)); bg.h = bg.canvas.height = Math.max(2, Math.round(innerHeight * BG_SCALE)); }
  addEventListener("resize", sizeBg);
  sizeBg();

  // ---------- other background styles ----------
  let bgStyle = "waves";
  const stars = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), z: 0.2 + Math.random() * 0.8, p: Math.random() * 6.28 }));
  const shooting = [];
  const flakes = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), z: 0.25 + Math.random() * 0.75, p: Math.random() * 6.28 }));
  const bokeh = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), r: 0.02 + Math.random() * 0.07, v: 0.3 + Math.random(), p: Math.random() * 6.28, h: Math.random() }));
  function drawBgAlt(L) {
    const g = bg.ctx, W = bg.w, H = bg.h;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = L.blend;
    const a = L.bgAlpha, beat = Math.max(lv.bass * 0.6, hit.kick);
    if (bgStyle === "aurora") {
      for (let k = 0; k < 4; k++) {
        const x = W * (0.5 + 0.42 * Math.sin(t * 0.07 + k * 1.9)), y = H * (0.55 + 0.3 * Math.cos(t * 0.05 + k * 2.6));
        const r = Math.max(W, H) * (0.32 + 0.05 * k) * (1 + beat * 0.08);
        const c = hueShift(L.fill, [-40, 25, 70, -10][k]);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, rgba(c, (0.22 + lv.level * 0.12) * a)); gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
    } else if (bgStyle === "stars") {
      for (const s2 of stars) {
        s2.x = (s2.x + 0.00008 * s2.z * (1 + lv.mid * 3)) % 1;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * (1 + s2.z) + s2.p));
        g.fillStyle = rgba(L.line, (0.5 + lv.high * 0.5) * tw * s2.z * a);
        const sz = (0.5 + s2.z * 1.0) * (1 + hit.hat * 0.5);
        g.fillRect(s2.x * W, s2.y * H, sz, sz);
      }
      if (hit.kick > 0.97 && shooting.length < 3 && Math.random() < 0.35) shooting.push({ x: Math.random() * W, y: Math.random() * H * 0.5, l: 1 });
      for (let i = shooting.length - 1; i >= 0; i--) {
        const sh = shooting[i]; sh.x += W * 0.012; sh.y += H * 0.006; sh.l -= 0.03;
        if (sh.l <= 0) { shooting.splice(i, 1); continue; }
        const gr = g.createLinearGradient(sh.x - W * 0.12, sh.y - H * 0.06, sh.x, sh.y);
        gr.addColorStop(0, rgba(L.line, 0)); gr.addColorStop(1, rgba(L.line, sh.l * 0.8 * a));
        g.strokeStyle = gr; g.lineWidth = 1.5; g.beginPath(); g.moveTo(sh.x - W * 0.12, sh.y - H * 0.06); g.lineTo(sh.x, sh.y); g.stroke();
      }
    } else if (bgStyle === "bokeh") {
      for (const b of bokeh) {
        b.y -= 0.0004 * b.v * (1 + lv.mid * 2);
        if (b.y < -0.15) { b.y = 1.15; b.x = Math.random(); }
        const x = (b.x + Math.sin(t * 0.2 + b.p) * 0.02) * W, y = b.y * H, r = b.r * Math.max(W, H) * (1 + lv.level * 0.25);
        const c = hueShift(L.fill, b.h * 80 - 40);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, rgba(c, 0.18 * a)); gr.addColorStop(0.7, rgba(c, 0.1 * a)); gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    } else if (bgStyle === "snow") {
      // a soft colored glow low down, and snow that falls faster with the music and sparkles on the hi-hats
      const glowC = L.fill2 || L.fill;
      const gl = g.createLinearGradient(0, H * 0.55, 0, H);
      gl.addColorStop(0, rgba(glowC, 0)); gl.addColorStop(1, rgba(glowC, (0.14 + beat * 0.12) * a));
      g.fillStyle = gl; g.fillRect(0, H * 0.55, W, H * 0.45);
      const speed = 0.00045 * (1 + lv.level * 1.6);
      for (const f of flakes) {
        f.y += speed * f.z * (0.6 + f.z);
        f.x += Math.sin(t * 0.6 + f.p) * 0.00025 * f.z;
        if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
        const r = (0.9 + f.z * 2.2) * (1 + hit.hat * 0.35) * (W / 900 + 0.5);
        g.fillStyle = rgba(WHITE, (0.25 + f.z * 0.55) * a * (0.8 + hit.hat * 0.2));
        g.beginPath(); g.arc(((f.x % 1) + 1) % 1 * W, f.y * H, r, 0, Math.PI * 2); g.fill();
      }
    } else if (bgStyle === "grid") {
      const hz = H * 0.58, c = L.fill;
      const glow = g.createLinearGradient(0, hz - H * 0.25, 0, hz + 2);
      glow.addColorStop(0, rgba(c, 0)); glow.addColorStop(1, rgba(c, (0.25 + beat * 0.25) * a));
      g.fillStyle = glow; g.fillRect(0, hz - H * 0.25, W, H * 0.25);
      g.strokeStyle = rgba(L.line, (0.22 + beat * 0.35) * a); g.lineWidth = 1;
      const speed = (t * (0.35 + lv.level * 0.4)) % 1;
      for (let i = 0; i < 14; i++) {
        const z = (i + speed) / 14, y = hz + Math.pow(z, 2.2) * (H - hz);
        g.globalAlpha = z; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      }
      g.globalAlpha = 1;
      for (let i = -12; i <= 12; i++) {
        g.beginPath(); g.moveTo(W / 2 + i * W * 0.012, hz); g.lineTo(W / 2 + i * W * 0.16, H); g.stroke();
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  function drawBg(L) {
    if (bgStyle !== "waves") return drawBgAlt(L);
    const g = bg.ctx, W = bg.w, H = bg.h;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = L.blend;
    const energy = 0.55 + punch() * 1.1 + lv.level * 0.5;
    for (const r of ribbons) {
      const top = [], bot = [];
      for (let x = -20; x <= W + 20; x += 12) {
        const nx = x / W;
        const y = H * r.y
          + Math.sin(nx * r.f * 6.283 + t * r.s + r.ph) * H * r.amp * energy
          + Math.sin(nx * r.f * 2.3 * 6.283 - t * r.s * 0.7 + r.ph) * H * r.amp * 0.45 * (0.6 + lv.mid);
        const th = H * r.th * (0.45 + 0.55 * Math.sin(nx * 3.0 + t * 0.35 + r.ph)) * (0.8 + lv.bass * 0.6);
        top.push(x, y);
        bot.push(x, y + th);
      }
      const grad = g.createLinearGradient(0, H * (r.y - 0.15), 0, H * (r.y + 0.3));
      grad.addColorStop(0, rgba(L.fill, 0));
      grad.addColorStop(0.45, rgba(L.fill, r.a * L.bgAlpha * (0.7 + lv.level * 0.6)));
      grad.addColorStop(1, rgba(L.fill, 0));
      g.beginPath();
      g.moveTo(top[0], top[1]);
      for (let i = 2; i < top.length; i += 2) g.lineTo(top[i], top[i + 1]);
      for (let i = bot.length - 2; i >= 0; i -= 2) g.lineTo(bot[i], bot[i + 1]);
      g.closePath();
      g.fillStyle = grad;
      g.fill();
      g.beginPath();
      g.moveTo(top[0], top[1]);
      for (let i = 2; i < top.length; i += 2) g.lineTo(top[i], top[i + 1]);
      g.strokeStyle = rgba(L.line, (0.35 + lv.high * 0.5) * L.bgAlpha);
      g.lineWidth = 1.4;
      g.stroke();
    }
    for (const s of sparks) {
      s.x = (s.x + s.v * 0.0005 * (1 + lv.mid * 2)) % 1;
      g.fillStyle = rgba(L.line, (0.15 + lv.high * 0.5) * (0.5 + 0.5 * Math.sin(t * 2 + s.p)) * L.bgAlpha);
      g.fillRect(s.x * W, s.y * H + Math.sin(t + s.p) * 6, 1.2, 1.2);
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------------- card (PS3 silk ribbon) ----------------
  const card = { canvas: document.getElementById("viz"), on: true, w: 0, h: 0, dpr: 1 };
  card.ctx = card.canvas.getContext("2d");
  const P = 72; // points across
  const spec = new Float32Array(P);
  const tmp = new Float32Array(P);
  new ResizeObserver(() => {
    const r = card.canvas.getBoundingClientRect();
    card.dpr = Math.min(2, window.devicePixelRatio || 1);
    card.w = card.canvas.width = Math.max(1, Math.round(r.width * card.dpr));
    card.h = card.canvas.height = Math.max(1, Math.round(r.height * card.dpr));
  }).observe(card.canvas);
  const motes = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), v: 0.3 + Math.random(), p: Math.random() * 6.28, s: 0.6 + Math.random() }));

  function buildSpectrum() {
    // low frequencies get more room on the left, like a log scale
    for (let k = 0; k < P; k++) {
      const pos = k / (P - 1);
      const f = Math.pow(pos, 1.25) * (BANDS - 6);
      const i = Math.floor(f), fr = f - i;
      spec[k] = bands[i] * (1 - fr) + bands[Math.min(BANDS - 1, i + 1)] * fr;
    }
    // soften so the ribbon stays silky instead of spiky
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 0; k < P; k++) tmp[k] = (spec[Math.max(0, k - 1)] + spec[k] * 2 + spec[Math.min(P - 1, k + 1)]) / 4;
      spec.set(tmp);
    }
  }

  function drawCard(L) {
    const g = card.ctx, W = card.w, H = card.h, d = card.dpr;
    if (!W || !H) return;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = L.blend;
    buildSpectrum();

    const LINES = 30;
    const pb = punch();
    const centerAt = (pos) => H * 0.5 + Math.sin(pos * 3.6 + t * 0.6) * H * 0.07 * (1 + pb * 1.2);
    const widthAt = (k, pos) => {
      const env = Math.pow(Math.sin(Math.PI * (0.04 + pos * 0.92)), 0.7);
      return (H * 0.045 + spec[k] * H * 0.34 + pb * H * 0.09) * env * (0.75 + 0.25 * Math.sin(pos * 5 - t * 0.9));
    };

    // soft glow along the ribbon
    g.beginPath();
    for (let k = 0; k < P; k++) {
      const pos = k / (P - 1), x = pos * W, y = centerAt(pos);
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    // stacked soft strokes by default; High quality uses a real blur (costs much more GPU every frame)
    g.lineCap = "round";
    const glowA = 0.1 + lv.level * 0.12, glowW = H * (0.12 + lv.bass * 0.1);
    if (hqGlow) g.filter = `blur(${Math.round(H * 0.06)}px)`;
    for (const [wk, ak] of hqGlow ? [[1, 1]] : [[2.2, 0.22], [1.5, 0.3], [0.9, 0.45]]) {
      g.strokeStyle = rgba(L.cardLine, glowA * ak);
      g.lineWidth = glowW * wk;
      g.stroke();
    }
    g.filter = "none";

    // the silk: many thin lines that twist around each other
    for (let i = 0; i < LINES; i++) {
      const u = i / (LINES - 1);
      const edge = i === 0 || i === LINES - 1;
      g.beginPath();
      for (let k = 0; k < P; k++) {
        const pos = k / (P - 1);
        const x = pos * W;
        const twist = pos * 3.4 + t * 0.55;
        const y = centerAt(pos)
          + widthAt(k, pos) * Math.sin(twist + u * Math.PI)
          + Math.sin(pos * 11 - t * 1.6 + u * 2.4) * H * 0.006 * (1 + lv.high * 4);
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      const a = (edge ? 0.55 : 0.09 + (i % 7 === 3 ? 0.14 : 0)) * (0.75 + lv.level * 0.5) * L.cardAlpha;
      g.strokeStyle = rgba(palette === "album" ? L.cardLine : mix(colorAt(u), WHITE, 0.3), a);
      g.lineWidth = (edge ? 1.5 : 1) * d;
      g.stroke();
    }

    // drifting motes
    for (const m of motes) {
      m.x = (m.x + m.v * 0.0012 * (1 + lv.mid * 2)) % 1;
      const y = (m.y * 0.6 + 0.2) * H + Math.sin(t * 0.8 + m.p) * H * 0.03;
      g.fillStyle = rgba(L.cardLine, (0.12 + lv.high * 0.6) * (0.5 + 0.5 * Math.sin(t * 2.2 + m.p)) * L.cardAlpha);
      const s = m.s * d * (1 + lv.high);
      g.fillRect(m.x * W, y, s, s);
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------------- GPU styles (valley / aurora) ----------------
  function hueShift(c, deg) {
    let [r, g, b] = c.map((v) => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    let h = 0, s2 = 0;
    if (max !== min) {
      const d = max - min;
      s2 = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    h = (h + deg + 360) % 360;
    s2 = Math.max(s2, 0.55);
    const q = l < 0.5 ? l * (1 + s2) : l + s2 - l * s2, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h / 360 + 1 / 3) * 255, f(h / 360) * 255, f(h / 360 - 1 / 3) * 255];
  }
  function hsl(h, s2, l) {
    const q = l < 0.5 ? l * (1 + s2) : l + s2 - l * s2, p = 2 * l - q;
    const f = (x) => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
  }
  // Visualizer colour for position f (0..1) in the chosen palette.
  function colorAt(f) {
    if (palette === "rainbow") return hsl(((t * 0.04 + f * 0.85) % 1 + 1) % 1, 0.9, 0.6);
    if (palette === "custom") return hueShift(custom, f * 50 - 25);
    const p = PALETTES[palette];
    if (!p) { const drift = Math.sin(t * 0.05) * 25; return hueShift(accentShown, -35 + f * 90 + drift); }
    const x = Math.max(0, Math.min(0.999, f)) * (p.length - 1), i = Math.floor(x);
    return mix(p[i], p[Math.min(p.length - 1, i + 1)], x - i);
  }
  function drawGL() {
    GLViz.render({
      bands, bass: Math.min(1, punch()), level: Math.min(1, lv.level + hit.snare * 0.4), time: t, mode: style,
      colA: mix(colorAt(0.45), WHITE, 0.15),
      colB: colorAt(1),
      colC: colorAt(0).map((v) => v * 0.6),
    });
  }
  const GL_STYLES = ["valley", "aurora"];
  const useGL = () => GL_STYLES.includes(style) && !!GLViz && GLViz.ok();

  // ---------------- extra 2D styles ----------------
  const parts = [];
  let lastBeat = 0;
  function bandAt(f) { const x = Math.max(0, Math.min(1, f)) * (BANDS - 7), i = Math.floor(x); return bands[i] * (1 - (x - i)) + bands[i + 1] * (x - i); }
  function draw2D(L) {
    const g = card.ctx, W = card.w, H = card.h, d = card.dpr;
    if (!W || !H) return;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = L.blend;
    const N = 40;
    if (style === "bars" || style === "retro" || style === "mirror") {
      const bw = W / N;
      for (let i = 0; i < N; i++) {
        const f = i / N;
        // kick pushes the low end, snare the middle, hi-hats the top
        const v = Math.min(1, bandAt(f) + hit.kick * 0.2 * Math.max(0, 1 - f * 4) + hit.snare * 0.1 * Math.exp(-Math.pow((f - 0.5) * 5, 2)) + hit.hat * 0.08 * Math.max(0, f * 3 - 2));
        const c = mix(colorAt(f), WHITE, hit.snare * 0.15);
        const h = Math.max(2 * d, v * H * (style === "mirror" ? 0.46 : 0.86));
        if (style === "retro") {
          const seg = 6 * d, gap = 3 * d;
          for (let y = 0; y < h; y += seg + gap) {
            g.fillStyle = rgba(c, 0.35 + 0.65 * (y / H));
            g.fillRect(i * bw + bw * 0.12, H * 0.94 - y - seg, bw * 0.76, seg);
          }
        } else if (style === "mirror") {
          g.fillStyle = rgba(c, 0.9);
          g.fillRect(i * bw + bw * 0.15, H / 2 - h, bw * 0.7, h * 2);
        } else {
          const gr = g.createLinearGradient(0, H, 0, H - h);
          gr.addColorStop(0, rgba(c, 0.25)); gr.addColorStop(1, rgba(mix(c, WHITE, 0.25), 0.95));
          g.fillStyle = gr;
          g.fillRect(i * bw + bw * 0.15, H * 0.94 - h, bw * 0.7, h);
        }
      }
    } else if (style === "circle") {
      const R = Math.min(W, H) * (0.19 + hit.kick * 0.05), cx = W / 2, cy = H / 2, M = 64;
      g.lineCap = "round";
      g.lineWidth = Math.max(2 * d, (Math.PI * 2 * R / M) * 0.55);
      for (let i = 0; i < M; i++) {
        const f = i / M, v = bandAt(Math.abs(f * 2 - 1)), a = f * Math.PI * 2 - Math.PI / 2 + t * 0.1;
        g.strokeStyle = rgba(colorAt(Math.abs(f * 2 - 1)), 0.9);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        g.lineTo(cx + Math.cos(a) * (R + 4 * d + v * Math.min(W, H) * 0.26), cy + Math.sin(a) * (R + 4 * d + v * Math.min(W, H) * 0.26));
        g.stroke();
      }
      g.strokeStyle = rgba(mix(colorAt(0.5), WHITE, hit.snare * 0.6), 0.3 + hit.snare * 0.7);
      g.lineWidth = (2 + hit.snare * 4) * d;
      g.beginPath(); g.arc(cx, cy, R - 6 * d, 0, Math.PI * 2); g.stroke();
    } else if (style === "line") {
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        for (let x = 0; x <= W; x += 3 * d) {
          const f = x / W, env = Math.sin(Math.PI * f);
          const y = H / 2 + Math.sin(f * (14 + k * 5) - t * (3 + k)) * bandAt(f) * H * 0.34 * env * (1 - k * 0.25);
          x ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.strokeStyle = rgba(colorAt(k / 2), 0.9 - k * 0.25);
        g.lineWidth = (2.5 - k * 0.6) * d;
        g.stroke();
      }
    } else if (style === "particles") {
      const cx = W / 2, cy = H / 2;
      const burst = hit.kick > 0.97 ? 30 : hit.snare > 0.97 ? 12 : 0;
      if (burst && t - lastBeat > 0.08) {
        lastBeat = t;
        for (let i = 0; i < burst && parts.length < 400; i++) {
          const a = Math.random() * Math.PI * 2, sp = (1 + Math.random() * 3) * d * (burst > 20 ? 1.4 : 0.8);
          parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, l: 1, c: colorAt(Math.random()), s: (1 + Math.random() * 2.5) * d });
        }
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx * (1 + lv.mid); p.y += p.vy * (1 + lv.mid); p.l -= 0.012;
        if (p.l <= 0) { parts.splice(i, 1); continue; }
        g.fillStyle = rgba(p.c, p.l);
        g.fillRect(p.x, p.y, p.s, p.s);
      }
      if (hit.hat > 0.97) for (let i = 0; i < 4 && parts.length < 400; i++) parts.push({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: -0.3 * d, l: 0.8, c: WHITE, s: 1.5 * d });
      const r = Math.min(W, H) * (0.05 + hit.kick * 0.09 + lv.bass * 0.02);
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r * 2.2);
      gr.addColorStop(0, rgba(colorAt(0.5), 0.8)); gr.addColorStop(1, rgba(colorAt(0.5), 0));
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r * 2.2, 0, Math.PI * 2); g.fill();
    } else if (style === "terrain") {
      const rows = 16;
      for (let r = rows - 1; r >= 0; r--) {
        const depth = r / rows, yb = H * (0.32 + (1 - depth) * 0.6), spread = 0.35 + (1 - depth) * 0.9;
        g.beginPath();
        for (let i = 0; i <= 48; i++) {
          const f = i / 48, x = W / 2 + (f - 0.5) * W * spread;
          const v = bandAt(Math.abs(f * 2 - 1)) * Math.sin(Math.PI * f);
          const y = yb - v * H * 0.22 * (1 - depth * 0.6) - Math.sin(f * 9 + t * 1.5 + r) * H * 0.01;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.strokeStyle = rgba(colorAt(depth), 0.25 + (1 - depth) * 0.7);
        g.lineWidth = d * (1 + (1 - depth));
        g.stroke();
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------------- loop ----------------
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = now - last;
    if (dt < 1000 / fps - 2) return;
    last = now;
    t += Math.min(dt, 50) / 1000;

    for (const k in lv) lv[k] += (target[k] - lv[k]) * (target[k] > lv[k] ? 0.5 : 0.12);
    for (let i = 0; i < BANDS; i++) bands[i] += (bandTarget[i] - bands[i]) * (bandTarget[i] > bands[i] ? 0.45 : 0.1);
    const fall = Math.min(dt, 50) / 16.7;
    hit.kick *= Math.pow(0.84, fall); hit.snare *= Math.pow(0.8, fall); hit.hat *= Math.pow(0.7, fall);
    accentShown = mix(accentShown, accent, 0.03); // smooth colour change between songs

    const L = look();
    const bgDue = now - lastBg >= 1000 / bgFps - 2, vizDue = now - lastViz >= 1000 / vizFps - 2;
    if (bg.on && bgDue) { lastBg = now; drawBg(L); }
    if (card.on && vizDue) { lastViz = now; useGL() ? drawGL() : style === "ribbon" ? drawCard(L) : draw2D(L); }
    if (artLayers.length && !hqDrift && bgDue) { // drifts at the background's frame rate // High quality lets CSS drift it smoothly instead
      const ph = (t % 80) / 40, e = 0.5 - 0.5 * Math.cos(Math.PI * (ph > 1 ? 2 - ph : ph)); // 40 s there, 40 s back
      const tf = `scale(${(1.05 + e * 0.13).toFixed(4)}) rotate(${(e * 4).toFixed(3)}deg)`;
      if (tf !== lastDrift) { lastDrift = tf; for (const a of artLayers) a.style.transform = tf; }
    }
    if (glowEl) {
      // a steady glow that swells with the melody and chords, not the drums
      harmony += ((lv.mid * 0.7 + lv.level * 0.5) - harmony) * 0.04;
      const k = beatGlow ? Math.min(1, harmony * 1.2) : 0;
      glowEl.style.opacity = (beatGlow ? 0.35 + k * 0.6 : 0).toFixed(3);
      glowEl.style.transform = `scale(${(1 + k * 0.05).toFixed(3)})`;
    }
  }

  function update() {
    const want = (bg.on || card.on) && !document.hidden && !paused;
    if (!bg.on) bg.ctx.clearRect(0, 0, bg.w, bg.h);
    if (want && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    if (!want) running = false;
  }

  return {
    feed(p) {
      const k = (v) => Math.min(1, v * gain);
      target.bass = k(p.bass); target.mid = k(p.mid); target.high = k(p.high); target.level = k(p.level);
      if (p.bands) for (let i = 0; i < BANDS && i < p.bands.length; i++) bandTarget[i] = k(p.bands[i]);
      if (p.kick) hit.kick = 1;
      if (p.snare) hit.snare = 1;
      if (p.hat) hit.hat = 1;
    },
    setPalette(name, c) { palette = name; if (c) custom = c; },
    setGain(v) { gain = v; },
    setBgStyle(name) { bgStyle = name || "waves"; },
    setBeatGlow(on) { beatGlow = on; if (!on && glowEl) glowEl.style.opacity = "0"; },
    setPaused(on) { paused = on; update(); },
    colorAt: (f) => colorAt(f),
    setColor(c) { accent = c; },
    setTheme(name) { theme = name; },
    setStyle(name) { style = name; },
    usesGL: useGL,
    setFps({ viz, bg: b }) { vizFps = viz; bgFps = b; fps = Math.max(viz, b); },
    setHQ({ bg, glow, drift }) {
      hqGlow = !!glow;
      if (hqDrift !== !!drift) { hqDrift = !!drift; lastDrift = ""; if (hqDrift) for (const a of artLayers) a.style.transform = ""; }
      const scale = bg ? 1 : 0.5;
      if (scale !== BG_SCALE) { BG_SCALE = scale; sizeBg(); }
    },
    configure({ background, visualizer }) { bg.on = background; card.on = visualizer; update(); },
    update,
  };
})();
