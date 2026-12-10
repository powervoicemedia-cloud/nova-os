// Audio-reactive orb and renderer heartbeat.
(()=>{
  const $=id=>document.getElementById(id);
  /* ---------------- 1. audio-reactive star (read-only listening) ---------------- */
  const AU={on:false,ctx:null,srcs:[],starting:false,info:'off'};
  function addSource(stream,kind){
    const node=AU.ctx.createMediaStreamSource(stream),an=AU.ctx.createAnalyser();
    an.fftSize=1024;an.smoothingTimeConstant=.55;an.minDecibels=-90;an.maxDecibels=-25;node.connect(an);   // analyser only, never connected to speakers
    AU.srcs.push({kind,stream,node,an,buf:new Uint8Array(an.frequencyBinCount),floor:.05,bassAvg:0,bassFloor:.05});
  }
  async function audioStart(){
    if(AU.ctx||AU.starting)return;
    AU.starting=true;
    let stream;
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      if (!AU.on) { stream.getTracks().forEach(track=>track.stop()); return; }
      AU.ctx=new AudioContext({latencyHint:'playback'});
      addSource(stream,'mic');
      await AU.ctx.resume();
    } catch {
      stream?.getTracks().forEach(track=>track.stop());
      AU.on=false;
      audioStop();
      if (!document.hidden) window.novaToast?.('Microphone unavailable for the audio ring.');
    } finally { AU.starting=false; updateInfo(); }
  }
  function audioStop(){for(const s of AU.srcs){try{s.node.disconnect();}catch{}s.stream.getTracks().forEach(t=>t.stop());}AU.srcs=[];if(AU.ctx){AU.ctx.close().catch(()=>{});AU.ctx=null;}updateInfo();}
  function updateInfo(){AU.info=AU.on?(AU.srcs.map(s=>s.kind).join('+')||'no input'):'off';const b=$('qt-audio');if(b){b.classList.toggle('off',!AU.on);b.querySelector('b').textContent=AU.on?'ON':'OFF';b.title='Audio ring ('+AU.info+')';b.setAttribute('aria-pressed',String(AU.on));}}
  const avg=(a,i0,i1)=>{let s=0;for(let i=i0;i<i1;i++)s+=a[i];return s/(i1-i0)/255;};
  let lastSample=null;
  window.novaAudio={sample(){
    if(!AU.on||!AU.srcs.length||document.hidden)return null;
    let level=0,bass=0,beat=false;const bin=AU.ctx.sampleRate/1024;
    for(const s of AU.srcs){s.an.getByteFrequencyData(s.buf);
      const b=avg(s.buf,1,Math.max(2,Math.round(180/bin))),v=avg(s.buf,Math.round(280/bin),Math.round(3200/bin));
      s.floor=v<s.floor?v:s.floor+(v-s.floor)*.003;          // slow-rising noise floor (ignores room hum / idle hiss)
      s.bassFloor=b<s.bassFloor?b:s.bassFloor+(b-s.bassFloor)*.003;
      const lv=Math.max(0,(v-s.floor)*2.6),bl=Math.max(0,(b-s.bassFloor)*2.2);
      if(b>s.bassAvg*1.3&&bl>.12)beat=true;s.bassAvg=s.bassAvg*.9+b*.1;
      level=Math.max(level,lv,bl*.8);bass=Math.max(bass,bl);}
    return lastSample={level:Math.min(1,level),bass:Math.min(1,bass),beat};},
    info:()=>({on:AU.on,sources:AU.info,last:lastSample}),
    set:on=>setAudio(on),
    isOn:()=>AU.on};
  function setAudio(on){
    AU.on=on;
    if(on) audioStart();
    else audioStop();
    updateInfo();
  }
  $('qt-audio').onclick=()=>setAudio(!AU.on);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)setAudio(false);});
  updateInfo();
})();

/* renderer heartbeat: rAF + interval pings every ~5s (interval keeps working if rAF is throttled) */
(()=>{
  let last=0;
  const ping=()=>{try{window.nova?.heartbeat?.({night:document.body.classList.contains('nova-night'),hidden:!!document.hidden});}catch{}};
  const pause=()=>{try{window.nova?.heartbeatPause?.();}catch{}};
  function loop(now){
    requestAnimationFrame(loop);
    if(document.hidden)return;
    if(!last||now-last>=5000){last=now;ping();}
  }
  setInterval(()=>{if(!document.hidden){last=Date.now();ping();}},5000);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){last=0;pause();}
    else{last=0;ping();}
  });
  requestAnimationFrame(loop);
})();
