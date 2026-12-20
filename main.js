import {mountMcu} from './mcu.js';
import {createExplorer} from './explorer.js';
// SPDX-License-Identifier: MIT
import {connectDesktop, disconnectDesktop, desktopMessage} from './desktop.js';
import {validateApp,helloExample} from './lab-apps.js';
import {createNetworkLab} from './network-lab.js?v=5';
import {createDeviceLeds} from './device-leds.js?v=battery-bars-1';
import {parseScenario,scenarioURL,scenarioTitle,scannerDemo,fromEquipment,SCENARIO_PASSWORD,scenarioBuildId} from './scenario.js?v=1';
import {scenarioArchive} from './scenario-archive.js?v=1';
const $ = id => document.getElementById(id);
createDeviceLeds($('boot-leds'))();
const explorer = createExplorer(call,download);
let sidebarView = 'explorer';
const supported = typeof WebAssembly.Suspending === 'function';
const requests = new Map(), operations = new Map();
let worker, seq = 0, state = 'off', profile = 'kde', bootPromise, equipment, polling, appLedOverrides;
let mcu;
function closeMcu(){
  mcu?.stop();mcu=null;
  $('boot-panel').hidden=true;
}
window.flopaMcuKey=(key,down)=>mcu?.key(key,down);
function mcuError(e){log('MCU display: '+e.message+'\n');phase('MCU display unavailable: '+e.message)}
let zoom=false, networkView=false;
const networkLab = createNetworkLab($('network-lab'), {
  changeNetwork, adjust:values=>adjust(values,'network-result'), session:activeSession, download,
});
let busy = false, frames = 0, monitor = 'off', currentPage = '', queuedFile;
let shell, shellView, shellLoad, shellCounter = 0;
let installed = [], appsRequest = 0;
const profileNames = {flipper:'Flipper One',kde:'Flipper One + KDE'};
try {const stored = localStorage.getItem('flipper-one-profile'); if (['flipper','kde'].includes(stored)) profile = stored;} catch {}
const launchURL = new URL(location.href);
let scenario, scenarioError, replaying = false, reportExporting = false, kernelVersion;
let scenarioOutcome = '', beforeScan, afterScan;
const scenarioEvents = [];
try {scenario = parseScenario(launchURL.hash);} catch (error) {scenarioError = error.message;}
if (scenario && scenario.build !== scenarioBuildId) scenarioError = 'This scenario requires build '+scenario.build+'. This server has '+scenarioBuildId+'.';
const localPreview = ['localhost','127.0.0.1','[::1]'].includes(launchURL.hostname);
const engine = $('wifi-engine');
const engineChoice = launchURL.searchParams.get('wifi');
engine.value = ['kernel','legacy'].includes(engineChoice) ? engineChoice : localPreview ? 'kernel' : 'legacy';
engine.onchange = () => {
  launchURL.searchParams.set('wifi', engine.value);
  history.replaceState(history.state, '', launchURL);
};
const launchProfile = launchURL.searchParams.get('launch');
const launchRequested = ['flipper','kde'].includes(launchProfile);
if (launchRequested) profile = launchProfile;
if (scenario) {profile = scenario.profile;engine.value = scenario.engine;}
function log(text) {
  const pre = $('log');
  pre.textContent = (pre.textContent + text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'')).slice(-110000);
  pre.scrollTop = pre.scrollHeight;
}
function phase(text) { $('status').textContent = text; $('boot-detail').textContent = text; }
function controls() {
  const ready = state === 'ready', locked = busy || replaying || state === 'boot' || state === 'stopping';
  $('start').disabled = !supported || locked || Boolean(scenarioError);
  $('run-scenario').disabled = !supported || locked || Boolean(scenarioError);
  $('share-scenario').disabled = !ready || locked;
  $('export-report').disabled = !ready || locked || reportExporting;
  $('start').textContent = state === 'boot' ? 'Starting…' : ready ? 'Restart' : 'Start';
  $('boot-title').textContent = state === 'boot' ? 'Starting Flipper One' : 'Power on your Flipper';
  $('home').setAttribute('aria-pressed', String(!networkView && (!currentPage || currentPage==='/')));
  $('apps').setAttribute('aria-pressed', String(!networkView && currentPage === '/apps'));
  $('mcu').disabled = locked;
  $('mcu').setAttribute('aria-pressed',String(!networkView && currentPage==='/mcu'));
  $('home').disabled = locked || (!ready && !networkView && currentPage!=='/mcu');
  for (const id of ['apps','save','stop']) $(id).disabled = !ready || locked;
  $('lab-controls').disabled = !ready || locked;
  $('network-controls').disabled = !ready || locked;
  engine.disabled = ready || locked || Boolean(scenario);
  $('topology-engine-note').hidden = !engine.disabled;
  $('open-network-lab').disabled = false;
  $('open-network-lab').setAttribute('aria-pressed',String(networkView));
  networkLab.update(equipment,ready,locked);
  $('modem-controls').disabled = !ready || locked;
  $('display').disabled = profile !== 'kde';
  $('detach').disabled = locked || !ready;
  $('try-app').disabled = $('pick-app').disabled = !supported || locked || Boolean(queuedFile);
  $('library-add').disabled = $('pick-app').disabled;
  for (const id of ['test-copy','rename-toggle','session-name']) $(id).disabled = locked || !supported || Boolean(scenario);
  explorer.setLocked(locked);
  for (const button of $('saved-flippers').querySelectorAll('button')) button.disabled = locked || !supported || Boolean(scenario);
  for (const button of document.querySelectorAll('#installed-apps button')) button.disabled = !ready || locked;
  $('zoom').disabled=$('panel-png').disabled=networkView || (currentPage!=='/mcu' && (!ready || currentPage!=='/'));
  $('desktop-png').disabled=!ready || monitor==='off';
  for(const n of ['test-disk','backup','restore'])$(n).disabled=locked || !supported || Boolean(scenario);
}
function profileUI() {
  document.body.dataset.profile = profile;
  $('profile-title').textContent = profileNames[profile];
  $('profile-description').textContent = profile === 'kde' ? 'Handheld and KDE desktop in one session.' : 'Handheld display and FlipCTL app catalog.';
  loadDisks();
  loadSidebar();
  $('kernel').textContent = profile === 'kde' ? '2 GB RAM' : '768 MB RAM';
}
function result(id, message, error = false) { $(id).textContent = message; $(id).dataset.error = String(error); }
function call(type, data = {}, timeout = 60000) {
  const id = ++seq;
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => {operations.delete(id);reject(Error('Linux не ответил вовремя. Подробности в терминале.'));}, timeout);
    operations.set(id,{resolve,reject,timer});
    worker.postMessage({type,id,...data});
  });
}
function dropRequests(reason) {
  for (const [id, r] of requests) {
    worker?.postMessage({type:'cancel',id}); r.cleanup?.();
    const err = new DOMException(reason,'AbortError');
    try { if (r.controller) r.controller.error(err); else r.reject(err); } catch {}
  }
  requests.clear();
}
function dispose() {
  closeMcu();
  $('device').onload=null;
  appLedOverrides=undefined;
  clearInterval(polling);
  disconnectDesktop();
  dropRequests('Сеанс закрыт');
  for (const op of operations.values()) {clearTimeout(op.timer);op.reject(Error('Сеанс закрыт'));}
  operations.clear();
  worker?.terminate(); worker = null;
  appsRequest++;
  explorer.setReady(false);
  shell = null;
  $('shell-reopen').hidden = true;
  if (shellView) {
    shellView.terminal.options.disableStdin = true;
    shellView.terminal.reset();
  }
  $('shell-status').textContent = 'Powered off';
  $('network-info').textContent = 'Network idle';
  frames=0;$('frames').textContent='256 × 144';
  currentPage = ''; $('device').removeAttribute('src'); $('device').hidden = true;
  monitor = 'off'; $('monitor').hidden = true; $('screens').classList.remove('dual');
  $('boot').hidden = false; $('status').dataset.live = 'false'; delete document.body.dataset.frames;
}
window.flipperFetch = (input, init = {}) => {
  if (!worker || state !== 'ready') return Promise.reject(Error('Linux выключен'));
  const url = new URL(typeof input === 'string' ? input : input.url, 'http://flipper/');
  if (!['/input','/stream','/apps.json','/apps/install','/apps/remove','/apps/run','/apps/icon'].includes(url.pathname))
    return Promise.reject(Error('Неизвестный адрес FlipCTL'));
  const sender = worker, id = ++seq;
  return new Promise((resolve,reject) => {
    const r = {resolve,reject}; requests.set(id,r);
    const cancel = () => {
      sender.postMessage({type:'cancel',id}); requests.delete(id); r.cleanup?.();
      const e = new DOMException('Aborted','AbortError'); if (r.controller) r.controller.error(e); else reject(e);
    };
    r.cleanup = () => init.signal?.removeEventListener('abort',cancel);
    if (init.signal?.aborted) {cancel();return;}
    init.signal?.addEventListener('abort',cancel,{once:true});
    sender.postMessage({type:'http',id,path:url.pathname+url.search,init:{method:init.method || 'GET',headers:init.headers,body:init.body}});
  });
};
function httpMessage(m) {
  const r = requests.get(m.id); if (!r) return;
  if (m.type === 'http-head') {
    const body = [204,205,304].includes(m.status) ? null : new ReadableStream({
      start(c){r.controller=c;},cancel(){requests.delete(m.id);r.cleanup();worker?.postMessage({type:'cancel',id:m.id});}
    });
    r.resolve(new Response(body,{status:m.status,headers:m.headers}));
  }
  if (m.type === 'http-data') r.controller?.enqueue(m.value);
  if (m.type === 'http-end') {r.controller?.close();r.cleanup();requests.delete(m.id);}
  if (m.type === 'http-error') {
    const error=Error(m.error); if(r.controller)r.controller.error(error);else r.reject(error);
    r.cleanup();requests.delete(m.id);
  }
}
window.flipperFrame = () => {
  frames++; if (frames === 1 || frames % 10 === 0) {
    $('frames').textContent = '256 × 144 · '+frames+' frames'; document.body.dataset.frames = String(frames);
  }
};
window.flipperNavigate = (path, focus = true) => {
  if (state==='off' && path==='/' && currentPage==='/mcu') {
    dispose();controls();return;
  }
  if (!(state==='ready'||(state==='off'&&path==='/mcu')) || !['/','/apps','/mcu'].includes(path)) return;
  if (focus && networkView) showNetworkLab(false);
  if (currentPage !== path) {
    closeMcu();
    dropRequests('Смена экрана'); currentPage = path;
    const frame = $('device');
    frame.onload = () => {
      if(path!==currentPage)return;
      frame.contentDocument?.body.classList.toggle('zoom',zoom);
      if(path==='/mcu'){
        const panel=frame.contentDocument?.querySelector('#panel');
        if(!panel)return;
        mcu=mountMcu(panel,{hardware:()=>equipment,frame:window.flipperFrame,fail:mcuError,
          running:state==='ready',leave:()=>window.flipperNavigate('/'),
          power:()=>state==='ready'?$('stop').click():$('start').click()});
      }
      updateDeviceLeds();
      if (focus && !networkView) frame.contentWindow.focus();
      controls();
    };
    frame.src = path === '/apps' ? 'apps-panel.html' : 'device-panel.html?skin=lab&v=mcu-1'+(path==='/mcu'?'&mode=mcu':'');
    frame.hidden = false; $('boot').hidden = true;controls();
  } else if (focus && !networkView) $('device').contentWindow.focus();
};
function updateDeviceLeds(){
  const telemetry=equipment?.leds;
  $('device').contentWindow?.flopaSetLeds?.(telemetry && {
    powered:state==='ready', links:telemetry.links, battery:equipment.battery, charging:equipment.charging,
    inputWatts:telemetry.inputMicrowatts/1e6,
    overrides:appLedOverrides,
  });
}
function setEquipment(s) {
  renderModem(s.modem,equipment?.modem);
  const {networks,modem,leds,wifiBackend,...hardware}=s;
  equipment = s;
  networkLab.update(s,state==='ready',busy);
  updateDeviceLeds();
  if(!scenario)try{localStorage.setItem('flipper-one-devices-'+profile,JSON.stringify(hardware));}catch{}
  $('wifi').querySelector('[data-lab-network]')?.remove();
  const associated=networks?.find(network=>network.id===s.wifi);
  if(associated){
    const option=new Option(associated.name,associated.id);
    option.dataset.labNetwork='';option.disabled=true;
    $('wifi').add(option);
  }
  for (const k of ['display','wifi','battery','peer']) $(k).value = s[k];
  for (const k of ['ethernet','charging']) $(k).checked = s[k];
  $('level').textContent = s.battery+'%';
  const catalogueLabels = {
    off:'No internet uplink',
    unknown:'Checking app catalog…',
    full:'App catalog reachable',
    limited:'App catalog unreachable',
  };
  $('network-info').textContent = catalogueLabels[s.catalogue] || 'App catalog status unavailable';
  $('desktop-png').disabled=state!=='ready'||s.display==='off';
  if (s.display === monitor) return;
  const hadScreen = monitor !== 'off'; monitor = s.display;
  const show = monitor !== 'off' && profile === 'kde';
  $('monitor').hidden = !show; $('screens').classList.toggle('dual',show);
  $('monitor-port').textContent = monitor === 'usb-c' ? 'USB-C 1 · DisplayPort' : 'HDMI';
  if (!show) {disconnectDesktop();return;}
  if (!hadScreen) {
    $('monitor-status').textContent = 'Starting KDE Plasma…';
    connectDesktop($('desktop'),worker,text => {
      const labels={'Подключён':'Connected','Видеоканал подключён · загрузка рабочего стола…':'Connected · starting desktop…','Соединение закрыто':'Disconnected'};
      $('monitor-status').textContent = labels[text] || text;
    });
  }
}
async function adjust(values,statusId='hardware-status') {
  if (state !== 'ready' || busy) return;
  busy = true; controls(); result(statusId,'Applying…');
  try {
    const next = await call('devices',{state:{...equipment,...values}});
    setEquipment(next); result(statusId,'');
    for (const [key,value] of Object.entries(values)) recordScenarioEvent('Hardware · '+key+' = '+value);
  } catch (e) {setEquipment(equipment);result(statusId,e.message,true);}
  finally {busy=false;controls();}
}
const modemFields=$('modem-form').elements;
const modemKeys=['enabled','data','operator','technology','signal'];
function renderModem(modem,previous){
  if(!modem)return;
  if(modemKeys.some(key=>modem[key]!==previous?.[key])){
    for(const key of modemKeys){
      const input=modemFields[key];
      if(input.type==='checkbox')input.checked=modem[key];
      else input.value=modem[key];
    }
    $('modem-level').textContent=modem.signal+'%';
  }
  const technology=modem.technology==='5gnr'?'5G NR':'LTE';
  let link='Modem detached';
  if(modem.enabled){
    if(!modem.registered)link='No mobile service';
    else if(!modem.data)link=technology+' · '+modem.operator+' · Mobile data off';
    else link=technology+' · '+modem.operator+' · wwan0 · '+(modem.online?'Internet uplink':'Standby');
  }
  if($('modem-link').textContent!==link)$('modem-link').textContent=link;
}
modemFields.signal.oninput=()=>{$('modem-level').textContent=modemFields.signal.value+'%';};
$('modem-form').onsubmit=async event=>{
  event.preventDefault();
  if(state!=='ready'||busy)return;
  const settings=Object.fromEntries(modemKeys.map(key=>{
    const input=modemFields[key];
    return [key,input.type==='checkbox'?input.checked:key==='signal'?input.valueAsNumber:input.value.trim()];
  }));
  busy=true;controls();
  try{
    setEquipment(await call('modem-settings',{settings}));
    result('modem-result','Modem settings saved.');
  }catch(error){result('modem-result',error.message,true);}
  finally{busy=false;controls();}
};
async function changeNetwork(data){
  if(state!=='ready'||busy)return false;
  busy=true;controls();result('network-result','Applying…');
  try{
    const reply=await call('lab-network',data);
    setEquipment(reply.devices ?? reply);
    result('network-result',{
      add:'Network created.',edit:'Settings saved.',join:'Network connected.',leave:'Network disconnected.',
      remove:'Network deleted.','client-add':'Client added.','client-remove':'Client deleted.',
      'client-send':'Test traffic sent.','client-capture':'Packets captured.',
    }[data.action]);
    recordScenarioEvent('Network · '+data.action+' · '+(data.name || data.networkId));
    return reply.pcap ? reply : true;
  }catch(error){
    result('network-result',error.message,true);
    return false;
  }finally{busy=false;controls();}
}
function backgroundStatus() {
  if (state !== 'ready' || busy || replaying || document.hidden || operations.size) return;
  call('device-status',{},15000).then(s=>{if (!busy && state === 'ready') setEquipment(s);}).catch(()=>{});
}
async function stop() {
  if (state !== 'ready' || busy) return;
  state = 'stopping'; controls(); phase('Saving and powering off…'); clearInterval(polling);
  try {
    await call('shutdown',{},90000);
    state = 'off'; dispose(); phase(scenario?'Powered off. Temporary disk released.':'Powered off. Disk saved.');
  } catch (e) {
    state = 'ready'; polling=setInterval(backgroundStatus,15000); phase(e.message);throw e;
  } finally {controls();}
}
function start() {
  if (state === 'boot') return bootPromise;
  if (state === 'ready') return Promise.resolve();
  if (!supported) return Promise.reject(Error('Нужен браузер с WebAssembly JSPI, например актуальный Chrome или Edge.'));
  dispose(); state='boot'; controls(); frames=0;
  $('log').textContent='';
  $('boot-panel').hidden=false;
  mcu=mountMcu($('boot-panel'),{boot:true,fail:mcuError});
  if(!replaying)scenarioEvents.length=0;
  phase('Preparing Linux'); $('bar').style.width='2%';
  $('shell-status').textContent = 'Waiting for Linux';
  $('network-info').textContent='Waiting for Linux networking…';
  $('storage-info').textContent='Opening the profile disk…';
  if(!scenario)navigator.storage?.persist?.().catch(()=>{});
  worker=new Worker(new URL('./kernel-worker.js?v=mcu-1',import.meta.url),{type:'module'});
  const sender=worker;
  bootPromise = new Promise((resolve,reject)=>{
    function fail(message,detail=message) {
      if(worker!==sender)return;
      const error=Error(String(message).split('\n')[0]);
      log(String(detail)+'\n'); dispose();state='off';phase(error.message);controls();reject(error);
    }
    sender.onerror=e=>fail(e.message);
    sender.onmessage=({data:m})=>{
      if(sender!==worker)return;
      if(m.type.startsWith('desktop-')) {desktopMessage(m);return;}
      if(m.type.startsWith('shell-')) {shellMessage(m);return;}
      if(m.type.startsWith('http-')) {httpMessage(m);return;}
      if(m.type==='error'){fail(m.error,m.detail);return;}
      if(m.type==='phase')phase(m.text);
      if(m.type==='console')log(m.text);
      if(m.type==='disk-progress'){
        $('download').textContent=(m.loaded/1048576).toFixed(1)+' / '+(m.total/1048576).toFixed(1)+' MiB';
        $('bar').style.width=Math.max(5,Math.min(95,100*m.loaded/m.total))+'%';
      }
      if(m.type==='ready'){
        if(m.kernelRelease)$('guest-linux').textContent=m.kernelRelease;
        kernelVersion=m.kernelVersion;
        state='ready';controls();$('bar').style.width='100%';$('status').dataset.live='true';phase('Linux running');
        window.flipperNavigate('/',false);setEquipment(m.devices);polling=setInterval(backgroundStatus,15000);resolve();
        $('shell-status').textContent = 'Ready';
        if ($('console').open) void showShell(false);
        if(!scenario)markSessionOpened();
        void refreshApps();
        explorer.setReady(true);
      }
      if(m.type==='app-started')window.flipperNavigate('/');
      if(m.type==='apps-changed')void refreshApps();
      if(m.type==='import-progress'){$('app-progress').value=m.loaded/m.total;result('app-result','Copying · '+Math.round(m.loaded/m.total*100)+'%');}
      if(m.type==='storage')$('storage-info').textContent=m.persistent?'Browser disk mounted':scenario?'Clean disk for this scenario':'Temporary disk mounted';
      if(m.type==='device-leds'){appLedOverrides=m.overrides;updateDeviceLeds();}
      if(m.type==='saved')result('storage-info','Saved at '+new Date(m.at).toLocaleTimeString('en-GB'));
      if(m.type==='save-error'){result('storage-info',m.error,true);log(m.error+'\n');}
      if(m.type==='operation'){
        const op=operations.get(m.id);
        if(op){clearTimeout(op.timer);operations.delete(m.id);if(m.error)op.reject(Error(m.error));else op.resolve(m.value ?? m.result);}
      }
      if(m.type==='exited' && state!=='stopping')fail('Linux stopped');
    };
  });
  let devices;
  try{devices=JSON.parse(localStorage.getItem('flipper-one-devices-'+profile) || 'null');}catch{}
  worker.postMessage({type:'boot',profile,devices:scenario?.hardware ?? devices,kernelWifi:engine.value==='kernel',diskName:$('test-disk').value,scenario:Boolean(scenario)});
  return bootPromise;
}
async function receive(file) {
  if (!file || queuedFile || busy || state==='stopping') return;
  try {validateApp(file);} catch(e) {result('app-result',e.message,true);return;}
  queuedFile=file;
  try{
    if (state!=='ready') {result('app-result',file.name+' · waiting for Linux');await start();}
    busy=true;controls();$('app-progress').hidden=false;$('app-progress').value=0;
    const reply=await call('import',{file},300000);
    void refreshApps();
    if(reply.opened)window.flipperNavigate('/');
    result('app-result',(reply.opened?'FlipCTL accepted the app':'Saved. FlipCTL reported')+' · '+file.name+(reply.reply?' · '+reply.reply:''),!reply.opened);
  }catch(e){result('app-result',e.message,true);}
  finally{busy=false;queuedFile=null;$('app-progress').hidden=true;$('app-file').value='';controls();}
}
$('pick-app').onclick=()=>$('app-file').click();$('app-file').onchange=e=>receive(e.target.files[0]);
$('library-add').onclick=$('pick-app').onclick;
$('try-app').onclick=async()=>{
  let file;
  busy=true;controls();result('app-result','Fetching Hello World…');
  try{file=await helloExample();}catch(e){result('app-result',e.message,true);}
  finally{busy=false;controls();}
  if(file)await receive(file);
};
window.flipperDrop = files => {
  if(files.length===1)receive(files[0]);else result('app-result','Drop one app at a time.',true);
};
for(const event of ['dragover','drop'])window.addEventListener(event,e=>{
  if(!e.dataTransfer?.types.includes('Files') || e.target.closest?.('#drop'))return;
  e.preventDefault();if(event==='drop')window.flipperDrop(e.dataTransfer.files);
});
const drop=$('drop');
for(const name of ['dragenter','dragover','dragleave','drop'])drop.addEventListener(name,e=>{
  e.preventDefault();drop.classList.toggle('drag',name==='dragenter'||name==='dragover');
  if(name==='drop'){if(e.dataTransfer.files.length===1)receive(e.dataTransfer.files[0]);else result('app-result','Drop one app at a time.',true);}
});
for(const k of ['ethernet','wifi','charging','battery','display','peer']) $(k).onchange = () => {
  const field=$(k);
  adjust({[k]:field.type==='checkbox'?field.checked:k==='battery'?Number(field.value):field.value});
};
$('battery').oninput=()=>$('level').textContent=$('battery').value+'%';
$('detach').onclick=()=>adjust({display:'off'});
$('start').onclick=async()=>{if(scenario){await replayScenario();return;}try{if(state==='ready')await stop();await start();}catch(e){phase(e.message);}};
$('stop').onclick=()=>stop().catch(e=>log(e.message+'\n'));
$('save').onclick=async()=>{busy=true;controls();try{await call('save');}catch(e){result('storage-info',e.message,true);}finally{busy=false;controls();}};
function showNetworkLab(visible) {
  networkView = visible;
  $('screens').hidden = visible;
  document.querySelector('.workspace > .below').hidden = visible;
  networkLab.show(visible);
  controls();
}
$('open-network-lab').onclick = () => showNetworkLab(true);
for (const [id,path] of [['home','/'],['mcu','/mcu'],['apps','/apps']]) {
  $(id).onclick = () => {showNetworkLab(false);window.flipperNavigate(path);};
}
function sizeShell() {
  if (!shell?.ready) return;
  const {cols, rows} = shellView.terminal;
  worker?.postMessage({type:'shell-resize',id:shell.id,cols,rows});
}
async function showShell(focus) {
  if (!$('console').open) return;
  try {
    shellLoad ??= import('./terminal.js').then(({createShell})=>{
      shellView = createShell($('shell-screen'),value=>{
        if(shell?.ready) worker?.postMessage({type:'shell-input',id:shell.id,value});
      },sizeShell);
    });
    await shellLoad;
  } catch (error) {
    shellLoad = null;
    $('shell-status').textContent = 'Terminal unavailable';
    $('shell-reopen').hidden = false;
    log(error.message+'\n');
    return;
  }
  if (!$('console').open) return;
  shellView.resize();
  if (focus) shellView.terminal.focus();
  if (state!=='ready' || shell || !$('shell-reopen').hidden) return;
  const {cols, rows} = shellView.terminal;
  shell = {id:++shellCounter, ready:false};
  $('shell-status').textContent = 'Connecting…';
  worker.postMessage({type:'shell-open',id:shell.id,cols,rows});
}
function shellMessage(message) {
  if (message.id !== shell?.id) return;
  const {terminal} = shellView;
  if (message.type==='shell-ready') {
    shell.ready = true;
    terminal.options.disableStdin = false;
    $('shell-status').textContent = 'Connected';
    sizeShell();
  } else if (message.type==='shell-output') {
    terminal.write(message.value);
  } else if (message.type==='shell-error') {
    terminal.writeln('\r\n'+message.error);
  } else if (message.type==='shell-closed') {
    shell = null;
    terminal.options.disableStdin = true;
    $('shell-status').textContent = 'Shell exited';
    $('shell-reopen').hidden = false;
  }
}
$('terminal').onclick=()=>{
  const drawer = $('console');
  drawer.open = !drawer.open;
  if (drawer.open) drawer.scrollIntoView({block:'nearest'});
};
$('console').addEventListener('toggle',event=>{
  if (event.target!==$('console')) return;
  const open = $('console').open;
  $('terminal').setAttribute('aria-expanded',String(open));
  if (open) void showShell(true);
});
$('shell-reopen').onclick=()=>{
  $('shell-reopen').hidden = true;
  void showShell(true);
};
$('terminal').disabled = false;
$('terminal').setAttribute('aria-expanded',String($('console').open));
if ($('console').open) void showShell(false);
addEventListener('pagehide',()=>{if(state==='ready')worker?.postMessage({type:'save'});});
function diskList(){
  return readDisks(profile);
}
function readDisks(mode){
  const entries=readStored('flipper-disks-'+mode,[]);
  return Array.isArray(entries) ? entries.filter(d=>typeof d?.label==='string' && typeof d.id==='string') : [];
}
function readStored(key,fallback){
  try{return JSON.parse(localStorage.getItem(key)) ?? fallback;}catch{return fallback;}
}
function defaultSession(mode){return mode==='kde'?'flipper-one-kde':'flipper-one-lab';}
function activeSession(){return scenario?'scenario-'+scenario.build+'-'+scenario.kind:$('test-disk').value;}
function loadDisks(){
  const select=$('test-disk'); select.replaceChildren(new Option('Default',defaultSession(profile)));
  for(const d of diskList())select.add(new Option(d.label,d.id));
  try{const active=localStorage.getItem('flipper-active-disk-'+profile);if([...select.options].some(o=>o.value===active))select.value=active;}catch{}
}
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function screenPNG(desktop){
  const canvas=desktop?$('desktop').querySelector('canvas'):$('device').contentDocument?.querySelector('#panel');
  if(!canvas){result('disk-result','Display is still starting.',true);return;}
  canvas.toBlob(blob=>{if(blob)download(blob,'flipper-'+(desktop?'desktop':'panel')+'.png');},'image/png');
}
$('panel-png').onclick=()=>screenPNG(false);$('desktop-png').onclick=()=>screenPNG(true);
$('zoom').onclick=()=>{zoom=!zoom;$('zoom').setAttribute('aria-pressed',String(zoom));$('device').contentDocument?.body.classList.toggle('zoom',zoom);$('device').contentWindow.focus();};
async function diskOperation(type,mode,diskName,file){
  const tool=new Worker(new URL('./kernel-worker.js?v=mcu-1',import.meta.url),{type:'module'});
  try{
    return await new Promise((resolve,reject)=>{
      tool.onerror=e=>reject(Error(e.message));
      tool.onmessage=({data:m})=>{if(m.type==='operation'){if(m.error)reject(Error(m.error));else resolve(m.value);}};
      tool.postMessage({type,id:1,profile:mode,diskName,file});
    });
  }finally{tool.terminate();}
}
async function diskAction(file,copy){
  if(scenario||busy||state==='boot'||state==='stopping')return;
  const status=copy?'library-result':'disk-result';
  try{
    if(state==='ready')await stop();busy=true;controls();
    result(status,file?'Opening disk copy…':'Preparing disk copy…');
    const value=await diskOperation(copy?'clone-disk':file?'restore-disk':'backup-disk',profile,activeSession(),file);
    if(file||copy){
      const label=copy?copy.name:file.name.replace(/\.f1disk$/i,'');
      localStorage.setItem('flipper-disks-'+profile,JSON.stringify([...diskList(),{id:value,label}]));
      localStorage.setItem('flipper-active-disk-'+profile,value);
      loadDisks();loadSidebar();
      if(copy?.start){
        result(status,'Starting '+label+'…');
        busy=false;controls();await start();result(status,'Copy is running.');
      }else result(status,'Copy ready. Select Start to boot.');
    }else{download(value,'flipper-'+profile+'-'+new Date().toISOString().slice(0,10)+'.f1disk'); result('disk-result','Disk copy downloaded.');}
  }catch(e){result(status,e.message,true);}
  finally{busy=false;controls();$('restore-file').value='';}
}
$('backup').onclick=()=>diskAction();$('restore').onclick=()=>$('restore-file').click();
$('restore-file').onchange=e=>{if(e.target.files[0])diskAction(e.target.files[0]);};
$('test-copy').onclick=()=>{
  const source=activeSessionName();
  $('copy-source').textContent='Make a separate copy of “'+source+'”.';
  $('copy-name').value=source.slice(0,53)+' — copy';
  $('boot-copy').checked=true;
  const dialog=$('new-copy');dialog.returnValue='';dialog.showModal();
  $('copy-name').select();
};
$('new-copy').addEventListener('close',()=>{
  const name=$('copy-name').value.trim();
  if($('new-copy').returnValue==='create'&&name)void diskAction(null,{name,start:$('boot-copy').checked});
});
$('download-log').onclick=()=>download(new Blob([$('log').textContent],{type:'text/plain'}),'flipper-boot.log');
function diskMetadata(id) {
  return readStored('flipper-disk-meta-'+id,{});
}
function sessionName(mode,id,fallback=profileNames[mode]){
  return diskMetadata(id)?.label || fallback;
}
function activeSessionName(){
  const id=activeSession();
  return sessionName(profile,id,diskList().find(d=>d.id===id)?.label);
}
function markSessionOpened(){
  const id=activeSession();
  try{localStorage.setItem('flipper-disk-meta-'+id,JSON.stringify({...diskMetadata(id),opened:Date.now()}));}catch{}
  renderSessions();
}
function node(tag,text,style){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(style)el.className=style;
  return el;
}
function renderSessions(){
  const list=$('saved-flippers');
  list.replaceChildren();
  for(const mode of Object.keys(profileNames)){
    const base={id:defaultSession(mode),label:profileNames[mode]};
    for(const entry of [base,...readDisks(mode)]){
      const selected=mode===profile&&entry.id===activeSession();
      const label=sessionName(mode,entry.id,entry.label);
      const row=node('li','',selected?'selected':'');
      const button=node('button','','session-button');
      button.type='button';
      button.setAttribute('aria-current',selected?'true':'false');
      button.append(node('span','','session-icon'));
      const copy=node('span','','session-copy');
      copy.append(node('strong',label));
      const opened=diskMetadata(entry.id)?.opened;
      const when=Number.isFinite(opened)?new Intl.DateTimeFormat('en',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(opened):'';
      copy.append(node('small',[profileNames[mode]===label?'Default disk':profileNames[mode],when].filter(Boolean).join(' · ')));
      button.append(copy);
      button.onclick=()=>void openSession(mode,entry.id);
      row.append(button);
      if(entry.id!==base.id){
        row.classList.add('copy-row');
        const remove=node('button','','copy-trash');
        remove.type='button';
        remove.setAttribute('aria-label','Delete '+label);
        remove.title='Delete '+label;
        remove.onclick=()=>confirmDelete(mode,entry.id,label);
        row.append(remove);
      }
      list.append(row);
    }
  }
}
let pendingDelete;
function confirmDelete(mode,id,label){
  pendingDelete={mode,id,label};
  $('delete-copy-message').textContent='Delete “'+label+'” and its saved apps and files from this browser?';
  const dialog=$('delete-copy');dialog.returnValue='';dialog.showModal();
}
$('delete-copy').addEventListener('close',()=>{
  const target=pendingDelete;
  pendingDelete=null;
  if(target&&$('delete-copy').returnValue==='delete')void removeCopy(target);
});
async function removeCopy({mode,id,label}){
  if(busy||state==='boot'||state==='stopping')return;
  try{
    if(state==='ready'&&mode===profile&&id===activeSession())await stop();
    busy=true;controls();
    result('library-result','Deleting '+label+'…');
    await diskOperation('delete-disk',mode,id);
    localStorage.setItem('flipper-disks-'+mode,JSON.stringify(readDisks(mode).filter(d=>d.id!==id)));
    if(localStorage.getItem('flipper-active-disk-'+mode)===id)localStorage.removeItem('flipper-active-disk-'+mode);
    localStorage.removeItem('flipper-disk-meta-'+id);
    localStorage.removeItem('flipper-app-index-'+id);
    $('rename-session').hidden=true;
    loadDisks();loadSidebar();
    result('library-result','Deleted '+label+'.');
  }catch(error){result('library-result',error.message,true);}
  finally{busy=false;controls();}
  $('test-copy').focus();
}
function loadSidebar(){
  renderSessions();
  const cache=readStored('flipper-app-index-'+activeSession(),[]);
  installed=Array.isArray(cache)?cache.filter(item=>typeof item?.name==='string'&&typeof item.path==='string'):[];
  renderApps();
}
async function openSession(mode,id){
  if(scenario||!supported||busy||state==='boot'||state==='stopping')return;
  if(mode===profile&&id===activeSession()&&state==='ready')return;
  try{
    if(state==='ready')await stop();
    localStorage.setItem('flipper-active-disk-'+mode,id);
    localStorage.setItem('flipper-one-profile',mode);
    profile=mode;
    $('rename-session').hidden=true;
    profileUI();controls();
    result('library-result','');
    await start();
  }catch(error){result('library-result',error.message,true);}
}
$('rename-toggle').onclick=()=>{
  const form=$('rename-session');
  form.hidden=!form.hidden;
  if(!form.hidden){
    $('session-name').value=activeSessionName();
    $('session-name').focus();
  }
};
$('rename-session').onsubmit=event=>{
  event.preventDefault();
  if(busy||state==='boot'||state==='stopping')return;
  const name=$('session-name').value.trim();
  if(!name)return;
  const id=activeSession();
  try{
    localStorage.setItem('flipper-disk-meta-'+id,JSON.stringify({...diskMetadata(id),label:name}));
    $('rename-session').hidden=true;
    renderSessions();controls();
  }catch(error){result('library-result',error.message,true);}
};
function setLibrary(open){
  $('library').hidden=!open;
  $('show-library').hidden=open;
  $('show-library').setAttribute('aria-expanded',String(open));
  document.body.classList.toggle('library-hidden',!open);
  explorer.setActive(open&&sidebarView==='explorer');
}
$('hide-library').onclick=()=>{setLibrary(false);$('show-library').focus();};
$('show-library').onclick=()=>{setLibrary(true);$('hide-library').focus();};
setLibrary(!matchMedia('(max-width: 760px)').matches);
function setSidebarView(view) {
  sidebarView=view;
  const files=view==='explorer';
  $('explorer-tab').setAttribute('aria-pressed',String(files));
  $('library-tab').setAttribute('aria-pressed',String(!files));
  $('explorer').hidden=!files;
  $('library-content').hidden=files;
  explorer.setActive(files&&!$('library').hidden);
}
$('explorer-tab').onclick=()=>setSidebarView('explorer');
$('library-tab').onclick=()=>setSidebarView('library');


function renderApps(){
  const target=$('installed-apps');
  const query=$('library-filter').value.trim().toLowerCase();
  target.replaceChildren();
  const matches=installed.filter(item=>item?.name?.toLowerCase().includes(query));
  if(!matches.length){
    const text=query?'No matching apps.':state==='ready'?'No apps on this disk yet.':'Start this disk to see its apps.';
    target.append(node('li',text,'library-empty'));
    return;
  }
  for(const item of matches){
    const row=node('li','','app-row');
    const copy=node('span','','session-copy');
    copy.append(node('strong',item.name),node('small',item.source));
    const run=node('button','Run');
    run.setAttribute('aria-label','Run '+item.name);
    run.disabled=state!=='ready'||busy;
    run.onclick=()=>void runInstalledApp(item);
    row.append(copy,run);
    target.append(row);
  }
}
$('library-filter').oninput=renderApps;
async function refreshApps(){
  if(state!=='ready')return;
  const request=++appsRequest, disk=activeSession();
  try{
    const list=await call('list-apps');
    if(request!==appsRequest || disk!==activeSession() || state!=='ready')return;
    installed=list;
    if(!scenario)try{localStorage.setItem('flipper-app-index-'+disk,JSON.stringify(list));}catch{}
    renderApps();controls();
  }catch(error){if(request===appsRequest&&state==='ready')result('app-result',error.message,true);}
}
async function runInstalledApp(item){
  if(state!=='ready'||busy)return;
  busy=true;controls();
  result('app-result','Starting '+item.name+'…');
  try{
    const reply=await call('run-app',{path:item.path});
    if(reply.opened)window.flipperNavigate('/');
    result('app-result',reply.reply || (reply.opened?'App started.':'FlipCTL could not start the app.'),!reply.opened);
  }catch(error){result('app-result',error.message,true);}
  finally{busy=false;controls();}
}
$('library-apps').addEventListener('dragover',event=>{
  if(event.dataTransfer?.types.includes('Files'))event.currentTarget.classList.add('drag');
});
$('library-apps').addEventListener('dragleave',event=>{
  if(!event.currentTarget.contains(event.relatedTarget))event.currentTarget.classList.remove('drag');
});
$('library-apps').addEventListener('drop',event=>event.currentTarget.classList.remove('drag'));

function recordScenarioEvent(label) {
  scenarioEvents.push(new Date().toISOString()+'  '+label);
  if(scenarioEvents.length>240)scenarioEvents.shift();
}
function scenarioStep(label) {
  recordScenarioEvent(label);
  $('scenario-steps').hidden=false;
  $('scenario-steps').append(node('li',label));
}
function showScenarioLink(spec) {
  const link=scenarioURL(spec,location.href);
  $('scenario-link').value=link;
  $('open-scenario-link').href=link;
  $('share-scenario-note').textContent=spec.kind==='scanner-refresh'
    ? 'Open the link in a browser and run the scanner demo on a clean disk.'
    : 'The link includes network and client names and settings. Protected networks use a generated test password during replay.';
  result('scenario-copy-result','');
  $('share-scenario-dialog').showModal();
  $('scenario-link').select();
}
$('scanner-demo').onclick=()=>showScenarioLink(scannerDemo());
$('share-scenario').onclick=()=>{
  try{showScenarioLink(scenario ?? fromEquipment(profile,engine.value,equipment));}
  catch(error){result('scenario-result',error.message,true);}
};
$('copy-scenario-link').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('scenario-link').value);
    result('scenario-copy-result','Link copied.');
  }catch{
    $('scenario-link').select();
    result('scenario-copy-result','Select and copy the link above.');
  }
};

