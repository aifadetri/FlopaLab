// SPDX-License-Identifier: MIT
// ZIP store format. PNG is already compressed and reports are small.
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length:256}, (_, index)=>{
  let crc = index;
  for(let bit=0;bit<8;bit++) crc = (crc>>>1) ^ ((crc&1) ? 0xedb88320 : 0);
  return crc;
});
function checksum(bytes) {
  let crc = 0xffffffff;
  for(const byte of bytes) crc = (crc>>>8) ^ crcTable[(crc^byte)&255];
  return (crc^0xffffffff)>>>0;
}
export async function scenarioArchive(entries) {
  const data = [], index = [];
  let offset = 0, indexLength = 0;
  for(const [name,value] of entries) {
    const filename = encoder.encode(name);
    const bytes = typeof value === 'string' ? encoder.encode(value) : new Uint8Array(await value.arrayBuffer());
    const crc = checksum(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0,0x04034b50,true);
    local.setUint16(4,20,true);
    local.setUint16(12,33,true);
    local.setUint32(14,crc,true);
    local.setUint32(18,bytes.length,true);
    local.setUint32(22,bytes.length,true);
    local.setUint16(26,filename.length,true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);
    central.setUint16(4,20,true);
    central.setUint16(6,20,true);
    central.setUint16(14,33,true);
    central.setUint32(16,crc,true);
    central.setUint32(20,bytes.length,true);
    central.setUint32(24,bytes.length,true);
    central.setUint16(28,filename.length,true);
    central.setUint32(42,offset,true);
    data.push(local.buffer,filename,bytes);
    index.push(central.buffer,filename);
    offset += 30+filename.length+bytes.length;
    indexLength += 46+filename.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,entries.length,true);
  end.setUint16(10,entries.length,true);
  end.setUint32(12,indexLength,true);
  end.setUint32(16,offset,true);
  return new Blob([...data,...index,end.buffer],{type:'application/zip'});
}
