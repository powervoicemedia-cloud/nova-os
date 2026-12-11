(() => {
  const $ = id => document.getElementById(id);
  const api = window.nova;
  window.NOVA_PREVIEW = new URLSearchParams(location.search).get('preview') !== 'false';
  const readSetting = key => localStorage.getItem('nova-' + key);
  const saveSetting = (key, value) => localStorage.setItem('nova-' + key, value);
  const timeFormat = new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'});
  const hourFormat = new Intl.DateTimeFormat('en-US',{hour:'numeric',hourCycle:'h23'});
  const dateFormat = new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric'});
  const alerts = new Map();
  const activity = [];
  let toastTimer;
  let toasts = readSetting('toasts') !== 'off';
  function renderAlerts() {
    $('notif-count').textContent = alerts.size + activity.length;
    $('notif-count').hidden = !alerts.size && !activity.length;
    $('notif-list').replaceChildren(...[...alerts.values(),...activity].map(({message,detail,at}) => {
      const item = document.createElement('li');
      const note = document.createElement('b');
      note.textContent = message;
      const text = document.createElement('small');
      text.textContent = detail || timeFormat.format(at);
      item.append(note,text);
      return item;
    }));
    $('notif-empty').hidden = alerts.size + activity.length > 0;
  }
  window.novaToast = (message, ms = 3200) => {
    if (!toasts) return;
    const toast = $('toast');
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
  };
  window.novaNotify = (id, message, detail, {quiet = false} = {}) => {
    const previous = alerts.get(id);
    if (message) {
      alerts.set(id,{message,detail});
      if (!quiet && previous?.message !== message) window.novaToast(message);
    } else alerts.delete(id);
    renderAlerts();
  };
  window.novaAct = (category, message) => {
    const entry = {message,at:new Date()};
    if (category === 'warn') {
      activity.unshift(entry);
      activity.splice(25);
      renderAlerts();
    }
  };
  $('notif-btn').onclick = () => {
    const panel = $('notif-panel');
    if (panel.hidden) window.novaStartMenu?.close();
    panel.hidden = !panel.hidden;
    $('notif-btn').setAttribute('aria-expanded',String(!panel.hidden));
  };
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#notif-panel,#notif-btn')) {
      $('notif-panel').hidden = true;
      $('notif-btn').setAttribute('aria-expanded','false');
    }
  });
  window.novaConfirm = (title, description, accept) => {
    const dialog = $('confirm');
    if (dialog.open) return Promise.resolve(false);
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = description;
    $('confirm-yes').textContent = accept;
    return new Promise(resolve => {
      dialog.addEventListener('close',() => resolve(dialog.returnValue === 'yes'),{once:true});
      dialog.returnValue = '';
      dialog.showModal();
    });
  };
  function watch(key, callback, period) {
    let busy = false;
    async function run() {
      if (busy || document.hidden) return;
      busy = true;
      try { await callback(); window.novaNotify(key, ''); }
      catch { window.novaNotify(key, 'Could not refresh ' + key.toLowerCase()); }
      finally { busy = false; }
    }
    run();
    setInterval(run,period);
  }
  function clock() {
    const now = new Date();
    const h = Number(hourFormat.format(now));
    const clockGreeting = h < 5 ? 'Night Owl Mode' : h < 12 ? 'Good Morning'
      : h < 17 ? 'Good Afternoon' : 'Good Evening';
    const [time, meridiem] = timeFormat.format(now).split(/\s+/);
    const period = document.createElement('small');
    period.textContent = meridiem;
    $('clock-time').replaceChildren(time,period);
    $('clock-date').textContent = dateFormat.format(now);
    $('greeting').textContent = clockGreeting;
    $('clock-ring').style.setProperty('--level',(now.getMinutes() + now.getSeconds()/60)*100/60 + '%');
  }
  clock();
  setInterval(clock,1000);

  const taskbar = $('windows');
  const updateTaskOverflow = () => {
    taskbar.dataset.overflow = String(taskbar.scrollWidth - taskbar.clientWidth - taskbar.scrollLeft > 1);
  };
  new ResizeObserver(updateTaskOverflow).observe(taskbar);
  taskbar.addEventListener('scroll',updateTaskOverflow,{passive:true});
  let windowsKey = '';
  watch('Windows',async () => {
    const {windows} = await api.windows();
    const key = JSON.stringify(windows.map(({hwnd,pid,title,protected:blocked,disabledReason})=>[hwnd,pid,title,blocked,disabledReason]));
    if (key === windowsKey) return;
    windowsKey = key;
    const scroll = taskbar.scrollLeft;
    taskbar.replaceChildren(...windows.map(entry => {
      const chip = document.createElement('div');
      chip.className = 'window-chip';
      const focus = document.createElement('button');
      focus.className = 'task window-focus';
      focus.title = entry.title;
      if (entry.disabledReason) {
        chip.title = entry.title + ' · ' + entry.disabledReason;
        focus.title = chip.title;
        focus.disabled = true;
      }
      const title = document.createElement('span');
      title.textContent = entry.title;
      if (entry.icon) {
        const icon = document.createElement('img');
        icon.src = entry.icon;
        icon.alt = '';
        focus.append(icon);
      }
      focus.append(title);
      focus.onclick = async () => {
        const result = await api.focus(entry.hwnd);
        if (!result.ok) window.novaToast(result.error || 'Windows could not focus ' + entry.title);
      };
      chip.append(focus);
      if (!entry.protected) {
        const dismiss = document.createElement('button');
        dismiss.className = 'window-close';
        dismiss.textContent = '×';
        dismiss.setAttribute('aria-label','Close ' + entry.title);
        const close = async () => {
          const result = await api.closeWindow(entry.hwnd);
          if (!result.ok) window.novaToast(result.error || 'Windows could not close that window');
        };
        dismiss.onclick = close;
        chip.addEventListener('auxclick', event => {
          if (event.button === 1) { event.preventDefault(); close(); }
        });
        chip.append(dismiss);
      }
      return chip;
    }));
    taskbar.scrollLeft = scroll;
    updateTaskOverflow();
  },3000);
  const fx = () => {
    document.body.dataset.fx = window.NOVA_FX;
    $('qt-fx').querySelector('b').textContent = window.NOVA_FX.toUpperCase();
  };
  window.NOVA_FX = readSetting('fx') === 'eco' ? 'eco' : 'max';
  fx();
  $('qt-fx').onclick = () => {
    window.NOVA_FX = window.NOVA_FX === 'eco' ? 'max' : 'eco';
    saveSetting('fx',window.NOVA_FX);
    fx();
    window.novaDome?.kick();
  };
  const markToasts = () => {
    $('qt-toast').querySelector('b').textContent = toasts ? 'ON' : 'OFF';
    $('qt-toast').setAttribute('aria-pressed',String(toasts));
  };
  markToasts();
  $('qt-toast').onclick = () => { toasts = !toasts; saveSetting('toasts',toasts ? 'on' : 'off'); markToasts(); };
  $('qt-desk').onclick = () => api.desktop().then(result => { if (!result.ok) window.novaToast('Could not show the desktop'); });
  const quickPanel = $('quick-panel');
  for (const dockButton of $('quick').querySelectorAll('button')) {
    const button = document.createElement('button');
    const text = document.createElement('span');
    const state = document.createElement('small');
    text.append(dockButton.getAttribute('aria-label'),state);
    button.append(dockButton.querySelector('svg').cloneNode(true),text);
    button.onclick = () => dockButton.click();
    const sync = () => {
      state.textContent = dockButton.querySelector('b').textContent;
      button.disabled = dockButton.disabled;
      if (dockButton.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed',dockButton.getAttribute('aria-pressed'));
      button.title = dockButton.title;
      dockButton.setAttribute('aria-description',state.textContent);
    };
    dockButton.title = dockButton.getAttribute('aria-label');
    new MutationObserver(sync).observe(dockButton,{attributeFilter:['disabled','aria-pressed','title'],childList:true,characterData:true,subtree:true});
    sync();
    $('quick-list').append(button);
  }
  $('quick-close').onclick = () => { quickPanel.hidden = true; };
  $('command-btn').onclick = () => window.novaPalette?.open();
})();
