(() => {
  'use strict';

  const stage = document.getElementById('stage');
  const domeBg = stage?.querySelector('#dome-bg');
  if (!domeBg) return;

  const body = document.body;
  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const tau = Math.PI * 2;
  const frameMs = 1000 / 20;   // CPU budget: 20 fps for the small particle/arc canvas
  const layer = document.createElement('div');
  layer.id = 'orb-fx';
  layer.hidden = true;
  layer.setAttribute('aria-hidden', 'true');
  domeBg.after(layer);

  function add(className, parent = layer, tag = 'div') {
    const el = document.createElement(tag);
    el.className = className;
    parent.append(el);
    return el;
  }

  add('orb-aura-field').append(document.createElement('i'));
  const shield = add('orb-shield');
  for (let i = 0; i < 4; i++) add('orb-hex-lines', shield, 'i');

  // The CSS ellipses and the canvas arc endpoints share the same geometry.
  const rings = [
    { radius: 1.18, tilt: -15, squash: .78, nodes: 2 },
    { radius: 1.37, tilt: 35, squash: .54, nodes: 3 },
    { radius: 1.55, tilt: -34, squash: .47, nodes: 2 },
  ];
  rings.forEach((ring, index) => {
    const plane = add('orb-ring-plane orb-ring-plane-' + (index + 1));
    plane.style.setProperty('--ring-size', (100 * ring.radius / 1.7) + '%');
    plane.style.setProperty('--ring-tilt', ring.tilt + 'deg');
    plane.style.setProperty('--ring-squash', ring.squash);
    const rotor = add('orb-ring-rotor', plane);
    for (let i = 0; i < ring.nodes; i++) add('orb-ring-node', rotor, 'i');
    const radians = ring.tilt * Math.PI / 180;
    ring.cos = Math.cos(radians);
    ring.sin = Math.sin(radians);
  });

  const canvas = add('orb-particles', layer, 'canvas');
  const ctx = canvas.getContext('2d');
  const paletteNames = ['cyan', 'pink', 'violet'];
  let palette = [];
  let spice = null;
  let radius = 0;
  let center = 0;
  let timer = null;
  let level = 0;
  let shownLevel = 0;
  let lastSample = -Infinity;
  let lastFrame = -Infinity;
  let startedAt = 0;
  let nextArc = Infinity;
  let arc = null;

  const random = (min, max) => min + Math.random() * (max - min);
  const particles = paletteNames.map((_, color) => Array.from({ length: color === 0 ? 12 : 10 }, (_, i) => ({
    phase: random(0, tau),
    speed: random(.11, .42) * (color === 1 ? -1 : 1),
    distance: random(1.16, 1.63),
    squash: random(.56, .78),
    size: i % 4 === 0 ? random(1.2, 1.55) : random(.55, 1.05),
  })));

  function syncPalette() {
    const next = body.classList.contains('spice-on');
    if (spice === next) return;
    spice = next;
    const styles = getComputedStyle(layer);
    palette = paletteNames.map(name => 'rgb(' + styles.getPropertyValue('--orb-' + name).trim() + ')');
  }

  function setLevel(value) {
    if (shownLevel === value) return;
    shownLevel = value;
    layer.style.setProperty('--orb-level', value);
  }

  function sampleAudio(now) {
    if (now - lastSample < 100) return;
    lastSample = now;
    const sample = window.novaAudio?.sample?.();
    let target = 0;
    if (Number.isFinite(sample?.level)) {
      const speaking = window.novaDome?.stats?.()?.mode === 'speaking';
      target = Math.min(1, Math.max(speaking ? .18 : 0, sample.level));
    }
    level += (target - level) * (target > level ? .63 : .22);
    setLevel(Math.round(level * 100) / 100);
  }

  function ringPoint(ring, angle) {
    const x = radius * ring.radius * Math.cos(angle);
    const y = radius * ring.radius * ring.squash * Math.sin(angle);
    return [center + x * ring.cos - y * ring.sin, center + x * ring.sin + y * ring.cos];
  }

  function makeArc(now) {
    const angle = random(0, tau);
    const from = ringPoint(rings[0], angle);
    const to = ringPoint(rings[2], angle + random(-.22, .22));
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const points = [from];
    for (let i = 1; i < 7; i++) {
      const offset = random(-.16, .16);
      points.push([from[0] + dx * i / 7 - dy * offset, from[1] + dy * i / 7 + dx * offset]);
    }
    points.push(to);
    return { points, start: now, end: now + random(150, 250) };
  }

  function draw(now) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const elapsed = (now - startedAt) / 1000;
    for (let color = 0; color < particles.length; color++) {
      ctx.fillStyle = palette[color];
      ctx.globalAlpha = .40 + shownLevel * .24;
      ctx.beginPath();
      for (const p of particles[color]) {
        const angle = p.phase + p.speed * elapsed;
        const distance = radius * p.distance;
        const x = center + Math.cos(angle) * distance;
        const y = center + Math.sin(angle) * distance * p.squash + (x - center) * .11;
        ctx.moveTo(x + p.size, y);
        ctx.arc(x, y, p.size, 0, tau);
      }
      ctx.fill();
    }

    if (now >= nextArc) {
      arc = makeArc(now);
      nextArc = now + random(3000, 7000);
    }
    if (arc && now < arc.end) {
      const flicker = (1 - (now - arc.start) / (arc.end - arc.start)) * random(.52, 1);
      ctx.beginPath();
      ctx.moveTo(...arc.points[0]);
      for (const point of arc.points.slice(1)) ctx.lineTo(...point);
      ctx.strokeStyle = palette[1];
      ctx.lineWidth = 3;
      ctx.globalAlpha = flicker * .26;
      ctx.stroke();
      ctx.strokeStyle = palette[0];
      ctx.lineWidth = 1;
      ctx.globalAlpha = flicker * .86;
      ctx.stroke();
    }
  }

  function tick() {
    const now = performance.now();
    if (now - lastFrame >= frameMs) {
      lastFrame = now;
      sampleAudio(now);
      draw(now);
    }
    timer = setTimeout(tick, Math.max(1, Math.ceil(lastFrame + frameMs - performance.now())));
  }

  function syncMode() {
    const hidden = document.hidden || radius === 0 || body.dataset.fx === 'eco'
      || body.classList.contains('nova-night') || root.classList.contains('holo-bg-off');
    layer.hidden = hidden;
    const animate = !hidden && !reducedMotion.matches && !!ctx;
    if (!animate) {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      canvas.hidden = true;
      level = 0;
      setLevel(0);
      return;
    }
    syncPalette();
    if (timer !== null) return;
    canvas.hidden = false;
    startedAt = performance.now();
    nextArc = startedAt + random(3000, 7000);
    arc = null;
    tick();
  }

  function resize() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    radius = width < 80 || height < 80 ? 0 : Math.min(219, width * .34, height * .424);
    const size = Math.max(1, Math.ceil(radius * 3.4));
    arc = null;
    layer.style.setProperty('--orb-size', size + 'px');
    layer.style.top = Math.round(height * .485) + 'px';
    // One backing pixel per CSS pixel, independent of monitor DPR.
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = canvas.height = size;
      center = size / 2;
    }
    syncMode();
  }

  const modeObserver = new MutationObserver(syncMode);
  modeObserver.observe(body, { attributes: true, attributeFilter: ['data-fx', 'class'] });
  modeObserver.observe(root, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', syncMode);
  reducedMotion.addEventListener('change', syncMode);
  new ResizeObserver(resize).observe(stage);
  resize();
})();
