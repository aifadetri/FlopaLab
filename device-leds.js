// Coordinates are measured on the bundled 2048 × 1080 device photo.
const ports = [
  ['eth0', 545, 299, '#8cf53c'],
  ['eth1', 524, 329, '#8cf53c'],
  ['wifi', 503, 357, '#3deaea'],
  ['link', 483, 387, null],
];
const bars = [[1615, 322], [1601, 302], [1587, 282], [1573, 262]];
const LOW_BATTERY = 10;
const arrows = [[1706, 452], [1691, 432], [1677, 411], [1662, 390]];

export function createDeviceLeds(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let last, blink, timer, frame;
  function paint() {
    const {links = {}, overrides = {}, charging, battery = 0, inputWatts = 0, powered = false} = last || {};
    const batteryBars = powered ? Math.min(bars.length, Math.ceil(Math.max(0, battery) * bars.length / 100)) : 0;
    const inputArrows = powered ? [0, 7.5, 15, 27].filter(level => inputWatts > level).length : 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    function positioned(x, y, angle, draw) {
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      draw();
      ctx.restore();
    }
    function lamp(w,h,r,color) {
      ctx.beginPath();
      ctx.roundRect(-w/2,-h/2,w,h,r);
      ctx.fillStyle=color || '#252627';
      if(color){ctx.shadowColor=color;ctx.shadowBlur=8;}
      ctx.fill();
    }
    for (const [name,x,y,color] of ports) {
      let light=powered && links[name] ? color : null;
      if(powered && overrides[name]){
        const [red,green,blue,brightness]=overrides[name];
        const rgb=[red,green,blue].map(channel=>Math.round(channel*brightness/255));
        light=rgb.some(Boolean)?'rgb('+rgb.join(',')+')':null;
      }
      positioned(x,y,0,()=>name==='link'?lamp(19,19,10,light):lamp(36,13,4,light));
      canvas.dataset[name]=light?'on':'off';
      canvas.dataset[name+'Color']=light||'';
    }
    positioned(989,707,0,()=>{
      lamp(31,32,8,null);
      ctx.strokeStyle=powered?'#b8e9ac':'#565a56';
      ctx.lineWidth=4;
      ctx.lineCap='round';
      ctx.beginPath();
      ctx.arc(0,2,11,-Math.PI/4,Math.PI*5/4);
      ctx.moveTo(0,-12);
      ctx.lineTo(0,-2);
      ctx.stroke();
    });
    bars.forEach(([x,y],i)=>positioned(x,y,-.61,()=>{
      lamp(24,11,2,null);
      if(i<batteryBars && !blink)lamp(20,8,2,'#b3ed9b');
    }));
    positioned(1637,353,-.61,()=>{
      lamp(34,48,5,null);
      const color=powered && battery>0?'#b3ed9b':'#535753';
      ctx.strokeStyle=color;
      ctx.lineWidth=3.5;
      ctx.beginPath();
      ctx.roundRect(-12,-16,24,34,2);
      ctx.stroke();
      ctx.fillStyle=color;
      ctx.fillRect(-4,-21,8,5);
      if (powered && charging && battery<100) {
        ctx.beginPath();
        ctx.moveTo(2,-11);
        ctx.lineTo(-7,1);
        ctx.lineTo(-1,1);
        ctx.lineTo(-3,12);
        ctx.lineTo(8,-2);
        ctx.lineTo(2,-2);
        ctx.closePath();
        ctx.fill();
      }
    });
    arrows.forEach(([x,y],i)=>positioned(x,y,-.61,()=>{
      lamp(28,19,3,null);
      ctx.lineWidth=4;
      ctx.lineCap='round';
      ctx.lineJoin='round';
      ctx.strokeStyle=i<inputArrows?'#b3ed9b':'#555954';
      ctx.beginPath();
      ctx.moveTo(-9,4);
      ctx.lineTo(0,-5);
      ctx.lineTo(9,4);
      ctx.stroke();
    }));
    positioned(1725,479,-.61,()=>{
      lamp(23,39,4,null);
      ctx.fillStyle=powered && charging?'#b3ed9b':'#555954';
      ctx.fillRect(-8,-5,16,15);
      ctx.fillRect(-6,-13,3,9);
      ctx.fillRect(3,-13,3,9);
      ctx.fillRect(-2,9,4,8);
    });
    canvas.dataset.usbInput = powered && charging ? 'on' : 'off';
    canvas.dataset.charging = powered && charging && battery<100 ? 'on' : 'off';
    canvas.dataset.batteryBars = String(batteryBars);
    canvas.dataset.inputArrows = String(inputArrows);
    const linkText = ports.filter(([name])=>powered&&links[name]).map(([name])=>name.toUpperCase()).join(', ');
    canvas.setAttribute('aria-label', powered
      ? 'Battery '+battery+'%, '+(charging ? (battery<100?'charging':'USB connected, battery full'):'running on battery')+'. '+(linkText?'Links '+linkText+'.':'No network links.')
      : 'Device powered off');
  }
  return state => {
    last = state;
    const lowBattery = state?.powered && !state.charging && state.battery > 0 && state.battery <= LOW_BATTERY;
    const shouldBlink = lowBattery && !reducedMotion.matches;
    if(shouldBlink && !timer){
      timer=setInterval(()=>{blink=!blink;paint();},680);
    }else if(!shouldBlink && timer){
      clearInterval(timer);
      timer=undefined;
      blink=false;
    }
    if(!frame)frame=requestAnimationFrame(()=>{frame=undefined;paint();});
  };
}
