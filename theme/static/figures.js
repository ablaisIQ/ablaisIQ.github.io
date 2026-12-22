// The live figures of the research themes. Each one solves the model it shows.
(() => {
  const C = { r4: '#B2182B', r3: '#D6604D', r2: '#F4A582', b2: '#92C5DE', b3: '#4393C3', b4: '#2166AC', b5: '#053061', ink: '#0A1A2C', soft: '#6B7A89', zero: '#F7F7F7' };
  const fr = document.documentElement.lang === 'fr';
  const num = (v, d = 0) => v.toLocaleString(fr ? 'fr-CA' : 'en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  const say = (f, e) => fr ? f : e, PC = fr ? '\u00a0%' : '%';
  const FONT = '"STIX Two Text","Times New Roman",serif';

  // ---- physics ------------------------------------------------------------
  // Transmon: H = 4Ec(n-ng)² - (Ej/2)(|n⟩⟨n+1| + h.c.), lowest levels by bisection (Ec = 1).
  const CUT = 12;
  function levels(ej, ng, count) {
    const d = [], off = ej * ej / 4, out = [];
    for (let n = -CUT; n <= CUT; n++) d.push(4 * (n - ng) ** 2);
    const below = E => { let c = 0, q = 1; for (let i = 0; i < d.length; i++) { q = d[i] - E - (i ? off / q : 0); if (q === 0) q = 1e-300; if (q < 0) c++; } return c; };
    for (let m = 0; m < count; m++) {
      let lo = m ? out[m - 1] - 1e-9 : -ej - 1, hi = 4 * (CUT + 1) ** 2 + ej;
      for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (below(mid) > m) hi = mid; else lo = mid; }
      out.push((lo + hi) / 2);
    }
    return out;
  }
  // Dispersive readout in units of κ: dα/dt = -iε - (1/2 ± iχ)α. Returns [Re, Im] of α(t) and of its integral.
  const DRIVE = .7;
  function pointer(chi, t) {
    // rate λ = 1/2 + iχ, steady state α∞ = -iε/λ, α = α∞(1 - e^{-λt}), ∫α = α∞(t - (1 - e^{-λt})/λ)
    const l2 = .25 + chi * chi, ar = -DRIVE * chi / l2, ai = -DRIVE * .5 / l2;
    const e = Math.exp(-t / 2), ur = 1 - e * Math.cos(chi * t), ui = e * Math.sin(chi * t);
    const vr = (ur * .5 + ui * chi) / l2, vi = (ui * .5 - ur * chi) / l2;
    return { a: [ar * ur - ai * ui, ar * ui + ai * ur], s: ar * (t - vr) + ai * vi };
  }
  const snr = (chi, t) => t ? 2 * Math.abs(pointer(chi, t).s - pointer(-chi, t).s) / Math.sqrt(2 * t) : 0;
  function erfc(x) { // Numerical Recipes, relative error < 1.2e-7
    const t = 1 / (1 + x / 2);
    return t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (.37409196 + t * (.09678418 + t * (-.18628806 + t * (.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-.82215223 + t * .17087277)))))))));
  }
  // Resonator transmission |t|² with a two-level system, κ = γ = 1
  function transmission(w, wq, g) {
    const d = (w - wq) ** 2 + .25, sr = g * g * (w - wq) / d, si = -g * g * .5 / d; // g²/(w-wq+i/2)
    return .25 / ((w - sr) ** 2 + (.5 - si) ** 2);
  }
  // Two spins and a resonator detuned by D, one excitation, g = 1
  function swap(D, t) {
    const O = Math.sqrt(2 + D * D / 4), c = Math.cos(O * t), s = Math.sin(O * t) * D / (2 * O);
    const pr = Math.cos(D * t / 2), pi = -Math.sin(D * t / 2), Ar = pr * c - pi * s, Ai = pr * s + pi * c;
    return [((Ar + 1) ** 2 + Ai * Ai) / 4, ((Ar - 1) ** 2 + Ai * Ai) / 4, (1 - Ar * Ar - Ai * Ai) / 2];
  }
  if (window.__test) window.__physics = { levels, pointer, snr, erfc, transmission, swap };

  // ---- axes in the style of a journal figure --------------------------------
  class Axes {
    constructor(g, box, x, y, mini) { Object.assign(this, { g, box, x, y, mini }); }
    X(v) { return this.box[0] + (v - this.x[0]) / (this.x[1] - this.x[0]) * this.box[2]; }
    Y(v) { return this.box[1] + this.box[3] - (v - this.y[0]) / (this.y[1] - this.y[0]) * this.box[3]; }
    clip(f) { const g = this.g; g.save(); g.beginPath(); g.rect(...this.box); g.clip(); f(); g.restore(); }
    line(n, f, color, width = 2, dash = []) {
      const g = this.g;
      this.clip(() => { g.beginPath(); for (let i = 0; i <= n; i++) { const [a, b] = f(i / n); g.lineTo(this.X(a), this.Y(b)); } g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineJoin = 'round'; g.stroke(); });
    }
    frame(xt, yt, xl, yl) {
      const g = this.g, [l, t, w, h] = this.box;
      g.strokeStyle = g.fillStyle = C.ink; g.lineWidth = 1.25; g.setLineDash([]); g.strokeRect(l, t, w, h); g.beginPath();
      for (const v of xt) { const x = this.X(v); g.moveTo(x, t + h); g.lineTo(x, t + h - 6); g.moveTo(x, t); g.lineTo(x, t + 6); }
      for (const v of yt) { const y = this.Y(v); g.moveTo(l, y); g.lineTo(l + 6, y); g.moveTo(l + w, y); g.lineTo(l + w - 6, y); }
      g.stroke();
      if (!this.mini) {
        g.font = `16px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'top';
        for (const v of xt) g.fillText(num(v, v % 1 ? 1 : 0).replace('-', '−'), this.X(v), t + h + 7);
        g.textAlign = 'right'; g.textBaseline = 'middle';
        for (const v of yt) g.fillText(num(v, v % 1 ? 1 : 0).replace('-', '−'), l - 8, this.Y(v));
      }
      const pad = this.mini ? 8 : 29;
      if (xl) text(g, xl, l + w / 2, t + h + pad + 8, 'center');
      if (yl) { g.save(); g.translate(l - (this.mini ? 14 : 44), t + h / 2); g.rotate(-Math.PI / 2); text(g, yl, 0, 0, 'center'); g.restore(); }
    }
  }
  // "*x*_a_" : italics between stars, subscripts between underscores
  function text(g, s, x, y, align = 'left', size = 18) {
    const bits = s.split(/(\*[^*]+\*|_[^_]+_)/).filter(Boolean).map(b => b[0] === '*' ? [b.slice(1, -1), `italic ${size}px ${FONT}`, 0] : b[0] === '_' ? [b.slice(1, -1), `italic ${size * .72}px ${FONT}`, size * .26] : [b, `${size}px ${FONT}`, 0]);
    let w = 0;
    for (const b of bits) { g.font = b[1]; b.push(g.measureText(b[0]).width); w += b[3]; }
    x -= align === 'center' ? w / 2 : align === 'right' ? w : 0;
    g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const [t, f, dy, tw] of bits) { g.font = f; g.fillText(t, x, y + dy); x += tw; }
  }
  const box = (w, h, mini, left = 58) => mini ? [24, 28, w - 25, h - 57] : [left, 10, w - left - 10, h - 64];

  // Shots for the readout histograms: one Brownian path per simulated measurement
  const SHOTS = 600, STEPS = 120, TMAX = 12;
  let paths;
  function noise() {
    let s = 20040204;
    const u = () => ((s = Math.imul(s ^ s >>> 15, s | 1), s ^= s + Math.imul(s ^ s >>> 7, s | 61), ((s ^ s >>> 14) >>> 0) + .5) / 4294967296);
    paths = Array.from({ length: 2 * SHOTS }, () => {
      const p = new Float32Array(STEPS + 1);
      for (let i = 1; i <= STEPS; i++) p[i] = p[i - 1] + Math.sqrt(-2 * Math.log(u()) * TMAX / STEPS) * Math.cos(2 * Math.PI * u());
      return p;
    });
  }

  // ---- the figures ------------------------------------------------------------
  const FIG = {
    transmon: {
      knobs: [{ id: 'r', label: '<i>E<sub>J</sub></i>/<i>E<sub>C</sub></i>', min: 0, max: 1, step: .002, value: .32, map: u => 60 ** u, show: v => num(v, v < 10 ? 1 : 0) }],
      sweep: [0, 1],
      draw(g, w, h, { r }, mini) {
        const a = new Axes(g, box(w, h, mini), [-1, 1], [0, 3.5], mini), n = 80, unit = Math.sqrt(8 * r);
        const E = Array.from({ length: n + 1 }, (_, i) => levels(r, -1 + 2 * i / n, 4)), zero = Math.min(...E.map(e => e[0]));
        [3, 2, 1, 0].forEach(m => a.line(n, u => [-1 + 2 * u, (E[Math.round(u * n)][m] - zero) / unit], [C.b4, C.r4, C.soft, '#A9B4BE'][m], m < 2 ? 3 : 2));
        a.frame([-1, -.5, 0, .5, 1], [0, 1, 2, 3], '*n*_g_', mini ? '*E*' : say('Énergie', 'Energy'));
        const e01 = E.map(e => e[1] - e[0]), lo = Math.min(...e01), hi = Math.max(...e01), mean = (lo + hi) / 2, s = levels(r, .25, 3);
        const pct = 100 * (hi - lo) / mean, an = 100 * ((s[2] - s[1]) - (s[1] - s[0])) / (s[1] - s[0]);
        return [[say('Variation de <i>E</i><sub>01</sub> avec la charge', 'Variation of <i>E</i><sub>01</sub> with charge'), (pct < 1e-3 ? '&lt; ' + num(.001, 3) : num(pct, pct < .1 ? 3 : pct < 10 ? 1 : 0)) + PC],
          r > 15 ? [say('Anharmonicité', 'Anharmonicity'), num(an, 1).replace('-', '−') + PC] : null];
      }
    },
    readout: {
      knobs: [{ id: 't', label: say('Durée ', 'Time ') + '<i>κτ</i>', min: .1, max: TMAX, step: .02, value: 6, show: v => num(v, 1) },
        { id: 'chi', label: '<i>χ</i>/<i>κ</i>', min: .05, max: 1.5, step: .01, value: .5, show: v => num(v, 2) }],
      sweep: [.1, TMAX],
      draw(g, w, h, { t, chi }, mini) {
        if (!paths) noise();
        const split = mini ? .55 : .54, b = box(w, h, mini, 58), H = h * split;
        const th = H - b[1] - (mini ? 8 : 62), wide = mini ? 2.75 : 2.3, tall = 2 * wide * th / b[2], low = mini ? .87 : .79;
        const top = new Axes(g, [b[0], b[1], b[2], th], [-wide, wide], [-low * tall, (1 - low) * tall], mini);
        for (const [s, col, fill] of [[-1, C.b4, '#2166AC33'], [1, C.r4, '#B2182B33']]) {
          top.line(160, u => pointer(s * chi, u * TMAX).a, col, 1.25, [3, 4]);
          top.line(120, u => pointer(s * chi, u * t).a, col, 2.5);
          top.clip(() => { const p = pointer(s * chi, t).a, k = top.X(.5) - top.X(0); g.beginPath(); g.arc(top.X(p[0]), top.Y(p[1]), k, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); });
        }
        top.frame([-2, -1, 0, 1, 2], [-1, 0], mini ? '' : 'Re *α*', 'Im *α*');
        const y0 = H + (mini ? 2 : 4), bot = new Axes(g, [b[0], y0, b[2], h - y0 - (mini ? 29 : 54)], [-7, 7], [0, .5], mini);
        const k = Math.min(STEPS, Math.max(1, Math.round(t / TMAX * STEPS))), rt = Math.sqrt(k * TMAX / STEPS), bins = mini ? 42 : 70, dx = 14 / bins;
        for (const [s, col, fill, o] of [[-1, C.b4, '#4393C377', 0], [1, C.r4, '#D6604D77', SHOTS]]) {
          const mu = 2 * pointer(s * chi, t).s / Math.sqrt(t), n = new Float32Array(bins);
          for (let i = 0; i < SHOTS; i++) { const c = Math.floor((mu + paths[o + i][k] / rt + 7) / dx); if (c >= 0 && c < bins) n[c]++; }
          g.fillStyle = fill;
          bot.clip(() => { for (let c = 0; c < bins; c++) { const v = n[c] / SHOTS / dx; g.fillRect(bot.X(-7 + c * dx), bot.Y(v), bot.X(dx) - bot.X(0) - .5, bot.Y(0) - bot.Y(v)); } });
          bot.line(140, u => { const x = -7 + 14 * u; return [x, Math.exp(-((x - mu) ** 2) / 2) / Math.sqrt(2 * Math.PI)]; }, col, 2);
        }
        bot.frame([-6, -3, 0, 3, 6], [], say('Signal intégré', 'Integrated signal'), '*P*');
        const S = snr(chi, t), err = erfc(S / 2) / 2, ex = Math.floor(Math.log10(err));
        return [[say('Rapport signal sur bruit', 'Signal-to-noise ratio'), num(S, 1)],
          [say('Erreur', 'Error'), err > .001 ? num(100 * err, err > .01 ? 1 : 2) + PC : `${num(err / 10 ** ex, 0)} × 10<sup>−${-ex}</sup>`]];
      }
    },
    rabi: {
      knobs: [{ id: 'g', label: '<i>g</i>/<i>κ</i>', min: 0, max: 10, step: .02, value: 5, show: v => num(v, 1) }],
      sweep: [0, 10],
      draw(c, w, h, { g }, mini) {
        const R = 14, b = box(w, h, mini), side = mini ? 0 : b[2] * .24, a = new Axes(c, [b[0], b[1], b[2] - side, b[3]], [-R, R], [-R, R], mini);
        const nx = 150, ny = 220, off = this.off ??= Object.assign(document.createElement('canvas'), { width: nx, height: ny }), o = off.getContext('2d'), im = o.createImageData(nx, ny);
        const ramp = [[247, 247, 247], [209, 229, 240], [146, 197, 222], [67, 147, 195], [33, 102, 172], [5, 48, 97]];
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const v = transmission(R - 2 * R * (j + .5) / ny, -R + 2 * R * (i + .5) / nx, g) ** .42 * 4.999, k = Math.floor(v), f = v - k, q = 4 * (j * nx + i);
          for (let m = 0; m < 3; m++) im.data[q + m] = ramp[k][m] + (ramp[k + 1][m] - ramp[k][m]) * f;
          im.data[q + 3] = 255;
        }
        o.putImageData(im, 0, 0);
        c.imageSmoothingQuality = 'high'; c.drawImage(off, ...a.box);
        a.line(1, u => [-R + 2 * R * u, 0], C.soft, 1.2, [5, 5]);
        a.line(1, u => [-R + 2 * R * u, -R + 2 * R * u], C.soft, 1.2, [5, 5]);
        if (!mini) a.line(1, u => [0, -R + 2 * R * u], C.r4, 1.6);
        a.frame([-10, 0, 10], [-10, 0, 10], mini ? '*ω*_q_ − *ω*_r_' : '(*ω*_q_ − *ω*_r_)/*κ*', mini ? '*ω*' : '(*ω* − *ω*_r_)/*κ*');
        if (side) {
          const s = new Axes(c, [b[0] + b[2] - side, b[1], side, b[3]], [0, 1.12], [-R, R], true);
          s.line(700, u => { const y = -R + 2 * R * u; return [transmission(y, 0, g), y]; }, C.r4, 2);
          s.frame([.5, 1], [-10, 0, 10], '', ''); text(c, '|*t*|²', b[0] + b[2] - side / 2, b[1] + b[3] + 20, 'center', 17);
        }
        return [[g > .5 ? say('Couplage fort. Séparation', 'Strong coupling. Splitting') : say('Couplage faible', 'Weak coupling'), g > .5 ? `2<i>g</i> = ${num(2 * g, 1)} <i>κ</i>` : '']];
      }
    },
    hybrid: {
      knobs: [{ id: 'D', label: 'Δ/<i>g</i>', min: 0, max: 10, step: .02, value: 8, show: v => num(v, 1) }],
      sweep: [0, 10],
      draw(g, w, h, { D }, mini) {
        const T = 32, a = new Axes(g, box(w, h, mini), [0, T], [0, 1.06], mini), n = 900;
        a.clip(() => { g.beginPath(); g.moveTo(a.X(0), a.Y(0)); for (let i = 0; i <= n; i++) g.lineTo(a.X(i / n * T), a.Y(swap(D, i / n * T)[2])); g.lineTo(a.X(T), a.Y(0)); g.fillStyle = '#0A1A2C40'; g.fill(); });
        a.line(n, u => [u * T, swap(D, u * T)[0]], C.b4, 2.5);
        a.line(n, u => [u * T, swap(D, u * T)[1]], C.r4, 2.5);
        a.frame([0, 10, 20, 30], [0, .5, 1], '*gt*', mini ? '*P*' : say('Probabilité', 'Probability'));
        const peak = 1 / (2 + D * D / 4);
        return [[`<span style="color:${C.b4}">${say('Spin 1', 'Spin 1')}</span>, <span style="color:${C.r4}">${say('spin 2', 'spin 2')}</span>, <span style="color:${C.soft}">photon</span>`, ''],
          [say('Photon, au plus', 'Photon, at most'), num(100 * peak, 0) + PC]];
      }
    }
  };

  // ---- running them ------------------------------------------------------------
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); e.target.start?.(); } }), { threshold: .35 });

  for (const canvas of document.querySelectorAll('canvas[data-fig]')) {
    const fig = Object.create(FIG[canvas.dataset.fig]), mini = 'mini' in canvas.dataset, g = canvas.getContext('2d');
    const raw = Object.fromEntries(fig.knobs.map(k => [k.id, k.value]));
    const panel = document.querySelector(`.knobs[data-for="${canvas.dataset.fig}"]`), first = fig.knobs[0];
    let queued = false, readings;

    const paint = () => {
      queued = false;
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      if (!w) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const values = Object.fromEntries(fig.knobs.map(k => [k.id, k.map ? k.map(raw[k.id]) : raw[k.id]]));
      const say = fig.draw(g, w, h, values, mini);
      if (readings) readings.innerHTML = say.filter(Boolean).map(([a, b]) => `<span>${a}${b ? ` <b>${b}</b>` : ''}</span>`).join('');
      for (const k of fig.knobs) if (k.out) k.out.innerHTML = k.show(values[k.id]);
    };
    const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };

    if (panel && !mini) {
      fig.knobs = fig.knobs.map(k => {
        const row = document.createElement('label');
        row.className = 'knob';
        row.innerHTML = `<span>${k.label} = <output></output></span><input type="range" min="${k.min}" max="${k.max}" step="${k.step}" value="${k.value}">`;
        row.lastChild.addEventListener('input', e => { raw[k.id] = +e.target.value; redraw(); });
        panel.append(row);
        return { ...k, out: row.querySelector('output') };
      });
      readings = Object.assign(document.createElement('div'), { className: 'readings' });
      panel.append(readings);
    }
    if (mini) {
      const area = canvas.parentNode, to = first.value;
      let busy = false;
      area.addEventListener('pointermove', e => {
        if (e.pointerType === 'touch') return;
        busy = true;
        const r = area.getBoundingClientRect(), u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
        raw[first.id] = fig.sweep[0] + u * (fig.sweep[1] - fig.sweep[0]); redraw();
      });
      if (!calm) {
        raw[first.id] = fig.sweep[0];
        canvas.start = () => {
          const t0 = performance.now();
          const step = now => {
            if (busy) return;
            const u = Math.min(1, (now - t0) / 2200), e = 1 - (1 - u) ** 3;
            raw[first.id] = fig.sweep[0] + e * (to - fig.sweep[0]); paint();
            if (u < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        };
        seen.observe(canvas);
      }
    }
    new ResizeObserver(redraw).observe(canvas);
    document.fonts?.ready.then(redraw);
    document.fonts?.load(`italic 18px "STIX Two Text"`).then(redraw, () => {});
  }
})();
