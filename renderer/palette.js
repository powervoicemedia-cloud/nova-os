// NOVA OS Ctrl+K command palette — fuzzy search that runs real actions.
(()=>{
  const $=id=>document.getElementById(id);
  const toast=(m,ms)=>window.novaToast?.(m,ms);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  const root=document.createElement('div');
  root.id='palette';
  root.hidden=true;
  root.innerHTML='<div class="pal-back" id="palette-back"></div>'
    +'<div class="pal-box" role="dialog" aria-modal="true" aria-label="Command palette">'
    +'<div class="pal-head"><b>COMMANDS</b><kbd>Ctrl+K</kbd></div>'
    +'<input id="palette-q" type="text" autocomplete="off" spellcheck="false" placeholder="Apps, storage, audio…">'
    +'<ul id="palette-list" role="listbox"></ul>'
    +'<div class="pal-foot"><span><kbd>↑↓</kbd> select</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div>'
    +'</div>';
  document.body.append(root);
  const input=$('palette-q'), list=$('palette-list');
  let items=[], sel=0, open=false, running=false;

  function click(id){const b=$(id);if(!b)throw Error('Control not available');b.click();}
  function staticCommands(){
    return [
      {id:'fx',group:'Deck',title:'Toggle FX / ECO',keys:'fx eco visual effects',run:()=>click('qt-fx')},
      {id:'fx-eco',group:'Deck',title:'Set ECO mode',keys:'eco low fx',run:()=>{if(window.NOVA_FX!=='eco')click('qt-fx');}},
      {id:'fx-max',group:'Deck',title:'Set FX to MAX',keys:'fx max visual',run:()=>{if(window.NOVA_FX==='eco')click('qt-fx');}},
      {id:'audio',group:'Deck',title:'Toggle audio ring',keys:'audio ring',run:()=>click('qt-audio')},
      {id:'wake',group:'Deck',title:'Toggle the voice listener',keys:'wake listen voice listener',run:()=>click('qt-wake')},
      {id:'toasts',group:'Deck',title:'Toggle toasts',keys:'toasts notifications popup',run:()=>click('qt-toast')},
      {id:'spice',group:'Deck',title:'Toggle spice mode',keys:'spice mood red blue',run:()=>click('qt-spice')},
      {id:'storage',group:'System',title:'Show local storage',keys:'disk drive storage',run:async()=>{
        const {drives} = await window.nova.storage();
        const gib = bytes => (bytes / (1024**3)).toFixed(1) + ' GiB';
        toast(drives?.map(d => d.letter + ' ' + gib(d.usedBytes) + ' / ' + gib(d.totalBytes)).join(' · ') || 'Storage usage unavailable.',6000);
      }},
    ].filter(command=>command.id!=='wake'||!$('qt-wake').disabled);
  }

  async function allCommands(q){
    const out=staticCommands();
    try{
      const apps=await window.nova.apps();
      for(const a of apps||[]){
        if(!a?.id)continue;
        out.push({id:'app-'+a.id,group:'Apps',title:'Launch '+a.label,keys:'app open launch '+(a.label||'')+' '+a.id,hint:a.available===false?'not installed':'',run:async()=>{
          const r=await window.nova.smLaunch(a.id);if(!r.ok)throw Error(r.error||'Launch failed');toast(r.note||('Launching '+a.label+'…'));
        }});
      }
    }catch{}
    return out;
  }

  function highlight(t,q){
    const i=t.toLowerCase().indexOf(q);
    if(i<0)return esc(t);
    return esc(t.slice(0,i))+'<mark>'+esc(t.slice(i,i+q.length))+'</mark>'+esc(t.slice(i+q.length));
  }
  function score(q,c){
    const t=c.title, ql=(q||'').toLowerCase().trim();
    if(!ql)return {s:1,title:esc(t)};
    const hay=(c.title+' '+(c.keys||'')+' '+(c.group||'')).toLowerCase();
    if(hay.includes(ql))return {s:200-hay.indexOf(ql)+Math.min(ql.length,30),title:highlight(t,ql)};
    let i=0,s=0,last=-2;
    for(const ch of ql){
      const j=hay.indexOf(ch,i);
      if(j<0)return {s:0,title:esc(t)};
      s+=(j===last+1)?4:1;last=j;i=j+1;
    }
    let qi=0,html='';
    for(let k=0;k<t.length;k++){
      if(qi<ql.length&&t[k].toLowerCase()===ql[qi]){html+='<mark>'+esc(t[k])+'</mark>';qi++;}
      else html+=esc(t[k]);
    }
    return {s:s+10,title:html};
  }

  async function render(){
    const q=input.value;
    const cmds=await allCommands(q);
    const ranked=cmds.map(c=>({c,...score(q,c)})).filter(x=>x.s>0).sort((a,b)=>b.s-a.s||a.c.title.localeCompare(b.c.title));
    items=ranked.slice(0,16);
    if(sel>=items.length)sel=Math.max(0,items.length-1);
    list.replaceChildren(...items.map((x,i)=>{
      const li=document.createElement('li');
      li.className='pal-item'+(i===sel?' on':'');
      li.setAttribute('role','option');
      li.innerHTML='<span class="pal-g">'+esc(x.c.group)+'</span><span class="pal-t">'+x.title+'</span>'+(x.c.hint?'<small>'+esc(x.c.hint)+'</small>':'');
      li.onmousedown=e=>{e.preventDefault();sel=i;run();};
      li.onmouseenter=()=>{sel=i;paintSel();};
      return li;
    }));
    if(!items.length){const li=document.createElement('li');li.className='pal-empty';li.textContent='No matching commands';list.append(li);}
  }
  function paintSel(){list.querySelectorAll('.pal-item').forEach((li,i)=>li.classList.toggle('on',i===sel));list.querySelector('.pal-item.on')?.scrollIntoView({block:'nearest'});}

  function show(){
    if(open){input.focus();input.select();return;}
    open=true;root.hidden=false;sel=0;input.value='';
    render();requestAnimationFrame(()=>input.focus());
  }
  function hide(){if(!open)return;open=false;root.hidden=true;}

  async function run(){
    const x=items[sel];if(!x||running)return;
    running=true;hide();
    try{const r=await x.c.run();if(r&&r.cancelled)return;}
    catch(e){toast(e.message||'Command failed',5000);}
    finally{running=false;}
  }

  $('palette-back').onclick=hide;
  input.addEventListener('input',()=>{sel=0;render();});
  input.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();if(items.length){sel=(sel+1)%items.length;paintSel();}}
    else if(e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();if(items.length){sel=(sel-1+items.length)%items.length;paintSel();}}
    else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();run();}
    else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hide();}
    else if(e.key==='Tab'){e.preventDefault();if(items.length){sel=e.shiftKey?(sel-1+items.length)%items.length:(sel+1)%items.length;paintSel();}}
  });

  document.addEventListener('keydown',e=>{
    const k=(e.key||'').length===1?(e.key.toLowerCase()):e.key;
    const want=(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&k==='k'&&!(e.ctrlKey&&e.metaKey);
    if(want){e.preventDefault();e.stopPropagation();if(open)hide();else show();return;}
    if(!open)return;
    if(e.ctrlKey&&!e.altKey&&k==='b'){e.preventDefault();e.stopPropagation();return;}
    if(e.key==='Escape'){
      if($('confirm')?.open)return;
      e.preventDefault();e.stopPropagation();hide();
    }else if((e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Enter')&&e.target!==input){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')run();
      else if(e.key==='ArrowDown'&&items.length){sel=(sel+1)%items.length;paintSel();}
      else if(e.key==='ArrowUp'&&items.length){sel=(sel-1+items.length)%items.length;paintSel();}
    }
  },true);

  window.novaPalette={open:show,close:hide,isOpen:()=>open,runQuery:async q=>{show();input.value=q||'';await render();return items.map(x=>x.c.title);},runSelected:()=>run(),select:i=>{if(i>=0&&i<items.length){sel=i;paintSel();}}};
})();