async function applyScenarioNetwork(network) {
  const password=network.security==='password'?SCENARIO_PASSWORD:'';
  const next=await call('lab-network',{...network,action:'add',password});
  setEquipment(next);
  const added=next.networks.find(item=>item.name===network.name);
  if(!added)throw Error('Network could not be restored: '+network.name);
  scenarioStep('Created '+network.name+' on '+(network.port==='wifi'?'channel '+network.channel:network.port)+'.');
  if(network.attached) {
    setEquipment(await call('lab-network',{action:'join',networkId:added.id,password}));
    scenarioStep('Connected Flipper to '+network.name+'.');
  }
  for(const client of network.clients){
    setEquipment(await call('lab-network',{...client,action:'client-add',networkId:added.id}));
    scenarioStep('Connected '+client.name+' to '+network.name+'.');
  }
}
function panelCanvas() {
  return $('device').contentDocument?.querySelector('#panel');
}
function capturePanel() {
  const canvas=panelCanvas();
  return canvas && frames ? new Promise(resolve=>canvas.toBlob(resolve,'image/png')) : Promise.resolve(null);
}
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));

// In the stock scanner, each result has a title at x=32; the scrollbar
// thumb occupies x=252 when there are more than three results.
function scannerInk(x,y,width,height) {
  const pixels=panelCanvas()?.getContext('2d')?.getImageData(x,y,width,height).data;
  if(!pixels)return 0;
  let dark=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]<110 && pixels[i+3]===255)dark++;
  return dark;
}
async function waitForScannerPaint(painted, message) {
  const deadline=Date.now()+18000;
  while(Date.now()<deadline){
    if(painted())return;
    await pause(250);
  }
  throw Error(message);
}
async function pressScannerKey(key) {
  const send=async down=>{
    const response=await window.flipperFetch('input',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({key,down}),signal:AbortSignal.timeout(4000)
    });
    if(!response.ok)throw Error('The scanner did not accept the '+key+' button.');
    await response.text();
  };
  await send(true);
  try{await pause(120);}finally{await send(false);}
  await pause(250);
}
async function rescanFromPanel() {
  for(const key of ['edit','down','down','down','ok'])await pressScannerKey(key);
  scenarioStep('Selected Actions → Scan Again in Wi-Fi Scanner.');
}
async function observeScanner(network, maxWait=42000) {
  const frequency=network.channel>=36?5000+5*network.channel:2407+5*network.channel;
  const security=network.security==='password'?'WPA2':'Open';
  const deadline=Date.now()+maxWait;
  while(Date.now()<deadline){
    const scan=await call('scenario-wifi',{},10000);
    if(scan.some(row=>row.name===network.name && row.mhz===frequency && row.security===security)){
      scenarioStep('Kernel scan found '+network.name+' · '+frequency+' MHz · '+security+'.');
      return scan;
    }
    await pause(900);
  }
  return null;
}
async function replayScenario(){
  if(!scenario||scenarioError||replaying||busy||state==='boot'||state==='stopping')return;
  replaying=true;controls();
  beforeScan=afterScan=null;
  scenarioEvents.length=0;
  $('scenario-steps').replaceChildren();
  scenarioOutcome='Preparing the scenario…';
  result('scenario-result',scenarioOutcome);
  try{
    if(state==='ready')await stop();
    showNetworkLab(true);
    await start();
    scenarioStep('Booted Linux on a clean temporary disk.');
    if(scenario.kind==='scanner-refresh'){
      const [first,second]=scenario.networks;
      await applyScenarioNetwork(first);
      window.flipperNavigate('/');
      await call('scenario-scanner');
      scenarioStep('Opened the original Wi-Fi Scanner.');
      if(!await observeScanner(first))throw Error('The initial Wi-Fi scan did not find '+first.name+'.');
      await waitForScannerPaint(()=>scannerInk(32,94,75,12)>8,
        'Wi-Fi Scanner did not paint the initial network list.');
      beforeScan=await capturePanel();
      await applyScenarioNetwork(second);
      await rescanFromPanel();
      let found=await observeScanner(second,22000);
      if(!found){
        await rescanFromPanel();
        found=await observeScanner(second,26000);
      }
      if(!found)throw Error('Scanner refresh did not produce the expected kernel result for '+second.name+'.');
      if(!found.some(row=>row.name===first.name))throw Error('The original test network disappeared from the kernel scan.');
      await waitForScannerPaint(()=>scannerInk(252,36,1,24)>12,
        'Wi-Fi Scanner did not paint the expanded network list.');
      for(let index=0;index<3;index++)await pressScannerKey('down');
      await waitForScannerPaint(()=>scannerInk(252,36,1,14)<5 && scannerInk(252,88,1,24)>12,
        'Wi-Fi Scanner did not scroll to the final result.');
      afterScan=await capturePanel();
      scenarioOutcome='Scenario complete. Kernel scan found both test networks. Compare the scanner frames in the report.';
    }else{
      for(const network of scenario.networks)await applyScenarioNetwork(network);
      scenarioOutcome='Scenario complete. Network Lab topology restored.';
    }
    result('scenario-result',scenarioOutcome);
  }catch(error){
    scenarioOutcome=error.message;
    recordScenarioEvent('Failed · '+error.message);
    result('scenario-result',error.message,true);
  }finally{replaying=false;controls();}
}
$('run-scenario').onclick=()=>void replayScenario();

