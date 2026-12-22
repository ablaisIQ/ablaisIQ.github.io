// FIG. 1: the Wigner function of a Kerr resonator, computed from its Schrödinger equation.
//
// State:   |ψ(t)⟩ = Σ cₙ exp(-iθ n(n-1)/2) |n⟩,  θ = Kt,  cₙ those of a coherent state.
// Wigner:  W(x,p) = (1/π) ∫ ψ*(x+y) ψ(x-y) exp(2ipy) dy
// Losing a photon applies a. Since a·f(n) = f(n+1)·a, it turns |β⟩ into |β exp(-iθ)⟩.
(() => {
  const canvas = document.getElementById('wigner');
  if (!canvas) return;
  const NBAR = 5, FOCK = 26, N = 160, L = 5.4, STEP = 3, REACH = 33;
  const h = 2 * L / (N - 1), PAD = STEP * REACH, M = N + 2 * PAD, dy = STEP * h;

  // Oscillator eigenfunctions on a grid wide enough for x ± y
  const phi = Array.from({ length: FOCK }, () => new Float64Array(M));
  for (let i = 0; i < M; i++) {
    const x = -L + (i - PAD) * h;
    phi[0][i] = Math.PI ** -0.25 * Math.exp(-x * x / 2);
    phi[1][i] = Math.SQRT2 * x * phi[0][i];
    for (let n = 2; n < FOCK; n++) phi[n][i] = Math.sqrt(2 / n) * x * phi[n - 1][i] - Math.sqrt((n - 1) / n) * phi[n - 2][i];
  }
  const amp = new Float64Array(FOCK);
  amp[0] = Math.exp(-NBAR / 2);
  for (let n = 1; n < FOCK; n++) amp[n] = amp[n - 1] * Math.sqrt(NBAR / n);
  const cos = new Float32Array(N * REACH), sin = new Float32Array(N * REACH);
  for (let k = 0; k < N; k++) for (let j = 1; j < REACH; j++) {
    const a = 2 * (-L + k * h) * j * dy;
    cos[k * REACH + j] = 2 * Math.cos(a) * dy / Math.PI;
    sin[k * REACH + j] = 2 * Math.sin(a) * dy / Math.PI;
  }

  const re = new Float64Array(M), im = new Float64Array(M), gr = new Float32Array(REACH), gi = new Float32Array(REACH);
  const W = new Float32Array(N * N), field = new Float32Array(N * N * 3);
  function compute(theta, turn) {
    re.fill(0); im.fill(0);
    for (let n = 0; n < FOCK; n++) {
      const a = -theta * n * (n - 1) / 2 - turn * n, c = amp[n] * Math.cos(a), s = amp[n] * Math.sin(a), f = phi[n];
      for (let i = 0; i < M; i++) { re[i] += c * f[i]; im[i] += s * f[i]; }
    }
    for (let i = 0; i < N; i++) {
      const m = i + PAD, w0 = (re[m] * re[m] + im[m] * im[m]) * dy / Math.PI;
      for (let j = 1; j < REACH; j++) {
        const p = m + j * STEP, q = m - j * STEP;
        gr[j] = re[p] * re[q] + im[p] * im[q];
        gi[j] = re[p] * im[q] - im[p] * re[q];
      }
      for (let k = 0; k < N; k++) {
        let w = w0;
        const o = k * REACH;
        for (let j = 1; j < REACH; j++) w += gr[j] * cos[o + j] - gi[j] * sin[o + j];
        W[i * N + k] = w;
      }
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
      const o = i * N + k;
      field[3 * o] = W[o];
      field[3 * o + 1] = i && i < N - 1 ? (W[o + N] - W[o - N]) / (2 * h) : 0;
      field[3 * o + 2] = k && k < N - 1 ? (W[o + 1] - W[o - 1]) / (2 * h) : 0;
    }
  }
  if (window.__test) window.__wigner = { compute, W, N, L };

  // Drawing ---------------------------------------------------------------
  const RDBU = ['67001F', 'B2182B', 'D6604D', 'F4A582', 'FDDBC7', 'F7F7F7', 'D1E5F0', '92C5DE', '4393C3', '2166AC', '053061']
    .map(c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255));
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  let draw;
  if (gl) {
    const vs = `#version 300 es
      uniform mat4 view; uniform vec2 shift; in vec2 xp; in vec3 field; out vec3 f; out vec2 q;
      void main(){ f=field; q=xp; vec4 c=view*vec4(xp.x, field.x*10., -xp.y, 1.); c.xy+=shift*c.w; gl_Position=c; }`;
    const fs = `#version 300 es
      precision highp float; uniform vec3 map[11]; in vec3 f; in vec2 q; out vec4 color;
      vec3 rdbu(float w){ float t=clamp(w*.5+.5,0.,1.)*10.; int i=int(min(floor(t),9.)); return mix(map[i],map[i+1],t-float(i)); }
      float line(float v, float width){ float d=fwidth(v); return (1.-smoothstep(width-.6,width+.6,abs(fract(v-.5)-.5)/max(d,1e-5)))*(1.-smoothstep(.2,.6,d)); }
      void main(){
        float w=f.x*3.14159265, on=smoothstep(.02,.12,abs(w)), r=length(q)/${L.toFixed(2)};
        vec3 n=normalize(vec3(-f.y*10.,1.,f.z*10.)), sun=normalize(vec3(-.55,.75,.35));
        vec3 c=rdbu(sign(w)*pow(abs(w),.8));
        c*=mix(1., .74+.36*max(dot(n,sun),0.), on);
        c=mix(c, c*.62, .5*line(w*8.,.55)*on);
        float grid=max(line(q.x,.45),line(q.y,.45)), axes=max(1.-smoothstep(.4,1.4,abs(q.x)/fwidth(q.x)),1.-smoothstep(.4,1.4,abs(q.y)/fwidth(q.y)));
        c=mix(c, vec3(.04,.10,.17), (.13*grid+.3*axes)*(1.-smoothstep(.62,.98,r))*(1.-.75*on));
        color=vec4(mix(c, map[5], smoothstep(.86,1.,r)),1.);
      }`;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    const xp = new Float32Array(N * N * 2), index = new Uint32Array((N - 1) ** 2 * 6);
    for (let i = 0, t = 0; i < N; i++) for (let k = 0; k < N; k++) {
      xp.set([-L + i * h, -L + k * h], 2 * (i * N + k));
      if (i < N - 1 && k < N - 1) { const a = i * N + k; index.set([a, a + 1, a + N, a + 1, a + N + 1, a + N], t); t += 6; }
    }
    const attr = (name, size, data, use) => {
      const b = gl.createBuffer(), l = gl.getAttribLocation(prog, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use);
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
      return b;
    };
    attr('xp', 2, xp, gl.STATIC_DRAW);
    const live = attr('field', 3, field, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.uniform3fv(gl.getUniformLocation(prog, 'map'), RDBU.flat());
    const uView = gl.getUniformLocation(prog, 'view'), uShift = gl.getUniformLocation(prog, 'shift');
    gl.enable(gl.DEPTH_TEST); gl.clearColor(...RDBU[5], 1);

    draw = (az, el, fresh) => {
      const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== H) { canvas.width = w; canvas.height = H; }
      gl.viewport(0, 0, w, H);
      if (fresh) { gl.bindBuffer(gl.ARRAY_BUFFER, live); gl.bufferSubData(gl.ARRAY_BUFFER, 0, field); }
      const wide = innerWidth > 1000, ar = w / H, near = 5, far = 60;
      const size = wide ? Math.min(.7 * ar, 1.14) : Math.min(ar * 1.02, 1.12), dist = 26, fl = dist * size / L * .92;
      const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
      const R = [[ca, 0, -sa], [-sa * se, ce, -ca * se], [sa * ce, se, ca * ce]], up = .7;
      const v = new Float32Array(16);
      const ty = -R[1][1] * up, tz = -R[2][1] * up - dist, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
      for (let c = 0; c < 3; c++) v.set([R[0][c] * fl / ar, R[1][c] * fl, R[2][c] * A, -R[2][c]], 4 * c);
      v[13] = ty * fl; v[14] = tz * A + B; v[15] = -tz;
      gl.uniformMatrix4fv(uView, false, v);
      gl.uniform2f(uShift, wide ? .36 : 0, wide ? .15 : 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
    };
  } else {  // no WebGL: the same function, seen from above
    const c2 = canvas.getContext('2d'), off = Object.assign(document.createElement('canvas'), { width: N, height: N }), o2 = off.getContext('2d'), im2 = o2.createImageData(N, N);
    draw = () => {
      canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
      for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
        const t = Math.max(0, Math.min(9.999, (W[i * N + k] * Math.PI * .5 + .5) * 10)), a = Math.floor(t), o = 4 * ((N - 1 - k) * N + i);
        for (let c = 0; c < 3; c++) im2.data[o + c] = 255 * (RDBU[a][c] + (RDBU[a + 1][c] - RDBU[a][c]) * (t - a));
        im2.data[o + 3] = 255;
      }
      o2.putImageData(im2, 0, 0);
      const s = Math.min(canvas.width * .6, canvas.height);
      c2.fillStyle = '#F7F7F7'; c2.fillRect(0, 0, canvas.width, canvas.height);
      c2.drawImage(off, innerWidth > 1000 ? canvas.width - s : (canvas.width - s) / 2, 0, s, s);
    };
  }

  // Time and controls -------------------------------------------------------
  const clock = document.querySelector('.clock'), words = JSON.parse(clock.dataset.words);
  const slider = document.getElementById('time'), out = document.getElementById('state'), play = document.getElementById('play');
  const CATS = [[0, 1], [1 / 4, 4], [1 / 3, 3], [1 / 2, 2], [2 / 3, 3], [3 / 4, 4], [1, 1]];
  let t = .5, turn = 0, az = -.26, el = .74, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, visible = true;
  let hold = 2.2, last = 0, stale = true, moved = true, frame = 0;

  const label = () => { const c = CATS.find(c => Math.abs(c[0] - t) < .008); out.textContent = words[c ? c[1] : 0]; };
  const setPlay = on => { playing = on; play.textContent = on ? words.pause : words.play; kick(); };
  const kick = () => { if (!frame) frame = requestAnimationFrame(tick); };
  function tick(now) {
    frame = 0;
    const dt = Math.min(.05, (now - last) / 1000 || 0);
    last = now;
    if (playing) {
      if (hold > 0) hold -= dt;
      else {
        // Linger where the cats are: they last a tiny fraction of the period.
        let slow = 1;
        for (const [c] of CATS) slow += 14 * Math.exp(-(((t - c) / .011) ** 2));
        t += dt / 15 / slow;
        if (t >= 1) t -= 1;
        slider.value = t; stale = true; label();
      }
    }
    if (stale) compute(2 * Math.PI * t, turn);
    if (stale || moved) draw(az, el, stale);
    stale = moved = false;
    if (playing && visible) kick();
  }
  const go = v => { t = v; stale = true; label(); setPlay(false); };
  slider.addEventListener('input', () => go(+slider.value));
  for (const b of clock.querySelectorAll('[data-t]')) b.addEventListener('click', () => { slider.value = b.dataset.t; go(+b.dataset.t); });
  play.addEventListener('click', () => { hold = 0; setPlay(!playing); });
  document.getElementById('jump').addEventListener('click', () => { turn = (turn + 2 * Math.PI * t) % (2 * Math.PI); stale = true; if (playing) hold = 1.2; kick(); });

  let grab = null;
  canvas.addEventListener('pointerdown', e => { grab = [e.clientX, e.clientY, az, el]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!grab) return;
    az = grab[2] + (e.clientX - grab[0]) * .006;
    el = Math.max(.12, Math.min(1.57, grab[3] + (e.clientY - grab[1]) * .005));
    moved = true; kick();
  });
  for (const x of ['pointerup', 'pointercancel']) canvas.addEventListener(x, () => { grab = null; });
  new ResizeObserver(() => { moved = true; kick(); }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(canvas);
  play.textContent = playing ? words.pause : words.play;
  label(); kick();
})();
