// SPDX-License-Identifier: MIT
// Display target for Flipper One MCU 0.2.0. Firmware scene + font code runs
// in wasm. Browser glue supplies the clock, sprites and virtual power state.
const base = new URL('./mcu/', import.meta.url);
let resources;
async function loadDisplay() {
  const [names,module] = await Promise.all([
    fetch(new URL('images.json',base)).then(r=>r.json()),
    WebAssembly.compileStreaming(fetch(new URL('display.wasm',base))),
  ]);
  const images=await Promise.all(names.map(async name=>{
    const img=new Image();
    img.src=new URL(name+'.png',base);
    await img.decode();
    return img;
  }));
  return {module,images,byName:Object.fromEntries(names.map((name,i)=>[name,images[i]]))};
}
const checks=['Current Meter','Expander Control','Expander Main','Haptic','Power Delivery','Charger','Gauge','Touchpad','USB Mux'];
export function mountMcu(canvas,{boot=false,running=false,hardware,leave,power,frame,fail}) {
  let stopped=false,timer,menu='',choice=0,brightness=100,speed=0,draw;
  const start=performance.now();
  const options=running?['Return to Linux','Power off']:['Start Linux','Close MCU'];
  async function init(){
    const {module,images,byName}=await (resources??=loadDisplay());
    if(stopped)return;
    const screen=canvas.getContext('2d');
    const buffer=document.createElement('canvas');
    buffer.width=256;buffer.height=144;
    const c=buffer.getContext('2d',{willReadFrequently:true});
    c.imageSmoothingEnabled=false;
    const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
    const sprite=(id,x,y,mirror,alpha)=>{
      c.save();c.globalAlpha=alpha/255;
      if(mirror){c.translate(x+images[id].width,y);c.scale(-1,1);x=0;y=0}
      c.drawImage(images[id],x,y);c.restore();
    };
    const image=(name,x,y)=>c.drawImage(byName[name],x,y);
    const wasm=new WebAssembly.Instance(module,{display:{sprite,pixel:(x,y)=>c.fillRect(x,y,1,1)}}).exports;
    wasm.reset();
    const chars=new Uint8Array(wasm.memory.buffer,wasm.buffer(),80);
    function text(s,x,y,color='#000',big=false,align=0){
      c.fillStyle=color;
      const len=Math.min(79,s.length);
      for(let i=0;i<len;i++)chars[i]=s.charCodeAt(i);
      chars[len]=0;wasm.text(x,y,len,+big,align);
    }
    function startup(ms){
      // The boot checks describe the virtual board, not the user's Mac.
      if(ms<2500){
        canvas.dataset.scene='cpu';
        rect(0,0,256,144,'#000');
        text('Starting CPU'+'.'.repeat(Math.floor(ms/250)%4),9,12,'#fff',true);
        image('self_check_logo',124,12);
        checks.slice(0,Math.floor(ms/250)).forEach((label,i)=>text(label+': SIM',9,32+i*9,'#fff'));
        text('Serial: FLOPALAB',9,117,'#ddd');
        text('Hardware: Virtual',132,117,'#ddd');
        text('MCU Firmware: 0.2.0',9,129,'#ddd');
        return 80;
      }
      canvas.dataset.scene='linux';
      image('starting_linux_dolphin',85,20);
      image('starting_linux_bar_bg',79,86);
      const t=(ms-2500)%1000,left=-34+Math.floor(t*131/1000);
      const x=Math.max(left,1), w=Math.min(left+35,97)-x;
      for(let i=0;i<8;i++){
        const d=[2,1,0,0,0,0,1,2][i];
        rect(79+x+d,87+i,Math.max(0,w-2*d),1,'#fff');
      }
      image('starting_linux_bar_frame',79,86);
      text('Starting Linux'+'.'.repeat(Math.floor(t/250)),82,99,'#000',true);
      return 33;
    }
    function home(ms){
      const {battery=75,charging=false}=hardware()||{};
      const moving=speed || (charging && battery<100 ? -24 : 0);
      canvas.dataset.scene=ms<1584?'arrive':moving?'swim':'sleep';
      const delay=wasm.draw(ms,moving);
      text('[A] 0.2.0',6,112,'#888');
      image('desktop_battery_frame',213,3);
      if(charging)text(battery===100?'Full':'Charging',211,8,'#000',false,1);
      const level=String(battery),fill=Math.ceil(battery*34/100);
      text(level,232,8,'#000',false,2);
      c.save();c.beginPath();c.roundRect(215,5,fill,13,1);c.clip();
      rect(215,5,fill,13,'#000');text(level,232,8,'#fff',false,2);c.restore();
      image('desktop_button_help_inactive',53,130);
      image('desktop_button_settings_inactive',155,130);
      image('desktop_button_power_inactive',100,122);
      image('desktop_button_power_icon',125,135);
      for(const [label,x,y] of [['Help',76,134],['Settings',182,134],['Power',129,125]])text(label,x,y,'#000',false,2);
      if(menu){
        rect(39,26,178,78,'#000');rect(41,28,174,74,'#fff');
        text(menu,128,33,'#000',true,2);
        const rows=menu==='Power'?options:menu==='Help'?['Arrows: swim left / right',running?'Back or Tab: return to Linux':'Back or Tab: close MCU','X Help   C Power   V Settings']:['Brightness: '+brightness+'%','Left / Right to adjust','Back to close'];
        rows.forEach((v,i)=>{
          const selected=menu==='Power' && i===choice;
          if(selected)rect(45,49+16*i,166,15,'#000');
          text(v,128,52+16*i,selected?'#fff':'#000',false,2);
        });
      }
      return delay;
    }
    draw=()=>{
      if(stopped)return;
      clearTimeout(timer);
      if(document.hidden){timer=setTimeout(draw,300);return}
      const ms=Math.floor(performance.now()-start);
      rect(0,0,256,144,'#fff');
      const delay=boot?startup(ms):home(ms);
      const pixels=c.getImageData(0,0,256,144),p=pixels.data;
      for(let i=0;i<p.length;i+=4){
        const value=Math.round((p[i]>>2)*255/63*brightness/100);
        p[i]=value;p[i+1]=value*130/255;p[i+2]=0;
      }
      screen.putImageData(pixels,0,0);frame?.();
      timer=setTimeout(draw,Math.max(16,delay));
    };
    draw();
  }
  init().catch(error=>{resources=null;if(!stopped)fail(error)});
  return {
    stop(){stopped=true;clearTimeout(timer)},
    key(k,down){
      if(stopped||boot)return;
      if(!down){if(k==='left'||k==='right'){speed=0;draw?.()}return}
      if(k==='appsw'||k==='back'||k==='esc'){
        if(!menu||k==='appsw')return leave();
        menu='';
      }else if(['view','edit','power'].includes(k)){
        const name={view:'Help',edit:'Settings',power:'Power'}[k];
        menu=name===menu?'':name;choice=0;speed=0;
      }else if(k==='ok'){
        if(menu==='Power'&&choice===(running?1:0))return power();
        if(!menu||menu==='Power')return leave();
        menu='';
      }else if(menu==='Power'&&['up','down'].includes(k))choice=1-choice;
      else if(k==='left'||k==='right'){
        if(menu==='Settings')brightness=Math.max(20,Math.min(100,brightness+(k==='left'?-10:10)));
        else if(!menu)speed=k==='left'?52:-52;
      }
      draw?.();
    }
  };
}
