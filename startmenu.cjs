const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');

module.exports = function startMenu({ipcMain, app, shell, isOurSender, iconFor}) {
  const roots = [process.env.ProgramData || 'C:\\ProgramData', app.getPath('appData')]
    .map(base => path.join(base, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  const pins = ['File Explorer', 'Settings'];
  const skip = /\buninstall\b|readme|\bhelp\b|documentation|licen[cs]e|release notes|\bmanual\b|\breset\b|factory default/i;
  const expand = input => (input || '').replace(/%([^%]+)%/g, (match, key) => process.env[key] || match);
  let cache = [], at = 0, pending;
  async function scan(base, folder, items) {
    const dir = path.join(base, folder);
    let entries;
    try { entries = await fs.promises.readdir(dir, {withFileTypes:true}); } catch { return; }
    for (const entry of entries) {
      if (entry.isDirectory() && !/^(windows tools|administrative tools|startup)$/i.test(entry.name)) {
        await scan(base, path.join(folder, entry.name), items);
      }
      if (!entry.isFile() || !/\.(lnk|url)$/i.test(entry.name) || skip.test(entry.name)) continue;
      const name = path.parse(entry.name).name;
      const key = name.toLowerCase();
      if (items.has(key)) continue;
      const file = path.join(dir, entry.name);
      let target, icon;
      if (/\.lnk$/i.test(file)) {
        try {
          const shortcut = shell.readShortcutLink(file);
          target = expand(shortcut.target);
          icon = expand(shortcut.icon);
          if (path.isAbsolute(target) && !fs.existsSync(target)) continue;
        } catch { continue; }
      }
      const id = 'a' + crypto.createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0,16);
      items.set(key, {id, name, file, target, icon, folder, kind:target ? 'app' : 'web'});
    }
  }
  async function list(force) {
    if (!force && Date.now() - at < 600000) return cache;
    if (!pending) pending = (async () => {
      const items = new Map();
      for (const root of [...roots].reverse()) await scan(root, '', items);
      let packaged=[];
      try { packaged=require('./shell-apps.cjs').packagedApps(); } catch {}
      for (const app of packaged) {
        const key=app.name.toLowerCase();
        if (items.has(key)) continue;
        const id='p'+crypto.createHash('sha1').update(app.aumid).digest('hex').slice(0,16);
        items.set(key,{...app,id,kind:'uwp',folder:''});
      }
      if (!items.has('settings')) items.set('settings', {id:'windows-settings',name:'Settings',kind:'app',folder:'',uri:'ms-settings:'});
      if (!items.has('file explorer')) {
        const target = path.join(process.env.SystemRoot || 'C:\\Windows','explorer.exe');
        items.set('file explorer',{id:'windows-explorer',name:'File Explorer',kind:'app',folder:'',target,file:target});
      }
      cache = [...items.values()].sort((a,b) => a.name.localeCompare(b.name));
      at = Date.now();
      return cache;
    })().finally(() => { pending = null; });
    return pending;
  }
  const deny = {ok:false,error:'NOVA OS window only.'};
  ipcMain.handle('sm-apps', async(e, force) => {
    if (!isOurSender(e)) return deny;
    const entries = await list(force === true);
    return {ok:true, apps:entries.map(({id,name,kind,folder}) => ({id,name,kind,folder})),
      pins:pins.flatMap(name => {
        const item = entries.find(a => a.name === name);
        return item ? [{id:item.id,label:name}] : [];
      })};
  });
  ipcMain.handle('sm-icons', async(e, ids) => {
    if (!isOurSender(e) || !Array.isArray(ids)) return {};
    const matches = cache.filter(a => ids.slice(0,200).includes(a.id));
    return Object.fromEntries(await Promise.all(matches.map(async a => [a.id, await iconFor(a.target || a.icon || a.file)])));
  });
  ipcMain.handle('sm-launch', async(e, id) => {
    if (!isOurSender(e)) return deny;
    const entry = (await list()).find(a => a.id === id);
    if (!entry) return {ok:false,error:'That app is no longer available.'};
    if (entry.aumid) {
      return new Promise(resolve=>{
        const child=spawn('explorer.exe',['shell:AppsFolder\\'+entry.aumid],{detached:true,stdio:'ignore'});
        child.once('error',error=>resolve({ok:false,error:error.message}));
        child.once('spawn',()=>{child.unref();resolve({ok:true,name:entry.name});});
      });
    }
    if (entry.uri) { await shell.openExternal(entry.uri); return {ok:true,name:entry.name}; }
    const error = await shell.openPath(entry.file);
    return {ok:!error,error,name:entry.name};
  });
  const quick = {
    explorer:() => new Promise(resolve => {
      const child = spawn('explorer.exe', [], {detached:true, stdio:'ignore'});
      child.once('error', error => resolve(error.message));
      child.once('spawn', () => { child.unref(); resolve(''); });
    }),
    settings:async() => { await shell.openExternal('ms-settings:'); return ''; },
    downloads:() => shell.openPath(app.getPath('downloads')),
    documents:() => shell.openPath(app.getPath('documents'))
  };
  ipcMain.handle('sm-quick', async(e, key) => {
    if (!isOurSender(e) || !Object.hasOwn(quick,key)) return deny;
    const error = await quick[key]();
    return {ok:!error,error};
  });
  return {list};
};
