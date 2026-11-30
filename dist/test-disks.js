// SPDX-License-Identifier: MIT
import {bundledBoot, openDataDisk, importDataDisk, resetDataDisk} from './vendor/web.mjs';
const magic='F1LAB1\n';
const codec=new TextEncoder();
export function defaultDisk(profile){return profile==='kde'?'flipper-one-kde':'flipper-one-lab';}
export function validDisk(name,profile){return name===defaultDisk(profile)||new RegExp('^'+defaultDisk(profile)+'-copy-[a-f0-9-]{36}$').test(name);}
async function diskParts(profile,name){
  if(!validDisk(name,profile))throw Error('Неизвестный диск профиля');
  const kernel=await WebAssembly.compileStreaming(fetch(new URL('./vendor/unkernel.wasm',import.meta.url)));
  const disk=await openDataDisk({name,version:'v1',backend:'opfs',waitMs:5000,template:bundledBoot(kernel).datadisk});
  try{return (await disk.exportParts()).parts;}
  finally{await disk.close();}
}
export async function backupDisk(profile,name){
  const parts=await diskParts(profile,name);
  const data=await new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return new Blob([codec.encode(magic+profile+'\n'),data],{type:'application/octet-stream'});
}
export async function cloneDisk(profile,name){
  return importCopy(profile,await new Blob(await diskParts(profile,name)).arrayBuffer());
}
export async function deleteDiskCopy(profile,name){
  if(name===defaultDisk(profile)||!validDisk(name,profile))throw Error('Select a saved copy to delete.');
  await resetDataDisk({name,version:'v1',backend:'opfs'});
}
export async function restoreDisk(file,profile){
  const header=magic+profile+'\n';
  if(!file.size||file.size>1024**3||await file.slice(0,header.length).text()!==header)
    throw Error('Выберите файл .f1disk этого профиля размером до 1 ГиБ.');
  return importCopy(profile,await file.slice(header.length).arrayBuffer());
}
async function importCopy(profile,data){
  const name=defaultDisk(profile)+'-copy-'+crypto.randomUUID();
  try{
    await importDataDisk(data,{name,version:'v1',backend:'opfs',waitMs:3000});
    return name;
  }catch(e){await resetDataDisk({name,version:'v1',backend:'opfs'}).catch(()=>{});throw e;}
}
