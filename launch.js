import { rect, pixels, handheld } from './pixel-device.js';

const canvases = [
  { ctx: document.querySelector('#handheld-art').getContext('2d'), desktop: false },
  { ctx: document.querySelector('#desktop-art').getContext('2d'), desktop: true },
];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function monitor(ctx, frame) {
  const box = (color, x, y, w, h) => rect(ctx, color, x, y, w, h);
  box('#0c0809', 80, 8, 72, 48);
  box('#613b32', 82, 9, 68, 45);
  box('#d7936e', 84, 10, 65, 2);
  box('#28171d', 83, 13, 66, 37);
  box('#432637', 85, 14, 62, 34);
  for (let x = 85; x < 147; x += 2) {
    const y = 28 + Math.floor(Math.sin((x - 90) / 9) * 3);
    box('#9a493d', x, y, 2, 48 - y);
    const edge = 39 + Math.floor(Math.sin((x - 96) / 7) * 3);
    box('#d77b51', x, edge, 2, 48 - edge);
  }
  box('#e59861', 130, 19, 7, 6);
  box('#e59861', 132, 18, 3, 8);
  box('#120d16', 89, 19, 26, 20);
  box('#d7795d', 90, 20, 24, 3);
  box('#261a2b', 90, 23, 24, 15);
  box('#fad1a6', 92, 25, 7, 1);
  box('#a87663', 92, 28, 14, 1);
  box('#a87663', 92, 31, 10, 1);
  if (frame % 10 < 6) box('#ffb657', 93, 34, 3, 1);
  box('#2a1f29', 85, 45, 62, 3);
  for (let x = 88; x < 100; x += 4) box('#f8a45b', x, 46, 2, 1);
  box('#ff9b52', 140, 51, 3, 1);
  box('#3b282b', 111, 55, 10, 8);
  box('#6f4b3f', 105, 62, 22, 2);
  const cursorX = 120 + Math.floor(Math.sin(frame / 7) * 4);
  pixels(ctx, '#ffe6bf', cursorX, 34, ['#...', '##..', '###.', '####', '.#..']);
}

function scene({ ctx, desktop }, frame) {
  const glow = ctx.createLinearGradient(0, 0, 0, 72);
  glow.addColorStop(0, desktop ? '#302121' : '#2a1814');
  glow.addColorStop(1, desktop ? '#1c151a' : '#1d1410');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 176, 72);
  for (let x = 4; x < 176; x += 8) {
    for (let y = 4; y < 60; y += 8) rect(ctx, desktop ? '#50342f' : '#503021', x, y, 1, 1);
  }
  rect(ctx, '#76422b', 0, 56, 176, 1);
  for (let y = 58; y < 72; y += 4) rect(ctx, '#5b3527', 0, y, 176, 1);
  for (let n = -6; n <= 6; n++) {
    for (let d = 0; d < 13; d++) rect(ctx, '#53322a', 88 + n * (10 + d), 59 + d, 1, 1);
  }
  const sparks = desktop ? [[18,21], [66,16], [161,32], [152,18]] : [[34,24], [50,14], [133,18], [145,32]];
  for (const [n, [x, y]] of sparks.entries()) {
    if ((frame + n * 4) % 17 < 11) pixels(ctx, '#c96f43', x, y, ['.#.', '###', '.#.']);
  }
  if (desktop) {
    rect(ctx, '#a35738', 72, 50, 15, 1);
    rect(ctx, '#a35738', 85, 47, 1, 4);
    monitor(ctx, frame);
    handheld(ctx, 11, 32, frame);
  } else {
    rect(ctx, '#0f0b0b', 48, 59, 79, 4);
    handheld(ctx, 44, 22 + (frame % 32 < 16 ? 0 : 1), frame);
  }
}

function draw(frame) {
  for (const canvas of canvases) scene(canvas, frame);
}

draw(0);
setInterval(() => {
  if (!document.hidden && !reduced.matches) draw(Math.floor(performance.now() / 135));
}, 135);
