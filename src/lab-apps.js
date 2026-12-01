// SPDX-License-Identifier: MIT
export const maxAppSize = 128 * 1024 * 1024;

const wifiScannerHash='d87401ae87e65a0323948368f63f677a837b3e00d65e91c54b38fdeee0765006';
const oldWifiScannerHash='ed801b4747aa5ee1f1d7ac34835fbb55af8740cff26095c9e440d29a5f8fda16';
const wifiScannerFolder='/home/user/Apps/Network';
const wifiScannerName='wifi-scanner-aarch64.fap.AppImage';
const wifiScannerPath=wifiScannerFolder+'/'+wifiScannerName;

async function wifiScannerExample() {
  const name=wifiScannerName;
  const response=await fetch(new URL('./examples/wifi-scanner/'+name,import.meta.url));
  if(!response.ok)throw Error('Unable to download the original Wi-Fi Scanner.');
  const bytes=await response.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==wifiScannerHash)throw Error('The original Wi-Fi Scanner checksum did not match.');
  return new File([bytes],wifiScannerName);
}

export async function ensureWifiScanner(vm) {
  const current=(await guestExec(vm,'/bin/sh',['-ec',`
    if [ -f "$1" ]; then sha256sum -- "$1"; fi
  `,'scanner',wifiScannerPath])).split(' ')[0];
  if(current!==wifiScannerHash){
    const file=await wifiScannerExample();
    if(current && current!==oldWifiScannerHash)await guestExec(vm,'/bin/sh',['-ec',`
      backup="$HOME/.local/share/flopalab/scanner-backups"
      mkdir -p -- "$backup"
      if [ ! -e "$backup/$2.AppImage" ]; then cp -p -- "$1" "$backup/$2.AppImage"; fi
    `,'scanner',wifiScannerPath,current]);
    await writeGuestFile(vm,wifiScannerFolder,file,undefined,true);
  }
  await guestExec(vm,'/bin/sh',['-ec',`
    for path in "$1" "$HOME/.local/share/flopalab/scanner-backups/$2.AppImage"; do
      if [ -f "$path" ] && [ "$(sha256sum -- "$path" | cut -d ' ' -f 1)" = "$2" ]; then
        rm -- "$path"
      fi
    done
  `,'scanner','/home/user/Apps/Local/wifi-scanner-flopalab-aarch64.fap.AppImage',oldWifiScannerHash]);
  return wifiScannerPath;
}

export async function helloExample() {
  const name='hello-aarch64.fap.AppImage';
  const response=await fetch(new URL('./examples/hello/'+name,import.meta.url));
  if(!response.ok)throw Error('Не удалось скачать Hello World');
  const bytes=await response.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!=='3016b901ac62073c1445ac015f7eb7392d8c2544008ed78385b858ad6e88dd72')throw Error('Контрольная сумма Hello World не совпала с каталогом Flipper.');
  return new File([bytes],name);
}

export function validateApp(file) {
  const name = file?.name || '';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.()+-]*\.(?:AppImage|fap\.(?:py|js|lua|sh))$/u.test(name) || new TextEncoder().encode(name).length > 180)
    throw Error('Выберите ARM64 AppImage или скрипт Flipper с расширением .fap.py, .fap.js, .fap.lua либо .fap.sh.');
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxAppSize)
    throw Error('Размер приложения должен быть от 1 байта до 128 МиБ.');
}

export async function importApp(vm, file, progress) {
  validateApp(file);
  if (file.name.endsWith('.AppImage')) {
    const head = new Uint8Array(await file.slice(0, 20).arrayBuffer());
    if (head.length < 20 || head[0] !== 127 || head[1] !== 69 || head[2] !== 76 || head[3] !== 70 ||
        head[4] !== 2 || head[5] !== 1 || head[18] !== 183 || head[19] !== 0)
      throw Error('Для этой сборки нужен AppImage с исполняемым файлом Linux ARM64.');
  }
  const path = await writeGuestFile(vm, '/home/user/Apps/Local', file, progress, true);
  return openApp(vm, path);
}

export const maxFileSize = 16 * 1024 * 1024;
function printableName(name) {
  return typeof name === 'string' && name && name !== '.' && name !== '..' &&
    !/[\x00-\x1f\x7f/\\]/.test(name) && new TextEncoder().encode(name).length <= 180;
}
async function guestExec(vm, file, args, options) {
  const result = await vm.exec(file, args, {user:'user', ...options});
  if (result.exitCode !== 0) {
    const stderr = typeof result.stderr === 'string' ? result.stderr : new TextDecoder().decode(result.stderr);
    throw Error(stderr.trim() || 'The guest could not complete the file operation.');
  }
  return result.stdout;
}

