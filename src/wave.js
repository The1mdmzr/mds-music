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
  let fps = 60, running = false, last = 0, t = 0;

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
  function sizeBg() { bg.w = bg.canvas.width = innerWidth; bg.h = bg.canvas.height = innerHeight; }
  addEventListener("resize", sizeBg);
  sizeBg();

  function drawBg(L) {
    const g = bg.ctx, W = bg.w, H = bg.h;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = L.blend;
    const energy = 0.55 + lv.bass * 1.2 + lv.level * 0.5;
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
      g.fillRect(s.x * W, s.y * H + Math.sin(t + s.p) * 12, 2, 2);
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
    const centerAt = (pos) => H * 0.5 + Math.sin(pos * 3.6 + t * 0.6) * H * 0.07 * (1 + lv.bass * 1.2);
    const widthAt = (k, pos) => {
      const env = Math.pow(Math.sin(Math.PI * (0.04 + pos * 0.92)), 0.7);
      return (H * 0.045 + spec[k] * H * 0.34 + lv.bass * H * 0.05) * env * (0.75 + 0.25 * Math.sin(pos * 5 - t * 0.9));
    };

    // soft glow along the ribbon
    g.beginPath();
    for (let k = 0; k < P; k++) {
      const pos = k / (P - 1), x = pos * W, y = centerAt(pos);
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.filter = `blur(${Math.round(H * 0.06)}px)`;
    g.strokeStyle = rgba(L.cardLine, 0.1 + lv.level * 0.12);
    g.lineWidth = H * (0.12 + lv.bass * 0.1);
    g.lineCap = "round";
    g.stroke();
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
      g.strokeStyle = rgba(L.cardLine, a);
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
  function drawGL() {
    const drift = Math.sin(t * 0.05) * 25; // slow colour drift, like the console
    const a = hueShift(accentShown, drift);
    GLViz.render({
      bands, bass: lv.bass, level: lv.level, time: t, mode: style,
      colA: mix(a, WHITE, 0.15),
      colB: hueShift(accentShown, 55 + drift),
      colC: hueShift(accentShown, -35 + drift).map((v) => v * 0.6),
    });
  }
  const useGL = () => style !== "ribbon" && !!GLViz;

  // ---------------- loop ----------------
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = now - last;
    if (dt < 1000 / fps - 2) return;
    last = now;
    t += Math.min(dt, 50) / 1000;

    for (const k in lv) lv[k] += (target[k] - lv[k]) * (target[k] > lv[k] ? 0.3 : 0.07);
    for (let i = 0; i < BANDS; i++) bands[i] += (bandTarget[i] - bands[i]) * (bandTarget[i] > bands[i] ? 0.35 : 0.08);
    accentShown = mix(accentShown, accent, 0.03); // smooth colour change between songs

    const L = look();
    if (bg.on) drawBg(L);
    if (card.on) useGL() ? drawGL() : drawCard(L);
  }

  function update() {
    const want = (bg.on || card.on) && !document.hidden;
    if (!bg.on) bg.ctx.clearRect(0, 0, bg.w, bg.h);
    if (want && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    if (!want) running = false;
  }

  return {
    feed(p) {
      target.bass = p.bass; target.mid = p.mid; target.high = p.high; target.level = p.level;
      if (p.bands) for (let i = 0; i < BANDS && i < p.bands.length; i++) bandTarget[i] = p.bands[i];
    },
    setColor(c) { accent = c; },
    setTheme(name) { theme = name; },
    setStyle(name) { style = name; },
    usesGL: useGL,
    setFps(n) { fps = n; },
    configure({ background, visualizer }) { bg.on = background; card.on = visualizer; update(); },
    update,
  };
})();