$('export-report').onclick=async()=>{
  if(state!=='ready'||reportExporting||replaying)return;
  reportExporting=true;controls();result('scenario-result','Preparing the bug report…');
  try{
    const spec=scenario ?? fromEquipment(profile,engine.value,equipment);
    const [guestLog,panel]=await Promise.all([call('report-log'),capturePanel()]);
    const frames=[['before.png',beforeScan],['after.png',afterScan],['panel.png',panel]].filter(([,blob])=>blob);
    const steps=spec.kind==='scanner-refresh'
      ? ['Run the shared scenario on a clean disk.','The runner adds Flopa Demo 24, then opens the original Wi-Fi Scanner.','The runner adds Flopa Demo 5 while the scanner stays open, then chooses Actions → Scan Again on the handheld.']
      : ['Run the shared scenario on a clean disk.','Follow the recorded network events in network-events.log.'];
    const expected=spec.kind==='scanner-refresh'
      ? 'After scanning again, the handheld should show both Flopa Demo 24 (2.4 GHz, open) and Flopa Demo 5 (5 GHz, WPA2). The runner asserts the kernel scan results. The PNG files show the handheld for visual verification.'
      : 'The virtual topology should match scenario.json.';
    const markdown=[
      '# '+scenarioTitle(spec),'',
      '## Environment','',
      '- FlopaLab build: '+scenarioBuildId,
      '- FlipCTL: '+document.querySelector('.build-strip dd').textContent.trim(),
      '- MCU: 0.2.0 (display simulation)',
      '- Linux: '+(kernelVersion || $('guest-linux').textContent),
      '- Profile: '+profileNames[spec.profile],
      '- Wi-Fi engine: '+spec.engine,
      '- Environment: Debian ARM64 guest in unkernel',
      ...(spec.engine==='kernel'?['- Wi-Fi radios: mac80211_hwsim']:[]),
      '', '## Reproduce','',
      '[Open the scenario]('+scenarioURL(spec,location.href)+')','',
      ...steps.map((step,index)=>(index+1)+'. '+step),'',
      '## Expected','',expected,'',
      '## Observed','',scenarioOutcome || 'Describe the observed behavior.','',
      '## Attachments','',
      ...frames.map(([name])=>'- ['+name+']('+name+')'),
      '- [FlipCTL log](flipctl.log)',
      '- [Network events](network-events.log)',
      '- [Scenario definition](scenario.json)',
    ].join('\n')+'\n';
    const archive=await scenarioArchive([
      ['bug-report.md',markdown],['scenario.json',JSON.stringify(spec,null,2)+'\n'],
      ['flipctl.log',guestLog],['network-events.log',scenarioEvents.join('\n')+'\n'],...frames,
    ]);
    download(archive,'flopalab-bug-report.zip');
    result('scenario-result','Bug report exported.');
  }catch(error){result('scenario-result',error.message,true);}
  finally{reportExporting=false;controls();}
};

for(const a of document.querySelectorAll('a[data-leave]'))a.addEventListener('click',async e=>{
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  if(busy||state==='boot'||state==='stopping'){e.preventDefault();return;}
  if(state==='ready'){e.preventDefault();try{await stop();location.href=a.href;}catch(err){phase(err.message);}}
});
profileUI();controls();
if (scenario || launchURL.searchParams.get('view') === 'network') showNetworkLab(true);
else if (!launchRequested && launchURL.searchParams.get('view') === 'mcu') window.flipperNavigate('/mcu');
if (scenario) {
  $('scenario-playback').hidden=false;
  $('scenario-title').textContent=scenarioTitle(scenario);
  $('scenario-description').textContent='The scenario runs on a temporary disk. The link needs the same FlopaLab build.';
  $('start').hidden=true;
}
if (scenarioError)result('scenario-result',scenarioError,true);
if(!supported)phase('Open this profile in an up-to-date Chrome or Edge with WebAssembly JSPI.');
if (launchRequested && supported && !scenario && !scenarioError) {
  launchURL.searchParams.delete('launch');
  history.replaceState(history.state, '', launchURL);
  try {localStorage.setItem('flipper-one-profile',profile);} catch {}
  start().catch(e=>phase(e.message));
}
