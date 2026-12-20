// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Flipper One Lab contributors
import {createKernel, wispBackend, openDataDisk, bundledBoot} from './vendor/web.mjs';
import {backupDisk,restoreDisk,cloneDisk,deleteDiskCopy,defaultDisk,validDisk} from './test-disks.js';
import {importApp,listApps,openApp,listGuestFiles,uploadGuestFile,downloadGuestFile,ensureWifiScanner} from './lab-apps.js?v=stock-scan-2';
let vm, dataDisk, saveTimer, saving, desktopSocket, desktopWriter, desktopId = 0, diskName;
let changes = Promise.resolve(), shuttingDown = false, initialDevices, bootFailed = false;
let shell;
const asset = path => new URL(path, import.meta.url).href;
let profile='flipper', kernelWifi=false, scenarioBoot=false, wifiScannerPath;
import {internetRelay as WISP,diskAssets} from './lab-config.js';
const active = new Map();
const enc=new TextEncoder();
const send=(type,detail={})=>postMessage({type,...detail});
async function disk(){
 const prefix=new URL(profile==='kde'?'kde/':'./',diskAssets).href;
 const manifest=await (await fetch(prefix+'disk.json')).json();
 const cache=new Map();let loaded=0;
 const cacheReady=globalThis.caches?.open('flipper-one-images-v1').catch(()=>null);
 async function chunk(i){
  if(!cache.has(i))cache.set(i,(async()=>{
   const spec=manifest.chunks[i],url=prefix+spec.file+'?sha256='+spec.sha256;
   const cacheStore=await cacheReady;
   let res=await cacheStore?.match(url),cached=!!res;
   if(!res)res=await fetch(url);
   if(!res.ok)throw Error('Образ: HTTP '+res.status);
   let bytes=new Uint8Array(await res.arrayBuffer());
   const valid=async b=>b.length===spec.size && Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('')===spec.sha256;
   if(!await valid(bytes)){
    if(!cached)throw Error('Контрольная сумма образа не совпала');
    await cacheStore.delete(url);res=await fetch(url);if(!res.ok)throw Error('Образ: HTTP '+res.status);bytes=new Uint8Array(await res.arrayBuffer());
    if(!await valid(bytes))throw Error('Контрольная сумма образа не совпала');cached=false;
   }
   if(cacheStore&&!cached)void cacheStore.put(url,new Response(bytes)).catch(()=>{});
   loaded+=bytes.length;send('disk-progress',{loaded,total:manifest.size});return bytes;
  })());return cache.get(i);
 }
 return {size:manifest.size,readOnly:true,flags:1,blockSize:512,async read(off,views){
  for(const view of views){let written=0;while(written<view.length){const index=Math.floor(off/manifest.chunkSize),within=off%manifest.chunkSize;const b=await chunk(index);const n=Math.min(b.length-within,view.length-written);if(n<=0)throw Error('Чтение за границей образа');view.set(b.subarray(within,within+n),written);written+=n;off+=n;}}
 },write(){throw Error('Образ доступен только для чтения')}};
}
async function boot(){
 if(vm)return;
 send('phase',{text:'Checking WebAssembly'});
 if(typeof WebAssembly.Suspending!=='function')throw Error('В браузере нет JSPI. Откройте страницу в актуальном Chrome или Edge.');
 send('phase',{text:'Loading the Linux kernel'});
 const [distro,kernel]=await Promise.all([
  disk(),WebAssembly.compileStreaming(fetch(asset(kernelWifi?'./vendor/unkernel-wifi.wasm?v=2':'./vendor/unkernel.wasm')))
 ]);
 send('phase',{text:scenarioBoot?'Preparing a clean scenario disk':'Opening the saved disk'});
 try {
  const template=bundledBoot(kernel).datadisk;
  dataDisk=scenarioBoot
   ? await openDataDisk({name:'flopalab-scenario',backend:'idb',mode:'snapshot',snapshotLimit:-1,template,log:text=>send('console',{text:text+'\n'})})
   : await openDataDisk({name:diskName || defaultDisk(profile),version:'v1',backend:'opfs',template,waitMs:8000,log:text=>send('console',{text:text+'\n'})});
 }catch(e){
  if(e.message.includes('is in use'))throw Error('This profile is running in another tab. Use that tab or power it off there before starting here.');
  throw Error('Could not open this profile’s saved disk: '+e.message);
 }
 const net=wispBackend(WISP,{log:text=>send('console',{text:text+'\n'})});
 vm=await createKernel({distro,kernel,disks:[dataDisk],net,memoryMiB:profile==='kde'?2048:768,jit:true,onDiskError:(_i,error)=>send('save-error',{error:String(error)}),onProgress:p=>send('kernel-progress',{progress:p})});
 // The SDK closes disks it owns when the guest stops.
 vm.own([dataDisk]);
 send('storage',{persistent:dataDisk.persistent,backend:scenarioBoot?'memory':'opfs'});
 vm.onOutput(b=>send('console',{text:new TextDecoder().decode(b)}));
 vm.exited.then(result=>{clearInterval(saveTimer);if(!bootFailed)send('exited',{result});});
 send('phase',{text:'Starting Linux · reading disk image'});
 // The first guest command can wait on the image downloads that bring Linux up.
 const runtimes=await vm.exec('/bin/sh',['-c',`
 if [ -x /usr/bin/sway ] && [ -f /var/lib/flipper-web/wayland-v2 ]; then echo sway; fi
 if [ -r /opt/flipper-web/mesa/lib/libEGL.so.1 ] && [ -f /var/lib/flipper-web/mesa-softpipe-v1 ]; then echo mesa; fi
 `],{timeout:180000});
 if(runtimes.exitCode!==0)throw Error('Не удалось проверить установленную среду приложений: '+runtimes.stderr);
 const installed=runtimes.stdout.split('\n');
 const apps=installed.includes('sway')?null:checkedRuntime('app-runtime-v1.tar.gz','45215ef23057180bec97de6ff8f2118a5e1d399262f2702ddfdbad744bf50a9b');
 const graphics=installed.includes('mesa')?null:checkedRuntime('mesa-runtime-v1.tar.gz','b16af20182bbabcb22ab3d089c21a72e856818ed08b82224b345e2be4516478d');
 apps?.catch(()=>{});graphics?.catch(()=>{});
 if(profile==='kde'){
  // The browser owns the session. A new lab disk has no unlock password.
  const config=await vm.exec('/bin/sh',['-ec',`
if [ ! -e /home/user/.config/kscreenlockerrc ]; then
 runuser -u user -- env HOME=/home/user kwriteconfig6 --file kscreenlockerrc --group Daemon --key Autolock false
 runuser -u user -- env HOME=/home/user kwriteconfig6 --file kscreenlockerrc --group Daemon --key LockOnResume false
fi`],{user:'root'});
  if(config.exitCode!==0)throw Error(config.stderr);
 }
 if(apps)await prepareApps(apps);
 if(graphics)await prepareGraphics(graphics);
 if(kernelWifi)await provisionKernelWifi();else await installVirtualWifi();
 if(kernelWifi)await ensureGuestPython();
 const devices=await initializeDevices();
 try{await startLedClass();}
 catch(error){send('console',{text:'Virtual LED class: '+error.message+'\n'});}
 if(!kernelWifi)await ensureGuestPython();
 const appDir=await vm.exec('/bin/sh',['-ec','mkdir -p /home/user/Apps; chown user:user /home/user/Apps'],{user:'root'});
 if(appDir.exitCode!==0)throw Error(appDir.stderr);
 try{wifiScannerPath=await ensureWifiScanner(vm);}
 catch(error){send('console',{text:'Wi-Fi Scanner setup: '+error.message+'\n'});}
 send('phase',{text:'Starting FlipCTL · build 24'});
 await startFlipctl();

 let ready=false;
 for(let i=0;i<100;i++){
  try{const res=await vm.fetch('http://localhost:8899/');if(res.ok){await res.text();ready=true;break;}await res.body?.cancel();}
  catch(e){if(i===99)throw e;}
  await new Promise(r=>setTimeout(r,300));
 }
 if(!ready){
  const debug=await vm.exec('/usr/bin/tail',['-c','2048','/tmp/flipctl.log'],{user:'root'});
  throw Error('FlipCTL did not start. '+debug.stdout);
 }
 const release=await vm.exec('/usr/bin/uname',['-rv'],{timeout:5000}).catch(()=>null);
 send('ready',{profile,devices,kernelRelease:release?.exitCode===0?release.stdout.trim().split(' ')[0]:null,kernelVersion:release?.exitCode===0?release.stdout.trim():null});
 await save();
 saveTimer=setInterval(()=>save().catch(e=>send('save-error',{error:e.message})),10000);
}
// Bind this session's verified build over the read-only base. No migration of
// the user's OPFS disk is needed and the same overlay serves both profiles.
async function startFlipctl(){
 const [bytes,shim]=await Promise.all([
  checkedRuntime('flipctl-24.tar.gz','0759032ecaf88ee3a13bffa60f76690ad81ceedec5eb3a43fe481b631b35d253'),
  fetch(asset('./guest/flipctl-profile.so')).then(r=>{if(!r.ok)throw Error('Profile adapter missing');return r.arrayBuffer();})
 ]);
 const stage=await vm.exec('/bin/sh',['-ec',`
  mkdir -p /run/flopalab-ui
  tar -xf - -C /run/flopalab-ui ./bin/flipctl ./share/flipctl/assets/remote/device.png
  test -x /run/flopalab-ui/bin/flipctl
 `],{input:bytes,user:'root',timeout:45000});
 if(stage.exitCode!==0)throw Error('FlipCTL extraction failed: '+stage.stderr);
 const startup=await vm.exec('/bin/sh',['-ec',`
  cd /run/flopalab-ui
  cat >profile.so
  echo '68b1a44d50c4a4192605108fb7ab7fd37ee230ec9b2ee7aa56882d31676d86ba  profile.so' | sha256sum -c - >/dev/null
  alive() { ps -C flipctl -o stat= | grep -qv '^[[:space:]]*Z'; }
  if alive; then
    pkill -TERM -x flipctl || true
    for i in $(seq 1 40); do alive || break; sleep .1; done
    if alive; then pkill -KILL -x flipctl; fi
  fi
  mount --bind "$PWD/bin/flipctl" /usr/bin/flipctl
  mount --bind "$PWD/share/flipctl/assets/remote" /usr/share/flipctl/assets/remote
  awk -v profile="$1" '$5=="/" {$4="/@"profile} {print}' /proc/self/mountinfo >/run/flopalab-mountinfo
  # The legacy Wi-Fi library must still reach launched applications.
  sed 's@ /usr/bin/flipctl --headless@ /run/flopalab-ui/launch --headless@' /usr/local/bin/start-flipper-web >start
  grep -q '/run/flopalab-ui/launch' start
  cat >launch <<'LAUNCH'
#!/bin/sh
export FLOPA_APP_PRELOAD="$LD_PRELOAD"
export LD_PRELOAD="/run/flopalab-ui/profile.so $LD_PRELOAD"
exec /usr/bin/flipctl "$@"
LAUNCH
  chmod 755 launch start
  cd /
  nohup /run/flopalab-ui/start >/tmp/flipctl.log 2>&1 </dev/null &
 `,'flopalab',profile==='kde'?'Desktop':'Basic'],{user:'root',input:new Uint8Array(shim),timeout:30000});
 if(startup.exitCode!==0)throw Error('FlipCTL startup failed: '+startup.stderr);
}
async function checkedRuntime(name,expected){
 const res=await fetch(asset('./assets/'+name));
 if(!res.ok)throw Error('Не загрузился компонент '+name+' · HTTP '+res.status);
 const compressed=await res.blob();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await compressed.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==expected)throw Error('Контрольная сумма '+name+' не совпала');
 return new Uint8Array(await new Response(compressed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
async function prepareApps(runtime){
 const version='wayland-v2';
 send('phase',{text:'Preparing app runtime · about 25 MB'});
 const bytes=await runtime;
 send('phase',{text:'Installing app runtime'});
 const tarArgs=['-xf','-','-C','/'];
 // KDE already uses the shared X11 libraries during its first boot.
 // Extract only missing files so xkbcomp never observes an unlinked library.
 if(profile==='kde')tarArgs.unshift('--skip-old-files');
 const unpack=await vm.exec('/bin/tar',tarArgs,{user:'root',input:bytes});
 if(unpack.exitCode!==0)throw Error('Не удалось установить среду приложений: '+unpack.stderr);
 const result=await vm.exec('/bin/bash',['-lc',`set -eu
/usr/sbin/ldconfig
/usr/bin/sway --version
mkdir -p /var/lib/flipper-web
# Browser audio is not exposed yet; SDL apps must not probe missing ALSA hardware.
sed -i 's/-- env HOME=/-- env SDL_AUDIODRIVER=dummy HOME=/' /usr/local/bin/start-flipper-web
touch /var/lib/flipper-web/${version}
`],{user:'root'});
 if(result.exitCode!==0)throw Error('Среда приложений не запустилась: '+result.stderr);
 send('console',{text:'Среда приложений установлена: '+result.stdout+'\n'});
}
async function prepareGraphics(runtime){
 const marker='/var/lib/flipper-web/mesa-softpipe-v1';
 send('phase',{text:'Preparing Doom graphics · about 5 MB'});
 const bytes=await runtime;
 const unpack=await vm.exec('/bin/tar',['-xf','-','-C','/'],{user:'root',input:bytes});
 if(unpack.exitCode!==0)throw Error('Не удалось установить графический драйвер: '+unpack.stderr);
 const result=await vm.exec('/bin/bash',['-lc',`set -eu
if ! grep -q SDL_VIDEO_EGL_DRIVER /usr/local/bin/start-flipper-web; then
 sed -i 's@ HOME=/home/user@ SDL_RENDER_DRIVER=software SDL_VIDEO_EGL_DRIVER=/opt/flipper-web/mesa/lib/libEGL.so.1 SDL_VIDEO_GL_DRIVER=/opt/flipper-web/mesa/lib/libGLESv2.so.2 LD_LIBRARY_PATH=/opt/flipper-web/mesa/lib HOME=/home/user@' /usr/local/bin/start-flipper-web
fi
touch ${marker}
`],{user:'root'});
 if(result.exitCode!==0)throw Error('Не удалось включить программную графику: '+result.stderr);
 send('console',{text:'Mesa Softpipe установлена. Графика SDL работает на процессоре.\n'});
}
async function save(){
 if(scenarioBoot)return true;
 if(saving)return saving;
 saving=(async()=>{const ok=await vm.sync({timeout:15000});if(!ok)throw Error('Запись на диск не завершилась вовремя');send('saved',{at:Date.now()});return true;})().finally(()=>saving=null);
 return saving;
}
async function guestState(args, password, timeout=20000) {
 const r=await vm.exec('/usr/local/sbin/flipper-lab', args, {user:'root',input:password===undefined?undefined:enc.encode(password+'\n'),timeout});
 if(r.exitCode!==0)throw Error((r.stderr || r.stdout || 'Ошибка виртуального оборудования').trim());
 return JSON.parse(r.stdout.trim().split('\n').at(-1));
}
async function provisionKernelWifi(){
 send('phase',{text:'Starting kernel Wi-Fi'});
 const [runtime,script]=await Promise.all([
  fetch(asset('./guest/wifi-userland-capture.tar.gz')),
  fetch(asset('./guest/flipper-radio?v=station-2')),
 ]);
 if(!runtime.ok||!script.ok)throw Error('The local kernel Wi-Fi assets are missing.');
 const bytes=await runtime.arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
 if(hash!=='c08f97b08b72e2374d565dd800a22ae13719db4d451092f28375c228e695cd5e')throw Error('Kernel Wi-Fi userspace checksum mismatch.');
 const install=await vm.exec('/bin/sh',['-ec',`
  root=/run/flopalab-radio
  mkdir -p "$root/tools" /lib/firmware
  tar -xz -C "$root/tools"
  for file in regulatory.db regulatory.db.p7s; do
    if [ ! -e "/lib/firmware/$file" ]; then
      cp "$root/tools/usr/lib/firmware/$file-upstream" "/lib/firmware/$file"
    fi
  done
  sed -i 's@ LD_PRELOAD=/usr/local/lib/flopalab/virtual-wifi.so @ @' /usr/local/bin/start-flipper-web
 `],{input:new Uint8Array(bytes),user:'root',timeout:45000});
 if(install.exitCode!==0)throw Error(install.stderr || 'Could not prepare kernel Wi-Fi.');
 const fixture=await vm.exec('/bin/sh',['-ec',`
  mkdir -p /usr/local/libexec
  cat >/usr/local/libexec/flipper-radio
  touch /run/flopalab-radio/enabled
 `],{input:new Uint8Array(await script.arrayBuffer()),user:'root'});
 if(fixture.exitCode!==0)throw Error(fixture.stderr || 'Could not configure kernel Wi-Fi.');
 return true;
}
async function installVirtualWifi(){
 const response=await fetch(asset('./guest/virtual-wifi.so?v=stock-scan-2'));
 if(!response.ok)throw Error('Could not load the virtual Wi-Fi adapter.');
 const result=await vm.exec('/bin/sh',['-ec',`
  library=/usr/local/lib/flopalab/virtual-wifi.so
  script=/usr/local/bin/start-flipper-web
  mkdir -p /usr/local/lib/flopalab
  tmp=$(mktemp /usr/local/lib/flopalab/.virtual-wifi.XXXXXXXX)
  trap 'rm -f -- "$tmp"' EXIT
  cat > "$tmp"
  chmod 644 "$tmp"
  mv -fT -- "$tmp" "$library"
  if ! grep -Fq "LD_PRELOAD=$library " "$script"; then
    sed -i "s@ /usr/bin/flipctl --headless@ LD_PRELOAD=$library /usr/bin/flipctl --headless@" "$script"
    grep -Fq "LD_PRELOAD=$library " "$script"
    echo installed
  fi
 `],{user:'root',input:new Uint8Array(await response.arrayBuffer())});
 if(result.exitCode!==0)throw Error(result.stderr || 'Could not configure the virtual Wi-Fi adapter.');
 return result.stdout.trim()==='installed';
}
async function initializeDevices(){
 send('phase',{text:'Connecting virtual hardware'});
 const files = {'flipper-networks':'/usr/local/libexec/flipper-networks','flipper-modem':'/usr/local/libexec/flipper-modem','flipper-lab':'/usr/local/sbin/flipper-lab','flipper-lab-http':'/usr/local/libexec/flipper-lab-http','nmcli':'/usr/local/bin/nmcli','led-class':'/usr/local/libexec/led-class','libfuse3.so.4':'/usr/local/libexec/libfuse3.so.4','flipper-udevadm':'/usr/local/bin/udevadm'};
 if(kernelWifi)Object.assign(files,{
  'flipper-radio-project':'/usr/local/libexec/flipper-radio-project',
  'flipper-hwsim.py':'/usr/local/libexec/flipper-hwsim.py',
  'flipper-traffic.py':'/usr/local/libexec/flipper-traffic.py',
 });
 for(const [file,path] of Object.entries(files)){
  const response=await fetch(asset('./guest/'+file+'?v=station-2'));
  if(!response.ok)throw Error('Не загрузился компонент стенда '+file);
  const install=await vm.exec('/bin/sh',['-ec','mkdir -p /usr/local/libexec; cat > "$1"; chmod 755 "$1"','install',path],{user:'root',input:new Uint8Array(await response.arrayBuffer())});
  if(install.exitCode!==0)throw Error(install.stderr);
 }
 const links=await vm.exec('/bin/sh',['-ec','ln -sf /usr/local/libexec/flipper-modem /usr/local/bin/mmcli; ln -sf /usr/local/libexec/flipper-modem /usr/local/bin/qmicli'],{user:'root'});
 if(links.exitCode!==0)throw Error(links.stderr);
 const initial = initialDevices || {ethernet:true,wifi:'off',charging:false,battery:75,display:profile==='kde'?'hdmi':'off'};
 return guestState(['set',...validateState({...initial,wifi:labNetworkId(initial.wifi)?'off':initial.wifi})],undefined,kernelWifi?90000:20000);
}
async function startLedClass(){
 const setup=await vm.exec('/bin/mkdir',['-p','/sys/class/leds'],{user:'root'});
 if(setup.exitCode!==0)throw Error(setup.stderr);
 const process=await vm.spawn('/usr/local/libexec/led-class',[
  '-f','-s','-o','allow_other,default_permissions,attr_timeout=0,entry_timeout=0','/sys/class/leds'
 ],{user:'root',pty:false});
 process.ended.catch(error=>send('console',{text:'Virtual LED class: '+error.message+'\n'}));
 void readLedUpdates(process.stdout).catch(error=>send('console',{text:'Virtual LED data: '+error.message+'\n'}));
 void process.stderr.pipeTo(new WritableStream({write:bytes=>send('console',{text:new TextDecoder().decode(bytes)})})).catch(()=>{});
 const mounted=await vm.exec('/bin/sh',['-ec',
  'for i in $(seq 1 36); do test -r /sys/class/leds/flipper-one:rgb:link/trigger && exit 0; sleep .1; done; exit 1'
 ],{user:'user',timeout:12000});
 if(mounted.exitCode!==0)throw Error('The virtual LED filesystem did not mount.');
}
async function ensureGuestPython(){
 const check=await vm.exec('/bin/sh',['-c','dpkg-query -s python3 2>/dev/null | grep -Fxq "Status: install ok installed" && python3 -c "import asyncio, ctypes, ssl"']);
 if(check.exitCode===0)return;
 send('phase',{text:'Installing Python for catalog scripts'});
 const response=await fetch(asset('./guest/python3-led-packages.tar'));
 if(!response.ok)throw Error('Could not load the Python runtime for catalog scripts.');
 const bytes=await response.arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!=='278f2f3f7ba360c100e5b438ecf211cdacb07abbb5b8d181428aa5d78674152b')throw Error('Python runtime checksum mismatch.');
 const install=await vm.exec('/bin/sh',['-ec',`
  export DEBIAN_FRONTEND=noninteractive
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  cd "$work"
  tar -x
  install_missing() {
    for package in "$@"; do
      shift
      name=$(dpkg-deb -f "$package" Package)
      if ! dpkg-query -s "$name" 2>/dev/null | grep -Fxq 'Status: install ok installed'; then
        set -- "$@" "$package"
      fi
    done
    if [ "$#" -gt 0 ]; then dpkg -i "$@" >/tmp/flopalab-python-install.log; fi
  }
  install_missing libbz2-*.deb libdb*.deb libexpat*.deb libffi*.deb liblzma*.deb libncursesw*.deb libreadline*.deb libsqlite*.deb libssl*.deb libtinfo*.deb zlib*.deb media-types*.deb readline-common*.deb netbase*.deb tzdata*.deb
  install_missing libpython3.13-minimal*.deb python3.13-minimal*.deb
  install_missing python3-minimal*.deb
  install_missing libpython3.13-stdlib*.deb python3.13_*.deb libpython3-stdlib*.deb python3_*.deb
  /usr/bin/python3 -c "import asyncio, ctypes, ssl"
 `],{user:'root',input:new Uint8Array(bytes),timeout:115000});
 if(install.exitCode!==0)throw Error(install.stderr || 'Could not install the Python runtime.');
}
async function readLedUpdates(stream){
 let remaining='';
 for await(const text of stream.pipeThrough(new TextDecoderStream())){
  const lines=(remaining+text).split('\n');
  remaining=lines.pop();
  for(const line of lines)send('device-leds',{overrides:JSON.parse(line)});
 }
}
const labNetworkId = value => typeof value==='string' && /^net([1-9]|1[0-9]|2[0-4])$/.test(value);
function validateState(s){
 if(!s || typeof s.ethernet!=='boolean' || typeof s.charging!=='boolean' ||
    !['off','eth1','usb'].includes(s.peer ?? 'off') || (!['off','lab','guest'].includes(s.wifi) && !labNetworkId(s.wifi)) || !['off','hdmi','usb-c'].includes(s.display) ||
    (profile!=='kde' && s.display!=='off') || !Number.isInteger(s.battery) || s.battery<0 || s.battery>100)
   throw Error('Некорректное состояние оборудования');
 return [s.ethernet?'1':'0',s.wifi,s.charging?'1':'0',String(s.battery),s.display,s.peer || 'off'];
}
async function changeNetwork({action,networkId,name,port,security,password='',channel=1,standard='n',clientId,protocol,count}) {
 if(typeof password!=='string' || !/^[ -~]{0,63}$/.test(password)) throw Error('Use a test password with up to 63 printable ASCII characters.');
 const validName=typeof name==='string' && /^[A-Za-z0-9][A-Za-z0-9_. -]{0,31}$/.test(name);
 const validId=labNetworkId(networkId);
 if(action==='add'||action==='edit'){
  if(!validName||!['open','password'].includes(security)||
     !Number.isInteger(channel)||![1,6,11,36,40,44,48].includes(channel)||!['legacy','n','ac','ax'].includes(standard))
   throw Error('Enter a valid name, protection, standard and channel.');
  if(action==='edit'){
   if(!kernelWifi||!validId)throw Error('Select a kernel access point.');
   return guestState(['network-edit',networkId,name,security,String(channel),standard],password);
  }
  if(!['wifi','eth1','usb'].includes(port))throw Error('Select a network interface.');
  return guestState(['network-add',port,name,security,String(channel),standard],password);
 }
 if(action==='client-add'){
  if(!kernelWifi||!validId||!validName||!['http','icmp','udp'].includes(protocol)||!Number.isInteger(count)||count<1||count>12)
   throw Error('Enter a valid client name, traffic type and request count.');
  return guestState([action,networkId,name,protocol,String(count)]);
 }
 if(['client-remove','client-send','client-capture'].includes(action)){
  if(!kernelWifi||!validId||typeof clientId!=='string'||!/^c[1-4]$/.test(clientId))throw Error('Select a lab client.');
  if(action!=='client-capture')return guestState([action,networkId,clientId]);
  const response=await vm.exec('/usr/local/sbin/flipper-lab',[action,networkId,clientId],{user:'root',timeout:30000,maxBuffer:160000});
  if(response.exitCode!==0)throw Error(response.stderr.trim()||'Could not capture packets.');
  const [record,...frames]=response.stdout.trim().split('\n');
  if(!record.startsWith('PCAP '))throw Error('Capture is missing.');
  return {pcap:record.slice(5),frames,devices:await guestState(['status'])};
 }
 if(!['join','leave','remove'].includes(action)||!validId)throw Error('Select a lab network.');
 return guestState(['network-'+action,networkId],action==='join'?password:undefined);
}
async function scenarioScanner(){
 if(!scenarioBoot||!kernelWifi||!wifiScannerPath)throw Error('The original Wi-Fi Scanner is unavailable in this session.');
 const reply=await openApp(vm,wifiScannerPath);
 if(!reply.opened)throw Error(reply.reply||'FlipCTL did not open Wi-Fi Scanner.');
 const placed=await vm.exec('/bin/sh',['-c',`
  for i in $(seq 1 36); do
    grep -q 'Wi-Fi Scanner placed on HEADLESS' /tmp/flipctl.log && exit 0
    sleep .5
  done
  exit 1
 `],{user:'user',timeout:24000});
 if(placed.exitCode!==0)throw Error('Wi-Fi Scanner did not reach the handheld display.');
 return reply;
}
async function scenarioScanResults(){
 if(!scenarioBoot||!kernelWifi)throw Error('Kernel Wi-Fi is required.');
 const reply=await vm.exec('/usr/local/sbin/flipper-lab',['wifi-scan-dump'],{user:'root',timeout:6000,maxBuffer:160000});
 if(reply.exitCode!==0)throw Error(reply.stderr.trim()||'Could not read the kernel scan results.');
 return reply.stdout.split(/^BSS /m).slice(1).map(block=>({
  name:block.match(/^\s*SSID: ([^\r\n]+)$/m)?.[1],
  mhz:Number(block.match(/^\s*freq: (\d+)/m)?.[1]),
  security:/^\s*RSN:/m.test(block)?'WPA2':'Open',
 })).filter(row=>row.name && row.mhz);
}
function modemArguments(settings){
 const {enabled,data,technology,signal,operator}=settings ?? {};
 if(typeof enabled!=='boolean'||typeof data!=='boolean'||!['5gnr','lte'].includes(technology)||
    !Number.isInteger(signal)||signal<0||signal>100||typeof operator!=='string'||
    !/^[A-Za-z0-9][A-Za-z0-9_. -]{0,31}$/.test(operator))
   throw Error('Enter a valid operator name, network type and signal level.');
 return [enabled?'1':'0',data?'1':'0',technology,String(signal),operator];
}
function endDesktop(){
 desktopSocket?.close(); desktopSocket=null; desktopWriter=null;
}
async function openShell({id, cols, rows}) {
 if (shell || !vm || shuttingDown) return;
 const session = {id, pty: null};
 shell = session;
 try {
  const pty = await vm.spawn('/bin/bash', ['-i'], {pty:true, cols, rows, user:'user'});
  if (shell !== session || shuttingDown) {
   await pty.close();
   return;
  }
  session.pty = pty;
  const ended = pty.ended.catch(() => {});
  send('shell-ready',{id});
  const reader = pty.output.getReader();
  try {
   for (;;) {
    const {value,done} = await reader.read();
    if (done || shell !== session) break;
    const copy = value.slice();
    postMessage({type:'shell-output',id,value:copy}, [copy.buffer]);
   }
  } finally { reader.releaseLock(); }
  await ended;
 } catch (error) {
  if (shell === session) send('shell-error',{id,error:error.message});
 } finally {
  if (shell === session) {
   shell = null;
   send('shell-closed',{id});
  }
 }
}
async function openDesktop(channelId){
 endDesktop();desktopId=channelId;
 try{
  const started=Date.now();
  let socket, recovered=false;
  while(desktopId===channelId && !shuttingDown && Date.now()-started<300000){
   const check=await vm.exec('/bin/sh',['-c',"ps -C plasmashell -o stat= | grep -qv '^[[:space:]]*Z'"]);
   if(check.exitCode===0){
    try{socket=await vm.connect(5900);break;}catch{}
   }else if(!recovered && Date.now()-started>75000){
    const res=await fetch(asset('./guest/flipper-kde-recover'));
    if(!res.ok)throw Error('Не загрузился компонент запуска KDE');
    const attempt=await vm.exec('/bin/bash',['-s'],{user:'root',input:new Uint8Array(await res.arrayBuffer())});
    if(attempt.exitCode!==0)send('console',{text:attempt.stderr});
    recovered=true;
   }
   await new Promise(resolve=>setTimeout(resolve,1500));
  }
  if(!socket){
   if(desktopId!==channelId || shuttingDown)return;
   const logs=await vm.exec('/bin/sh',['-c','tail -25 /tmp/kde.log; tail -12 /tmp/kde-vnc.log; tail -12 /tmp/kde-recover.log']);
   send('console',{text:logs.stdout+logs.stderr});
   throw Error('KDE не запустился. Журнал доступен в терминале. Подключите монитор повторно.');
  }
  if(desktopId!==channelId){socket.close();return;}
  desktopSocket=socket;desktopWriter=socket.writable.getWriter();
  send('desktop-open',{channelId});
  const reader=socket.readable.getReader();
  try {
   for(;;){
    const {value,done}=await reader.read();
    if(done || channelId!==desktopId)break;
    const copy=value.slice();postMessage({type:'desktop-data',channelId,value:copy},[copy.buffer]);
   }
  }finally{reader.releaseLock();}
  send('desktop-closed',{channelId});
 }catch(e){send('desktop-closed',{channelId,error:e.message});}
}
onmessage=async({data:m})=>{
 try{
  if(['backup-disk','restore-disk','clone-disk','delete-disk'].includes(m.type)){
   try{
    const p=m.profile==='kde'?'kde':'flipper';
    const value=m.type==='backup-disk'?await backupDisk(p,m.diskName)
      :m.type==='clone-disk'?await cloneDisk(p,m.diskName)
      :m.type==='delete-disk'?await deleteDiskCopy(p,m.diskName):await restoreDisk(m.file,p);
    send('operation',{id:m.id,value});
   }catch(e){send('operation',{id:m.id,error:e.message});}return;
  }
  if(m.type==='boot'){profile=m.profile==='kde'?'kde':'flipper';diskName=validDisk(m.diskName,profile)?m.diskName:defaultDisk(profile);initialDevices=m.devices;kernelWifi=m.kernelWifi===true;scenarioBoot=m.scenario===true;await boot();return;}
  if(m.type==='desktop-open'){if(profile==='kde' && vm)await openDesktop(m.channelId);return;}
  if(m.type==='desktop-write'){if(m.channelId===desktopId)try{await desktopWriter?.write(m.value)}catch(e){send('desktop-closed',{channelId:m.channelId,error:e.message})}return;}
  if(m.type==='desktop-close'){if(m.channelId===desktopId){desktopId=0;endDesktop();}return;}
  if(m.type==='shell-open'){await openShell(m);return;}
  if(m.type==='shell-input'){
   if(shell?.id===m.id)try{await shell.pty?.write(m.value);}catch{}
   return;
  }
  if(m.type==='shell-resize'){
   if(shell?.id===m.id)shell.pty?.resize(m.cols,m.rows);
   return;
  }
  if(['import','devices','device-status','lab-network','modem-settings','list-apps','run-app','list-files','upload-file','download-file','scenario-scanner','scenario-wifi','report-log'].includes(m.type)){
   if(shuttingDown){send('operation',{id:m.id,error:'Linux выключается'});return;}
   changes=changes.then(async()=>{
   try{
    let value;
    if(m.type==='import'){
     value=await importApp(vm,m.file,(loaded,total)=>send('import-progress',{id:m.id,loaded,total}));
     await save();
    }else if(m.type==='devices'){
     value=await guestState(['set',...validateState(m.state)]);
    }else if(m.type==='lab-network'){
     value=await changeNetwork(m);
     if(['add','edit','remove','client-add','client-remove'].includes(m.action))await save();
    }else if(m.type==='modem-settings'){
     value=await guestState(['modem-set',...modemArguments(m.settings)]);
     await save();
    }else if(m.type==='list-apps')value=await listApps(vm);
    else if(m.type==='run-app')value=await openApp(vm,m.path);
    else if(m.type==='list-files')value=await listGuestFiles(vm,m.path);
    else if(m.type==='upload-file'){await uploadGuestFile(vm,m.path,m.file);await save();}
    else if(m.type==='download-file')value=await downloadGuestFile(vm,m.path);
    else if(m.type==='scenario-scanner')value=await scenarioScanner();
    else if(m.type==='scenario-wifi')value=await scenarioScanResults();
    else if(m.type==='report-log')value=(await vm.exec('/usr/bin/tail',['-c','131072','/tmp/flipctl.log'],{user:'user',maxBuffer:140000,timeout:5000})).stdout;
    else value=await guestState(['status']);
    send('operation',{id:m.id,value});
   }catch(e){send('operation',{id:m.id,error:e.message});}
   });
   await changes;return;
  }
  if(m.type==='save'){try{await save();send('operation',{id:m.id,ok:true})}catch(e){send('save-error',{error:e.message});send('operation',{id:m.id,error:e.message})}return;}
  if(m.type==='shutdown'){
   try{shuttingDown=true;clearInterval(saveTimer);await changes;endDesktop();await save();
    const exited=vm.exited;
    vm.exec('/usr/local/sbin/poweroff',[],{user:'root'}).catch(()=>{});
    let timer;await Promise.race([exited,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Linux ещё завершает работу')),30000))]).finally(()=>clearTimeout(timer));
    await vm.stop();send('operation',{id:m.id,ok:true});
   }catch(e){shuttingDown=false;saveTimer=setInterval(()=>save().catch(e=>send('save-error',{error:e.message})),10000);send('operation',{id:m.id,error:e.message});}return;
  }
  if(m.type==='cancel'){active.get(m.id)?.abort();return;}
  if(m.type==='http'){
   if(!vm)throw Error('Linux ещё не запущен');
   const ctl=new AbortController();active.set(m.id,ctl);
   try{
    const res=await vm.fetch('http://localhost:8899'+m.path,{...m.init,signal:ctl.signal});
    const appAction=m.init?.method==='POST' && ['/apps/run','/apps/install','/apps/remove'].includes(m.path);
    let actionReply='';
    send('http-head',{id:m.id,status:res.status,headers:[...res.headers]});
    if(res.body){const reader=res.body.getReader();for(;;){const {value,done}=await reader.read();if(done)break;if(appAction)actionReply+=new TextDecoder().decode(value);const copy=value.slice();postMessage({type:'http-data',id:m.id,value:copy},[copy.buffer]);}}
    send('http-end',{id:m.id});
    let actionOK=false;try{actionOK=appAction && res.ok && JSON.parse(actionReply).ok===true}catch{}
    if(actionOK && m.path==='/apps/run')send('app-started');
    if(actionOK && ['/apps/install','/apps/remove'].includes(m.path)){await save();send('apps-changed');}
   }catch(e){send('http-error',{id:m.id,error:e.message})}finally{active.delete(m.id)}
  }
 }catch(e){
  if(m.type==='boot'){
   bootFailed=true;
   if(vm)await vm.stop().catch(()=>{});
   else await dataDisk?.close();
  }
  send('error',{error:e.message,detail:e.stack});
 }

};
