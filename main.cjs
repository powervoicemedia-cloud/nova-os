// NOVA OS runs as a desktop companion on top of the Windows shell.
const {app,BrowserWindow,ipcMain,screen,shell,globalShortcut,Tray,Menu,nativeImage,desktopCapturer}=require('electron');
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
const {parseEnv}=require('node:util');
const storage=require('./storage.cjs');
const win32=require('./windows.cjs');
const createVoice=require('./voice.cjs');
const {isDemoEnabled,loadDemoData}=require('./demo.cjs');

// Prevent Chromium from stopping presentation when it wrongly thinks the fullscreen window is occluded.
(function applyChromiumFlags(){
  const extra=['CalculateNativeWinOcclusion'];
  const cur=app.commandLine.getSwitchValue('disable-features');
  const parts=(cur?cur.split(','):[]).map(s=>s.trim()).filter(Boolean);
  for(const f of extra){if(!parts.includes(f))parts.push(f);}
  if(parts.length)app.commandLine.appendSwitch('disable-features',parts.join(','));
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  try{app.disableHardwareAcceleration();}catch{}
})();

app.setName('NOVA OS');
app.setPath('userData',path.join(app.getPath('appData'),'nova-os-public'));
app.setAppUserModelId('com.nova.os.public');

/* self-heal log + crash guards must exist before any window/IPC work */
const HEAL_LOG=path.join(app.getPath('userData'),'selfheal.log');
function healLog(msg){
  try{
    fs.mkdirSync(path.dirname(HEAL_LOG),{recursive:true});
    fs.appendFileSync(HEAL_LOG,new Date().toISOString()+' '+msg+'\n');
    const st=fs.statSync(HEAL_LOG);
    if(st.size>256*1024){const lines=fs.readFileSync(HEAL_LOG,'utf8').split(/\n/);fs.writeFileSync(HEAL_LOG,lines.slice(-200).join('\n'));}
  }catch{}
}
process.on('uncaughtException',err=>{try{healLog('uncaughtException '+(err&&(err.stack||err.message)||err));}catch{}});
process.on('unhandledRejection',reason=>{try{healLog('unhandledRejection '+(reason&&(reason.stack||reason.message)||reason));}catch{}});

