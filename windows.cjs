const path = require('node:path');
const bind = (dll, declaration) => dll.func(declaration);
const protectedName = /^NOVA OS(?:\b|\.exe$)/i;

function loadOnce(load) {
  let api, failure;
  return () => {
    if (failure) throw failure;
    if (!api) {
      try { api = load(require('koffi')); }
      catch (error) { failure = error; throw error; }
    }
    return api;
  };
}

const windowApi = loadOnce(koffi => {
  const user = koffi.load('user32.dll');
  const kernel = koffi.load('kernel32.dll');
  const dwm = koffi.load('dwmapi.dll');
  const callback = koffi.proto('int __stdcall NovaEnumWindows(void *hwnd, intptr_t param)');
  const enumWindows = user.func('EnumWindows', 'int', [koffi.pointer(callback), 'intptr_t']);
  const visible = bind(user, 'int __stdcall IsWindowVisible(void *hwnd)');
  const text = bind(user, 'int __stdcall GetWindowTextW(uintptr_t hwnd, _Out_ uint16_t *text, int count)');
  const pidFor = bind(user, 'uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hwnd, _Out_ uint32_t *pid)');
  const owner = bind(user, 'void * __stdcall GetWindow(void *hwnd, uint32_t command)');
  const style = bind(user, 'intptr_t __stdcall GetWindowLongPtrW(uintptr_t hwnd, int index)');
  const iconic = bind(user, 'int __stdcall IsIconic(uintptr_t hwnd)');
  const show = bind(user, 'int __stdcall ShowWindow(uintptr_t hwnd, int command)');
  const foreground = bind(user, 'int __stdcall SetForegroundWindow(uintptr_t hwnd)');
  const post = bind(user, 'int __stdcall PostMessageW(uintptr_t hwnd, uint32_t message, uintptr_t wp, intptr_t lp)');
  const position = bind(user, 'int __stdcall SetWindowPos(uintptr_t hwnd, void *after, int x, int y, int w, int h, uint32_t flags)');
  const open = bind(kernel, 'void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const image = bind(kernel, 'int __stdcall QueryFullProcessImageNameW(void *handle, uint32_t flags, _Out_ uint16_t *name, _Inout_ uint32_t *size)');
  const closeHandle = bind(kernel, 'int __stdcall CloseHandle(void *handle)');
  const windowAttribute = bind(dwm, 'int32_t __stdcall DwmGetWindowAttribute(uintptr_t hwnd, uint32_t attribute, _Out_ uint32_t *value, uint32_t size)');
  const foregroundWindow = bind(user, 'uintptr_t __stdcall GetForegroundWindow()');
  const shellWindow = bind(user, 'uintptr_t __stdcall GetShellWindow()');
  const clientRectType = koffi.struct('NovaClientRect',{left:'int32_t',top:'int32_t',right:'int32_t',bottom:'int32_t'});
  const clientRect = user.func('GetClientRect','int',['uintptr_t',koffi.out(koffi.pointer(clientRectType))]);
  const pointType = koffi.struct('NovaScreenPoint',{x:'int32_t',y:'int32_t'});
  const clientToScreen = user.func('ClientToScreen','int',['uintptr_t',koffi.inout(koffi.pointer(pointType))]);
  const getDc = bind(user, 'void * __stdcall GetDC(uintptr_t hwnd)');
  const releaseDc = bind(user, 'int __stdcall ReleaseDC(uintptr_t hwnd, void *dc)');
  const gdi = koffi.load('gdi32.dll');
  const getPixel = bind(gdi, 'uint32_t __stdcall GetPixel(void *dc, int x, int y)');
  return {koffi, enumWindows, visible, text, pidFor, owner, style, iconic, show, foreground, post, position, open,
    image, closeHandle, windowAttribute, foregroundWindow, shellWindow, clientRect, clientToScreen, getDc, releaseDc, getPixel};
});

const volumeApi = loadOnce(koffi => {
  const kernel = koffi.load('kernel32.dll');
  return {
    logical:bind(kernel, 'uint32_t __stdcall GetLogicalDrives()'),
    volumeInfo:bind(kernel, 'int __stdcall GetVolumeInformationW(str16 root, _Out_ uint16_t *label, uint32_t length, void *serial, void *maxLength, void *flags, void *systemName, uint32_t systemLength)'),
    getDriveType:bind(kernel, 'uint32_t __stdcall GetDriveTypeW(str16 root)')
  };
});

function wide(buffer, chars) {
  return buffer.toString('utf16le', 0, chars * 2).split('\0')[0];
}
function imagePath(pid) {
  const {open,image,closeHandle}=windowApi();
  const processHandle = open(0x1000, 0, pid);
  if (!processHandle) return '';
  try {
    const name = Buffer.alloc(32768 * 2);
    const size = [32768];
    return image(processHandle, 0, name, size) ? wide(name, size[0]) : '';
  } finally { closeHandle(processHandle); }
}
function enumerate(includeHidden = false) {
  const {koffi,enumWindows,visible,owner,style,windowAttribute,shellWindow,text,pidFor}=windowApi();
  const entries = new Map();
  const executables = new Map();
  const desktop = shellWindow();
  let failure;
  const enumerated = enumWindows(pointer => {
    try {
      const hwnd = koffi.address(pointer);
      const id = hwnd.toString();
      if (entries.has(id) || (desktop && hwnd === BigInt(desktop))) return 1;
      if (owner(pointer, 4) || (Number(style(hwnd, -20)) & 0x80)) return 1;
      if (!includeHidden) {
        if (!visible(pointer)) return 1;
        const cloaked = [0];
        // DWMWA_CLOAKED. A failed status query can indicate that the window disappeared.
        if (windowAttribute(hwnd, 14, cloaked, 4) !== 0 || cloaked[0]) return 1;
      }
      const titleBuffer = Buffer.alloc(4096);
      const title = wide(titleBuffer, text(hwnd, titleBuffer, 2048)).trim();
      if (!title) return 1;
      const pid = [0];
      if (!pidFor(hwnd, pid)) return 1;
      if (!executables.has(pid[0])) executables.set(pid[0], imagePath(pid[0]));
      const exe = executables.get(pid[0]);
      entries.set(id,{ hwnd:id, title, exe, pid: pid[0],
        protected: pid[0] === process.pid || !exe || protectedName.test(title) || protectedName.test(path.basename(exe)) });
      return 1;
    } catch (error) { failure = error; return 0; }
  }, 0);
  if (failure) throw failure;
  if (!enumerated) throw new Error('Native window enumeration failed.');
  return [...entries.values()];
}
function handle(id) {
  return BigInt(id);
}
function focus(id, expectedPid) {
  const {pidFor,iconic,show,foreground}=windowApi();
  const pid = [0];
  if (!pidFor(handle(id), pid) || pid[0] !== expectedPid) return {ok:false};
  const hwnd = handle(id);
  if (iconic(hwnd)) show(hwnd, 9);
  return { ok: !!foreground(hwnd) };
}
function close(id, expectedPid) {
  const entry = enumerate().find(window => window.hwnd === id && window.pid === expectedPid);
  if (!entry || entry.protected) return { ok: false, error: 'This window cannot be closed from the dock.' };
  return { ok: !!windowApi().post(handle(id), 0x10, 0, 0) };
}
function volumes() {
  const {logical,volumeInfo,getDriveType}=volumeApi();
  const mask = logical();
  if (!mask) throw new Error('Windows did not return the mounted drive mask.');
  return Array.from({length:26}, (_, i) => i).filter(i => mask & (1 << i)).flatMap(i => {
    const letter = String.fromCharCode(65 + i) + ':';
    const root = letter + '\\';
    if (getDriveType(root) === 5) return [];
    const label = Buffer.alloc(520);
    return volumeInfo(root, label, 260, null, null, null, null, 0)
      ? [{letter, root, label:wide(label, 260)}] : [];
  });
}

function shellForeground() {
  const {shellWindow,foregroundWindow}=windowApi();
  const desktop = shellWindow();
  return !!desktop && foregroundWindow() === desktop;
}
function presentedRange(id) {
  const {foregroundWindow,clientRect,clientToScreen,getDc,releaseDc,getPixel}=windowApi();
  const hwnd = handle(id);
  const foreground = foregroundWindow();
  if (!foreground || BigInt(foreground) !== hwnd) return null;
  const rect = {};
  const origin = {x:0,y:0};
  if (!clientRect(hwnd,rect) || !clientToScreen(hwnd,origin) || rect.right < 160 || rect.bottom < 120) return null;
  const dc = getDc(0);
  if (!dc) return null;
  try {
    let lo = 255, hi = 0, count = 0;
    for (let row=1;row<8;row++) for (let col=1;col<10;col++) {
      const color = getPixel(dc, origin.x+Math.floor(col*rect.right/10), origin.y+Math.floor(row*rect.bottom/8));
      if (color === 0xffffffff) continue;
      const light = (color&255)*.299 + ((color>>8)&255)*.587 + ((color>>16)&255)*.114;
      lo = Math.min(lo,light); hi = Math.max(hi,light); count++;
    }
    return count >= 25 ? hi-lo : null;
  } finally { releaseDc(0,dc); }
}
module.exports = {enumerate, focus, close, volumes, shellForeground, presentedRange};
