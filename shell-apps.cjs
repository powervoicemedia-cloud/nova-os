const koffi = require('koffi');

const shell32 = koffi.load('shell32.dll');
const ole32 = koffi.load('ole32.dll');
const createItem = shell32.func('int32_t __stdcall SHCreateItemFromParsingName(str16 name, void *bind, void *iid, _Out_ void **item)');
const initialize = ole32.func('int32_t __stdcall CoInitializeEx(void *reserved, uint32_t mode)');
const uninitialize = ole32.func('void __stdcall CoUninitialize()');
const free = ole32.func('void __stdcall CoTaskMemFree(void *memory)');
const releaseType = koffi.proto('uint32_t __stdcall NovaRelease(void *self)');
const bindType = koffi.proto('int32_t __stdcall NovaBind(void *self, void *context, void *handler, void *iid, _Out_ void **result)');
const nextType = koffi.proto('int32_t __stdcall NovaNext(void *self, uint32_t count, _Out_ void **item, _Out_ uint32_t *fetched)');
const nameType = koffi.proto('int32_t __stdcall NovaName(void *self, uint32_t format, _Out_ void **name)');

function guid(hex) {
  const bytes = Buffer.from(hex.replaceAll('-',''),'hex');
  bytes.subarray(0,4).reverse();
  bytes.subarray(4,6).reverse();
  bytes.subarray(6,8).reverse();
  return bytes;
}
const shellItem = guid('43826d1e-e718-42ee-bc55-a1e261c37bfe');
const enumItems = guid('70629033-e363-4a28-a567-0db78006e6d7');
const enumHandler = guid('94f60519-2850-4924-aa5a-d15e84868039');
const pointerSize = koffi.sizeof('void *');

function invoke(item, index, type, ...args) {
  const vtable = koffi.decode(item,'void *');
  const method = koffi.decode(vtable,index*pointerSize,'void *');
  return koffi.call(method,type,item,...args);
}
function nameOf(item, format) {
  const name = [null];
  if (invoke(item,5,nameType,format,name) < 0 || !name[0]) return '';
  try { return koffi.decode(name[0],'char16_t',-1); }
  finally { free(name[0]); }
}
function packagedApps() {
  const com = initialize(null,2);
  if (com < 0 && com !== -2147417850) return []; // An already initialized MTA can use the shell interfaces.
  const folder = [null];
  const iterator = [null];
  try {
    if (createItem('shell:AppsFolder',null,shellItem,folder) < 0) return [];
    if (invoke(folder[0],3,bindType,null,enumHandler,enumItems,iterator) < 0) return [];
    const result = [];
    const item = [null];
    const fetched = [0];
    while (invoke(iterator[0],3,nextType,1,item,fetched) === 0 && fetched[0] === 1) {
      try {
        const id = nameOf(item[0],0x80018001);
        if (!/^[\w.-]+_[\w]+![\w.-]+$/.test(id)) continue;
        const name = nameOf(item[0],0);
        if (name) result.push({name, aumid:id});
      } finally { invoke(item[0],2,releaseType); }
    }
    return result;
  } finally {
    if (iterator[0]) invoke(iterator[0],2,releaseType);
    if (folder[0]) invoke(folder[0],2,releaseType);
    if (com >= 0) uninitialize();
  }
}
module.exports = {packagedApps};
