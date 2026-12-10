/* NOVA OS orb. The face, blink, iris, smile, and circuitry layers are pre-scaled into sprites. */
(() => {
  if (window.novaDome) return;
  const stage = document.getElementById('stage');
  if (!stage) return;
  const status = stage.querySelector('#dome-status');
  const statusText = status.querySelector('span');
  const modeLabels = { wake: 'Listening', hearing: 'Listening', transcribing: 'Transcribing', thinking: 'Thinking', speaking: 'Speaking' };
  const cv = document.createElement('canvas');
  cv.id = 'dome'; cv.setAttribute('aria-label', 'Nova'); cv.title = 'Nova';
  stage.append(cv);
  const ctx = cv.getContext('2d');
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const IDLE = '';
  const scrub = text => String(text ?? '');
  const HALO0 = 0.1, CIRC0 = 0.06;   // glow baked into the base sprite
  const BR0 = 0.994, BRS = 0.002, BRN = 16;   // pre-scaled breathing frames (scale 0.994 .. 1.024) so each frame is a plain blit
  const SPICE_BEAT_MS = 4000;   // slow sensual breath; one cycle, ease-in-out
  const RED_FILTER = 'grayscale(1) brightness(.57) sepia(1) saturate(6) hue-rotate(310deg)';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const S = { mode: 'idle', caption: IDLE, idleCaption: IDLE, level: 0, speakLevel: 0, speakTarget: 0, glow: 0.4, perk: 0, wakeAt: -1e9,
    blinkAt: performance.now() + 2200, blinkT0: -1, act: 0, sheenAt: performance.now() + 4000, shimmerAt: -1e9, spice: 0, spiceTarget: 0, spiceUntil: 0, spiceUntilAbs: 0, spiceStart: -1, spiceStill: false };

  /* ---------- assets ---------- */
  const A = {}; let META = null, ready = false;
  const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'nova-face/' + src + '?v=blinkfix'; });
  Promise.all([Promise.resolve(window.__novaDomeMeta),
    ...['base.webp', 'eyes_half.webp', 'eyes_closed.webp', 'iris_glow.png', 'smile_glow.png', 'circuit_glow.webp'].map(load)])
    .then(([meta, base, half, closed, iris, smile, circ]) => { Object.assign(A, { base, half, closed, iris, smile, circ }); META = meta; ready = !!META; built = false; kick(); })
    .catch(e => console.warn('dome assets', e));
  window.nova?.spiceImage?.().then(source => {
    if (!source) return;
    const image = new Image();
    image.onload = () => { A.spicyFace = image; built = false; kick(); };
    image.src = source;
  }).catch(() => {});
  /* ---------- layout + sprites ---------- */
  let LW = 0, LH = 0, dpr = 1, R = 0, cw = 0, ch = 0, CX = 0, CY = 0, k = 1, built = false, OX = 0, OY = 0;
  let SP = {}, paths = [], sparks = [];
  const bgc = document.createElement('canvas'); bgc.id = 'dome-bg'; stage.append(bgc);
  const bctx = bgc.getContext('2d'); let BG = null;
  const mk = (w, h, fn) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w * dpr)); c.height = Math.max(1, Math.ceil(h * dpr)); const g = c.getContext('2d'); g.scale(dpr, dpr); g.imageSmoothingQuality = 'high'; fn(g, w, h); return { c, w, h }; };
  const put = (s, x, y) => ctx.drawImage(s.c, x, y, s.w, s.h);
  const scaled = (img, sx, sy, sw, sh) => mk(sw * k, sh * k, g => g.drawImage(img, sx, sy, sw, sh, 0, 0, sw * k, sh * k));

  function layout() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (W < 80 || H < 80 || !ready) return false;
    const nextDpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (built && W === LW && H === LH && dpr === nextDpr) return true;
    LW = W; LH = H;
    dpr = nextDpr;
    R = Math.min(219, W * .34, H * .424);
    const faceY = Math.round(H * .485);
    const half = META.size / 2 / META.R;              // crop half-size in sphere radii (~1.32)
    cw = Math.ceil(2 * half * R + 8); ch = Math.ceil(2 * half * R + R * 0.5); CX = cw / 2; CY = half * R + 4;
    cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    cv.style.left = (W - cw) / 2 + 'px'; cv.style.top = faceY - CY + 'px';
    status.style.top = faceY + R * 1.15 + 'px';
    cv.width = Math.ceil(cw * dpr); cv.height = Math.ceil(ch * dpr);
    build(); buildBg(W, H, faceY); built = true; capKey = '';
    status.hidden = false;
    return true;
  }
  function build() {
    k = R / META.R; const N = META.size; OX = CX - META.C[0] * k; OY = CY - META.C[1] * k;
    const [ex0, ey0, ex1, ey1] = META.eyeBox, [sx0, sy0, sx1, sy1] = META.smileBox;
    SP.base = scaled(A.base, 0, 0, N, N);
    const spicyFace = A.spicyFace && mk(N * k, N * k, (g, w, h) => {
      const side = Math.min(A.spicyFace.naturalWidth, A.spicyFace.naturalHeight);
      const x = (A.spicyFace.naturalWidth - side) / 2;
      const y = (A.spicyFace.naturalHeight - side) / 2;
      g.drawImage(A.spicyFace, x, y, side, side, 0, 0, w, h);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(A.base, 0, 0, N, N, 0, 0, w, h);
    });
    SP.circ = scaled(A.circ, 0, 0, N, N);
    SP.half = scaled(A.half, 0, 0, ex1 - ex0, ey1 - ey0);
    SP.closed = scaled(A.closed, 0, 0, ex1 - ex0, ey1 - ey0);
    SP.iris = scaled(A.iris, 0, 0, ex1 - ex0, ey1 - ey0);
    SP.smile = scaled(A.smile, 0, 0, sx1 - sx0, sy1 - sy0);
    SP.outerTicks = mk(2.4 * R, 2.4 * R, (g, size) => {
      g.translate(size / 2, size / 2);
      g.lineWidth = .8;
      for (let i = 0; i < 192; i++) {
        const angle = i * TAU / 192;
        const x = Math.cos(angle), y = Math.sin(angle);
        const strength = .18 + .82 * Math.abs(Math.sin(i * 2.61) * Math.cos(i * .26));
        const inner = R * 1.065, outer = inner + 3 + strength * 8;
        g.strokeStyle = 'hsla(' + (y < .35 ? 315 : 250) + ',85%,70%,' + (.38 + strength * .42) + ')';
        g.beginPath();
        g.moveTo(x * inner,y * inner);
        g.lineTo(x * outer,y * outer);
        g.stroke();
      }
      const spectrum = g.createLinearGradient(-R, -R, R, 0);
      spectrum.addColorStop(0, '#ff3fa4');
      spectrum.addColorStop(.48, '#a888ff');
      spectrum.addColorStop(1, '#ff547b');
      g.strokeStyle = spectrum;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(0, 0, R * 1.029, Math.PI * 1.15, Math.PI * 1.42);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, R * 1.029, Math.PI * 1.62, Math.PI * 1.87);
      g.stroke();
      g.strokeStyle = '#ff7cb4';
      g.lineWidth = 2.5;
      g.lineCap = 'round';
      g.shadowColor = '#ff3fa4';
      g.shadowBlur = 5 * dpr;
      g.beginPath();
      g.arc(0, 0, R * 1.029, Math.PI * .32, Math.PI * .68);
      g.stroke();
    });
    SP.eyeAt = [ex0 * k, ey0 * k]; SP.smileAt = [sx0 * k, sy0 * k];
    // iris shimmer: soft radial fibres, rotated slowly over each iris
    const ir = (META.irisR || 40) * 1.15 * k;
    SP.fib = mk(ir * 2, ir * 2, g => { g.translate(ir, ir); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 46; i++) { const a = i / 46 * TAU + rnd(-0.05, 0.05), r0 = ir * rnd(0.42, 0.55), r1 = ir * rnd(0.8, 0.98);
        const gr = g.createLinearGradient(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1);
        gr.addColorStop(0, 'rgba(150,215,255,0)'); gr.addColorStop(0.5, `rgba(170,225,255,${rnd(0.15, 0.4)})`); gr.addColorStop(1, 'rgba(150,215,255,0)');
        g.strokeStyle = gr; g.lineWidth = Math.max(0.6, ir * 0.03); g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); g.stroke(); } });
    SP.ir = ir;
    // state rings: a soft thin ring just outside the glass (blue / cyan / amber) + rotating arcs for 'thinking'
    const RD = R * 2.4, RR = R * 1.045;
    const ringSpr = (col) => mk(RD, RD, (g, w) => { g.translate(w / 2, w / 2); [[0.05, 0.1], [0.02, 0.28], [0.006, 0.9]].forEach(([lw, a]) => { g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = R * lw; g.beginPath(); g.arc(0, 0, RR, 0, TAU); g.stroke(); }); });
    SP.ringB = ringSpr('110,170,255'); SP.ringC = ringSpr('120,235,255'); SP.ringA = ringSpr('255,205,140');
    SP.arcs = mk(RD, RD, (g, w) => { g.translate(w / 2, w / 2); g.lineCap = 'round';
      [['255,185,100', 0], ['120,190,255', TAU / 3], ['255,185,100', 2 * TAU / 3]].forEach(([col, a0]) => [[0.045, 0.14], [0.016, 0.45], [0.006, 0.95]].forEach(([lw, a]) => {
        g.strokeStyle = `rgba(${col},${a})`; g.lineWidth = R * lw; g.beginPath(); g.arc(0, 0, R * 1.085, a0, a0 + 1.15); g.stroke(); })); });
    // click/activate eye shimmer: soft bloom + diagonal glint (drawn per iris)
    const sh = (META.irisR || 40) * 2.8 * k;
    SP.shimBloom = mk(sh * 2, sh * 2, g => { const gr = g.createRadialGradient(sh, sh, 0, sh, sh, sh); gr.addColorStop(0, 'rgba(230,248,255,0.95)'); gr.addColorStop(0.22, 'rgba(150,215,255,0.55)'); gr.addColorStop(0.6, 'rgba(90,170,255,0.12)'); gr.addColorStop(1, 'rgba(80,160,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, sh * 2, sh * 2); });
    SP.shimGlint = mk(sh * 2, sh * 2, g => { g.translate(sh, sh); const gr = g.createLinearGradient(-sh, 0, sh, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.4, 'rgba(200,235,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(180,220,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(-sh, -sh * 0.32, sh * 2, sh * 0.64); });
    // sparks
    const sk = Math.max(4, R * 0.028);
    const spark = (c) => mk(sk * 2, sk * 2, g => { const gr = g.createRadialGradient(sk, sk, 0, sk, sk, sk); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, c + '0.95)'); gr.addColorStop(0.5, c + '0.28)'); gr.addColorStop(1, c + '0)'); g.fillStyle = gr; g.fillRect(0, 0, sk * 2, sk * 2); });
    SP.sparkA = spark('rgba(255,180,95,'); SP.sparkB = spark('rgba(110,190,255,'); SP.sk = sk;
    // glass glint (thin bright arc on the rim) and a diagonal sheen band
    const gl = R * 0.62;
    SP.glint = mk(gl * 2, R * 0.3, (g, w, h) => { g.translate(w / 2, R * 1.0); g.lineCap = 'round';
      for (let i = 0; i < 3; i++) { g.strokeStyle = `rgba(220,240,255,${[0.16, 0.3, 0.7][i]})`; g.lineWidth = R * [0.05, 0.022, 0.007][i]; g.shadowColor = 'rgba(160,210,255,0.8)'; g.shadowBlur = R * 0.04;
        g.beginPath(); g.arc(0, 0, R * 0.965, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42); g.stroke(); } });
    SP.sheen = mk(R * 0.7, R * 2.6, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(200,230,255,0)'); gr.addColorStop(0.5, 'rgba(210,235,255,0.22)'); gr.addColorStop(1, 'rgba(200,230,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    // halo that brightens when she talks / perks up
    SP.halo = mk(R * 2.6, R * 2.6, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, R * 0.96, w / 2, w / 2, R * 1.28); gr.addColorStop(0, 'rgba(90,160,255,0.32)'); gr.addColorStop(0.3, 'rgba(75,130,255,0.12)'); gr.addColorStop(1, 'rgba(60,100,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    SP.buildSpice = () => buildSpice(ir, ringSpr);
    // bake the idle-level halo and circuitry into the base, so an idle frame is one big blit (extra glow is drawn only when she's active)
    { const b = SP.base, g = b.c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = 'lighter';
      g.globalAlpha = HALO0; g.drawImage(SP.halo.c, META.C[0] * k - SP.halo.w / 2, META.C[1] * k - SP.halo.h / 2, SP.halo.w, SP.halo.h);
      g.globalAlpha = CIRC0; g.drawImage(SP.circ.c, 0, 0, SP.circ.w, SP.circ.h); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    SP.breath = []; { const P = Math.ceil(SP.base.w * 0.016), cx = META.C[0] * k, cy = META.C[1] * k;
      for (let i = 0; i < BRN; i++) { const sc = BR0 + i * BRS;
        const breathFrame = s => mk(s.w + 2 * P, s.h + 2 * P, g => { g.translate(P + cx, P + cy); g.scale(sc, sc); g.drawImage(s.c, -cx, -cy, s.w, s.h); });
        const f = breathFrame(SP.base);
        if (spicyFace) f.spicy = breathFrame(spicyFace).c;
        f.cx = P + cx; f.cy = P + cy; SP.breath.push(f); } }
    paths = META.paths.map(p => { const pts = []; for (let i = 0; i < p.p.length; i += 2) pts.push([p.p[i] * k, p.p[i + 1] * k]); let L = 0; const acc = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc.push(L); } return { a: p.a, pts, acc, L }; }).filter(p => p.L > 6);
    sparks = []; for (let i = 0; i < 40; i++) sparks.push(newSpark(true));
  }
  function buildSpice(ir, ringSpr) {
    const tintRed = (spr, color) => mk(spr.w, spr.h, g => { g.drawImage(spr.c, 0, 0, spr.w, spr.h); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, spr.w, spr.h); });
    SP.irisRed = tintRed(SP.iris, '#ff092d'); SP.circRed = tintRed(SP.circ, '#f01835'); SP.fibRed = tintRed(SP.fib, '#ff3448');
    SP.irisBloom = mk(ir * 5.2, ir * 5.2, (g, w) => {
      const c = w / 2, gr = g.createRadialGradient(c, c, 0, c, c, c);
      gr.addColorStop(0, 'rgba(255,18,40,.60)');
      gr.addColorStop(0.33, 'rgba(255,8,35,.44)');
      gr.addColorStop(0.63, 'rgba(184,0,25,.21)');
      gr.addColorStop(1, 'rgba(115,0,19,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
    SP.spiceHalo = mk(R * 4.1, R * 4.1, (g, w) => {
      const c = w / 2;
      const gr = g.createRadialGradient(c, c, R * 0.91, c, c, c);
      gr.addColorStop(0, 'rgba(255,48,57,.86)');
      gr.addColorStop(0.16, 'rgba(255,10,37,.79)');
      gr.addColorStop(0.37, 'rgba(197,0,30,.40)');
      gr.addColorStop(0.69, 'rgba(112,0,20,.18)');
      gr.addColorStop(1, 'rgba(68,0,12,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
    SP.spiceRing = ringSpr('255,32,55');
    const ssk = Math.max(5, R * 0.032);
    SP.spiceSpark = mk(ssk * 2, ssk * 2, g => {
      const gr = g.createRadialGradient(ssk, ssk, 0, ssk, ssk, ssk);
      gr.addColorStop(0, 'rgba(255,246,221,1)');
      gr.addColorStop(0.18, 'rgba(255,117,85,.86)');
      gr.addColorStop(0.55, 'rgba(237,14,40,.38)');
      gr.addColorStop(1, 'rgba(156,0,27,0)');
      g.fillStyle = gr; g.fillRect(0, 0, ssk * 2, ssk * 2);
    });
    SP.ssk = ssk;
    SP.buildSpice = null;
  }

  /* ---------- background behind the globe only: dark circuit board + flowing data pulses + digital rain + faint hex readouts ----------
     Drawn on its own canvas (#dome-bg, under the dome), masked to a soft ellipse around the globe, deliberately dimmer than the globe. */
  const GLY = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789ABCDEF<>+=*';
  function buildBg(W, H, faceY) {
    const BW = Math.min(W, Math.ceil(cw * 2.15)), BH = Math.min(H, Math.ceil(ch * 1.55));
    const top = clamp(Math.round(faceY - BH / 2), 0, H - BH);
    const left = Math.round((W - BW) / 2);
    Object.assign(bgc.style, { width: BW + 'px', height: BH + 'px', left: left + 'px', top: top + 'px' });
    bgc.width = Math.ceil(BW * dpr); bgc.height = Math.ceil(BH * dpr);
    const bx = BW / 2, by = faceY - top;
    let seed = 20261203; const rr = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const pitch = Math.max(14, R * 0.085);
    // circuit routes: orthogonal + 45-degree segments snapped to the grid, from pads outward
    const routes = []; const gx = Math.floor(BW / pitch), gy = Math.floor(BH / pitch);
    for (let i = 0; i < 90; i++) {
      let x = Math.floor(rr() * gx), y = Math.floor(rr() * gy), d = Math.floor(rr() * 4); const pts = [[x, y]];
      const segs = 4 + Math.floor(rr() * 8);
      for (let sgm = 0; sgm < segs; sgm++) {
        const len = 2 + Math.floor(rr() * 6); const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
        if (rr() < 0.55) d = (d + (rr() < 0.5 ? 2 : -2) + 8) % 8; else if (rr() < 0.22) d = (d + (rr() < 0.5 ? 1 : -1) + 8) % 8;
        x += dirs[d][0] * len; y += dirs[d][1] * len; if (x < 0 || y < 0 || x > gx || y > gy) break; pts.push([x, y]);
      }
      if (pts.length > 2) routes.push({ a: rr() < 0.3, pts: pts.map(([px, py]) => [px * pitch + (BW - gx * pitch) / 2, py * pitch + (BH - gy * pitch) / 2]) });
    }
    const st = mk(BW, BH, g => {
      g.strokeStyle = 'rgba(60,105,190,0.07)'; g.lineWidth = 1; g.beginPath();
      for (let x = (BW - gx * pitch) / 2; x <= BW; x += pitch) { g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, BH); }
      for (let y = (BH - gy * pitch) / 2; y <= BH; y += pitch) { g.moveTo(0, Math.round(y) + 0.5); g.lineTo(BW, Math.round(y) + 0.5); } g.stroke();
      routes.forEach(rt => { const c = rt.a ? '255,175,90' : '90,150,255';
        g.strokeStyle = `rgba(${c},0.22)`; g.lineWidth = 1.1; g.lineJoin = 'round'; g.beginPath(); rt.pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke();
        g.strokeStyle = `rgba(${c},0.07)`; g.lineWidth = 4; g.stroke();
        [rt.pts[0], rt.pts[rt.pts.length - 1]].forEach(([px, py]) => { g.fillStyle = `rgba(${c},0.55)`; g.beginPath(); g.arc(px, py, 2.4, 0, TAU); g.fill(); g.strokeStyle = `rgba(${c},0.35)`; g.lineWidth = 1; g.beginPath(); g.arc(px, py, 5, 0, TAU); g.stroke(); }); });
      for (let i = 0; i < 9; i++) { const cwid = pitch * (3 + Math.floor(rr() * 3)), chh = pitch * (2 + Math.floor(rr() * 3)), px = Math.floor(rr() * (gx - 6)) * pitch, py = Math.floor(rr() * (gy - 5)) * pitch;
        g.strokeStyle = 'rgba(110,170,255,0.2)'; g.lineWidth = 1; g.strokeRect(px, py, cwid, chh); g.fillStyle = 'rgba(40,80,160,0.07)'; g.fillRect(px, py, cwid, chh);
        for (let q = 0; q < 6; q++) { g.fillStyle = 'rgba(130,190,255,0.28)'; g.fillRect(px + (q + 0.5) * cwid / 6 - 1, py - 3, 2, 3); g.fillRect(px + (q + 0.5) * cwid / 6 - 1, py + chh, 2, 3); } }
      const fs = clamp(R * 0.045, 8, 12); g.font = `${fs}px Consolas, "Courier New", monospace`; g.textBaseline = 'top';
      for (let i = 0; i < 22; i++) { const hx = '0x' + ((rr() * 65535) | 0).toString(16).toUpperCase().padStart(4, '0') + (rr() < 0.4 ? '  ' + ['NOVA.OS', 'SYNC OK', 'TX 0.24ms', 'MEM 7F', 'NODE-' + ((rr() * 99) | 0), 'VOICE//RDY', 'LNK ▲'][(rr() * 7) | 0] : '');
        g.fillStyle = `rgba(${rr() < 0.25 ? '255,190,110' : '120,180,255'},${0.2 + rr() * 0.15})`; g.fillText(hx, rr() * (BW - 120), rr() * (BH - fs)); } });
    // soft ellipse mask (kept strongest near the globe, gone at the edges)
    const mask = mk(BW, BH, (g, w, h) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); g.translate(bx, by); g.scale(w * 0.52, h * 0.52);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.8, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-1.5, -1.5, 3, 3); g.setTransform(dpr, 0, 0, dpr, 0, 0); });
    // pulse sprites + digital rain columns (3 depth layers: far = small/dim/slow, near = larger/brighter/faster)
    const pk = Math.max(3.5, R * 0.022);
    const pulse = c => mk(pk * 2, pk * 2, g => { const gr = g.createRadialGradient(pk, pk, 0, pk, pk, pk); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.25, c + '0.8)'); gr.addColorStop(1, c + '0)'); g.fillStyle = gr; g.fillRect(0, 0, pk * 2, pk * 2); });
    const prt = routes.map(rt => { let L = 0; const acc = [0]; for (let i = 1; i < rt.pts.length; i++) { L += Math.hypot(rt.pts[i][0] - rt.pts[i - 1][0], rt.pts[i][1] - rt.pts[i - 1][1]); acc.push(L); } return { a: rt.a, pts: rt.pts, acc, L }; });
    const pulses = []; for (let i = 0; i < 46; i++) pulses.push({ r: prt[(rr() * prt.length) | 0], t: rr(), v: 50 + rr() * 110 });
    const cols = []; const LAY = [{ fs: 0.034, sp: 30, al: 0.34, n: 16 }, { fs: 0.046, sp: 58, al: 0.48, n: 12 }, { fs: 0.062, sp: 100, al: 0.62, n: 8 }];
    LAY.forEach((ly, li) => { const fsz = clamp(R * ly.fs, 7, 17); for (let i = 0; i < ly.n; i++) { const tail = Math.floor(8 + rr() * 9), cx = rr() * (BW - fsz);
      cols.push({ li, fsz, tail, x: cx, y: rr() * (BH + tail * fsz * 1.1), v: ly.sp * (0.7 + rr() * 0.6), al: ly.al * (0.7 + rr() * 0.5), amber: rr() < 0.2, spr: null, w: fsz * 1.1, h: tail * fsz * 1.1 }); } });
    BG = { BW, BH, bx, by, st, mask, pulses, pa: pulse('rgba(255,185,100,'), pb: pulse('rgba(120,185,255,'), pk, cols, nextCol: 0, colT: 0 };
    cols.forEach(c => redrawCol(c));
  }
  function redrawCol(c) {
    const col = c.amber ? '255,190,110' : '110,190,255';
    c.spr = mk(c.w, c.h, g => { g.font = `${c.fsz}px "MS Gothic", "Yu Gothic", Consolas, monospace`; g.textBaseline = 'top'; g.textAlign = 'center';
      const n = c.tail; for (let i = 0; i < n; i++) { const f = (i + 1) / n; g.fillStyle = i === n - 1 ? 'rgba(235,248,255,0.95)' : `rgba(${col},${(f * f * 0.9).toFixed(3)})`; g.fillText(GLY[(Math.random() * GLY.length) | 0], c.w / 2, i * c.fsz * 1.1); } });
  }
  function drawBg(now, dt) {
    if (!BG) return;
    const B = BG; bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.clearRect(0, 0, B.BW, B.BH); bctx.globalCompositeOperation = 'source-over';
    const lvl = 0.5 + 0.5 * Math.max(S.glow, 0.3);
    bctx.globalAlpha = 0.85 + 0.1 * Math.sin(now * 0.0009); bctx.drawImage(B.st.c, 0, 0, B.st.w, B.st.h);
    bctx.globalCompositeOperation = 'lighter';
    // digital rain
    B.cols.forEach(c => { c.y += c.v * dt * (0.8 + S.glow * 0.8); if (c.y - c.h > B.BH) { c.y = 0; c.x = Math.random() * (B.BW - c.fsz); }
      bctx.globalAlpha = c.al * lvl; bctx.drawImage(c.spr.c, c.x, c.y - c.h, c.spr.w, c.spr.h); });
    B.colT += dt; if (B.colT > 0.09) { B.colT = 0; redrawCol(B.cols[B.nextCol]); B.nextCol = (B.nextCol + 1) % B.cols.length; }
    // data pulses running along the traces
    const spd = 1 + S.glow * 1.3;
    B.pulses.forEach(p => { p.t += p.v * dt * spd / p.r.L; if (p.t >= 1) { p.r = B.pulses[(Math.random() * B.pulses.length) | 0].r; p.t = 0; }
      const fade = Math.min(1, p.t * 8, (1 - p.t) * 8), spr = p.r.a ? B.pa : B.pb;
      for (let j = 0; j < 3; j++) { const d = clamp(p.t * p.r.L - j * B.pk * 0.9, 0, p.r.L); let lo = 0, hi = p.r.acc.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.r.acc[m] < d) lo = m; else hi = m; }
        const f = (d - p.r.acc[lo]) / ((p.r.acc[hi] - p.r.acc[lo]) || 1), x = lerp(p.r.pts[lo][0], p.r.pts[hi][0], f), y = lerp(p.r.pts[lo][1], p.r.pts[hi][1], f);
        bctx.globalAlpha = fade * (0.8 - j * 0.25) * 0.8 * lvl; bctx.drawImage(spr.c, x - B.pk, y - B.pk, spr.w, spr.h); } });
    // fade everything toward the edges (and keep it dimmer than the globe)
    bctx.globalCompositeOperation = 'destination-in'; bctx.globalAlpha = 1; bctx.drawImage(B.mask.c, 0, 0, B.mask.w, B.mask.h);
    bctx.globalCompositeOperation = 'source-over'; bctx.globalAlpha = 1;
  }
  function newSpark(init) { const p = paths[(Math.random() * paths.length) | 0]; return { p, t: init ? Math.random() : 0, v: rnd(55, 150), dir: Math.random() < 0.5 ? 1 : -1, life: init ? rnd(-2, 0) : rnd(-1.5, 0) }; }
  function pointAt(p, d) { d = clamp(d, 0, p.L); let lo = 0, hi = p.acc.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.acc[m] < d) lo = m; else hi = m; }
    const seg = (p.acc[hi] - p.acc[lo]) || 1, f = (d - p.acc[lo]) / seg; return [lerp(p.pts[lo][0], p.pts[hi][0], f), lerp(p.pts[lo][1], p.pts[hi][1], f)]; }

  /* ---------- blink ---------- */
  function blinkAmt(now) {
    if (S.blinkT0 < 0 && now >= S.blinkAt) S.blinkT0 = now;
    if (S.blinkT0 < 0) return 0;
    const ease = x => x * x * (3 - 2 * x);          // smoothstep
    const t = now - S.blinkT0, C = 70, Hd = 20, O = 90;  // ~180ms close/open, natural pace
    if (t < C) return ease(t / C);
    if (t < C + Hd) return 1;
    if (t < C + Hd + O) return 1 - ease((t - C - Hd) / O);
    S.blinkT0 = -1; S.blinkAt = now + (Math.random() < 0.18 ? rnd(180, 320) : rnd(2600, 6200)); return 0;
  }

  let capKey = '', capSpr = null;
  function caption() {
    const fs = clamp(R * 0.085, 13, 21);
    if (!S.caption) { capKey = ''; capSpr = null; return { s: null, fs }; }
    const key = S.caption + '|' + fs + '|' + S.mode;
    if (key !== capKey) {
      capKey = key; ctx.font = `400 ${fs}px "Segoe UI", system-ui, sans-serif`;
      const tw = Math.ceil(ctx.measureText(S.caption).width) + 16, th = Math.ceil(fs * 1.6);
      capSpr = mk(tw, th, (g) => { g.font = `400 ${fs}px "Segoe UI", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = S.mode === 'error' ? 'rgba(255,170,160,0.92)' : 'rgba(236,242,255,0.92)'; g.fillText(S.caption, tw / 2, th / 2); });
    }
    return { s: capSpr, fs };
  }
  function drawWave(now, y, hero) {
    const n = hero ? 52 : 44, bw = Math.max(1.2, R * (hero ? 0.011 : 0.0085)), gap = bw * (hero ? 1.7 : 1.55), x0 = CX - (n * gap) / 2;
    const live = S.mode === 'hearing' ? S.level : S.mode === 'speaking' ? S.speakLevel : (S.act * 0.35);
    const breath = 0.55 + 0.45 * Math.sin(now * 0.0016);
    const base = S.mode === 'idle' ? (hero ? 0.72 * breath : 0.4) : S.mode === 'thinking' || S.mode === 'transcribing' ? 0.3 : 0.12;
    const scale = hero ? 0.28 : 0.17;
    ctx.save();
    if (hero) ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const c = 1 - Math.abs(i - (n - 1) / 2) / (n / 2), wob = 0.5 + 0.5 * Math.sin(now * 0.004 + i * 0.7) * Math.sin(now * 0.0017 + i * 1.3);
      const hgt = Math.max(hero ? 2.2 : 1.2, R * scale * Math.pow(c, hero ? 2.2 : 3) * (base * wob + live * (0.7 + 0.5 * wob)));
      const amber = 0.22 + 0.55 * Math.max(0, Math.sin(now * 0.0022 + i * 0.35));
      if (hero) { ctx.fillStyle = `rgba(${Math.round(110 + amber * 140)},${Math.round(185 - amber * 40)},255,${0.12 + 0.22 * c})`; ctx.fillRect(x0 + i * gap - 1.2, y - hgt * 0.7, bw + 2.4, hgt * 1.4); }
      ctx.fillStyle = `rgba(${Math.round(110 + amber * 130)},${Math.round(185 - amber * 50)},${Math.round(255 - amber * 80)},${(hero ? 0.35 : 0.25) + 0.65 * c})`;
      ctx.fillRect(x0 + i * gap, y - hgt / 2, bw, hgt);
    }
    ctx.restore();
  }

  function startShimmer() { S.shimmerAt = performance.now(); }
  function drawShimmer(now, open) {
    const D = 520, t = now - S.shimmerAt; if (t < 0 || t >= D || open < 0.05) return;
    const u = t / D, ease = Math.sin(u * Math.PI), bloom = Math.sin(Math.min(1, u / 0.45) * Math.PI), sweep = (u - 0.06) / 0.68;
    ctx.globalCompositeOperation = 'lighter';
    META.iris.forEach(([x, y], i) => {
      const px = OX + x * k, py = OY + y * k;
      ctx.globalAlpha = clamp(bloom * 0.9 * open, 0, 1);
      ctx.drawImage(SP.shimBloom.c, px - SP.shimBloom.w / 2, py - SP.shimBloom.h / 2, SP.shimBloom.w, SP.shimBloom.h);
      ctx.save(); ctx.translate(px, py); ctx.rotate(-0.55 + i * 0.08);
      ctx.globalAlpha = clamp(ease * open, 0, 1);
      const off = (clamp(sweep, 0, 1) - 0.5) * SP.ir * 2.4;
      ctx.drawImage(SP.shimGlint.c, off - SP.shimGlint.w / 2, -SP.shimGlint.h / 2, SP.shimGlint.w, SP.shimGlint.h);
      ctx.restore();
      const rr = SP.ir * (1.55 + 1.9 * u);
      ctx.lineWidth = Math.max(1, R * 0.007);
      ctx.globalAlpha = clamp((1 - u) * 0.5 * ease * open, 0, 1); ctx.strokeStyle = 'rgba(140,210,255,0.95)'; ctx.beginPath(); ctx.arc(px, py, rr, 0, TAU); ctx.stroke();
      ctx.globalAlpha = clamp((1 - u) * 0.28 * ease * open, 0, 1); ctx.strokeStyle = 'rgba(255,195,125,0.85)'; ctx.beginPath(); ctx.arc(px, py, rr * 1.14, 0, TAU); ctx.stroke();
    });
    ctx.globalAlpha = clamp(ease * 0.4 * open, 0, 1); put(SP.circ, OX, OY);
    ctx.globalAlpha = 1;
  }

  // state rings (drawn in canvas space around the glass): idle = faint blue pulse; wake/hearing = cyan + expanding ripples; thinking = rotating arcs; speaking = amber-white pulse
  const RW = { B: 0, C: 0, A: 0, T: 0, E: 0 };   // eased ring weights, so state changes cross-fade instead of popping
  // Phase matches the 4s spice-breath animation of the orb (smooth ease-in-out swell).
  function spiceHeartbeat(phase) {
    return 0.5 - 0.5 * Math.cos(TAU * phase);
  }
  function drawSpiceAura(g, w, h, now, x, y, sc, phase, beat, still) {
    g.save();
    g.beginPath(); g.rect(-4, -4, w + 8, h + 8);
    g.moveTo(x + R * sc * 1.03, y); g.arc(x, y, R * sc * 1.03, 0, TAU);
    g.clip('evenodd');
    g.translate(x, y); g.scale(sc, sc);
    g.globalCompositeOperation = 'lighter';
    const halo = SP.spiceHalo, d = halo.w * (1 + beat * 0.18);
    g.globalAlpha = S.spice * (0.18 + beat * 0.82);
    g.drawImage(halo.c, -d / 2, -d / 2, d, d);
    if (!still) {
      const p = (phase - 0.48) / 0.50;
      if (p >= 0 && p < 1) {
        const rd = SP.spiceRing.w * (1 + 0.42 * p);
        g.globalAlpha = S.spice * 0.42 * (1 - p) * (1 - p);
        g.drawImage(SP.spiceRing.c, -rd / 2, -rd / 2, rd, rd);
      }
    }
    const n = 14, t = still ? 0 : now;
    for (let i = 0; i < n; i++) {
      const rise = ((t * 0.00007 + i / n) % 1);
      const ang = i / n * TAU + Math.sin(i * 1.9 + t * 0.00015) * 0.35;
      const rad = R * (1.02 + 0.22 * rise + (still ? 0 : beat * 0.06));
      const ex = Math.cos(ang) * rad, ey = Math.sin(ang) * rad * 0.72 - rise * R * 1.15;
      const fade = Math.sin(Math.PI * rise) * (0.35 + 0.65 * beat);
      const sz = SP.ssk * (0.45 + 0.55 * fade);
      g.globalAlpha = S.spice * fade * 0.7;
      g.drawImage(SP.spiceSpark.c, ex - sz, ey - sz, sz * 2, sz * 2);
    }
    g.restore();
  }
  function drawRings(now, dt) {
    const m = S.mode, hw = SP.ringB.w / 2, ease = 1 - Math.exp(-dt * 9);
    const hear = m === 'hearing' || m === 'wake', think = m === 'thinking' || m === 'transcribing';
    RW.B = lerp(RW.B, think ? 0.18 + 0.08 * Math.sin(now * 0.004) : (hear || m === 'speaking' || m === 'error') ? 0 : 0.1 + 0.07 * Math.sin(now * 0.0017), ease);
    RW.C = lerp(RW.C, hear ? 0.4 + 0.5 * S.level + (m === 'wake' ? 0.3 : 0) : 0, ease);
    RW.A = lerp(RW.A, m === 'speaking' ? 0.25 + 0.35 * S.speakLevel + 0.1 * Math.sin(now * 0.006) : m === 'error' ? 0.35 + 0.15 * Math.sin(now * 0.008) : 0, ease);
    RW.T = lerp(RW.T, think ? 0.85 : 0, ease);
    ctx.globalCompositeOperation = 'lighter';
    const ring = (spr, a, sc) => { if (a < 0.012) return; ctx.globalAlpha = clamp(a, 0, 1); const s = sc || 1; ctx.drawImage(spr.c, CX - hw * s, CY - hw * s, spr.w * s, spr.h * s); };
    ring(SP.ringB, RW.B); ring(SP.ringC, RW.C); ring(SP.ringA, RW.A);
    if (RW.C > 0.05) for (let i = 0; i < 3; i++) { const p = ((now * 0.00085 + i / 3) % 1); ring(SP.ringC, (1 - p) * (0.2 + 0.55 * Math.max(S.level, m === 'wake' ? 0.6 : 0)) * Math.min(1, RW.C * 2), 1 + 0.11 * p); }
    if (RW.A > 0.05) { const p = (now * 0.0011) % 1; ring(SP.ringA, (1 - p) * 0.35 * (0.3 + S.speakLevel) * Math.min(1, RW.A * 3), 1 + 0.08 * p); }
    if (RW.T > 0.02) { ctx.save(); ctx.translate(CX, CY); ctx.rotate(now * 0.0021); ctx.globalAlpha = RW.T; ctx.drawImage(SP.arcs.c, -hw, -hw, SP.arcs.w, SP.arcs.h); ctx.restore(); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  let lastT = 0, fcount = 0, fsince = performance.now(), fps = 0, msAvg = 0;
  let spiceFaceRamp = 0, spiceFaceTarget = 0;
  function frame(now) {
    if (!layout()) return;
    const t0 = performance.now();
    const elapsedMs = now - lastT;
    const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0.016; lastT = now;
    const talking = S.mode === 'speaking', active = S.mode !== 'idle';
    S.speakLevel = talking ? lerp(S.speakLevel, S.speakTarget, 1 - Math.exp(-dt * 10)) : S.speakLevel * Math.exp(-dt * 8);
    S.level = lerp(S.level, S.mode === 'hearing' ? S.act : 0, 1 - Math.exp(-dt * 8));
    const glowT = talking ? 0.45 + 0.55 * S.speakLevel : S.mode === 'hearing' ? 0.55 + 0.35 * S.level : S.mode === 'thinking' || S.mode === 'transcribing' ? 0.45 + 0.2 * Math.sin(now * 0.006) : S.mode === 'wake' ? 0.9 : 0.3 + 0.07 * Math.sin(now * 0.0013);
    S.glow = lerp(S.glow, glowT, 1 - Math.exp(-dt * (talking ? 18 : 7)));
    S.perk = lerp(S.perk, (now - S.wakeAt < 900) ? 1 : (active ? 0.35 : 0), 1 - Math.exp(-dt * 8));
    if (S.spiceUntilAbs && Date.now() >= S.spiceUntilAbs) { S.spiceTarget = 0; S.spiceUntilAbs = 0; }
    S.spice = lerp(S.spice, S.spiceTarget, 1 - Math.exp(-dt * 5.5));  // ~600ms ease to crimson or back to blue
    const faceTarget = A.spicyFace ? S.spiceTarget : 0;
    if (faceTarget === spiceFaceTarget) {
      const step = elapsedMs / 1000;
      spiceFaceRamp = clamp(spiceFaceRamp + (faceTarget ? step : -step), 0, 1);
    }
    spiceFaceTarget = faceTarget;
    const spicyFaceMix = spiceFaceRamp * spiceFaceRamp * (3 - 2 * spiceFaceRamp);
    const spicy = S.spice > 0.02;
    let phase = 0, beat = 0, still = false;
    if (spicy) {
      SP.buildSpice?.();
      const body = document.body;
      still = reducedMotion.matches || body.classList.contains('fx-eco');
      if (S.spiceStart < 0) body.classList.add('spice-on');
      if (S.spiceStart < 0 || (S.spiceStill && !still)) S.spiceStart = now;
      S.spiceStill = still;
      body.style.setProperty('--spice', S.spice.toFixed(3));
      phase = ((now - S.spiceStart) % SPICE_BEAT_MS) / SPICE_BEAT_MS;
      beat = still ? 0.22 : spiceHeartbeat(phase);
    } else {
      if (!S.spiceTarget) S.spice = 0;
      if (S.spiceStart >= 0) {
        S.spiceStart = -1;
        document.body.classList.remove('spice-on');
        document.body.style.removeProperty('--spice');
      }
    }

    const blink = S.forceBlink != null ? S.forceBlink : blinkAmt(now);
    const open = 1 - blink;

    if (!(S.skip & 256)) drawBg(now, dt);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    const bob = Math.sin(now * 0.00105) * R * 0.012 - S.perk * R * 0.025;
    const sc = 1 + 0.006 * Math.sin(now * 0.0014) + S.perk * 0.018;
    const bi = clamp(Math.round((sc - BR0) / BRS), 0, BRN - 1), scq = BR0 + bi * BRS, BF = SP.breath[bi];
    const dr = Math.sin(now * 0.00037) * R * 0.006, dv = Math.cos(now * 0.00029) * R * 0.004;
    const bx = Math.round((CX + dr - BF.cx) * dpr) / dpr, by = Math.round((CY + bob + dv - BF.cy) * dpr) / dpr, cxq = bx + BF.cx, cyq = by + BF.cy;
    const ha = clamp((S.glow - 0.4) * 1.1, 0, 1);
    if (ha > 0.02) { ctx.save(); ctx.translate(cxq, cyq); ctx.scale(scq, scq); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = ha; ctx.drawImage(SP.halo.c, -SP.halo.w / 2, -SP.halo.h / 2, SP.halo.w, SP.halo.h); ctx.restore(); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const SK = S.skip | 0;
    if (!(SK & 64)) ctx.drawImage(BF.c, bx, by, BF.w, BF.h);
    if (spicy) {
      ctx.save();
      ctx.beginPath();
      META.iris.forEach(([x, y]) => {
        const px = cxq + scq * (OX + x * k - CX), py = cyq + scq * (OY + y * k - CY);
        const rr = (META.irisR || 20) * 2.45 * k * scq;
        ctx.moveTo(px + rr, py); ctx.ellipse(px, py, rr, rr * 0.82, 0, 0, TAU);
      });
      ctx.clip();
      ctx.globalAlpha = S.spice;
      ctx.filter = RED_FILTER;
      ctx.drawImage(BF.c, bx, by, BF.w, BF.h);
      ctx.filter = 'none'; ctx.restore();
    }
    if (spicyFaceMix > 0 && BF.spicy && !(SK & 64)) {
      ctx.globalAlpha = spicyFaceMix;
      ctx.drawImage(BF.spicy, bx, by, BF.w, BF.h);
      ctx.globalAlpha = 1;
    }
    if (spicy) {
      if (!(SK & 256) && !night()) {
        const x = BG.bx + cxq - CX, y = BG.by + cyq - CY;
        drawSpiceAura(bctx, BG.BW, BG.BH, now, x, y, scq, phase, beat, still);
      } else {
        drawSpiceAura(ctx, cw, ch, now, cxq, cyq, scq, phase, beat, still);
      }
    }
    if (!(SK & 128)) {
      drawRings(now, dt);
      const sample = window.novaAudio?.sample();
      S.outerAudio = lerp(S.outerAudio || 0, sample?.level || 0, .22);
      const live = Math.max(S.outerAudio, S.speakLevel * .7);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 1.2 + live * 2;
      ctx.strokeStyle = 'rgba(255,87,123,' + (.22 + live * .6) + ')';
      ctx.beginPath();
      ctx.arc(CX, CY, R * 1.10 + live * 4, 0, TAU);
      ctx.stroke();
      put(SP.outerTicks,CX - SP.outerTicks.w / 2,CY - SP.outerTicks.h / 2);
      if (live > .04) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,117,191,' + live + ')';
        ctx.beginPath();
        for (let i = 0; i < 48; i++) {
          const angle = i * TAU / 48;
          const start = R * 1.10, end = start + live * (3 + 17 * Math.abs(Math.sin(i * 1.83)));
          ctx.moveTo(CX + Math.cos(angle) * start,CY + Math.sin(angle) * start);
          ctx.lineTo(CX + Math.cos(angle) * end,CY + Math.sin(angle) * end);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save(); ctx.translate(cxq, cyq); ctx.scale(scq, scq); ctx.translate(-CX, -CY);
    const blinkAlpha = 1 - spicyFaceMix;
    if (blink > 0 && blinkAlpha > 0 && !(SK & 32)) { const ex = OX + SP.eyeAt[0], ey = OY + SP.eyeAt[1];
      ctx.globalAlpha = clamp(blink * 2, 0, 1) * blinkAlpha; put(SP.half, ex, ey);
      if (blink > 0.5) { ctx.globalAlpha = clamp((blink - 0.5) * 2, 0, 1) * blinkAlpha; put(SP.closed, ex, ey); } ctx.globalAlpha = 1; }
    ctx.globalCompositeOperation = 'lighter';
    // circuitry breathes, brighter while she talks / thinks
    const ca = 0.16 + 0.07 * Math.sin(now * 0.0011) + 0.04 * Math.sin(now * 0.0033 + 1.3) + (S.glow - 0.4) * 0.55;
    const cdx = OX - dr * 0.6 + Math.sin(now * 0.0006) * R * 0.003, cdy = OY - dv * 0.6;
    if (ca > 0.02) { ctx.globalAlpha = clamp(ca, 0, 1); put(SP.circ, cdx, cdy); }
    if (spicy && open > 0) {
      ctx.save(); ctx.beginPath();
      META.iris.forEach(([x, y]) => { const px = OX + x * k, py = OY + y * k, rr = (META.irisR || 20) * 3.1 * k; ctx.moveTo(px + rr, py); ctx.ellipse(px, py, rr, rr, 0, 0, TAU); });
      ctx.clip(); ctx.globalAlpha = S.spice * open * (0.22 + 0.25 * beat); put(SP.circRed, cdx, cdy); ctx.restore();
    }
    // eyes: glow pulse + shimmer (dimmed while blinking)
    const ia = (0.04 + 0.04 * Math.sin(now * 0.0023) + S.glow * 0.6) * open;
    if (ia > 0.02 && !(SK & 2)) {
      const ex = OX + SP.eyeAt[0], ey = OY + SP.eyeAt[1], sp = S.spice, fibA = clamp((0.12 + 0.2 * S.glow) * open, 0, 1);
      ctx.globalAlpha = clamp(ia * (1 - sp), 0, 1); if (sp < 0.98) put(SP.iris, ex, ey);
      if (spicy) { ctx.globalAlpha = clamp((ia * 1.35 + open * beat * 0.35) * sp, 0, 1); put(SP.irisRed, ex, ey); }
      META.iris.forEach(([x, y], i) => { ctx.save(); ctx.translate(OX + x * k, OY + y * k);
        if (spicy) {
          const bloom = SP.irisBloom, d = bloom.w * (0.87 + 0.20 * beat);
          ctx.globalAlpha = sp * open * (0.30 + 0.63 * beat); ctx.drawImage(bloom.c, -d / 2, -d / 2, d, d);
        }
        ctx.rotate(now * 0.00018 * (i ? -1 : 1));
        if (sp < 0.98) { ctx.globalAlpha = fibA * (1 - sp); ctx.drawImage(SP.fib.c, -SP.ir, -SP.ir, SP.fib.w, SP.fib.h); }
        if (spicy) { ctx.globalAlpha = fibA * sp * (1 + 1.4 * beat); ctx.drawImage(SP.fibRed.c, -SP.ir, -SP.ir, SP.fibRed.w, SP.fibRed.h); }
        ctx.restore(); }); }
    drawShimmer(now, open);
    // smile glow (follows the voice level when talking)
    const sa = 0.04 + 0.03 * Math.sin(now * 0.0017) + (talking ? 0.7 * S.speakLevel : S.glow * 0.15);
    if (!(SK & 4)) ctx.globalAlpha = clamp(sa, 0, 1), put(SP.smile, OX + SP.smileAt[0], OY + SP.smileAt[1]);
    // sparks travel along the real circuit traces
    const nAct = talking || S.mode === 'thinking' || S.mode === 'transcribing' ? 40 : S.mode === 'idle' ? 20 : 30, spd = 1 + S.glow * 1.4;
    for (let i = 0; i < (SK & 1 ? 0 : nAct); i++) { const s = sparks[i];
      s.life += dt; if (s.life < 0) continue;
      s.t += s.v * dt * spd / s.p.L; if (s.t >= 1) { sparks[i] = newSpark(false); continue; }
      const fade = Math.min(1, s.t * 6, (1 - s.t) * 6), spr = s.p.a ? SP.sparkA : SP.sparkB, d = s.dir > 0 ? s.t * s.p.L : (1 - s.t) * s.p.L;
      for (let j = 0; j < 4; j++) { const [px, py] = pointAt(s.p, d - s.dir * j * SP.sk * 0.7), sz = 1 - j * 0.2;
        ctx.globalAlpha = fade * (1 - j * 0.24) * 0.75; ctx.drawImage(spr.c, OX + px - SP.sk * sz, OY + py - SP.sk * sz, spr.w * sz, spr.h * sz); } }
    // glass: a glint gliding along the rim + an occasional sheen sweep
    const ga = 0.35 + 0.25 * Math.sin(now * 0.0009) + S.perk * 0.3;
    if (!(SK & 8)) { ctx.globalAlpha = clamp(ga, 0, 1); ctx.save(); ctx.translate(CX, CY); ctx.rotate(-0.85 + 0.35 * Math.sin(now * 0.00023)); ctx.drawImage(SP.glint.c, -SP.glint.w / 2, -R * 1.0, SP.glint.w, SP.glint.h); ctx.restore(); }
    if (now >= S.sheenAt && !(SK & 8)) { const t = (now - S.sheenAt) / 1600; if (t >= 1) S.sheenAt = now + rnd(7000, 12000);
      else { ctx.save(); ctx.beginPath(); ctx.arc(CX, CY, R * 0.985, 0, TAU); ctx.clip(); ctx.translate(CX, CY); ctx.rotate(0.5); ctx.globalAlpha = Math.sin(t * Math.PI) * 0.9;
        ctx.drawImage(SP.sheen.c, lerp(-R * 1.6, R * 1.0, t), -R * 1.3, SP.sheen.w, SP.sheen.h); ctx.restore(); } }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.restore();
    const label = modeLabels[S.mode] || 'Nova';
    if (statusText.textContent !== label) statusText.textContent = label;
    const cp = caption();
    const capY = CY + Math.min(R * 1.15 + 17, LH * .515 - 8);
    if (!(SK & 16)) {
      if (cp.s) put(cp.s, CX - cp.s.w / 2, capY - cp.s.h / 2);
      if (!window.NOVA_PREVIEW) drawWave(now, cp.s ? capY + cp.fs * 1.45 : capY, !cp.s);
    }
    fcount++; msAvg += ((performance.now() - t0) - msAvg) * 0.05;
    if (now - fsince >= 1000) { fps = fcount * 1000 / (now - fsince); fcount = 0; fsince = now; }
  }

  /* ---------- scheduler: animation frames with a timer fallback and reduced update rates ---------- */
  const RAF = window.__rawRAF || window.requestAnimationFrame.bind(window);
  let raf = 0, tm = 0, lastSched = 0;
  const night = () => document.body.classList.contains('nova-night');
  const megaOn = () => night();
  const isFocused = () => S.forceFocus != null ? S.forceFocus : document.hasFocus();
  function stop() {
    window.cancelAnimationFrame(raf);
    clearTimeout(tm);
    raf = tm = 0;
  }
  function schedule() {
    bgc.style.visibility = night() ? 'hidden' : 'visible';
    if (document.hidden || megaOn()) return;
    const interval = window.NOVA_FX === 'eco' ? 80 : isFocused() ? 15 : 120;
    const tick = () => {
      stop();
      const now = performance.now();
      if (now - lastSched >= interval) {
        lastSched = now;
        frame(now);
      }
      schedule();
    };
    const arm = () => {
      raf = RAF(tick);
      tm = setTimeout(tick,28);
    };
    const remaining = interval - (performance.now() - lastSched);
    if (remaining > 16) tm = setTimeout(arm,remaining - 16);
    else arm();
  }
  function kick() { stop(); schedule(); }
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('focus', kick); window.addEventListener('blur', () => setTimeout(kick, 60));
  setInterval(() => { const f = isFocused(); if (f !== kick.f) { kick.f = f; kick(); } }, 1500);
  new ResizeObserver(kick).observe(stage);
  cv.addEventListener('click', () => { startShimmer(); try { window.novaVoice?.talk?.(); } catch {} });
  kick.f = isFocused(); kick();

  window.novaDome = {
    setMode(mode, caption) { if (mode === 'wake') { S.wakeAt = performance.now(); startShimmer(); } S.mode = mode; S.caption = caption !== undefined ? scrub(caption) : (mode === 'idle' ? S.idleCaption : S.caption); },
    setIdleCaption(t) { S.idleCaption = scrub(t); if (S.mode === 'idle') S.caption = S.idleCaption; },
    shimmer: startShimmer,
    setSpice(on, untilAbs) {
      if (on === false || on === 'blue' || on === 0) { S.spiceTarget = 0; S.spiceUntilAbs = 0; return; }
      S.spiceTarget = 1;
      if (typeof untilAbs === 'number' && untilAbs > Date.now()) S.spiceUntilAbs = untilAbs;
      else if (!S.spiceUntilAbs || S.spiceUntilAbs <= Date.now()) S.spiceUntilAbs = Date.now() + 150000;
    },
    setLevel(v) { S.act = clamp(+v || 0, 0, 1); }, setSpeak(v) { S.speakTarget = clamp(+v || 0, 0, 1); },
    activity(v) { S.act = clamp(+v || 0, 0, 1); },
    blink() { S.blinkAt = performance.now(); },
    stats: () => ({ fps: +fps.toFixed(1), frameMs: +msAvg.toFixed(2), mode: S.mode, caption: S.caption, focused: isFocused(), hidden: document.hidden, ready, R, size: [cw, ch], dpr, spice: +S.spice.toFixed(3), spiceOn: S.spiceTarget > 0, spiceUntil: S.spiceUntilAbs || 0 }),
    kick,
  };
})();
