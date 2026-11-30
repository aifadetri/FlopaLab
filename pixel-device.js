export function rect(ctx, color, x, y, width, height) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

export function pixels(ctx, color, x, y, rows) {
  for (const [dy, row] of rows.entries()) {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === '#') rect(ctx, color, x + dx, y + dy, 1, 1);
    }
  }
}

function dial(ctx, color, x, y, radius) {
  for (let row = -radius; row <= radius; row++) {
    const half = Math.floor(Math.sqrt(radius * radius - row * row));
    rect(ctx, color, x - half, y + row, half * 2 + 1, 1);
  }
}

export function handheld(ctx, x, y, frame) {
  const box = (color, dx, dy, w, h) => rect(ctx, color, x + dx, y + dy, w, h);

  // Hollow upper-right loop. The background shows through its center.
  box('#181216', 75, 0, 10, 3);
  box('#181216', 84, 2, 3, 12);
  box('#181216', 81, 12, 5, 3);
  box('#776361', 77, 1, 7, 1);
  box('#776361', 85, 3, 1, 9);

  // Stepped left grip and the chamfered lower-right corner.
  const sections = [
    [15, 1, 63, 3], [12, 4, 68, 4], [9, 8, 72, 4],
    [6, 12, 77, 4], [3, 16, 82, 4], [1, 20, 85, 4],
    [3, 24, 82, 4], [7, 28, 76, 3], [11, 31, 69, 3],
  ];
  for (const [left, top, width, height] of sections) {
    box('#110e13', left, top, width, height);
    box('#443836', left + 2, top, width - 4, height);
  }
  box('#7d6a64', 16, 2, 58, 2);
  box('#60504c', 13, 5, 12, 3);
  box('#594945', 10, 9, 11, 4);
  box('#2e272a', 6, 15, 18, 12);
  box('#282229', 63, 5, 12, 5);
  box('#211d24', 16, 30, 60, 3);

  // Left pad, upper status lights and bottom function keys.
  box('#9c6346', 9, 18, 15, 8);
  box('#9c6346', 11, 16, 11, 12);
  box('#282228', 10, 18, 13, 8);
  box('#282228', 12, 17, 9, 10);
  box('#8b7470', 16, 18, 1, 3);
  box('#8b7470', 16, 23, 1, 3);
  box('#8b7470', 11, 21, 4, 1);
  box('#8b7470', 18, 21, 4, 1);
  box('#d98c5b', 18, 1, 6, 1);
  box('#231d24', 19, 8, 5, 6);
  box('#785852', 20, 9, 3, 1);
  box(frame % 12 < 8 ? '#ffc173' : '#865438', 20, 12, 3, 1);

  box('#74605a', 26, 3, 34, 28);
  box('#231b20', 27, 6, 32, 23);
  box('#110c12', 28, 7, 30, 19);
  box('#ff9d46', 29, 8, 28, 17);
  box('#ffbf82', 29, 8, 28, 1);
  box('#b45121', 29, 22, 28, 3);
  for (let i = 0; i < 5; i++) {
    box('#1e191c', 28 + i * 6, 27, 5, 3);
    box(i === 2 ? '#ffc173' : '#b68b71', 29 + i * 6, 28, 3, 1);
  }

  // Recessed round orange dial, smaller return button and side indicators.
  dial(ctx, '#241c20', x + 70, y + 17, 9);
  dial(ctx, '#ae502b', x + 70, y + 17, 8);
  dial(ctx, '#f68a48', x + 70, y + 16, 7);
  dial(ctx, '#b85b36', x + 70, y + 17, 3);
  dial(ctx, '#ffc084', x + 70, y + 16, 2);
  box('#b65e37', 70, 10, 1, 3);
  box('#b65e37', 65, 16, 2, 1);
  box('#b65e37', 74, 16, 2, 1);
  dial(ctx, '#e47b42', x + 79, y + 26, 3);
  box('#ffb979', 78, 25, 2, 1);
  box('#211a20', 62, 25, 5, 3);
  box('#b77b58', 63, 26, 3, 1);
  box('#9a7864', 77, 7, 3, 1);
  box(frame % 18 < 10 ? '#ffce7e' : '#956848', 79, 9, 2, 1);

  const eye = frame % 30 < 27 ? '.#.' : '...';
  pixels(ctx, '#552a24', x + 40, y + 12, ['..##..', '.####.', '######', eye + eye, '......', '.####.']);
  box('#82452e', 31, 11, 4, 1);
  box('#82452e', 51, 11, 4, 1);
}

