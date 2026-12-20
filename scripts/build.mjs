import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await mkdir('dist/vendor',{recursive:true});
await cp('node_modules/unkernel/dist','dist/vendor',{recursive:true});
for(const f of ['main.js','mcu.js','kernel-worker.js','lab-apps.js','test-disks.js','explorer.js','device-leds.js','network-lab.js','network-lab.css','scenario.js','scenario-archive.js'])await cp('src/'+f,'dist/'+f);
for(const f of ['LICENSE','LICENSE-MIT','THIRD-PARTY.md'])await cp('node_modules/unkernel/'+f,'dist/vendor/'+f);

const scenarioInputs = [
  'assets/flipctl-24.tar.gz','guest/flipctl-profile.so','mcu.js','mcu/display.wasm','remote.js',
  'assets/disk.json', 'assets/kde/disk.json', 'vendor/unkernel.wasm', 'vendor/unkernel-wifi.wasm',
  'main.js','kernel-worker.js','scenario.js','lab-apps.js','guest/flipper-radio','guest/flipper-radio-project',
  'guest/flipper-networks','guest/flipper-lab','guest/flipper-hwsim.py','guest/wifi-userland-capture.tar.gz',
];
const scenarioHash = createHash('sha256');
for(const file of scenarioInputs){
  scenarioHash.update(file);
  const bytes=await readFile('dist/'+file).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
  scenarioHash.update(bytes ?? 'missing');
}
await writeFile('dist/scenario-build.js','export const scenarioBuild = '+JSON.stringify({id:scenarioHash.digest('hex').slice(0,16)})+';\n');

const {build}=await import('esbuild');
await build({entryPoints:['src/desktop.js'],outfile:'dist/desktop.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
await cp('node_modules/@novnc/novnc/LICENSE.txt','dist/vendor/noVNC-LICENSE.txt');
await build({entryPoints:['src/terminal.js'],outfile:'dist/terminal.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
await cp('node_modules/@xterm/xterm/css/xterm.css','dist/vendor/xterm.css');
await cp('node_modules/@xterm/xterm/LICENSE','dist/vendor/xterm-LICENSE');
await cp('node_modules/@xterm/addon-fit/LICENSE','dist/vendor/xterm-addon-fit-LICENSE');
await build({entryPoints:['src/firmware-import.js'],outfile:'dist/firmware-import.js',bundle:true,format:'esm',platform:'browser',target:'es2022',legalComments:'eof'});
await cp('node_modules/fzstd/LICENSE','dist/firmware/fzstd-LICENSE');
await cp('node_modules/@noble/hashes/LICENSE','dist/firmware/noble-LICENSE');
