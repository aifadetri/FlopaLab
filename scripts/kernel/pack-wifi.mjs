// SPDX-License-Identifier: MIT
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [upstream, compiled, template, output] = process.argv.slice(2);
if (!upstream || !compiled || !template || !output)
  throw Error('Usage: node pack-wifi.mjs <unkernel-source> <vmlinux32.wasm> <stock-unkernel.wasm> <output.wasm>');

const {bundle} = await import(pathToFileURL(resolve(upstream, 'kernel/tools/bundle.mjs')));
const stock = new WebAssembly.Module(readFileSync(template));
function section(name) {
  const block = WebAssembly.Module.customSections(stock, 'unkernel.' + name)[0];
  if (!block) throw Error('Missing stock section ' + name);
  return Buffer.from(block);
}
const cmdline = section('cmdline').toString() + ' mac80211_hwsim.radios=3';
const result = bundle(readFileSync(compiled), section('initrd'), {cmdline, datadisk:section('datadisk'), gzip:false});
writeFileSync(output, result.bytes);
