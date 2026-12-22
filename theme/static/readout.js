// Home page: dispersive readout of a qubit, one measurement at a time. Units: κ = 1.
//
// Field:   dα/dt = -iε - (1/2 ± iχ)α while the drive is on, + for |1⟩ and - for |0⟩.
// Signal:  dr = √η 2Re(α) dt + dW, with α the field of the state the qubit turns out to be in.
// Update:  Bayes' rule on r gives P(|1⟩). The resonator is then in the mixture
//          W = P(|0⟩) W[α₀] + P(|1⟩) W[α₁], which is what the landscape shows.
(() => {
  const canvas = document.getElementById('field');
  if (!canvas) return;
  const PHOTONS = 7, ETA = .2;                  // photons in the steady state, detector efficiency
  const TON = 6, TOFF = 4, TREADY = .9;         // drive on, resonator emptying, pause before the next run
  const DT = .01, SPEED = 1.1, KEEP = 60;       // time step, κt per second, runs kept in the graph

  // Physics -----------------------------------------------------------------
  function field(chi, t) {
    const l2 = .25 + chi * chi, eps = Math.sqrt(PHOTONS * l2), ar = -eps * chi / l2, ai = -eps * .5 / l2;
    const on = Math.min(t, TON), e = Math.exp(-on / 2), ur = 1 - e * Math.cos(chi * on), ui = e * Math.sin(chi * on);
    const a = [ar * ur - ai * ui, ar * ui + ai * ur];
    if (t <= TON) return a;
    const k = Math.exp(-(t - TON) / 2), c = k * Math.cos(chi * (t - TON)), s = -k * Math.sin(chi * (t - TON));
    return [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  let chi = .5, prep = .5;                      // coupling, and P(|1⟩) of the state prepared
  let t, llr, truth, p1, run, before = .5, rest = 0, runs = [], tally = [0, 0];
  function start() { t = -TREADY; llr = 0; truth = Math.random() < prep ? 1 : 0; before = p1 ?? prep; rest = 1; p1 = prep; run = []; }
  function step() {
    t += DT;
    if (t <= 0) return;
    if (t <= TON) {
      const m0 = 2 * field(-chi, t)[0], m1 = 2 * field(chi, t)[0];
      const dr = Math.sqrt(ETA) * (truth ? m1 : m0) * DT + Math.sqrt(DT) * gauss();
      llr += Math.sqrt(ETA) * (m1 - m0) * dr - ETA * (m1 * m1 - m0 * m0) / 2 * DT;
      if (prep > 0 && prep < 1) p1 = 1 / (1 + (1 - prep) / prep * Math.exp(-llr));
      run.push(p1);
      if (t + DT > TON) { tally[p1 > .5 ? 1 : 0]++; runs.push(run); if (runs.length > KEEP) runs.shift(); }
    } else if (t > TON + TOFF) start();
  }
  const reset = () => { runs = []; tally = [0, 0]; p1 = prep; start(); rest = 0; };
  if (window.__test) window.__readout = { field, step, start, reset, set: (c, p) => { chi = c; prep = p; reset(); }, get: () => ({ t, p1, truth, run, tally }), TON };

  // The landscape -------------------------------------------------------------
  const L = 5.4, N = 200, RDBU = ['67001F', 'B2182B', 'D6604D', 'F4A582', 'FDDBC7', 'F7F7F7', 'D1E5F0', '92C5DE', '4393C3', '2166AC', '053061']
    .map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255));
  const INK = '#0A1A2C', BLUE = '#2166AC', RED = '#B2182B', FONT = '"STIX Two Text","Times New Roman",serif';
  const wideScreen = () => innerWidth > 1000;
  // The path of the field for each qubit state: solid while the resonator fills, dashed while it empties
  function paths(size) {
    const c = Object.assign(document.createElement('canvas'), { width: size, height: size }), g = c.getContext('2d'), k = size / (2 * L);
    g.lineWidth = size / 280;
    for (const [s, color] of [[-1, BLUE], [1, RED]]) for (const [a, b, dash] of [[0, TON, []], [TON, TON + TOFF, [size / 140, size / 140]]]) {
      g.beginPath(); g.strokeStyle = color; g.setLineDash(dash);
      for (let i = 0; i <= 200; i++) { const p = field(s * chi, a + (b - a) * i / 200); g.lineTo(size / 2 + Math.SQRT2 * p[0] * k, size / 2 - Math.SQRT2 * p[1] * k); }
      g.stroke();
    }
    return c;
  }
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  let draw, newPaths = true;
  if (gl) {
    const vs = `#version 300 es
      uniform mat4 view; uniform vec2 shift, weight; uniform vec4 at; in vec2 xp; out vec3 f; out vec2 q; out float d;
      void main(){
        vec2 a=xp-at.xy, b=xp-at.zw; float A=weight.x*exp(-dot(a,a)), B=weight.y*exp(-dot(b,b));
        q=xp; d=A-B; f=vec3(A+B, -2.*a*A-2.*b*B);
        vec4 c=view*vec4(xp.x, f.x*3.1, -xp.y, 1.); c.xy+=shift*c.w; gl_Position=c;
      }`;
    const fs = `#version 300 es
      precision highp float; uniform vec3 map[11]; uniform sampler2D paths; in vec3 f; in vec2 q; in float d; out vec4 color;
      vec3 rdbu(float w){ float t=clamp(w*.5+.5,0.,1.)*10.; int i=int(min(floor(t),9.)); return mix(map[i],map[i+1],t-float(i)); }
      float line(float v, float width){ float w=fwidth(v); return (1.-smoothstep(width-.6,width+.6,abs(fract(v-.5)-.5)/max(w,1e-5)))*(1.-smoothstep(.2,.6,w)); }
      void main(){
        float on=smoothstep(.02,.12,f.x), r=length(q)/${L.toFixed(2)};
        vec3 n=normalize(vec3(-f.y*3.1,1.,f.z*3.1)), sun=normalize(vec3(-.55,.75,.35));
        vec3 c=rdbu(sign(d)*pow(abs(d),.7));
        c*=mix(1., .74+.36*max(dot(n,sun),0.), on);
        c=mix(c, c*.62, .5*line(f.x*8.,.55)*on);
        float grid=max(line(q.x,.45),line(q.y,.45)), axes=max(1.-smoothstep(.4,1.4,abs(q.x)/fwidth(q.x)),1.-smoothstep(.4,1.4,abs(q.y)/fwidth(q.y)));
        c=mix(c, vec3(.04,.10,.17), (.13*grid+.3*axes)*(1.-smoothstep(.62,.98,r))*(1.-.75*on));
        vec4 p=texture(paths, vec2(q.x,-q.y)/${(2 * L).toFixed(2)}+.5);
        c=mix(c, p.rgb/max(p.a,.001), p.a*(1.-.6*on));
        color=vec4(mix(c, map[5], smoothstep(.86,1.,r)),1.);
      }`;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    const xp = new Float32Array(N * N * 2), index = new Uint32Array((N - 1) ** 2 * 6), h = 2 * L / (N - 1);
    for (let i = 0, k = 0; i < N; i++) for (let j = 0; j < N; j++) {
      xp.set([-L + i * h, -L + j * h], 2 * (i * N + j));
      if (i < N - 1 && j < N - 1) { const a = i * N + j; index.set([a, a + 1, a + N, a + 1, a + N + 1, a + N], k); k += 6; }
    }
    const loc = gl.getAttribLocation(prog, 'xp');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, xp, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    const U = Object.fromEntries(['map', 'view', 'shift', 'weight', 'at'].map(n => [n, gl.getUniformLocation(prog, n)]));
    gl.uniform3fv(U.map, RDBU.flat());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.DEPTH_TEST); gl.clearColor(...RDBU[5], 1);

    draw = (a, b, p, az, el) => {
      const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
      if (!w || !H) return;
      if (canvas.width !== w || canvas.height !== H) { canvas.width = w; canvas.height = H; }
      if (newPaths) { newPaths = false; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paths(1400)); gl.generateMipmap(gl.TEXTURE_2D); }
      const wide = wideScreen(), ar = w / H, near = 5, far = 60;
      const size = wide ? Math.min(.62 * ar, 1.0) : Math.min(ar * 1.02, 1.12), dist = 26, fl = dist * size / L * .92, up = .7;
      const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
      const R = [[ca, 0, -sa], [-sa * se, ce, -ca * se], [sa * ce, se, ca * ce]], v = new Float32Array(16);
      const ty = -R[1][1] * up, tz = -R[2][1] * up - dist, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
      for (let c = 0; c < 3; c++) v.set([R[0][c] * fl / ar, R[1][c] * fl, R[2][c] * A, -R[2][c]], 4 * c);
      v[13] = ty * fl; v[14] = tz * A + B; v[15] = -tz;
      gl.viewport(0, 0, w, H); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(U.view, false, v);
      gl.uniform2f(U.shift, wide ? .39 : 0, wide ? .27 : .04);
      gl.uniform4f(U.at, ...[...a, ...b].map(x => x * Math.SQRT2));
      gl.uniform2f(U.weight, 1 - p, p);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
    };
  } else {  // no WebGL: the same field, seen from above
    const c2 = canvas.getContext('2d'), M = 160, off = Object.assign(document.createElement('canvas'), { width: M, height: M }), o2 = off.getContext('2d'), im = o2.createImageData(M, M);
    let lines;
    draw = (a, b, p) => {
      canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
      if (newPaths) { newPaths = false; lines = paths(900); }
      const G = (x, y, c) => Math.exp(-((x - Math.SQRT2 * c[0]) ** 2) - (y - Math.SQRT2 * c[1]) ** 2);
      for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
        const x = -L + 2 * L * (i + .5) / M, y = L - 2 * L * (j + .5) / M, A = (1 - p) * G(x, y, a), B = p * G(x, y, b), d = A - B;
        const v = Math.min(9.999, (Math.sign(d) * Math.abs(d) ** .7 * .5 + .5) * 10), k = Math.floor(v), dim = 1 - .18 * Math.min(A, B) / .5, o = 4 * (j * M + i);
        for (let c = 0; c < 3; c++) im.data[o + c] = 255 * dim * (RDBU[k][c] + (RDBU[k + 1][c] - RDBU[k][c]) * (v - k));
        im.data[o + 3] = 255;
      }
      o2.putImageData(im, 0, 0);
      const wide = wideScreen(), s = Math.min(canvas.width * (wide ? .42 : 1), canvas.height * (wide ? .72 : 1)), x = wide ? canvas.width * .5 : (canvas.width - s) / 2;
      c2.fillStyle = '#F7F7F7'; c2.fillRect(0, 0, canvas.width, canvas.height);
      c2.drawImage(off, x, 0, s, s); c2.drawImage(lines, x, 0, s, s);
    };
  }

  // The graph: P(|1⟩) against time, one line per run, and how many times each result came up ------
  const graph = document.getElementById('runs'), g = graph.getContext('2d'), old = document.createElement('canvas'), og = old.getContext('2d');
  let drawn = '';
  function plot() {
    const W = graph.clientWidth, H = graph.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (!W) return;
    for (const c of [graph, old]) if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); drawn = ''; }
    const l = 46, top = 8, w = W - l - 44, h = H - top - 46, X = v => l + v / TON * w, Y = v => top + h * (1 - (v + .05) / 1.1);
    const trace = (c, r, color, width) => {
      c.beginPath(); for (let i = 0; i < r.length; i += 3) c.lineTo(X((i + 1) * DT), Y(r[i]));
      c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.stroke();
    };
    const key = `${tally} ${chi} ${prep}`;
    if (key !== drawn) { // finished runs change rarely, so they are drawn once
      drawn = key;
      og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, W, H);
      for (const r of runs) trace(og, r, r.at(-1) > .5 ? RED + '3A' : BLUE + '3A', 1.25);
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, graph.width, graph.height); g.drawImage(old, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    trace(g, run, INK, 2.25);
    g.strokeStyle = g.fillStyle = INK; g.lineWidth = 1.25; g.strokeRect(l, top, w, h); g.beginPath();
    for (let v = 1; v < TON; v++) { g.moveTo(X(v), top + h); g.lineTo(X(v), top + h - 5); }
    for (const v of [0, 1]) { g.moveTo(l, Y(v)); g.lineTo(l + 5, Y(v)); }
    g.stroke();
    g.font = `15px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'top';
    for (let v = 0; v <= TON; v++) g.fillText(v, X(v), top + h + 6);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    for (const v of [0, 1]) g.fillText(v, l - 8, Y(v));
    g.textAlign = 'left'; g.font = `600 17px ${FONT}`;
    for (const v of [0, 1]) { g.fillStyle = v ? RED : BLUE; g.fillText(tally[v], l + w + 8, Y(v)); }
    g.fillStyle = INK; g.font = `italic 17px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillText('κt', l + w / 2, H - 5);
    g.save(); g.translate(16, top + h / 2); g.rotate(-Math.PI / 2); g.fillText('P(|1⟩)', 0, 0); g.restore();
  }

  // Controls ------------------------------------------------------------------
  const box = document.querySelector('.controls'), words = JSON.parse(box.dataset.words), locale = document.documentElement.lang === 'fr' ? 'fr-CA' : 'en-CA';
  const state = document.getElementById('state'), play = document.getElementById('play'), slider = document.getElementById('chi'), value = document.getElementById('chi-value');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let az = -.3, el = .72, playing = !calm, visible = true, last = 0, due = 0, frame = 0;

  const kick = () => { if (!frame) frame = requestAnimationFrame(tick); };
  function show() {
    // Between two runs, whatever is left of the field and of the last result fades away
    const k = t < 0 ? Math.min(1, (t + TREADY) / .6) : 1, now = t < 0 ? TON + TOFF : t, size = t < 0 ? rest * (1 - k) : 1;
    const at = x => field(x, now).map(v => v * size);
    draw(at(-chi), at(chi), before + (p1 - before) * k, az, el);
    plot();
    const text = t < 0 ? words.ready : t < TON ? words.measuring : words.result + ' ' + (p1 > .5 ? 1 : 0);
    if (state.textContent !== text) state.textContent = text;
  }
  function tick(now) {
    frame = 0;
    const dt = Math.min(.05, (now - last) / 1000 || 0);
    last = now;
    if (playing) for (due += dt * SPEED / DT; due >= 1; due--) step();
    show();
    if (playing && visible) kick();
  }
  // Where a still picture says the most: a few runs done, and the next one undecided
  function still() {
    for (let i = 0; i < 60; i++) {
      do step(); while (t > 0);
      while (t < 1.9) step();
      if (i >= 24 && (prep !== .5 || Math.abs(p1 - .5) < .2)) break;
    }
  }
  const again = () => { reset(); t = 0; if (!playing) still(); kick(); };
  const setPlay = on => { playing = on; play.textContent = on ? words.pause : words.play; kick(); };
  play.addEventListener('click', () => setPlay(!playing));
  const label = () => { value.textContent = chi.toLocaleString(locale, { minimumFractionDigits: 2 }); };
  slider.addEventListener('input', () => { chi = +slider.value; newPaths = true; label(); again(); });
  const states = [...box.querySelectorAll('[data-prep]')];
  for (const b of states) b.addEventListener('click', () => { prep = +b.dataset.prep; for (const x of states) x.setAttribute('aria-pressed', x === b); again(); });

  let grab = null;
  canvas.addEventListener('pointerdown', e => { grab = [e.clientX, e.clientY, az, el]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!grab) return;
    az = grab[2] + (e.clientX - grab[0]) * .006;
    el = Math.max(.12, Math.min(1.57, grab[3] + (e.clientY - grab[1]) * .005));
    kick();
  });
  for (const x of ['pointerup', 'pointercancel']) canvas.addEventListener(x, () => { grab = null; });
  for (const c of [canvas, graph]) new ResizeObserver(kick).observe(c);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(canvas);
  document.fonts?.ready.then(kick);
  chi = +slider.value; // some browsers restore it after a reload
  label(); setPlay(playing); again();
})();
