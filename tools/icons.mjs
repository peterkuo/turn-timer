// Generate minimalist multi-player segmented timer dial icons (zero dependencies, 3x supersampled).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

const BG = [0x34, 0x57, 0x47];      // Sage forest background
const IVORY = [0xf5, 0xf3, 0xec];   // Warm paper dial face / hand
const SEGMENTS = [
  [0xf5, 0xf3, 0xec],               // Ivory
  [0xd6, 0x9b, 0x5f],               // Muted warm ochre
  [0xd4, 0x7c, 0x67],               // Soft terracotta
  [0x86, 0xb0, 0xca]                // Soft slate blue
];

function sample(u, v) {
  const dx = u - 0.5;
  const dy = v - 0.5;
  const r = Math.hypot(dx, dy);

  // Outer dial ring divided into 4 clean arcs with subtle gap between players.
  if (r >= 0.24 && r <= 0.345) {
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const quad = Math.floor(angle / (Math.PI / 2)) % 4;
    const local = angle % (Math.PI / 2);
    const gap = 0.14;
    if (local > gap / 2 && local < Math.PI / 2 - gap / 2) {
      return SEGMENTS[quad];
    }
  }

  // Center pivot dot
  if (r <= 0.052) return IVORY;

  // Sleek clock hand pointing to ~1:30 (upper right)
  const handAngle = -Math.PI / 4;
  const hx = Math.cos(handAngle);
  const hy = Math.sin(handAngle);
  const proj = dx * hx + dy * hy;
  const perp = Math.abs(-dx * hy + dy * hx);
  if (proj >= 0 && proj <= 0.215 && perp <= 0.029) return IVORY;
  if (Math.hypot(dx - hx * 0.215, dy - hy * 0.215) <= 0.029) return IVORY;

  return BG;
}

mkdirSync('icons', { recursive: true });
const sub = 3;
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const rowOffset = y * (n * 3 + 1) + 1;
    for (let x = 0; x < n; x++) {
      let rr = 0, gg = 0, bb = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const [cr, cg, cb] = sample((x + (sx + 0.5) / sub) / n, (y + (sy + 0.5) / sub) / n);
          rr += cr;
          gg += cg;
          bb += cb;
        }
      }
      const div = sub * sub;
      const idx = rowOffset + x * 3;
      data[idx] = Math.round(rr / div);
      data[idx + 1] = Math.round(gg / div);
      data[idx + 2] = Math.round(bb / div);
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
