(() => {
  'use strict';

  const body = document.body;
  if (!body) return;

  const reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  const isFxEnabled = () =>
    body.dataset.fx !== 'eco' && !reducedMotionQuery.matches;
  const shouldAnimateCanvas = () =>
    isFxEnabled() && !document.hidden && !body.classList.contains('nova-night');

  // One-shot short boot-up reveal on initial load (leaves #stage untouched).
  let bootTimer = 0;
  function clearBootState() {
    if (bootTimer) {
      clearTimeout(bootTimer);
      bootTimer = 0;
    }
    body.classList.remove('holo-boot');
  }
  if (shouldAnimateCanvas()) {
    body.classList.add('holo-boot');
    bootTimer = setTimeout(clearBootState, 1080);
  }

  // Rare, short holographic chromatic glitch layers on dashboard panel headers (transform & opacity only).
  const glitchTargets = [];
  for (const h2 of document.querySelectorAll('.dashboard .card-head h2')) {
    if (h2.querySelector('.holo-glitch-layer')) continue;
    const label = h2.textContent.trim();
    if (!label) continue;
    for (const tone of ['cyan', 'pink']) {
      const layer = document.createElement('span');
      layer.className = `holo-glitch-layer ${tone}`;
      layer.setAttribute('aria-hidden', 'true');
      const spacer = document.createElement('i');
      spacer.className = 'holo-glitch-ico';
      layer.append(spacer, document.createTextNode(label));
      h2.append(layer);
    }
    glitchTargets.push(h2);
  }

  let glitchWaitTimer = 0;
  let glitchEndTimer = 0;
  let activeGlitchEl = null;
  let lastGlitchIndex = -1;

  function stopHeaderGlitch() {
    if (glitchWaitTimer) {
      clearTimeout(glitchWaitTimer);
      glitchWaitTimer = 0;
    }
    if (glitchEndTimer) {
      clearTimeout(glitchEndTimer);
      glitchEndTimer = 0;
    }
    if (activeGlitchEl) {
      activeGlitchEl.classList.remove('holo-glitching');
      activeGlitchEl = null;
    }
  }

  function scheduleHeaderGlitch(initialDelayMs) {
    if (glitchWaitTimer || glitchEndTimer || !glitchTargets.length || !shouldAnimateCanvas()) return;
    const delay = typeof initialDelayMs === 'number'
      ? initialDelayMs
      : 11500 + Math.floor(Math.random() * 7500);
    glitchWaitTimer = setTimeout(() => {
      glitchWaitTimer = 0;
      if (!shouldAnimateCanvas() || !glitchTargets.length) return;
      let idx = Math.floor(Math.random() * glitchTargets.length);
      if (glitchTargets.length > 1 && idx === lastGlitchIndex) {
        idx = (idx + 1) % glitchTargets.length;
      }
      lastGlitchIndex = idx;
      const target = glitchTargets[idx];
      activeGlitchEl = target;
      target.classList.add('holo-glitching');
      glitchEndTimer = setTimeout(() => {
        glitchEndTimer = 0;
        target.classList.remove('holo-glitching');
        if (activeGlitchEl === target) activeGlitchEl = null;
        scheduleHeaderGlitch();
      }, 240);
    }, delay);
  }

  // Shared full-window background HUD canvas (below panels & #stage via z-index: -2 inside body.screen isolation).
  const canvas = document.createElement('canvas');
  canvas.id = 'hud-fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  body.prepend(canvas);

  const ctx = canvas.getContext('2d', { alpha: true }) || canvas.getContext('2d');
  const staticCanvas = document.createElement('canvas');
  const staticCtx = staticCanvas.getContext('2d', { alpha: true }) || staticCanvas.getContext('2d');

  const TWO_PI = Math.PI * 2;
  const FRAME_MS = 1000 / 20; // <= 24 fps CPU budget (20 fps)
  const MAX_PARTICLES = 44;
  const LINK_DIST = 132;
  const LINK_DIST_SQ = LINK_DIST * LINK_DIST;
  const RADAR_SPEED = TWO_PI / 20; // 20 s per full telemetry sweep
  const HEX_R = 40;
  const HEX_DX = HEX_R * 1.5;
  const HEX_DY = HEX_R * Math.sqrt(3);
  const HEX_OFFSETS = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return [Math.cos(a) * (HEX_R - 1.5), Math.sin(a) * (HEX_R - 1.5)];
  });

  // Parallax padding keeps offscreen static layer seamless during pointer shift.
  const PARALLAX_PAD = 18;
  const MAX_PARALLAX_X = 12;
  const MAX_PARALLAX_Y = 8;

  // NOVA OS HUD palette (holographic cyan/blue primary + NOVA pink/violet/gold accents).
  const COLORS = [
    '86, 224, 244',  // --cyan (weighted)
    '86, 224, 244',
    '46, 200, 255',  // --blue
    '46, 200, 255',
    '255, 63, 164',  // --pink
    '162, 89, 255',  // --violet
    '255, 204, 51',  // --gold
  ];

  // Curated telemetry tokens for sparse flanking holographic data-stream columns.
  const STREAM_TOKENS = [
    '0x4F', '1011', 'A7::', '9C.4', '0110', 'F3//', '7E.0', 'SYNC',
    '00B2', '3D::', '1101', 'E8.5', 'N-03', '4A//', '0x1C', '6F.9',
    '1001', 'C2::', '0x8A', '5B.1', 'LINK', '0101', 'D4//', '2F.7',
  ];
  const STREAM_X_FRACS = [0.035, 0.095, 0.165, 0.235, 0.295, 0.705, 0.765, 0.835, 0.905, 0.965];
  const STREAM_FONT = '600 11px Consolas, "Cascadia Mono", monospace';

  let width = 0;
  let height = 0;
  let centerX = 0;
  let centerY = 0;
  let radarRadius = 0;
  let particles = [];
  let hexCells = [];
  let streams = [];
  let radarAngle = -Math.PI * 0.5;
  let gridPhase = 0;
  let elapsed = 0;
  let targetPx = 0;
  let targetPy = 0;
  let px = 0;
  let py = 0;
  let rafId = 0;
  let lastFrame = 0;
  let resizeTimer = 0;
  let cleared = true;

  function strokeHex(targetCtx, cx, cy) {
    targetCtx.beginPath();
    targetCtx.moveTo(cx + HEX_OFFSETS[0][0], cy + HEX_OFFSETS[0][1]);
    for (let k = 1; k < 6; k++) {
      targetCtx.lineTo(cx + HEX_OFFSETS[k][0], cy + HEX_OFFSETS[k][1]);
    }
    targetCtx.closePath();
    targetCtx.stroke();
  }

  function buildStaticLayer() {
    if (!staticCtx || width <= 0 || height <= 0) return;
    staticCanvas.width = width + PARALLAX_PAD * 2;
    staticCanvas.height = height + PARALLAX_PAD * 2;
    staticCtx.clearRect(0, 0, staticCanvas.width, staticCanvas.height);

    staticCtx.save();
    staticCtx.translate(PARALLAX_PAD, PARALLAX_PAD);

    // 1. Faint holographic hex-grid mesh (drawn once per resize) + collect shimmer candidates.
    hexCells = [];
    const cols = Math.ceil(width / HEX_DX) + 2;
    const rows = Math.ceil(height / HEX_DY) + 2;
    const innerR = Math.min(width, height) * 0.16;
    const outerR = radarRadius * 0.98;

    staticCtx.lineWidth = 0.85;
    staticCtx.strokeStyle = 'rgba(86, 224, 244, 0.026)';

    let candidateIdx = 0;
    for (let col = -1; col <= cols; col++) {
      const x = col * HEX_DX;
      const yOffset = (col & 1) ? HEX_DY * 0.5 : 0;
      for (let row = -1; row <= rows; row++) {
        const y = row * HEX_DY + yOffset;
        const dx = x - centerX;
        const dy = y - centerY;
        const dist = Math.hypot(dx, dy);
        if (dist < innerR || dist > outerR) continue;
        strokeHex(staticCtx, x, y);
        candidateIdx++;
        if (candidateIdx % 2 === 0 && hexCells.length < 72) {
          hexCells.push({
            x,
            y,
            dist,
            angle: Math.atan2(dy, dx),
            tint: (candidateIdx % 10 === 0)
              ? '255, 63, 164'
              : (candidateIdx % 6 === 0)
                ? '162, 89, 255'
                : '86, 224, 244',
          });
        }
      }
    }

    // 2. Concentric HUD telemetry rings.
    const rings = [0.22, 0.38, 0.56, 0.78, 0.94];
    for (let i = 0; i < rings.length; i++) {
      const r = radarRadius * rings[i];
      staticCtx.beginPath();
      if (i === 1 || i === 3) staticCtx.setLineDash([5, 11]);
      else staticCtx.setLineDash([]);
      staticCtx.lineWidth = i === 2 ? 1.1 : 0.9;
      staticCtx.strokeStyle = i === 1
        ? 'rgba(255, 63, 164, 0.062)'
        : i === 2
          ? 'rgba(86, 224, 244, 0.068)'
          : 'rgba(86, 224, 244, 0.044)';
      staticCtx.arc(centerX, centerY, r, 0, TWO_PI);
      staticCtx.stroke();
    }
    staticCtx.setLineDash([]);

    // 3. Fine cardinal, 45-degree, and 15-degree reticle calibration ticks.
    const midR = radarRadius * rings[2];
    const outerTickR = radarRadius * rings[3];
    staticCtx.strokeStyle = 'rgba(86, 224, 244, 0.095)';
    staticCtx.lineWidth = 1;
    staticCtx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i * TWO_PI) / 24;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const isCardinal = i % 6 === 0;
      const isEighth = i % 3 === 0;
      const tickLen = isCardinal ? 13 : isEighth ? 8 : 4;
      staticCtx.moveTo(centerX + cos * (midR - tickLen), centerY + sin * (midR - tickLen));
      staticCtx.lineTo(centerX + cos * (midR + 3), centerY + sin * (midR + 3));
      if (isEighth) {
        staticCtx.moveTo(centerX + cos * (outerTickR - tickLen), centerY + sin * (outerTickR - tickLen));
        staticCtx.lineTo(centerX + cos * (outerTickR + 3), centerY + sin * (outerTickR + 3));
      }
    }
    staticCtx.stroke();

    // 4. Subtle horizon glow band for the perspective holographic floor.
    const horizonY = height * 0.63;
    const horizonGrad = staticCtx.createLinearGradient(0, horizonY - 26, 0, horizonY + 46);
    horizonGrad.addColorStop(0, 'rgba(86, 224, 244, 0)');
    horizonGrad.addColorStop(0.38, 'rgba(86, 224, 244, 0.042)');
    horizonGrad.addColorStop(0.55, 'rgba(255, 63, 164, 0.024)');
    horizonGrad.addColorStop(1, 'rgba(86, 224, 244, 0)');
    staticCtx.fillStyle = horizonGrad;
    staticCtx.fillRect(0, horizonY - 26, width, 72);

    staticCtx.restore();
  }

  function buildParticles() {
    const count = Math.min(
      MAX_PARTICLES,
      Math.max(24, Math.floor((width * height) / 40000))
    );
    particles = Array.from({ length: count }, (_, i) => {
      const speed = 5.5 + ((i * 7) % 10);
      const heading = ((i * 137.508) % 360) * (Math.PI / 180);
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: Math.cos(heading) * speed,
        vy: Math.sin(heading) * speed,
        r: (i % 5 === 0) ? 2.0 : 1.1 + (i % 3) * 0.4,
        halo: i % 5 === 0,
        depth: 0.6 + (i % 4) * 0.18,
        rgb: COLORS[i % COLORS.length],
        phase: (i * 0.73) % TWO_PI,
      };
    });
  }

  function buildStreams() {
    const spacing = 22;
    streams = STREAM_X_FRACS.map((xFrac, i) => {
      const count = 4 + (i % 3); // 4-6 tokens per column
      const tokenIndices = Array.from({ length: count }, (_, k) =>
        (i * 5 + k * 3) % STREAM_TOKENS.length
      );
      return {
        xFrac,
        y: ((i * 131) % Math.max(240, height)) - 40,
        speed: 17 + (i % 4) * 5.5, // calm 17-33.5 px/s drift
        spacing,
        count,
        tokenIndices,
        tint: i % 4 === 2 ? '255, 110, 185' : '86, 224, 244',
        phase: i * 1.17,
      };
    });
  }

  function resize() {
    // devicePixelRatio strictly capped at 1 for CPU-rendered Electron performance.
    const nextW = Math.max(1, Math.floor(window.innerWidth));
    const nextH = Math.max(1, Math.floor(window.innerHeight));
    if (nextW === width && nextH === height) return;
    width = nextW;
    height = nextH;
    canvas.width = width;
    canvas.height = height;
    centerX = width * 0.5;
    centerY = height * 0.44;
    radarRadius = Math.hypot(
      Math.max(centerX, width - centerX),
      Math.max(centerY, height - centerY)
    );
    buildStaticLayer();
    buildParticles();
    buildStreams();
    cleared = true;
  }

  function wrapAngleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= TWO_PI;
    while (d < -Math.PI) d += TWO_PI;
    return d;
  }

  function drawPerspectiveFloor(dt, ox, oy) {
    const horizonY = height * 0.63 + oy;
    const floorH = height - horizonY;
    if (floorH < 40) return;

    const vpX = centerX + ox;
    gridPhase = (gridPhase + dt * 0.28) % 1;

    // Crisp faint horizon telemetry rail.
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(86, 224, 244, 0.13)';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(width, horizonY);
    ctx.stroke();

    // Converging perspective floor rays (13 lines, single batched path).
    const rayCount = 12;
    const spread = width * 1.65;
    const startX = vpX - spread * 0.5;
    const stepX = spread / rayCount;
    ctx.strokeStyle = 'rgba(86, 224, 244, 0.068)';
    ctx.beginPath();
    for (let i = 0; i <= rayCount; i++) {
      const bottomX = startX + i * stepX;
      // Start slightly below horizon for clean depth fade.
      const topX = vpX + (bottomX - vpX) * 0.06;
      ctx.moveTo(topX, horizonY + floorH * 0.02);
      ctx.lineTo(bottomX, height + 2);
    }
    ctx.stroke();

    // Scrolling horizontal perspective depth lines (quadratic spacing toward viewer).
    const rowCount = 8;
    for (let i = 0; i < rowCount; i++) {
      const t = (i + gridPhase) / rowCount;
      const depth = t * t;
      const y = horizonY + depth * floorH;
      const alpha = (0.02 + depth * 0.105) * Math.min(1, t * 2.2);
      ctx.strokeStyle = (i % 4 === 0)
        ? `rgba(255, 63, 164, ${(alpha * 0.68).toFixed(3)})`
        : `rgba(86, 224, 244, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawRadarAndHex(ox, oy) {
    const rcx = centerX + ox;
    const rcy = centerY + oy;
    const sweepR = radarRadius * 0.94;
    const sweepSpan = 0.62;

    // Stepped translucent radar sweep wake (zero per-frame gradient allocations).
    const steps = 5;
    const stepArc = sweepSpan / steps;
    for (let s = 0; s < steps; s++) {
      const endA = radarAngle - s * stepArc;
      const startA = endA - stepArc;
      const alpha = 0.042 * (1 - s / steps);
      ctx.beginPath();
      ctx.moveTo(rcx, rcy);
      ctx.arc(rcx, rcy, sweepR, startA, endA);
      ctx.closePath();
      ctx.fillStyle = s === 0
        ? `rgba(86, 224, 244, ${(alpha * 1.15).toFixed(4)})`
        : s === steps - 1
          ? `rgba(255, 63, 164, ${(alpha * 0.9).toFixed(4)})`
          : `rgba(86, 224, 244, ${alpha.toFixed(4)})`;
      ctx.fill();
    }

    // Leading telemetry beam ray + mid-ring tracking blip.
    const cosA = Math.cos(radarAngle);
    const sinA = Math.sin(radarAngle);
    const innerStart = Math.min(width, height) * 0.14;
    ctx.beginPath();
    ctx.moveTo(rcx + cosA * innerStart, rcy + sinA * innerStart);
    ctx.lineTo(rcx + cosA * sweepR, rcy + sinA * sweepR);
    ctx.strokeStyle = 'rgba(86, 224, 244, 0.17)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const blipR = radarRadius * 0.56;
    ctx.beginPath();
    ctx.arc(rcx + cosA * blipR, rcy + sinA * blipR, 2.4, 0, TWO_PI);
    ctx.fillStyle = 'rgba(170, 244, 255, 0.55)';
    ctx.fill();

    // Hex-grid shimmer cells illuminated as the sweep crosses them (locked to static layer parallax).
    ctx.lineWidth = 0.9;
    for (let i = 0; i < hexCells.length; i++) {
      const cell = hexCells[i];
      const diff = wrapAngleDiff(radarAngle, cell.angle);
      if (diff < 0 || diff > sweepSpan) continue;
      const angularFade = 1 - diff / sweepSpan;
      const radialFade = 1 - Math.abs(cell.dist / radarRadius - 0.54) * 1.2;
      if (radialFade <= 0.05) continue;
      const shimmer = 0.6 + 0.4 * Math.sin(elapsed * 1.5 + cell.dist * 0.025);
      const alpha = angularFade * angularFade * radialFade * shimmer * 0.145;
      if (alpha < 0.012) continue;
      ctx.strokeStyle = `rgba(${cell.tint}, ${alpha.toFixed(3)})`;
      strokeHex(ctx, cell.x + ox, cell.y + oy);
    }
  }

  function drawDataStreams(dt, ox, oy) {
    if (width < 720) return;
    ctx.save();
    ctx.font = STREAM_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 0.75;

    for (let i = 0; i < streams.length; i++) {
      const col = streams[i];
      col.y += col.speed * dt;
      const tailLen = col.count * col.spacing;
      if (col.y - tailLen > height + 24) {
        col.y = -24;
        // Cycle one token on wrap for subtle live variety.
        col.tokenIndices[0] = (col.tokenIndices[0] + 7) % STREAM_TOKENS.length;
      }

      const x = Math.round(col.xFrac * width + ox);
      const headY = col.y + oy;
      const topY = Math.max(0, headY - tailLen - 18);
      const botY = Math.min(height, headY + 12);

      if (botY > topY) {
        ctx.strokeStyle = `rgba(${col.tint}, 0.042)`;
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x, botY);
        ctx.stroke();
      }

      for (let k = 0; k < col.count; k++) {
        const gy = headY - k * col.spacing;
        if (gy < -16 || gy > height + 16) continue;
        const fade = 1 - k / col.count;
        const pulse = 0.8 + 0.2 * Math.sin(elapsed * 1.8 + col.phase + k);
        const alpha = (k === 0 ? 0.22 : 0.05 + fade * 0.11) * pulse;
        ctx.fillStyle = k === 0
          ? `rgba(210, 250, 255, ${alpha.toFixed(3)})`
          : `rgba(${col.tint}, ${alpha.toFixed(3)})`;
        ctx.fillText(STREAM_TOKENS[col.tokenIndices[k]], x, gy);
      }
    }
    ctx.restore();
  }

  function drawParticles(dt, baseOx, baseOy) {
    const len = particles.length;
    const rcx = centerX + baseOx * 0.55;
    const rcy = centerY + baseOy * 0.55;

    for (let i = 0; i < len; i++) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < -14) p.x = width + 14;
      else if (p.x > width + 14) p.x = -14;
      if (p.y < -14) p.y = height + 14;
      else if (p.y > height + 14) p.y = -14;
      p.sx = p.x + baseOx * p.depth;
      p.sy = p.y + baseOy * p.depth;
    }

    // Faint connecting constellation lines.
    ctx.lineWidth = 0.75;
    for (let i = 0; i < len; i++) {
      const a = particles[i];
      for (let j = i + 1; j < len; j++) {
        const b = particles[j];
        const dx = a.sx - b.sx;
        const dy = a.sy - b.sy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= LINK_DIST_SQ) continue;
        const strength = 1 - Math.sqrt(d2) / LINK_DIST;
        const alpha = strength * 0.125;
        if (alpha < 0.012) continue;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.strokeStyle = `rgba(${a.rgb}, ${alpha.toFixed(3)})`;
        ctx.stroke();
      }
    }

    // Drifting particle nodes (with soft halo + radar-ping highlight when swept).
    for (let i = 0; i < len; i++) {
      const p = particles[i];
      const ang = Math.atan2(p.sy - rcy, p.sx - rcx);
      const diff = wrapAngleDiff(radarAngle, ang);
      const ping = diff >= 0 && diff < 0.45 ? (1 - diff / 0.45) * 0.34 : 0;
      const pulse = Math.min(0.8, 0.23 + 0.14 * Math.sin(elapsed * 1.15 + p.phase) + ping);
      const radius = p.r + ping * 0.85;

      ctx.beginPath();
      ctx.arc(p.sx, p.sy, radius, 0, TWO_PI);
      ctx.fillStyle = `rgba(${p.rgb}, ${pulse.toFixed(3)})`;
      ctx.fill();

      if (p.halo) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, radius + 3.2, 0, TWO_PI);
        ctx.strokeStyle = `rgba(${p.rgb}, ${(pulse * 0.34).toFixed(3)})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }

  function renderFrame(dt) {
    if (!ctx || width <= 0 || height <= 0) return;
    if (dt <= 0 && !cleared) return;

    elapsed += dt;
    radarAngle = (radarAngle + RADAR_SPEED * dt) % TWO_PI;

    // Smooth damped pointer parallax.
    const lerp = Math.min(1, dt * 4.5);
    px += (targetPx - px) * lerp;
    py += (targetPy - py) * lerp;

    const midOx = px * 0.55;
    const midOy = py * 0.55;

    ctx.clearRect(0, 0, width, height);

    // 1. Pre-rendered static hex mesh, concentric rings, ticks & horizon glow.
    if (staticCanvas.width > 0) {
      ctx.drawImage(
        staticCanvas,
        Math.round(midOx - PARALLAX_PAD),
        Math.round(midOy - PARALLAX_PAD)
      );
    }

    // 2. Animated perspective holographic floor grid.
    drawPerspectiveFloor(dt, px * 0.35, py * 0.35);

    // 3. Rotating telemetry radar sweep & shimmering hex cells.
    drawRadarAndHex(midOx, midOy);

    // 4. Flanking vertical holographic data streams.
    drawDataStreams(dt, px * 0.75, py * 0.75);

    // 5. Drifting particle constellation & radar ping nodes.
    drawParticles(dt, px, py);

    cleared = false;
  }

  function tick(now) {
    if (!shouldAnimateCanvas()) {
      stopCanvas(!isFxEnabled());
      return;
    }
    rafId = requestAnimationFrame(tick);
    if (!lastFrame) {
      lastFrame = now;
      renderFrame(0.016);
      return;
    }
    const deltaMs = now - lastFrame;
    if (deltaMs < FRAME_MS) return;
    lastFrame = now - (deltaMs % FRAME_MS);
    const dt = Math.min(0.12, deltaMs / 1000);
    renderFrame(dt);
  }

  function stopCanvas(shouldClear) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrame = 0;
    if (shouldClear && !cleared && ctx) {
      ctx.clearRect(0, 0, width, height);
      cleared = true;
    }
  }

  function startCanvas() {
    if (!ctx || rafId || !shouldAnimateCanvas()) return;
    if (width === 0 || height === 0) resize();
    lastFrame = 0;
    rafId = requestAnimationFrame(tick);
  }

  function syncCanvasState() {
    if (shouldAnimateCanvas()) {
      startCanvas();
      scheduleHeaderGlitch(5800);
    } else {
      clearBootState();
      stopHeaderGlitch();
      targetPx = 0;
      targetPy = 0;
      px = 0;
      py = 0;
      // Clear canvas completely when FX is off or reduced motion is active; pause on hidden/night.
      stopCanvas(!isFxEnabled());
    }
  }

  // Subtle passive pointer tracking for parallax (zero layout reads).
  window.addEventListener('pointermove', event => {
    if (!shouldAnimateCanvas() || width <= 0 || height <= 0) return;
    const nx = (event.clientX / width) * 2 - 1;
    const ny = (event.clientY / height) * 2 - 1;
    targetPx = -nx * MAX_PARALLAX_X;
    targetPy = -ny * MAX_PARALLAX_Y;
  }, { passive: true });

  window.addEventListener('pointerleave', () => {
    targetPx = 0;
    targetPy = 0;
  }, { passive: true });

  // Smooth number count-up helper for live updating percentage/counter readouts.
  const NUM_RE = /^(-?\d+(?:\.\d+)?)(%?)$/;
  const countUpTargets = [
    { selector: '#notif-count' },
  ];
  const COUNT_OBS_OPTS = { childList: true, characterData: true, subtree: true };
  const activeCountUps = new Map();

  function writeObservedText(el, state, text) {
    if (el.textContent === text) return;
    if (state.observer) state.observer.disconnect();
    el.textContent = text;
    if (state.observer) state.observer.observe(el, COUNT_OBS_OPTS);
  }

  function cancelAllCountUps(snapToTarget) {
    for (const [el, state] of activeCountUps) {
      if (state.raf) cancelAnimationFrame(state.raf);
      state.raf = 0;
      if (snapToTarget && state.targetText != null) {
        writeObservedText(el, state, state.targetText);
        const match = NUM_RE.exec(state.targetText);
        state.lastNum = match ? parseFloat(match[1]) : null;
      }
    }
  }

  function setupCountUp({ selector, skipIfActiveId }) {
    const el = document.querySelector(selector);
    if (!el) return;
    const state = {
      lastNum: null,
      targetText: el.textContent.trim(),
      raf: 0,
      observer: null,
    };
    const initialMatch = NUM_RE.exec(state.targetText);
    if (initialMatch) state.lastNum = parseFloat(initialMatch[1]);
    activeCountUps.set(el, state);

    const observer = new MutationObserver(() => {
      const raw = el.textContent.trim();
      const match = NUM_RE.exec(raw);

      if (!match) {
        if (state.raf) {
          cancelAnimationFrame(state.raf);
          state.raf = 0;
        }
        state.lastNum = null;
        state.targetText = raw;
        return;
      }

      const targetNum = parseFloat(match[1]);
      const suffix = match[2];
      const decimals = (match[1].split('.')[1] || '').length;
      state.targetText = raw;

      const skipSliderDrag = skipIfActiveId && document.activeElement?.id === skipIfActiveId;
      if (!isFxEnabled() || document.hidden || skipSliderDrag) {
        if (state.raf) {
          cancelAnimationFrame(state.raf);
          state.raf = 0;
        }
        state.lastNum = targetNum;
        return;
      }

      const fromNum = state.lastNum === null ? 0 : state.lastNum;
      if (Math.abs(targetNum - fromNum) < 0.001) {
        state.lastNum = targetNum;
        return;
      }

      if (state.raf) cancelAnimationFrame(state.raf);
      const duration = 380;
      const startTime = performance.now();
      let lastStep = 0;

      const step = now => {
        if (!isFxEnabled() || document.hidden || (skipIfActiveId && document.activeElement?.id === skipIfActiveId)) {
          state.raf = 0;
          state.lastNum = targetNum;
          writeObservedText(el, state, raw);
          return;
        }
        const t = Math.min(1, (now - startTime) / duration);
        if (t < 1 && now - lastStep < 38) {
          state.raf = requestAnimationFrame(step);
          return;
        }
        lastStep = now;
        const eased = 1 - Math.pow(1 - t, 3);
        const current = fromNum + (targetNum - fromNum) * eased;
        state.lastNum = current;
        const nextText = t >= 1
          ? raw
          : (decimals ? current.toFixed(decimals) : String(Math.round(current))) + suffix;
        writeObservedText(el, state, nextText);
        if (t < 1) {
          state.raf = requestAnimationFrame(step);
        } else {
          state.raf = 0;
          state.lastNum = targetNum;
        }
      };

      state.raf = requestAnimationFrame(step);
    });

    state.observer = observer;
    observer.observe(el, COUNT_OBS_OPTS);
  }

  for (const cfg of countUpTargets) setupCountUp(cfg);

  // Observe FX toggle (body[data-fx]) and night mode (body.nova-night) without modifying v3.js.
  new MutationObserver(() => {
    if (!isFxEnabled()) cancelAllCountUps(true);
    syncCanvasState();
  }).observe(body, { attributes: true, attributeFilter: ['data-fx', 'class'] });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAllCountUps(true);
    syncCanvasState();
  });

  if (typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', () => {
      if (!isFxEnabled()) cancelAllCountUps(true);
      syncCanvasState();
    });
  } else if (typeof reducedMotionQuery.addListener === 'function') {
    reducedMotionQuery.addListener(() => {
      if (!isFxEnabled()) cancelAllCountUps(true);
      syncCanvasState();
    });
  }

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      if (shouldAnimateCanvas()) renderFrame(0);
    }, 120);
  }, { passive: true });

  resize();
  syncCanvasState();
})();
