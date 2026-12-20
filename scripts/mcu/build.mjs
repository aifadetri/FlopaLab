// Build the upstream 0.2.0 scene renderer with Canvas drawing callbacks.
// node scripts/mcu/build.mjs /path/to/flipperone-mcu-firmware (tag 0.2.0)
import {readFileSync as read, writeFileSync as write, mkdirSync, mkdtempSync, rmSync, copyFileSync, readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
const root=resolve(process.argv[2]), gui=join(root,'applications/services/gui');
const out=resolve('dist/mcu'), tmp=mkdtempSync(join(tmpdir(),'flopalab-mcu-'));
mkdirSync(out,{recursive:true});
try {
 const assets=[];
 for(const d of ['desktop','home_screen','self_check','starting_linux']){
  const dir=join(root,'assets',d);
  for(const name of readdirSync(dir).sort()){
   if(!name.endsWith('.png'))continue;
   if(d==='desktop'&&!/^(sleepd_|swim|bubble_|desktop_battery_frame|desktop_button_.*(inactive|power_icon)\.)/.test(name))continue;
   const path=join(dir,name);
   copyFileSync(path,join(out,name));
   assets.push({name:name.slice(0,-4),width:read(path).readUInt32BE(16)});
  }
 }
 write(join(out,'images.json'),JSON.stringify(assets.map(a=>a.name)));
 const desktop=read(join(gui,'../desktop/scenes/desktop_scene.c'),'utf8');
 const scene=desktop.slice(desktop.indexOf('#define HOME_SCENE_WIDTH'),desktop.indexOf('#define DESKTOP_VERSION_X'));
 if(!scene.includes('home_scene_layers'))throw Error('Unexpected firmware layout');
 write(join(tmp,'scene.inc'),assets.map(({name,width},i)=>'static const Image '+name+'={'+i+','+width+'};').join('\n')+'\n'+scene);
 // Leave out only the Clay layout call. The same renderer, layer definitions,
 // clocks, mirroring, frame selection and compositing drive the web display.
 const parallax=read(join(gui,'modules/parallax.c'),'utf8');
 write(join(tmp,'parallax.inc'),parallax.slice(0,parallax.indexOf('void parallax_element(')));
 mkdirSync(join(tmp,'gui'));
 for (const header of ['gui/clay_helper.h','furi.h','math.h','stdlib.h','string.h'])write(join(tmp,header),'');
 execFileSync(process.env.CLANG||'clang',['--target=wasm32','-Os','-nostdlib','-ffreestanding','-I'+tmp,'-I'+join(gui,'modules'),'-I'+join(gui,'font'),
  'scripts/mcu/panel.c','-Wl,--no-entry','-Wl,--strip-all','-o',join(out,'display.wasm')],{stdio:'inherit'});
} finally {rmSync(tmp,{force:true,recursive:true});}