const configFile = path.join(__dirname, 'config.json');
const envFile = path.join(__dirname, '.env');
let cfg = {};
try {
  const data = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  if (data && typeof data === 'object' && !Array.isArray(data)) cfg = data;
  else healLog('Configuration must be a JSON object');
} catch (error) {
  if (error.code !== 'ENOENT') healLog('Could not read config.json');
}
let envConfig = {};
try { envConfig = parseEnv(fs.readFileSync(envFile, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT') healLog('Could not read .env');
}

const preview = process.argv.includes('--preview') || cfg.preview === true;
const demo = isDemoEnabled(cfg);
let win = null, tray = null, quitting = false;
let windowRequested = true;
let userDesktop = false, userMinimized = false;

function winAlive(){try{return !!(win&&!win.isDestroyed());}catch{return false;}}
function wcAlive(){try{return !!(winAlive()&&win.webContents&&!win.webContents.isDestroyed());}catch{return false;}}
function isOurSender(e){try{return !!(e&&e.sender&&!e.sender.isDestroyed()&&wcAlive()&&e.sender===win.webContents);}catch{return false;}}

const voice = createVoice({
  enabled: !preview && cfg.voiceEnabled === true,
  wakePhrase: cfg.wakePhrase,
  apiKey: demo ? undefined : (process.env.XAI_API_KEY ?? envConfig.XAI_API_KEY),
  model: process.env.XAI_MODEL ?? envConfig.XAI_MODEL,
});
delete process.env.XAI_API_KEY;

function configuredSpiceImage() {
  if (typeof cfg.spicyFaceImage !== 'string' || !cfg.spicyFaceImage.trim()) return null;
  try {
    const imagePath = path.resolve(__dirname, cfg.spicyFaceImage);
    if (imagePath.startsWith('\\\\') || !/\.(png|jpe?g)$/i.test(imagePath)) return null;
    const info = fs.statSync(imagePath);
    if (!info.isFile() || info.size > 12 * 1024 * 1024) return null;
    const image = nativeImage.createFromPath(imagePath);
    if (image.isEmpty()) return null;
    return (image.getSize().width > 1440 ? image.resize({width:1440}) : image).toDataURL();
  } catch { return null; }
}
ipcMain.handle('shell-config', e => isOurSender(e) ? voice.settings : {});
ipcMain.handle('spice-image', e => isOurSender(e) ? configuredSpiceImage() : null);
ipcMain.handle('voice-listen', (e, mode) =>
  isOurSender(e) && win.isVisible() && !win.isMinimized() ? voice.listen(mode) : {ok:false});
ipcMain.handle('voice-stop', e => isOurSender(e) ? voice.stop() : undefined);
ipcMain.handle('nova-chat', (e, text) => isOurSender(e) ? voice.chat(text) : {ok:false});
ipcMain.handle('storage', e => isOurSender(e) ? storage.snapshot() : {ok:false});
ipcMain.handle('demo-data', e => isOurSender(e) && demo ? loadDemoData() : {demo:false});

const iconCache=new Map();
async function iconFor(file){
  if(!file)return null;
  if(!iconCache.has(file))iconCache.set(file,app.getFileIcon(file,{size:'large'}).then(icon=>icon.isEmpty()?null:icon.toDataURL()).catch(()=>null));
  return iconCache.get(file);
}
function launchProcess(exe,args){
  return new Promise(resolve=>{
    const child=spawn(exe,args,{detached:true,stdio:'ignore'});
    child.once('error',()=>resolve({ok:false}));
    child.once('spawn',()=>{child.unref();resolve({ok:true});});
  });
}

const startMenu=require('./startmenu.cjs')({ipcMain,app,shell,isOurSender,iconFor});

let windowsById=new Map();
let windowHelper=cfg.windowHelper==='electron'?'electron':'koffi';
const windowControlsUnavailable='Window controls are unavailable with Electron window listing.';
function windowAction(action){
  if(windowHelper==='koffi'){
    try{return action();}
    catch(error){
      windowHelper='electron';
      windowsById.clear();
      healLog('window helper switched to Electron: '+error.message);
    }
  }
  return {ok:false,error:windowControlsUnavailable};
}
ipcMain.handle('windows',async e=>{
  if(!isOurSender(e))return {windows:[]};
  const entries=windowAction(()=>win32.enumerate().filter(w=>w.pid!==process.pid));
  if(windowHelper==='electron'){
    let sources;
    try{sources=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0}});}
    catch(error){healLog('Electron window listing: '+error.message);return {windows:[]};}
    const unique=new Map();
    for(const source of sources){
      const title=source.name.trim();
      if(!title||/^(?:Program Manager|NOVA OS(?: \(preview\))?)$/i.test(title))continue;
      unique.set(source.id,{hwnd:source.id,title,protected:true,disabledReason:windowControlsUnavailable});
    }
    return {windows:[...unique.values()]};
  }
  windowsById=new Map(entries.map(w=>[w.hwnd,w.pid]));
  return {windows:await Promise.all(entries.map(async ({exe,...entry})=>({...entry,icon:await iconFor(exe)})))};
});
ipcMain.handle('focus',(e,id)=>isOurSender(e)?windowAction(()=>windowsById.has(id)?win32.focus(id,windowsById.get(id)):{ok:false}):{ok:false});
ipcMain.handle('close-window',(e,id)=>isOurSender(e)?windowAction(()=>windowsById.has(id)?win32.close(id,windowsById.get(id)):{ok:false}):{ok:false});

ipcMain.handle('apps', async e => {
  if (!isOurSender(e)) return [];
  return (await startMenu.list()).map(({id,name}) => ({id,label:name}));
});

