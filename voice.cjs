const path = require('node:path');
const {spawn} = require('node:child_process');

module.exports = function createVoice({enabled, wakePhrase, apiKey, model}) {
  const phrase = (typeof wakePhrase === 'string' ? wakePhrase.trim().slice(0,80) : '') || 'Hey Nova';
  apiKey = apiKey?.trim();
  model = model?.trim();
  const chatEnabled = Boolean(apiKey && model);
  const voiceEnabled = enabled && process.platform === 'win32';
  const settings = {voiceEnabled, chatEnabled};
  let pending = null;
  let chatting = false;
  const history = [];

  function stop() {
    if (!pending) return;
    pending.canceled = true;
    pending.child.kill();
    return pending.done;
  }

  function listen(mode) {
    if (!voiceEnabled || !['wake','dictation'].includes(mode)) return {ok:false};
    if (pending) return {ok:false, error:'The microphone is already in use.'};
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows',
      'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const worker = path.join(__dirname, 'voice-worker.ps1');
    const env = {...process.env};
    delete env.XAI_API_KEY;
    const done = new Promise(resolve => {
      const child = spawn(shell, ['-NoLogo','-NoProfile','-NonInteractive','-File',worker], {
        windowsHide:true, stdio:['pipe','pipe','ignore'], env,
      });
      const task = {child, canceled:false};
      pending = task;
      let output = '';
      const timeout = mode === 'dictation' ? setTimeout(() => {
        child.kill();
        finish({ok:false, error:'Listening timed out.'});
      }, 25000) : null;
      function finish(result) {
        if (pending !== task) return;
        pending = null;
        clearTimeout(timeout);
        resolve(result);
      }
      child.stdin.on('error', () => {});
      child.stdout.setEncoding('utf8').on('data', chunk => {
        output += chunk;
        if (output.length > 16000) {
          child.kill();
          finish({ok:false, error:'Speech recognizer returned an invalid result.'});
        }
      });
      child.once('error', () => finish({ok:false, error:'Could not start Windows speech recognition.'}));
      child.once('close', code => {
        if (task.canceled) {
          finish({ok:false, canceled:true});
          return;
        }
        if (code === 0) {
          try {
            const result = JSON.parse(output);
            if (result.ok) {
              finish({ok:true, text:typeof result.text === 'string' ? result.text.slice(0,1000) : ''});
              return;
            }
          } catch {}
        }
        finish({ok:false, error:'Windows speech recognition is unavailable. Check the installed recognizer and microphone settings.'});
      });
      const input = Buffer.from(JSON.stringify({mode, phrase}), 'utf8').toString('base64');
      child.stdin.end(input + '\n');
    });
    if (pending) pending.done = done;
    return done;
  }

  async function chat(input) {
    if (!chatEnabled) return {ok:false, error:'Set XAI_API_KEY and XAI_MODEL to enable chat.'};
    const text = typeof input === 'string' ? input.trim().slice(0,1000) : '';
    if (!text) return {ok:false, error:'Enter a message first.'};
    if (chatting) return {ok:false, error:'Wait for the current reply.'};
    chatting = true;
    const message = {role:'user', content:text};
    try {
      const response = await fetch('https://api.x.ai/v1/chat/completions', {
        method:'POST',
        redirect:'error',
        headers:{'Content-Type':'application/json', Authorization:'Bearer ' + apiKey},
        body:JSON.stringify({
          model,
          messages:[
            {role:'system', content:'You are Nova, a desktop companion. Reply conversationally and keep responses concise.'},
            ...history,
            message,
          ],
        }),
        signal:AbortSignal.timeout(30000),
      });
      if (!response.ok) return {ok:false, error:'Grok returned HTTP ' + response.status + '.'};
      const payload = await response.json();
      const reply = payload?.choices?.[0]?.message?.content?.trim().slice(0,4000);
      if (!reply) return {ok:false, error:'Grok returned an empty reply.'};
      history.push(message, {role:'assistant', content:reply});
      if (history.length > 12) history.splice(0, history.length-12);
      return {ok:true, reply};
    } catch {
      return {ok:false, error:'Could not reach Grok.'};
    } finally {
      chatting = false;
    }
  }

  return {settings, listen, stop, chat};
};
