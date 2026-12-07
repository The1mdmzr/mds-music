// Startup logo animation (about 3 seconds), drawn live so it's sharp at any window size.
// Click or press any key to skip. Turned off in Settings > Appearance > Startup animation.
const Splash = (() => {
  const SVG = `
<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="100%" height="100%">
<defs>
<radialGradient id="spBg" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#2a1550"/><stop offset=".45" stop-color="#120926"/><stop offset="1" stop-color="#05030b"/></radialGradient>
<radialGradient id="spTbg" cx="30%" cy="20%" r="95%"><stop offset="0" stop-color="#2a1550"/><stop offset=".55" stop-color="#140a2a"/><stop offset="1" stop-color="#07040f"/></radialGradient>
<linearGradient id="spSheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="spG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b7bff"/><stop offset="1" stop-color="#d46cff"/></linearGradient>
<linearGradient id="spQ" gradientUnits="userSpaceOnUse" x1="-40" y1="-40" x2="60" y2="80"><stop offset="0" stop-color="#ff8fc4"/><stop offset="1" stop-color="#ff5f9e"/></linearGradient>
<linearGradient id="spW" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2fd9ff" stop-opacity="0"/><stop offset=".2" stop-color="#2fd9ff"/><stop offset=".8" stop-color="#4dffd2"/><stop offset="1" stop-color="#4dffd2" stop-opacity="0"/></linearGradient>
<linearGradient id="spWordFill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b79bff"/><stop offset=".55" stop-color="#e48dff"/><stop offset="1" stop-color="#ff8fc4"/></linearGradient>
<filter id="spGlow" filterUnits="userSpaceOnUse" x="-600" y="-600" width="1800" height="1800"><feGaussianBlur id="spGb" stdDeviation="10" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="spShadow" filterUnits="userSpaceOnUse" x="-600" y="-600" width="1800" height="1800"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="spBig" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
<clipPath id="spTileClip"><rect x="16" y="16" width="480" height="480" rx="112"/></clipPath>
<clipPath id="spWordClip"><rect id="spWordRect" x="0" y="0" width="0" height="1080"/></clipPath>
</defs>
<rect width="1920" height="1080" fill="url(#spBg)"/>
<circle id="spHalo" cx="960" cy="540" r="300" fill="#b36bff" filter="url(#spBig)" opacity="0"/>
<g id="spIcon">
 <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#spTbg)"/>
 <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#spSheen)"/>
 <rect x="17.5" y="17.5" width="477" height="477" rx="110.5" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3"/>
 <g clip-path="url(#spTileClip)">
  <g filter="url(#spGlow)" fill="none" stroke="url(#spW)" stroke-linecap="round" stroke-width="9" opacity=".5"><path id="spWave" pathLength="1" d=""/></g>
  <g transform="translate(-14 -40) scale(0.86)" fill="none" stroke-linecap="round">
   <path class="spS" pathLength="1" stroke="#000" stroke-width="66" d="M346 158c-18-28-52-44-92-44-52 0-88 28-88 66 0 82 184 52 184 136 0 40-40 62-92 62-42 0-78-16-96-46"/>
   <path class="spS" pathLength="1" stroke="#07040f" stroke-width="58" d="M346 158c-18-28-52-44-92-44-52 0-88 28-88 66 0 82 184 52 184 136 0 40-40 62-92 62-42 0-78-16-96-46"/>
  </g>
  <g transform="translate(-14 -40) scale(0.86)" filter="url(#spGlow)" fill="none" stroke="url(#spG)" stroke-linecap="round" stroke-width="46">
   <path class="spS" pathLength="1" d="M346 158c-18-28-52-44-92-44-52 0-88 28-88 66 0 82 184 52 184 136 0 40-40 62-92 62-42 0-78-16-96-46"/>
  </g>
  <g id="spQg"><g transform="translate(318 316) skewX(-12) scale(1.05 0.82)">
   <g fill="none" stroke="#000" stroke-opacity=".7" stroke-width="44" stroke-linecap="round" filter="url(#spShadow)" transform="translate(0 14)"><circle r="38"/><path d="M38 -36v96c0 30 16 42 44 36"/></g>
   <g fill="none" stroke="#07040f" stroke-width="48" stroke-linecap="round"><circle r="38"/><path d="M38 -36v96c0 30 16 42 44 36"/></g>
   <g fill="none" stroke="url(#spQ)" stroke-width="28" stroke-linecap="round" filter="url(#spGlow)"><circle r="38"/><path d="M38 -36v96c0 30 16 42 44 36"/></g>
  </g></g>
 </g>
</g>
<g clip-path="url(#spWordClip)"><text id="spWord" x="0" y="0" fill="url(#spWordFill)" font-size="150" font-weight="800" letter-spacing="-2" dominant-baseline="central" style="font-family:'Segoe UI Variable Display','Segoe UI',system-ui,sans-serif">Sonquell</text></g>
</svg>`;

  const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const seg = (t, a, b) => cl((t - a) / (b - a));
  const out = (x) => 1 - Math.pow(1 - x, 3);
  const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const back = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const SIZE = 520, LENGTH = 3.0;

  function play() {
    return new Promise((resolve) => {
      try { run(resolve); } catch { document.querySelector(".splash")?.remove(); resolve(); }
    });
  }
  function run(resolve) {
    {
      const el = document.createElement("div");
      el.className = "splash";
      el.innerHTML = SVG;
      document.body.append(el);
      const q = (id) => el.querySelector("#" + id);
      const icon = q("spIcon"), wave = q("spWave"), gb = q("spGb"), halo = q("spHalo"), qg = q("spQg");
      const word = q("spWord"), wordRect = q("spWordRect"), strokes = el.querySelectorAll(".spS");
      const ww = word.getComputedTextLength() || 620;
      const total = SIZE + 60 + ww, finalX = (1920 - total) / 2;
      let start = null, done = false;

      function render(t) {
        const s = 0.55 + 0.45 * back(seg(t, 0, 0.5));
        const m = io(seg(t, 1.55, 2.15));
        const cx = 960 + (finalX + SIZE / 2 - 960) * m, sc = (SIZE / 512) * s;
        icon.setAttribute("transform", `translate(${cx - 256 * sc} ${540 - 256 * sc}) scale(${sc})`);
        icon.setAttribute("opacity", out(seg(t, 0, 0.25)));
        const wd = out(seg(t, 0.12, 0.8)), amp = 1 + 0.35 * Math.sin(t * 7) * seg(t, 0.8, 1.2);
        let d = "";
        for (let x = 20; x <= 492; x += 6) {
          const f = (x - 20) / 472, y = 256 + Math.sin(f * Math.PI * 5 + t * 3) * 60 * amp * Math.sin(Math.PI * f);
          d += (x === 20 ? "M" : "L") + x + " " + y.toFixed(1);
        }
        wave.setAttribute("d", d);
        wave.style.strokeDasharray = "1"; wave.style.strokeDashoffset = String(1 - wd);
        const sd = io(seg(t, 0.35, 1.15));
        strokes.forEach((p) => { p.style.strokeDasharray = "1"; p.style.strokeDashoffset = String(1 - sd); });
        const flash = Math.exp(-Math.pow((t - 1.2) / 0.18, 2));
        gb.setAttribute("stdDeviation", (10 + flash * 14).toFixed(2));
        halo.setAttribute("opacity", (0.18 * out(seg(t, 0.2, 1)) + 0.25 * flash).toFixed(3));
        halo.setAttribute("cx", cx);
        const qa = seg(t, 1.0, 1.42), qs = 1 + (1 - back(qa)) * 0.8;
        qg.setAttribute("opacity", out(cl(qa * 2.5)));
        qg.setAttribute("transform", `translate(340 360) scale(${qs}) rotate(${(1 - out(qa)) * -25}) translate(-340 -360)`);
        const r = out(seg(t, 2.1, 2.75)), wx = finalX + SIZE + 60 - 30 * (1 - r);
        word.setAttribute("x", wx); word.setAttribute("y", 540); word.setAttribute("opacity", r);
        wordRect.setAttribute("x", wx); wordRect.setAttribute("width", (ww + 40) * r);
      }
      function finish() {
        if (done) return;
        done = true;
        removeEventListener("keydown", finish);
        el.classList.add("out");
        setTimeout(() => { el.remove(); resolve(); }, 450);
      }
      function frame(now) {
        if (done) return;
        if (start === null) start = now;
        const t = (now - start) / 1000;
        render(Math.min(t, LENGTH));
        if (t >= LENGTH + 0.35) return finish();
        requestAnimationFrame(frame);
      }
      el.addEventListener("click", finish);
      addEventListener("keydown", finish);
      render(0);
      requestAnimationFrame(frame);
      setTimeout(finish, 6000); // never get stuck on screen
    }
  }
  return { play };
})();