ipcMain.handle('power',async(e,action)=>{
  if(!isOurSender(e))return {ok:false};
  if(action==='lock')return launchProcess('rundll32.exe',['user32.dll,LockWorkStation']);
  if(action==='signout')return launchProcess('shutdown.exe',['/l']);
  if(action==='restart')return launchProcess('shutdown.exe',['/r','/t','0']);
  if(action==='shutdown')return launchProcess('shutdown.exe',['/s','/t','0']);
  if(action==='exit'){quitApp();return {ok:true};}
  return {ok:false};
});

ipcMain.handle('desktop',e=>{
  if(!isOurSender(e))return {ok:false};
  if(!preview)hideShell();
  return launchProcess('explorer.exe',['shell:::{3080F90D-D7AD-11D9-BD98-0000947B0257}']);
});

function hideShell(){windowRequested=false;userDesktop=true;userMinimized=false;voice.stop();if(winAlive()){try{win.setAlwaysOnTop(false);}catch{}win.hide();win.setSkipTaskbar(true);}}
function bringToFront(){
  if(!winAlive())return;
  try{
    if(!preview)placeOnPrimary();
    win.show();win.moveTop();win.focus();
  }catch(e){healLog('bringToFront '+e.message);}
}
function showShell(){
  if(quitting)return;
  windowRequested=true;userDesktop=false;userMinimized=false;
  if(!winAlive())return;
  win.setSkipTaskbar(false);
  if(win.isMinimized())win.restore();
  bringToFront();
}
function toggleShell(){if(winAlive()&&win.isVisible()&&win.isFocused())hideShell();else showShell();}

function quitApp(){
  quitting=true;
  voice.stop();
  stopHealTimers();
  detachHealIpc();
  app.quit();
}

const TASKBAR_PX=40;
function shellArea(){
  const d=targetDisplay();const b=d.bounds,w=d.workArea;
  const left=Math.max(b.x,w.x),top=Math.max(b.y,w.y);
  const right=Math.min(b.x+b.width,w.x+w.width);
  let bottom=Math.min(b.y+b.height,w.y+w.height);
  const screenBottom=b.y+b.height;
  if(screenBottom-bottom<TASKBAR_PX)bottom=screenBottom-TASKBAR_PX;
  return {x:left,y:top,width:right-left,height:bottom-top};
}
function targetDisplay(){return screen.getPrimaryDisplay();}
function placeOnPrimary(){
  if(!winAlive()||preview)return;
  const b=shellArea();
  try{win.setBounds(b);}catch(e){healLog('placeOnPrimary '+e.message);}
}
function attachStayVisible(){
  if(!winAlive())return;
  win.on('minimize',()=>{userMinimized=true;});
  win.on('restore',()=>{if(!userDesktop)userMinimized=false;});
  if(preview||attachStayVisible.screenHooked)return;
  attachStayVisible.screenHooked=true;
  const reposition=()=>{if(!userDesktop&&!userMinimized)placeOnPrimary();};
  for(const event of ['display-metrics-changed','display-added','display-removed'])screen.on(event,reposition);
}

