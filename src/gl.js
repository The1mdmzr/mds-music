// GPU visualizer in the style of the PS3 music visualizer: glowing light that smears and trails.
// Renders at half resolution into a feedback buffer (cheap, and the softness is the look).
const GLViz = (() => {
  const canvas = document.getElementById("vizGL");
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false });
  if (!gl) return null;

  const VS = `attribute vec2 a; varying vec2 vUv; void main(){ vUv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;

  const SCENE = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uHist;
uniform sampler2D uPrev;
uniform vec2 uRes;
uniform float uTime, uHead, uBass, uLevel, uMode;
uniform vec3 uColA, uColB, uColC;

// f: 0 = low frequencies, 1 = high. age: 0 = now, 1 = ~2 seconds ago.
float hist(float f, float age) {
  return texture2D(uHist, vec2(clamp(f, 0.0, 1.0) * 0.96 + 0.02, uHead - clamp(age, 0.0, 0.97))).r;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

// Flying through a valley whose walls are the spectrum (low end on the outside walls).
vec3 valley(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p.x *= uRes.x / uRes.y;
  vec3 ro = vec3(0.0, 1.65, 0.0);
  vec3 rd = normalize(vec3(p.x, p.y - 0.24, 1.45));
  vec3 col = vec3(0.0);
  float t = 0.35;
  for (int i = 0; i < 44; i++) {
    vec3 q = ro + rd * t;
    float z = q.z / 16.0;
    if (z > 1.0) break;
    // one rolling landscape: bass in the middle, higher notes out to the sides
    float ax = abs(q.x);
    float s = hist(clamp(ax / 6.0, 0.0, 1.0), z);
    float n = noise(vec2(q.x * 1.1, q.z * 0.8 - uTime * 1.2)) * 0.22;
    float h = s * 1.15 * (0.55 + uBass * 0.55) + n - 0.1;
    float d = q.y - h;
    float fog = exp(-z * 2.4);
    vec3 c = mix(uColA, uColB, clamp(s * 1.3 + n, 0.0, 1.0));
    col += c * exp(-abs(d) * 7.0) * fog * (0.015 + s * 0.11);
    if (d < 0.0) { col += c * fog * (0.015 + s * 0.22) + vec3(1.0) * fog * s * s * s * 0.25; break; }
    t += clamp(d * 0.45, 0.06, 0.6);
  }
  float up = clamp(p.y * 0.7 + 0.45, 0.0, 1.0);
  col += uColC * (0.03 + 0.22 * (1.0 - up)) * (0.8 + uLevel * 0.4);
  return col;
}

// Soft bands of smeared light drifting sideways, lit up by the spectrum.
vec3 aurora(vec2 uv) {
  vec3 col = mix(uColC * 0.55, uColC * 0.1, uv.y);
  for (int l = 0; l < 5; l++) {
    float fl = float(l);
    float s = hist(uv.x * 0.85 + 0.05, fl * 0.05);
    float n = fbm(vec2(uv.x * 2.2 - uTime * (0.08 + fl * 0.025), fl * 3.7 + uTime * 0.035));
    float y = 0.28 + fl * 0.1 + (n - 0.5) * 0.38 + s * 0.12;
    float d = uv.y - y;
    float w = mix(0.0015, 0.012, s) + 0.002;
    vec3 c = mix(uColA, uColB, fract(fl * 0.41 + n * 0.8));
    col += c * exp(-d * d / w) * (0.12 + s * 0.75);
    col += vec3(1.0) * exp(-d * d / (w * 0.05)) * s * 0.5;
  }
  return col;
}

void main() {
  bool isValley = uMode < 0.5;
  vec3 scene = isValley ? valley(vUv) : aurora(vUv);
  scene = 1.0 - exp(-scene * 1.7);
  // feedback: last frame, pulled outward (valley) or sideways (aurora) -> light trails
  vec2 puv = (vUv - 0.5) * (isValley ? 0.982 : 0.994) + 0.5;
  vec3 prev = texture2D(uPrev, puv).rgb;
  vec3 c = max(scene, prev * 0.94);
  c = mix(c, scene, 0.16);
  gl_FragColor = vec4(c, 1.0);
}`;

  const BLIT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  float v = smoothstep(1.15, 0.35, length(vUv - 0.5) * 1.35);
  gl_FragColor = vec4(c * mix(0.7, 1.0, v), 1.0);
}`;

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  let scene, blit;
  try { scene = program(SCENE); blit = program(BLIT); } catch (e) { console.error("visualizer shader:", e); return null; }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // spectrum history: 64 frequencies x 128 frames, used as a ring buffer
  const HW = 64, HT = 128;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const hist = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, hist);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, HW, HT, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(HW * HT));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const rowData = new Uint8Array(HW);
  let row = 0;

  function target(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb, w, h };
  }
  let targets = null, ping = 0, cssW = 0, cssH = 0;

  new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    cssW = Math.max(2, Math.round(r.width));
    cssH = Math.max(2, Math.round(r.height));
  }).observe(canvas);

  function ensureSize() {
    if (!cssW) return false;
    if (canvas.width !== cssW || canvas.height !== cssH) { canvas.width = cssW; canvas.height = cssH; }
    const w = Math.max(2, Math.round(cssW * 0.5)), h = Math.max(2, Math.round(cssH * 0.5));
    if (!targets || targets[0].w !== w || targets[0].h !== h) {
      if (targets) for (const t of targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
      targets = [target(w, h), target(w, h)];
    }
    return true;
  }

  // bands: 48 values 0..1 (low -> high). colors: arrays of 0..255.
  function render({ bands, bass, level, time, colA, colB, colC, mode }) {
    if (gl.isContextLost() || !ensureSize()) return;

    for (let k = 0; k < HW; k++) {
      const f = Math.pow(k / (HW - 1), 1.2) * (bands.length - 4);
      const i = Math.floor(f), fr = f - i;
      const v = bands[i] * (1 - fr) + bands[Math.min(bands.length - 1, i + 1)] * fr;
      rowData[k] = Math.min(255, Math.max(0, Math.pow(v, 1.3) * 290));
    }
    row = (row + 1) % HT;
    gl.bindTexture(gl.TEXTURE_2D, hist);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, HW, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, rowData);

    const src = targets[ping], dst = targets[1 - ping];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.useProgram(scene.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hist);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.tex);
    const u = scene.u;
    gl.uniform1i(u.uHist, 0);
    gl.uniform1i(u.uPrev, 1);
    gl.uniform2f(u.uRes, dst.w, dst.h);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uHead, (row + 0.5) / HT);
    gl.uniform1f(u.uBass, bass);
    gl.uniform1f(u.uLevel, level);
    gl.uniform1f(u.uMode, mode === "aurora" ? 1 : 0);
    gl.uniform3f(u.uColA, colA[0] / 255, colA[1] / 255, colA[2] / 255);
    gl.uniform3f(u.uColB, colB[0] / 255, colB[1] / 255, colB[2] / 255);
    gl.uniform3f(u.uColC, colC[0] / 255, colC[1] / 255, colC[2] / 255);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(blit.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(blit.u.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ping = 1 - ping;
  }

  // If the graphics driver resets (sleep, driver update, a game grabbing the GPU) everything above
  // is gone, so the 2D styles take over until Sonquell restarts instead of a black box.
  let lost = false;
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; window.dispatchEvent(new Event("vizgl-lost")); });

  return { render, ok: () => !lost };
})();
