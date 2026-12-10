// NOVA OS start menu: pops up from the taskbar orb. Real installed apps, pinned apps, quick links, power.
(()=>{
  const $=id=>document.getElementById(id);
  const orb=$('start-orb');if(!orb||!window.nova||!window.nova.smApps)return;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast=(m,ms)=>window.novaToast?.(m,ms);
  const PAL=['#ff3b4f','#ff8f3a','#ffd34a','#3cf0a0','#2ec8ff','#6f7bff','#c77dff','#ff5fb7'];
  const tint=s=>{let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))>>>0;return PAL[h%PAL.length];};
  const I={
    search:'<path d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5"/>',
    explorer:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    downloads:'<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
    documents:'<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    sleep:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    signout:'<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
    restart:'<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
    shutdown:'<path d="M12 3v9"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    desktop:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 21h8M12 16v5"/>',
    exit:'<path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'
  };
  const svg=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
  const QUICK=[['explorer','File Explorer'],['settings','Settings'],['downloads','Downloads'],['documents','Documents']];
  const POWER=[['lock','Lock'],['desktop','Show Desktop'],['signout','Sign out'],['restart','Restart'],['shutdown','Shut down']];
  const ASK={signout:['Sign out of Windows?','Every open app closes. Save your work first.','Sign out'],
             restart:['Restart Windows?','Save your work first. Windows will restart right away.','Restart'],
             shutdown:['Shut down Windows?','Save your work first. The PC will power off right away.','Shut down'],
             exit:['Exit NOVA OS?','You will go back to the normal Windows desktop. Launch NOVA OS again with npm start.','Exit NOVA OS']};

  const m=document.createElement('div');m.id='startmenu';m.hidden=true;m.setAttribute('role','dialog');m.setAttribute('aria-label','Start menu');
  m.innerHTML=`
  <header class="sm-head"><div class="sm-title"><h2><svg class="icon" aria-hidden="true"><use href="#icon-orbit"/></svg>Start</h2><button type="button" data-dismiss aria-label="Close Start">×</button></div>
    <label class="sm-search">${svg('search')}<input id="sm-q" type="text" placeholder="Search apps" spellcheck="false" autocomplete="off" aria-label="Search apps"></label></header>
  <details class="sm-links"><summary>Pins &amp; shortcuts</summary>
    <section class="sm-pinned"><div id="sm-pins"></div></section>
    <nav class="sm-quick">${QUICK.map(([k,l],i)=>`<button type="button" data-quick="${k}" style="--c:${PAL[(i*2+4)%8]}">${svg(k)}<span>${l}</span></button>`).join('')}</nav>
  </details>
  <section class="sm-all"><h4><span id="sm-all-title">All apps</span><small id="sm-count"></small></h4><div id="sm-list" role="listbox"><div class="sm-empty">Loading apps…</div></div></section>
  <footer class="sm-foot"><div class="sm-power">${POWER.map(([k,l,t])=>`<button type="button" data-power="${k}" title="${t||l}">${l}</button>`).join('')}</div></footer>`;
  document.body.append(m);
  orb.title='Start';orb.setAttribute('aria-haspopup','dialog');orb.setAttribute('aria-expanded','false');

  const q=$('sm-q'),listEl=$('sm-list'),pinsEl=$('sm-pins');
  let apps=[],pins=[],shown=[],sel=0,loaded=false,loading=null,iconMap=new Map(),closeT=0;
  const isOpen=()=>!m.hidden&&m.classList.contains('open');

  function tile(a){const ic=iconMap.get(a.id);const c=tint(a.name);
    return ic?`<img src="${ic}" alt="">`:`<b class="sm-mono" style="--c:${c}">${esc((a.name.match(/[A-Za-z0-9]/)||['?'])[0].toUpperCase())}</b>`;}
  function renderPins(){pinsEl.innerHTML=pins.length?pins.map((p,i)=>{const a=apps.find(x=>x.id===p.id)||{id:p.id,name:p.label};
      return `<button type="button" class="sm-pin" data-id="${esc(p.id)}" style="--c:${PAL[i%8]};--d:${i*22}ms" title="${esc(a.name)}"><span class="sm-ic">${tile(a)}</span><span class="sm-lbl">${esc(p.label)}</span></button>`;}).join(''):'<div class="sm-empty">No pinned apps found</div>';}
  function renderList(){
    const t=q.value.trim().toLowerCase();
    if(t){const words=t.split(/\s+/);shown=apps.filter(a=>{const h=(a.name+' '+a.folder).toLowerCase();return words.every(w=>h.includes(w));})
      .sort((a,b)=>(b.name.toLowerCase().startsWith(t)-a.name.toLowerCase().startsWith(t))||a.name.localeCompare(b.name));}
    else shown=apps;
    m.classList.toggle('searching',!!t);$('sm-all-title').textContent=t?'Best matches':'All apps';
    $('sm-count').textContent=loaded?shown.length+(t?' found':''):'';
    if(sel>=shown.length)sel=0;
    if(!loaded){listEl.innerHTML='<div class="sm-empty">Loading apps…</div>';return;}
    if(!shown.length){listEl.innerHTML=`<div class="sm-empty">No apps match “${esc(q.value.trim())}”</div>`;return;}
    let html='';
    shown.forEach((a,i)=>{
      html+=`<button type="button" class="sm-app${i===sel?' sel':''}" role="option" data-id="${esc(a.id)}" data-i="${i}" style="--c:${tint(a.name)}"><span class="sm-ic">${tile(a)}</span><span class="sm-name">${esc(a.name)}</span>${a.folder?`<small>${esc(a.folder)}</small>`:a.kind==='uwp'?'<small>Windows app</small>':a.kind==='web'?'<small>Web link</small>':''}</button>`;});
    listEl.innerHTML=html;
  }
  async function loadIcons(){const need=apps.filter(a=>!iconMap.has(a.id)).map(a=>a.id);
    for(let i=0;i<need.length;i+=40){const r=await window.nova.smIcons(need.slice(i,i+40)).catch(()=>({}));for(const id of need.slice(i,i+40))iconMap.set(id,r[id]||'');}
    if(isOpen()){renderPins();const st=listEl.scrollTop;renderList();listEl.scrollTop=st;}}
  function load(force){if(loading)return loading;
    loading=window.nova.smApps(force===true).then(r=>{if(!r||!r.ok)throw Error(r?.error||'Could not read your apps');apps=r.apps;pins=r.pins;loaded=true;renderPins();renderList();loadIcons();})
      .catch(e=>{listEl.innerHTML=`<div class="sm-empty">${esc(e.message)} <button type="button" class="sm-retry">Try again</button></div>`;})
      .finally(()=>{loading=null;});return loading;}

  const quickPanel=$('quick-panel');
  function place(){const r=orb.getBoundingClientRect();const left=Math.round(orb.closest('.dock').getBoundingClientRect().left);const bottom=Math.round(window.innerHeight-orb.closest('.dock').getBoundingClientRect().top+10);
    m.style.left=left+'px';m.style.bottom=bottom+'px';m.style.maxHeight=Math.max(360,Math.round(r.top-28))+'px';m.style.setProperty('--ox',Math.round(r.left+r.width/2-left)+'px');}
  function open(){if(isOpen())return;clearTimeout(closeT);const pm=document.getElementById('power-menu');if(pm)pm.hidden=true;document.getElementById('notif-panel').hidden=true;
    place();m.hidden=false;quickPanel.hidden=false;void m.offsetWidth;m.classList.add('open');orb.classList.add('sm-on');orb.setAttribute('aria-expanded','true');
    q.value='';sel=0;renderPins();renderList();listEl.scrollTop=0;setTimeout(()=>q.focus(),30);load();}
  function close(){if(m.hidden)return;quickPanel.hidden=true;m.classList.remove('open');orb.classList.remove('sm-on');orb.setAttribute('aria-expanded','false');clearTimeout(closeT);closeT=setTimeout(()=>{m.hidden=true;},240);}
  window.novaStartMenu={open,close,toggle:()=>isOpen()?close():open(),isOpen,reload:()=>load(true)};

  async function launch(id,name){close();const r=await window.nova.smLaunch(id).catch(e=>({ok:false,error:e.message}));
    toast(r.ok?'Opening '+(r.name||name||'app')+'…':(r.error||'Could not open that app'),r.ok?2500:5000);
    if(r.ok)window.novaAct?.('os','Start · '+(r.name||name),tint(r.name||name||''));}

  orb.onclick=e=>{e.stopPropagation();window.novaStartMenu.toggle();};
  m.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b||!m.contains(b))return;
    if(b.hasAttribute('data-dismiss')){close();orb.focus();return;}
    if(b.classList.contains('sm-retry'))return load(true);
    if(b.dataset.id)return launch(b.dataset.id,b.querySelector('.sm-name,.sm-lbl')?.textContent);
    if(b.dataset.quick){close();const r=await window.nova.smQuick(b.dataset.quick).catch(e=>({ok:false,error:e.message}));if(!r.ok)toast(r.error||'Could not open that',5000);return;}
    if(b.dataset.power){const a=b.dataset.power;close();
      if(a==='desktop'){const r=await window.nova.desktop().catch(e=>({ok:false,error:e.message}));if(r&&r.ok===false)toast(r.error||'Could not show the desktop',5000);return;}
      if(ASK[a]){const [t,d,y]=ASK[a];if(!await (window.novaConfirm||(()=>Promise.resolve(false)))(t,d,y))return;}
      const r=await window.nova.power(a).catch(e=>({ok:false,error:e.message}));if(r&&r.ok===false)toast(r.error||'That power option failed',5000);}
  });
  q.addEventListener('input',()=>{sel=0;renderList();listEl.scrollTop=0;});
  q.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!shown.length)return;sel=(sel+(e.key==='ArrowDown'?1:-1)+shown.length)%shown.length;
      listEl.querySelectorAll('.sm-app.sel').forEach(x=>x.classList.remove('sel'));const el=listEl.querySelector(`.sm-app[data-i="${sel}"]`);if(el){el.classList.add('sel');el.scrollIntoView({block:'nearest'});}}
    else if(e.key==='Enter'){e.preventDefault();const a=shown[sel];if(a)launch(a.id,a.name);}
  });
  // close: Escape anywhere, or a press outside the menu and orb
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&isOpen()){e.stopPropagation();close();}},true);
  document.addEventListener('pointerdown',e=>{if(isOpen()&&!m.contains(e.target)&&!orb.contains(e.target)&&!quickPanel.contains(e.target)&&!e.target.closest('.holo-panel')&&!e.target.closest('#quick'))close();},true);
  window.addEventListener('blur',()=>{if(isOpen()&&!document.hasFocus())close();});
  window.addEventListener('resize',()=>{if(isOpen())place();});
})();