/* ---------------- self-heal (blank / frozen / crashed renderer) ---------------- */
const HEAL_PING_MS=5000,HEAL_MISS=4,HEAL_UNRESP_MS=5000,HEAL_RELOAD_LIMIT=3,HEAL_RELOAD_WINDOW_MS=10*60*1000;
const heal={lastPing:0,paused:true,reloads:[],busy:false,unrespTimer:null,replacing:false,night:false,blankStreak:0,frameBusy:false,frameTimer:null,loadedAt:0,screenFlatStreak:0,screenTimer:null,hbTimer:null};
function healShouldWatch(){
  if(quitting||heal.replacing||!wcAlive())return false;
  if(userDesktop||userMinimized)return false;
  if(!win.isVisible()||win.isMinimized())return false;
  return true;                                          // do not require focus — a black desktop must recover when another app has focus
}
function frameIsBlank(img,night){
  if(!img||img.isEmpty())return false;
  const small=img.resize({width:48,height:27,quality:'good'});
  const {width:w,height:h}=small.getSize();
  const buf=small.toBitmap();                           // BGRA
  if(!buf||buf.length<w*h*4)return false;
  let min=255,max=0,sum=0,n=0;
  for(let i=0;i<buf.length;i+=4){
    const y=0.299*buf[i+2]+0.587*buf[i+1]+0.114*buf[i];
    if(y<min)min=y;if(y>max)max=y;sum+=y;n++;
  }
  if(!n)return false;
  const range=max-min,mean=sum/n;
  // Night screensaver is a dim star on #000 — expect some range. Only trip if it's flat black.
  // Normal UI is colorful. A solid navy/black paint (empty window or stuck night stage) is near-uniform.
  const limit=night?4:12;
  const blank=range<limit;
  if(blank)healLog('frame blank night='+!!night+' range='+range.toFixed(1)+' mean='+mean.toFixed(1)+' '+(w+'x'+h));
  return blank;
}
async function healCheckFrame(){
  if(heal.frameBusy||!healShouldWatch()||heal.busy||quitting||!wcAlive())return;
  heal.frameBusy=true;
  try{
    const img=await win.webContents.capturePage();
    if(quitting||!wcAlive())return;
    if(frameIsBlank(img,heal.night)){
      heal.blankStreak++;
      if(heal.blankStreak>=2){heal.blankStreak=0;healReload('blank-frame');}
    }else heal.blankStreak=0;
  }catch(e){healLog('capturePage '+e.message);}
  finally{heal.frameBusy=false;}
}
function loadShell(){
  if(!wcAlive())return;
  const loading=win.loadFile(path.join(__dirname,'renderer','index.html'),{query:{preview:String(preview)}});
  loading.catch(error=>healLog('loadShell '+error.message));
  return loading;
}
function stopHealTimers(){
  clearInterval(heal.screenTimer);heal.screenTimer=null;
  clearTimeout(heal.unrespTimer);heal.unrespTimer=null;
  if(heal.frameTimer){clearInterval(heal.frameTimer);heal.frameTimer=null;}
  if(heal.hbTimer){clearInterval(heal.hbTimer);heal.hbTimer=null;}
}
const healIpc={
  heartbeat(e,meta){try{if(!isOurSender(e))return;heal.lastPing=Date.now();if(meta&&typeof meta==='object')heal.night=!!meta.night;if(heal.busy)heal.busy=false;}catch(err){healLog('heartbeat '+((err&&err.message)||err));}},
  pause(e){try{if(!isOurSender(e))return;heal.paused=true;}catch(err){healLog('heartbeat-pause '+((err&&err.message)||err));}}
};
function attachHealIpc(){
  ipcMain.removeListener('nova-heartbeat',healIpc.heartbeat);
  ipcMain.removeListener('nova-heartbeat-pause',healIpc.pause);
  ipcMain.on('nova-heartbeat',healIpc.heartbeat);
  ipcMain.on('nova-heartbeat-pause',healIpc.pause);
}
function detachHealIpc(){
  try{ipcMain.removeListener('nova-heartbeat',healIpc.heartbeat);}catch{}
  try{ipcMain.removeListener('nova-heartbeat-pause',healIpc.pause);}catch{}
}
function relaunchApp(){
  if(quitting)return;
  quitting=true;
  heal.busy=true;
  stopHealTimers();
  detachHealIpc();
  healLog('relaunch NOVA OS');
  try{
    const extra=['--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding'];
    const args=process.argv.slice(1).filter(a=>!extra.includes(a)).concat(extra);
    app.relaunch({args});
  }catch(e){healLog('relaunch error '+e.message);}
  voice.stop();
  app.exit(0);
}
function healReload(reason){
  if(quitting||heal.replacing)return;
  if(heal.busy&&heal.loadedAt&&Date.now()-heal.loadedAt<1000)return;
  const now=Date.now();
  heal.reloads=heal.reloads.filter(t=>now-t<HEAL_RELOAD_WINDOW_MS);
  heal.reloads.push(now);
  let rss='';try{rss=' rss='+(process.memoryUsage().rss/1048576).toFixed(0)+'MB';}catch{}
  healLog('recover reason='+reason+' count='+heal.reloads.length+'/'+HEAL_RELOAD_LIMIT+rss);
  if(heal.reloads.length>=HEAL_RELOAD_LIMIT){healLog('repeated reloads — relaunching app');relaunchApp();return;}
  heal.busy=true;heal.paused=false;heal.lastPing=now;heal.blankStreak=0;heal.screenFlatStreak=0;
  voice.stop();
  try{
    if(wcAlive()){
      try{win.webContents.reloadIgnoringCache();}
      catch(e){healLog('reload failed: '+e.message);loadShell();}
    }else createWindow();
  }catch(e){
    healLog('recover failed: '+e.message);
    try{createWindow();}catch(e2){healLog('recreate failed: '+e2.message);relaunchApp();}
  }
}
function attachSelfHeal(w){
  const wc=w.webContents;
  wc.on('render-process-gone',(_e,d)=>{
    const reason=(d&&d.reason)||'?',code=d&&d.exitCode;
    healLog('render-process-gone reason='+reason+' exit='+code);
    if(quitting||heal.replacing)return;
    if(reason==='clean-exit')return;
    heal.busy=false;
    healReload('render-process-gone:'+reason);
  });
  w.on('unresponsive',()=>{
    healLog('unresponsive');
    clearTimeout(heal.unrespTimer);
    heal.unrespTimer=setTimeout(()=>{try{if(!w.isDestroyed()&&!wc.isDestroyed())healReload('unresponsive');}catch{}},HEAL_UNRESP_MS);
  });
  w.on('responsive',()=>{clearTimeout(heal.unrespTimer);healLog('responsive again');});
  wc.on('console-message',(...args)=>{
    let level,message,line,sourceId;
    if(args[0]&&typeof args[0]==='object'&&args[0].message!=null&&typeof args[1]!=='number')({level,message,line,sourceId}=args[0]);
    else{level=args[1];message=args[2];line=args[3];sourceId=args[4];}
    if((level|0)>=2)healLog('console lvl='+level+' '+String(message||'').slice(0,300)+' @ '+String(sourceId||'')+':'+line);
  });
  wc.on('did-finish-load',()=>{
    if(quitting||!winAlive()||w!==win)return;
    heal.busy=false;heal.lastPing=Date.now();heal.blankStreak=0;heal.loadedAt=Date.now();heal.screenFlatStreak=0;
    heal.paused=!healShouldWatch();
  });
  const resume=()=>{if(healShouldWatch()){heal.paused=false;heal.lastPing=Date.now();}};
  w.on('focus',resume);w.on('show',resume);w.on('restore',resume);
  w.on('hide',()=>{heal.paused=true;voice.stop();});
  w.on('minimize',()=>{heal.paused=true;voice.stop();});
}
attachHealIpc();
function startHealTimers(){
  if(!heal.hbTimer)heal.hbTimer=setInterval(()=>{
    if(quitting||heal.replacing)return;
    if(!healShouldWatch()){heal.paused=true;heal.blankStreak=0;return;}
    if(heal.paused){heal.paused=false;heal.lastPing=Date.now();heal.blankStreak=0;return;}
    if(!heal.lastPing){heal.lastPing=Date.now();return;}
    if(Date.now()-heal.lastPing>HEAL_PING_MS*HEAL_MISS){heal.busy=false;healReload('heartbeat-timeout');}
  },1000);
  if(!heal.frameTimer)heal.frameTimer=setInterval(()=>{healCheckFrame();},8000);
  if(!heal.screenTimer)heal.screenTimer=setInterval(checkPresentedFrame,15000);
}
function checkPresentedFrame(){
  if(windowHelper!=='koffi'||!healShouldWatch()||heal.busy||!heal.loadedAt||Date.now()-heal.loadedAt<15000)return;
  try{
    const native=win.getNativeWindowHandle();
    const id=native.length>=8?native.readBigUInt64LE():BigInt(native.readUInt32LE());
    const range=windowAction(()=>win32.presentedRange(id));
    if(typeof range!=='number'||range>=(heal.night?4:12)){heal.screenFlatStreak=0;return;}
    if(++heal.screenFlatStreak<2)return;
    healLog('screen-flat presentation failure range='+range.toFixed(1));
    relaunchApp();
  }catch(error){healLog('presented frame '+error.message);}
}
app.on('child-process-gone',(_e,d)=>{
  if(quitting||!d||d.type!=='GPU')return;
  heal.busy=false;
  healLog('child-process-gone type=GPU reason='+(d.reason||'?')+' exit='+d.exitCode);
  healReload('gpu-process-gone:'+(d.reason||'?'));
});
function createWindow(){
  const prev=winAlive()?win:null;
  if(prev){heal.replacing=true;try{prev.removeAllListeners('close');}catch{}}
  const b=shellArea();
  const area=targetDisplay().workArea;
  const width=preview?1920:b.width,height=preview?1080:b.height;
  const x=preview?area.x+Math.max(0,Math.floor((area.width-width)/2)):b.x;
  const y=preview?area.y+Math.max(0,Math.floor((area.height-height)/2)):b.y;
  win=new BrowserWindow({x,y,width,height,frame:preview,resizable:preview,fullscreen:false,kiosk:false,skipTaskbar:true,alwaysOnTop:false,show:false,backgroundColor:'#140a13',title:preview?'NOVA OS (preview)':'NOVA OS',
    paintWhenInitiallyHidden:true,
    autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
  try{win.webContents.setBackgroundThrottling(false);}catch{}
  Menu.setApplicationMenu(null);
  const ses=win.webContents.session;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(wcAlive() && wc === win.webContents && permission === 'media' &&
      details.mediaTypes?.length > 0 && details.mediaTypes.every(type => type === 'audio'));
  });
  ses.setPermissionCheckHandler((wc, permission, _origin, details) =>
    wcAlive() && wc === win.webContents && permission === 'media' && details?.mediaType === 'audio');
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.on('page-title-updated',e=>e.preventDefault());
  win.on('close',e=>{if(!quitting&&!heal.replacing){e.preventDefault();hideShell();}});
  win.on('closed',()=>{detachHealIpc();if(!quitting&&!heal.replacing){stopHealTimers();}});
  attachStayVisible();
  attachSelfHeal(win);
  attachHealIpc();
  if(windowRequested&&!userMinimized){
    const created=win;
    const showRequested=()=>{if(win===created&&winAlive()&&!win.isVisible()&&windowRequested&&!userMinimized)showShell();};
    created.once('ready-to-show',showRequested);
    setTimeout(showRequested,2000);
  }
  const loading=loadShell();
  if(prev){try{if(!prev.isDestroyed())prev.destroy();}catch{}heal.replacing=false;heal.busy=false;heal.lastPing=Date.now();}
  return loading;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showShell);
  app.whenReady().then(() => {
    createWindow();
    startHealTimers();
    try {
      const icon = nativeImage.createFromPath(path.join(__dirname, 'renderer', 'nova-face', 'iris_glow.png'));
      tray = new Tray(icon.resize({width:32,height:32}));
      tray.setToolTip('NOVA OS');
      tray.setContextMenu(Menu.buildFromTemplate([
        {label:'Show window',click:showShell}, {label:'Hide window',click:hideShell},
        {type:'separator'}, {label:'Quit',click:quitApp},
      ]));
      tray.on('click', toggleShell);
    } catch (error) { healLog('tray '+error.message); }
    const hotkeys = cfg.hotkeys ?? {};
    for (const [accelerator, action] of [[hotkeys.toggle ?? 'Control+Alt+N',toggleShell],[hotkeys.quit,quitApp]]) {
      if (typeof accelerator !== 'string' || !accelerator) continue;
      try {
        if (!globalShortcut.register(accelerator,action)) healLog('Could not register a global shortcut');
      } catch { healLog('Invalid global shortcut'); }
    }
  }).catch(error => { healLog('startup '+error.message); app.quit(); });
  app.on('before-quit', () => { quitting=true; voice.stop(); stopHealTimers(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => { if (!heal.replacing) app.quit(); });
}
