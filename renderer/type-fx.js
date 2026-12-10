(() => {
  'use strict';
  const HOLO_KEY = 'nova-os-v3.holo';
  const HOLO_SEED = { fill: 12, blur: 0, glow: 100, bg: 51, speed: 51, typing: true };
  const holoLimits = { fill: 100, blur: 20, glow: 100, bg: 150, speed: 100 };
  const holoState = { ...HOLO_SEED };
  const holoRoot = document.documentElement;
  // Typing speed slider 0..100 -> ms per character (50 = 22 ms default, 100 = 6 ms, 0 = 70 ms)
  const holoTypeMs = () => {
    const s = holoState.speed;
    return s >= 50 ? 22 - (s - 50) * (16 / 50) : 22 + (50 - s) * (48 / 50);
  };
  const holoTypingOn = () => holoState.typing;
  function readHolo(values) {
    if (!values || typeof values.typing !== 'boolean') return null;
    const next = {};
    for (const [key, max] of Object.entries(holoLimits)) {
      if (!Number.isFinite(values[key])) return null;
      next[key] = Math.max(0, Math.min(max, values[key]));
    }
    return { ...next, typing: values.typing };
  }

  function holoApply() {
    // 0 = clear, 40 = base alpha, 100 = 2.6 times base alpha.
    const fill = holoState.fill <= 40 ? holoState.fill / 40 : 1 + (holoState.fill - 40) / 60 * 1.6;
    holoRoot.style.setProperty('--holo-fill', fill.toFixed(3));
    holoRoot.style.setProperty('--holo-glow', (holoState.glow / 50).toFixed(3));
    holoRoot.style.setProperty('--holo-blur', holoState.blur + 'px');
    holoRoot.style.setProperty('--holo-bg', (holoState.bg / 100).toFixed(3));
    holoRoot.classList.toggle('holo-blur', holoState.blur > 0);
    holoRoot.classList.toggle('holo-bg-boost', holoState.bg > 100);
    holoRoot.classList.toggle('holo-bg-off', holoState.bg === 0);
  }

  try {
    const saved = readHolo(JSON.parse(localStorage.getItem(HOLO_KEY)));
    if (saved) Object.assign(holoState, saved);
  } catch { /* storage unavailable */ }
  holoApply();

  const body = document.body;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const tickMs = 40;
  const rowLimit = 7;
  const scrollMs = 225;
  const statusQuietMs = 3000;
  const scrambleGlyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%*';
  const titles = [];
  const statuses = new Map();
  const jobs = new Map();
  let interval = null;
  let logsRunning = false;
  let decryptAt = Infinity;

  const canType = () => !document.hidden && body.dataset.fx !== 'eco' && !reducedMotion.matches && holoTypingOn();
  const directText = el => Array.from(el.childNodes).find(node => node.nodeType === Node.TEXT_NODE);
  const delay = (min, max) => min + Math.random() * (max - min);

  function write(job, text) {
    if (job.node.nodeValue === text) return;
    job.rendered = text;
    job.node.nodeValue = text;
  }

  function finish(key, job, snap = true) {
    if (snap && job.node.parentNode === key && job.node.nodeValue === job.rendered) {
      write(job, job.final);
    }
    key.classList.remove('tw-cursor');
    if (job.status) key.style.removeProperty('--tw-status-width');
    jobs.delete(key);
  }

  function queueText(key, node, start, speed, linger, status = false) {
    const final = node.nodeValue;
    const job = { node, final, rendered: final, chars: Array.from(final), start, speed, linger, status };
    jobs.set(key, job);
    write(job, '');
  }

  function stepText(now) {
    for (const [key, job] of jobs) {
      const elapsed = now - job.start;
      if (elapsed < 0) continue;
      if (job.node.parentNode !== key || job.node.nodeValue !== job.rendered) {
        finish(key, job, false);
        continue;
      }

      if (job.decrypt) {
        if (elapsed >= 575 || key.parentElement.classList.contains('holo-glitching')) {
          finish(key, job);
        } else {
          const frame = Math.floor(elapsed / 50);
          if (frame === job.frame) continue;
          job.frame = frame;
          const resolved = Math.floor(elapsed / 575 * job.chars.length);
          write(job, job.chars.map((char, index) =>
            index < resolved || /\s/u.test(char)
              ? char
              : scrambleGlyphs[Math.floor(Math.random() * scrambleGlyphs.length)]
          ).join(''));
        }
        continue;
      }

      const count = Math.min(job.chars.length, 1 + Math.floor(elapsed / job.speed));
      if (elapsed >= (job.chars.length - 1) * job.speed + job.linger) {
        finish(key, job);
        continue;
      }
      if (job.count === undefined && !job.status) key.classList.add('tw-cursor');
      if (count === job.count) continue;
      job.count = count;
      write(job, job.chars.slice(0, count).join(''));
    }
  }

  for (const heading of document.querySelectorAll('.dashboard .card-head h2')) {
    const node = directText(heading);
    if (!node?.nodeValue.trim()) continue;
    const span = document.createElement('span');
    span.className = 'tw-title';
    heading.insertBefore(span, node);
    span.append(node);
    titles.push({ span, node, label: node.nodeValue });
    if (canType()) queueText(span, node, performance.now() + 160 + (titles.length - 1) * 120, holoTypeMs() * (20 / 22), 600);
  }

  function stepDecrypt(now) {
    if (now < decryptAt) return;
    const available = titles.filter(({ span }) =>
      !jobs.has(span) && !span.parentElement.classList.contains('holo-glitching'));
    if (!available.length) {
      decryptAt = now + 700;
      return;
    }
    const { span, node, label } = available[Math.floor(Math.random() * available.length)];
    jobs.set(span, {
      node, final: label, rendered: node.nodeValue, chars: Array.from(label), start: now, decrypt: true,
    });
    decryptAt = now + delay(20000, 35000);
  }

  function updateStatus(el, now) {
    const state = statuses.get(el);
    const node = directText(el);
    const value = node?.nodeValue ?? '';
    const job = jobs.get(el);
    if (job && node === job.node && value === job.rendered) return;
    if (job) finish(el, job, false);
    if (value === state.value) return;

    const quiet = now - state.changedAt >= statusQuietMs;
    state.value = value;
    state.changedAt = now;
    if (!quiet || !canType() || !value.trim()) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return;

    // Reserve the full label width so partial text cannot move the adjacent controls.
    el.style.setProperty('--tw-status-width', `${rect.width}px`);
    queueText(el, node, now, holoTypeMs(), 420, true);
    el.classList.add('tw-cursor');
  }

  const decks = [
    [
      () => '> orb / ambient animation',
      () => '> renderer / heartbeat',
      () => '> windows / dock',
    ],
    [
      () => '> hud / frame sync',
      () => '> circuitry / pulse',
      () => '> display / ready',
    ],
  ];

  const canvas = document.getElementById('hud-fx-canvas');
  let anchor = canvas;
  const logs = canvas ? decks.map((lines, index) => {
    const panel = document.createElement('div');
    panel.className = `tw-log tw-log-${index === 0 ? 'left' : 'right'}`;
    panel.setAttribute('aria-hidden', 'true');
    const rows = document.createElement('div');
    rows.className = 'tw-log-rows';
    panel.append(rows);
    anchor.after(panel);
    anchor = panel;
    return { rows, lines, index: 0, phase: 'hold', next: 0, row: null };
  }) : [];

  function holdLog(log, now) {
    if (log.row) {
      if (log.row.textContent !== log.final) log.row.textContent = log.final;
      log.row.classList.remove('tw-cursor');
      log.row = null;
    }
    log.phase = 'hold';
    log.next = now + delay(800, 1500);
  }

  function stepLog(log, now) {
    if (log.phase === 'type') {
      const count = 1 + Math.floor((now - log.start) / (holoTypeMs() * (21 / 22)));
      if (count >= log.chars.length) {
        holdLog(log, now);
      } else if (count !== log.count) {
        log.count = count;
        log.row.textContent = log.chars.slice(0, count).join('');
      }
      return;
    }
    if (now < log.next) return;
    if (log.phase === 'scroll') {
      log.rows.firstElementChild.remove();
      log.rows.classList.remove('tw-log-scroll');
    } else if (log.rows.childElementCount >= rowLimit) {
      log.rows.classList.add('tw-log-scroll');
      log.phase = 'scroll';
      log.next = now + scrollMs;
      return;
    }

    const lineNumber = log.index++;
    log.final = log.lines[lineNumber % log.lines.length]();
    log.chars = Array.from(log.final);
    log.row = document.createElement('div');
    log.row.className = lineNumber % 4 === 3 ? 'tw-log-line tw-log-accent tw-cursor' : 'tw-log-line tw-cursor';
    log.rows.append(log.row);
    log.start = now;
    log.count = 1;
    log.row.textContent = log.chars[0];
    log.phase = 'type';
  }

  function tick() {
    const now = performance.now();
    stepText(now);
    if (logsRunning) {
      for (const log of logs) stepLog(log, now);
      stepDecrypt(now);
    }
    syncInterval();
  }

  function syncInterval() {
    if (canType() && (jobs.size || logsRunning)) {
      if (interval === null) interval = window.setInterval(tick, tickMs);
    } else if (interval !== null) {
      window.clearInterval(interval);
      interval = null;
    }
  }


  function syncStaticLogs() {
    const showStatic = !holoTypingOn() && !document.hidden && body.dataset.fx !== 'eco'
      && !reducedMotion.matches && !body.classList.contains('nova-night');
    for (const log of logs) {
      const panel = log.rows.parentElement;
      if (!panel) continue;
      panel.classList.toggle('tw-log-static', showStatic);
      if (showStatic && log.rows.childElementCount === 0) {
        for (let i = 0; i < rowLimit; i++) {
          const line = document.createElement('div');
          line.className = i % 4 === 3 ? 'tw-log-line tw-log-accent' : 'tw-log-line';
          line.textContent = log.lines[i % log.lines.length]();
          log.rows.append(line);
        }
      }
    }
  }

  function syncMode() {
    const now = performance.now();
    const typingEnabled = canType();
    if (!typingEnabled) {
      for (const [key, job] of jobs) finish(key, job);
    }
    const runLogs = typingEnabled && logs.length > 0 && !body.classList.contains('nova-night');
    syncStaticLogs();
    if (runLogs !== logsRunning) {
      logsRunning = runLogs;
      if (runLogs) {
        logs.forEach((log, index) => { log.next = now + 275 + index * 625; });
        decryptAt = now + delay(20000, 35000);
      } else {
        for (const log of logs) {
          log.rows.classList.remove('tw-log-scroll');
          holdLog(log, now);
        }
        for (const [key, job] of jobs) {
          if (job.decrypt) finish(key, job);
        }
      }
    }
    syncInterval();
  }

  new MutationObserver(syncMode).observe(body, { attributes: true, attributeFilter: ['data-fx', 'class'] });
  document.addEventListener('visibilitychange', syncMode);
  reducedMotion.addEventListener('change', syncMode);
  syncMode();
})();
