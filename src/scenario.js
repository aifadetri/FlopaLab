// SPDX-License-Identifier: MIT
import {scenarioBuild} from './scenario-build.js';

export const SCENARIO_PASSWORD = 'FlopaLab-demo-only';
const ports = ['wifi','eth1','usb'];
const validName = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_. -]{0,31}$/.test(name) && name.trim() === name;
const malformed = () => Error('The scenario link contains invalid settings.');
const channels = [1,6,11,36,40,44,48];
export const scenarioBuildId = scenarioBuild.id;

function canonical(spec) {
  if (!spec || spec.version !== 1 || typeof spec.build !== 'string' || !/^[a-f0-9]{16}$/.test(spec.build) ||
      !['flipper','kde'].includes(spec.profile) || !['kernel','legacy'].includes(spec.engine) ||
      !['topology','scanner-refresh'].includes(spec.kind) || !Array.isArray(spec.networks) || spec.networks.length > 24) throw malformed();
  if (spec.kind === 'scanner-refresh') {
    if (spec.profile !== 'flipper' || spec.engine !== 'kernel') throw malformed();
    return {...scannerDemo(),build:spec.build};
  }
  const hw = spec.hardware;
  if (!hw || typeof hw.ethernet !== 'boolean' || typeof hw.charging !== 'boolean' ||
      !Number.isInteger(hw.battery) || hw.battery < 0 || hw.battery > 100 ||
      !['off','eth1','usb'].includes(hw.peer) || !['off','lab','guest'].includes(hw.wifi) ||
      !['off','usb-c','hdmi'].includes(hw.display) || (spec.profile !== 'kde' && hw.display !== 'off')) throw malformed();
  const names = new Set(), attachedPorts = new Set();
  let totalClients = 0;
  const networks = spec.networks.map(net=>{
    if (!net || !validName(net.name) || names.has(net.name) || !ports.includes(net.port) ||
        !['open','password'].includes(net.security) || (net.port !== 'wifi' && net.security !== 'open') ||
        typeof net.attached !== 'boolean' || !channels.includes(net.channel) ||
        !['legacy','n','ac','ax'].includes(net.standard) || (net.standard === 'ac' && net.channel < 36) ||
        !Array.isArray(net.clients) || net.clients.length > 4 || (spec.engine === 'legacy' && net.clients.length)) throw malformed();
    names.add(net.name);
    if (net.attached) {
      if (attachedPorts.has(net.port) || (net.port === 'wifi' && hw.wifi !== 'off') || hw.peer === net.port) throw malformed();
      attachedPorts.add(net.port);
    }
    totalClients += net.clients.length;
    const clients = net.clients.map(client=>{
      if(!client || !validName(client.name) || !['http','icmp','udp'].includes(client.protocol) ||
         !Number.isInteger(client.count) || client.count < 1 || client.count > 12) throw malformed();
      return {name:client.name,protocol:client.protocol,count:client.count};
    });
    return {name:net.name,port:net.port,security:net.security,channel:net.channel,standard:net.standard,attached:net.attached,clients};
  });
  if (totalClients > 12) throw malformed();
  const {ethernet,wifi,peer,charging,battery,display} = hw;
  return {version:1,build:spec.build,kind:spec.kind,profile:spec.profile,engine:spec.engine,hardware:{ethernet,wifi,peer,charging,battery,display},networks};
}

export function scannerDemo() {
  const net = (name,channel,standard,security)=>({name,port:'wifi',security,channel,standard,attached:false,clients:[]});
  return {
    version:1,build:scenarioBuild.id,kind:'scanner-refresh',profile:'flipper',engine:'kernel',
    hardware:{ethernet:true,wifi:'off',peer:'off',charging:false,battery:75,display:'off'},
    networks:[net('Flopa Demo 24',6,'n','open'),net('Flopa Demo 5',44,'ac','password')],
  };
}

export function fromEquipment(profile,engine,state) {
  const {ethernet,wifi,peer,charging,battery,display} = state;
  return canonical({
    version:1,build:scenarioBuild.id,kind:'topology',profile,engine,
    hardware:{ethernet,wifi:['off','lab','guest'].includes(wifi)?wifi:'off',peer,charging,battery,display},
    networks:(state.networks ?? []).map(net=>({
      name:net.name,port:net.port,security:net.security,channel:net.channel ?? 1,standard:net.standard ?? 'n',
      attached:net.attached,clients:net.clients ?? [],
    })),
  });
}

export function scenarioURL(spec,location) {
  const url = new URL(location);
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(spec)));
  url.search = '';
  url.hash = 'scenario=' + btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return url.href;
}

export function parseScenario(hash) {
  if (!hash.startsWith('#scenario=')) return null;
  const encoded = hash.slice(10);
  if (!/^[\w-]{1,14000}$/.test(encoded)) throw malformed();
  try {
    const json = Uint8Array.from(atob(encoded.replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0));
    return canonical(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json)));
  } catch {throw malformed();}
}

export function scenarioTitle(spec) {
  return spec.kind === 'scanner-refresh' ? 'Wi-Fi Scanner · refresh after adding an access point' : 'Shared Network Lab topology';
}