async function writeGuestFile(vm, folder, file, progress = () => {}, executable = false) {
  const exec = (args,input) => guestExec(vm,'/bin/sh',args,{input});
  const path = (folder==='/'?'':folder)+'/'+file.name;
  const temp = (await exec(['-ec','mkdir -p -- "$1"; mktemp "$1/.upload.XXXXXXXX"','import',folder])).trim();
  try {
    const step = 2 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += step) {
      const bytes = new Uint8Array(await file.slice(offset, offset + step).arrayBuffer());
      await exec(['-ec','cat >> "$1"','import',temp],bytes);
      progress(Math.min(file.size,offset+step),file.size);
    }
    await exec(['-ec','test "$(wc -c < "$1")" -eq "$3"; chmod "$4" "$1"; mv -fT -- "$1" "$2"',
      'import',temp,path,String(file.size),executable?'755':'644']);
    return path;
  } finally {
    await exec(['-c','rm -f -- "$1"','import',temp]).catch(()=>{});
  }
}

export async function listApps(vm) {
  const result = await guestExec(vm,'/bin/sh',['-c',String.raw`
    for root in /home/user/Apps /usr/share/flipctl/apps; do
      if [ -d "$root" ]; then
        find "$root" -type f \( -iname '*.AppImage' -o -name '*.fap.py' -o -name '*.fap.js' -o -name '*.fap.lua' -o -name '*.fap.sh' \) -print0 2>/dev/null || true
      fi
    done`]);
  return result.split('\0').filter(appPath).map(path=>{
    const name=path.split('/').at(-1);
    const source=path.startsWith('/home/user/Apps/Local/')?'Local upload'
      :path.startsWith('/home/user/')?'Installed':'Included';
    return {path,name,source};
  }).sort((a,b)=>(a.source==='Included')-(b.source==='Included') || a.name.localeCompare(b.name));
}

function appPath(path) {
  return typeof path === 'string' && ['/home/user/Apps/','/usr/share/flipctl/apps/'].some(root=>
    path.startsWith(root) && path.slice(root.length).split('/').every(printableName));
}

function guestPath(path) {
  if (path==='/' || (typeof path==='string' && path.startsWith('/') && path.length<=4096 &&
    path.slice(1).split('/').every(printableName))) return path;
  throw Error('Invalid guest path.');
}

export async function listGuestFiles(vm,path) {
  const result = await guestExec(vm,'/usr/bin/find',['-H',guestPath(path),'-mindepth','1','-maxdepth','1','!','-name','.upload.*','-printf','%y\\0%Y\\0%f\\0'],{maxBuffer:2*1024*1024});
  const fields=result.split('\0'), entries=[];
  for(let i=0;i+2<fields.length;i+=3){
    const [kind,target,name]=[fields[i],fields[i+1],fields[i+2]];
    if(printableName(name))entries.push({type:kind==='l'?target:kind,name,link:kind==='l'});
  }
  return entries.sort((a,b)=>(b.type==='d')-(a.type==='d')||a.name.localeCompare(b.name,undefined,{numeric:true}));
}

export async function uploadGuestFile(vm,path,file) {
  if (!printableName(file?.name) || file.name.startsWith('.upload.') || !Number.isSafeInteger(file.size) || file.size<0 || file.size>maxFileSize)
    throw Error('Choose a file up to 16 MiB with a valid file name.');
  await writeGuestFile(vm,guestPath(path),file);
}

export async function downloadGuestFile(vm,path) {
  const bytes = await guestExec(vm,'/bin/sh',['-ec',
    'test -f "$1" || { echo "File no longer exists." >&2; exit 1; }; test "$(stat -Lc %s -- "$1")" -le "$2" || { echo "File exceeds 16 MiB." >&2; exit 1; }; cat -- "$1"',
    'download',guestPath(path),String(maxFileSize)],{encoding:'buffer',maxBuffer:maxFileSize});
  return new Blob([bytes],{type:'application/octet-stream'});
}

export async function openApp(vm,path) {
  if (!appPath(path)) throw Error('Invalid app path.');
  const result = await vm.exec('/usr/bin/env', [
    'HOME=/home/user','XDG_RUNTIME_DIR=/run/flipctl-web','/usr/bin/flipctl','open',path
  ], {user:'user'});
  return {path, opened:result.exitCode === 0, reply:(result.stderr || result.stdout).trim()};
}
