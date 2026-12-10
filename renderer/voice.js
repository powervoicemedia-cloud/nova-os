(() => {
  const api = window.nova;
  const $ = id => document.getElementById(id);
  const dome = window.novaDome;
  const wakeButton = $('qt-wake');
  const spiceButton = $('qt-spice');
  const voiceStatus = $('voice-status');
  const form = $('chat-form');
  const input = $('chat-text');
  const reply = $('chat-reply');
  let settings = {};
  let handsFree = false;
  let generation = 0;
  let busy = false;
  let spice = false;
  let spiceTimer;

  function status(text, mode = 'idle') {
    voiceStatus.textContent = text;
    voiceStatus.hidden = !text;
    dome.setMode(mode);
  }

  function setSpice(on) {
    clearTimeout(spiceTimer);
    spice = on;
    dome.setSpice(spice);
    spiceButton.setAttribute('aria-pressed', String(spice));
    spiceButton.querySelector('b').textContent = spice ? 'ON' : 'OFF';
    if (spice) spiceTimer = setTimeout(() => setSpice(false), 150000);
  }
  spiceButton.onclick = () => setSpice(!spice);

  function showReply(text) {
    reply.textContent = text;
    reply.hidden = false;
  }

  function speak(text) {
    const synth = window.speechSynthesis;
    const voices = synth?.getVoices().filter(entry => entry.localService) || [];
    const voice = voices.find(entry => entry.lang.toLowerCase().startsWith('en')) || voices[0];
    if (!voice || document.hidden) return Promise.resolve();
    return new Promise(resolve => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      const timer = setTimeout(() => { synth.cancel(); finish(); }, 45000);
      function finish() {
        clearTimeout(timer);
        dome.setSpeak(0);
        resolve();
      }
      utterance.onend = utterance.onerror = finish;
      utterance.onstart = () => { status('Speaking…', 'speaking'); dome.setSpeak(.65); };
      synth.speak(utterance);
    });
  }

  async function send(text, spoken) {
    status('Thinking…', 'thinking');
    const result = await api.chat(text);
    if (!result.ok) {
      showReply(result.error || 'Chat unavailable.');
      return;
    }
    showReply(result.reply);
    if (spoken) await speak(result.reply);
  }

  function paintWake() {
    wakeButton.setAttribute('aria-pressed', String(handsFree));
    wakeButton.querySelector('b').textContent = handsFree ? 'ON' : 'OFF';
  }

  async function watchForPhrase() {
    if (!handsFree || busy || document.hidden) return;
    const current = ++generation;
    status('Hands-free listening is on');
    try {
      const result = await api.listen('wake');
      if (current !== generation || !handsFree) return;
      if (result.ok) await talk();
      else {
        handsFree = false;
        paintWake();
        status(result.error || '');
      }
    } catch {
      if (current !== generation) return;
      handsFree = false;
      paintWake();
      status('Windows speech recognition is unavailable.');
    }
  }

  function resumeHandsFree() {
    if (handsFree && !document.hidden) watchForPhrase();
  }

  async function talk() {
    if (!settings.voiceEnabled || document.hidden || busy) return;
    busy = true;
    const current = ++generation;
    try {
      await api.stopListening();
      if (current !== generation) return;
      status('Listening…','hearing');
      const result = await api.listen('dictation');
      if (current !== generation) return;
      if (!result.ok) { status(result.error || ''); return; }
      if (!result.text) { status('No speech detected.'); return; }
      if (settings.chatEnabled) await send(result.text, true);
      else showReply(result.text);
      status('');
    } catch {
      if (current === generation) status('Voice is unavailable.');
    } finally {
      busy = false;
      resumeHandsFree();
    }
  }

  window.novaVoice = {talk};
  wakeButton.onclick = async () => {
    if (busy) return;
    handsFree = !handsFree;
    paintWake();
    if (handsFree) watchForPhrase();
    else {
      ++generation;
      await api.stopListening();
      status('');
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    ++generation;
    input.value = '';
    try {
      await api.stopListening();
      await send(text, false);
      status('');
    } catch {
      status('Chat is unavailable.');
    } finally {
      busy = false;
      resumeHandsFree();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    ++generation;
    handsFree = false;
    paintWake();
    api.stopListening().catch(() => {});
    window.speechSynthesis?.cancel();
    status('');
  });

  api.config().then(config => {
    settings = config;
    wakeButton.disabled = !settings.voiceEnabled;
    $('service-voice').dataset.state = settings.voiceEnabled ? 'up' : 'down';
    $('service-voice').title = settings.voiceEnabled ? 'Local voice enabled' : 'Enable local voice in config.json';
    $('service-chat').dataset.state = settings.chatEnabled ? 'up' : 'down';
    $('service-chat').title = settings.chatEnabled ? 'Grok configured' : 'Set up Grok in .env to enable chat';
    form.hidden = !settings.chatEnabled;
    if (settings.voiceEnabled) {
      const orb = $('dome');
      orb.title = 'Click to talk';
      orb.setAttribute('role', 'button');
      orb.setAttribute('aria-label', 'Talk to Nova');
      orb.tabIndex = 0;
      orb.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          orb.click();
        }
      });
      status('Click the orb to talk, or enable hands-free voice.');
    }
  }).catch(() => {});
})();
