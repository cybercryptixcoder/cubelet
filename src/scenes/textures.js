// Every texture in the desk scene is generated here at load time, so the room needs no image files.
import * as THREE from 'three';
import { rng, noise2D } from '../lib/random.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function blurred(src, px) {
  const c = canvas(src.width, src.height);
  const g = c.getContext('2d');
  if ('filter' in g) {
    g.filter = `blur(${px}px)`;
    g.drawImage(src, 0, 0);
    return c;
  }
  // Fallback for browsers without canvas filters: shrink and scale back up.
  const k = Math.max(3, Math.round(px / 2.5));
  const s = canvas(Math.ceil(src.width / k), Math.ceil(src.height / k));
  s.getContext('2d').drawImage(src, 0, 0, s.width, s.height);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(s, 0, 0, c.width, c.height);
  return c;
}

function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Warm varnished oak: fine, calm grain along the desk; tiles seamlessly both ways.
export function woodTextures(W = 2048, H = 512) {
  const cMap = canvas(W, H),
    cBump = canvas(W, H);
  const gm = cMap.getContext('2d'),
    gb = cBump.getContext('2d');
  const im = gm.createImageData(W, H),
    ib = gb.createImageData(W, H);
  const n1 = noise2D(11, 16, 8),
    n2 = noise2D(12, 64, 32),
    n3 = noise2D(13, 256, 64),
    n4 = noise2D(14, 8, 4);
  const dark = [78, 44, 24],
    light = [168, 108, 64];
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const warp = n1(u * 16, v * 8) * 0.9 + n2(u * 64, v * 32) * 0.35;
      const g = v * 64 + warp * 2.2;
      const s = 0.5 + 0.5 * Math.sin(g * Math.PI * 2);
      const grain = Math.pow(s, 3.2);
      const pores = n3(u * 512, v * 64);
      const board = n4(u * 8, v * 4);
      const drift = n2(u * 64, v * 32);
      let t = 0.42 + 0.2 * grain + 0.14 * pores + (board - 0.5) * 0.42 + (drift - 0.5) * 0.18;
      t = Math.min(1, Math.max(0, t));
      const i = (y * W + x) * 4;
      im.data[i] = dark[0] + (light[0] - dark[0]) * t;
      im.data[i + 1] = dark[1] + (light[1] - dark[1]) * t;
      im.data[i + 2] = dark[2] + (light[2] - dark[2]) * t;
      im.data[i + 3] = 255;
      const b = 255 * (0.45 + 0.3 * grain + 0.25 * pores);
      ib.data[i] = ib.data[i + 1] = ib.data[i + 2] = b;
      ib.data[i + 3] = 255;
    }
  }
  gm.putImageData(im, 0, 0);
  gb.putImageData(ib, 0, 0);
  return { map: tex(cMap, { repeat: true }), bump: tex(cBump, { srgb: false, repeat: true }) };
}

function drawLeaf(g, x, y, len, wid, ang, fill) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wid, -len * 0.2, wid * 0.85, -len * 0.75, 0, -len);
  g.bezierCurveTo(-wid * 0.85, -len * 0.75, -wid, -len * 0.2, 0, 0);
  g.fillStyle = fill;
  g.fill();
  g.restore();
}

// Out-of-focus foliage for the foreground. variant 0: a sprig rising from the lower left;
// variant 1: a branch hanging from the upper right.
export function bokehLeavesTexture(variant = 0) {
  const S = 512;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const r = rng(40 + variant);
  const greens = ['#3f5d37', '#4c6d3f', '#577a47', '#35502f', '#628552'];
  const [sx, sy, ex, ey] = variant === 0 ? [30, S + 20, 330, 150] : [S + 10, -20, 170, 340];
  g.strokeStyle = '#2f4629';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.beginPath();
  const cx = (sx + ex) / 2 + (variant === 0 ? -60 : 60),
    cy = (sy + ey) / 2;
  g.moveTo(sx, sy);
  g.quadraticCurveTo(cx, cy, ex, ey);
  g.stroke();
  for (let i = 0; i < 11; i++) {
    const t = 0.12 + i * 0.08;
    const x = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * cx + t * t * ex;
    const y = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * cy + t * t * ey;
    const side = i % 2 ? 1 : -1;
    const base = Math.atan2(ey - sy, ex - sx) + Math.PI / 2;
    const ang = base + side * (0.7 + r() * 0.5) + (variant === 0 ? 0 : Math.PI);
    drawLeaf(g, x, y, 120 + r() * 70, 34 + r() * 16, ang, greens[Math.floor(r() * greens.length)]);
  }
  return tex(blurred(c, 16));
}

export function plantLeafTexture() {
  const c = canvas(128, 256);
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0, '#3e6b3a');
  grad.addColorStop(0.6, '#5b8f4b');
  grad.addColorStop(1, '#78a85e');
  drawLeaf(g, 64, 252, 246, 60, 0, grad);
  g.strokeStyle = 'rgba(210,235,190,0.45)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(64, 250);
  g.quadraticCurveTo(66, 120, 64, 12);
  g.stroke();
  g.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) {
    const y = 220 - i * 28;
    g.beginPath();
    g.moveTo(64, y);
    g.quadraticCurveTo(84, y - 16, 98 - i * 3, y - 34);
    g.moveTo(64, y);
    g.quadraticCurveTo(44, y - 16, 30 + i * 3, y - 34);
    g.stroke();
  }
  return tex(c);
}

// A blurry bookcase for the wall behind the desk.
export function bookshelfTexture() {
  const W = 256,
    H = 384;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const r = rng(77);
  g.fillStyle = '#5a4332';
  g.fillRect(0, 0, W, H);
  const palette = ['#7b4b3a', '#4f6a5b', '#c9b79c', '#2f4058', '#8c6a3f', '#a8543f', '#e0d6c2', '#5a5f73', '#b98a5a'];
  const shelves = [92, 184, 276, 368];
  for (const sy of shelves) {
    let x = 10;
    while (x < W - 14) {
      const w = 7 + r() * 9,
        h = 44 + r() * 34;
      if (r() < 0.1) {
        x += 14;
        continue;
      }
      g.fillStyle = palette[Math.floor(r() * palette.length)];
      g.fillRect(x, sy - h, w, h);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(x + 1, sy - h + 6, w - 2, 3);
      x += w + 1;
    }
    g.fillStyle = '#3d2a1e';
    g.fillRect(0, sy, W, 10);
  }
  return tex(blurred(c, 2));
}

export function radialTexture(stops, size = 128) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return tex(c);
}

export function puffTexture() {
  const S = 128;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const r = rng(9);
  for (let i = 0; i < 14; i++) {
    const x = S / 2 + (r() - 0.5) * 40,
      y = S / 2 + (r() - 0.5) * 40,
      rad = 18 + r() * 26;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(255,255,255,0.28)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
  }
  return tex(blurred(c, 4));
}

// Soft light-shaft strip: bright toward the window end, feathered at the sides.
export function rayTexture() {
  const W = 64,
    H = 256;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const im = g.createImageData(W, H);
  const n = noise2D(21, 8, 32);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W - 0.5,
        v = y / H;
      const a =
        Math.exp(-(u * u) / 0.03) * Math.pow(v, 0.8) * (1 - Math.pow(v, 6)) * (0.7 + 0.3 * n((x / W) * 8, v * 32));
      const i = (y * W + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
      im.data[i + 3] = a * 255;
    }
  }
  g.putImageData(im, 0, 0);
  return tex(c);
}

// ---------- static detail: books, paper, ceramics, plaster ----------
function weave(g, W, H, a = 0.05) {
  for (let y = 0; y < H; y += 2) {
    g.fillStyle = `rgba(255,255,255,${a * 0.7})`;
    g.fillRect(0, y, W, 1);
  }
  for (let x = 0; x < W; x += 2) {
    g.fillStyle = `rgba(0,0,0,${a})`;
    g.fillRect(x, 0, 1, H);
  }
}
function speckle(g, W, H, n, rgba, rmin, rmax, r) {
  g.fillStyle = rgba;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.arc(r() * W, r() * H, rmin + r() * (rmax - rmin), 0, Math.PI * 2);
    g.fill();
  }
}
function wear(g, W, H, k = 0.35) {
  const grd = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(1, `rgba(0,0,0,${k})`);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
}

// Page edges: hundreds of sheets seen side-on, each a slightly different cream.
export function pageEdgeTexture() {
  const W = 32,
    H = 128;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const r = rng(61);
  for (let y = 0; y < H; y++) {
    const t = 0.87 + r() * 0.11 - (r() < 0.07 ? 0.13 : 0);
    g.fillStyle = `rgb(${(239 * t) | 0},${(231 * t) | 0},${(212 * t) | 0})`;
    g.fillRect(0, y, W, 1);
  }
  return tex(c, { repeat: true });
}

export function clothTexture(hex, seed = 1) {
  const S = 256;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  g.fillStyle = hex;
  g.fillRect(0, 0, S, S);
  weave(g, S, S, 0.06);
  speckle(g, S, S, 900, 'rgba(255,255,255,0.05)', 0.4, 1.2, rng(70 + seed));
  speckle(g, S, S, 600, 'rgba(0,0,0,0.07)', 0.4, 1.4, rng(80 + seed));
  return tex(c, { repeat: true });
}

function spaced(g, text, x, y, spacing) {
  const chars = [...text];
  const w = chars.reduce((a, ch) => a + g.measureText(ch).width, 0) + spacing * (chars.length - 1);
  let cx = x - w / 2;
  for (const ch of chars) {
    g.fillText(ch, cx, y);
    cx += g.measureText(ch).width + spacing;
  }
}

// A cloth spine: gilt rules at each end, the title stamped in the middle, the author beside it.
export function spineTexture(b) {
  const W = 1024,
    H = Math.max(96, Math.round((1024 * b.h) / b.w));
  const c = canvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = b.color;
  g.fillRect(0, 0, W, H);
  weave(g, W, H, 0.06);
  speckle(g, W, H, 1400, 'rgba(0,0,0,0.08)', 0.4, 1.4, rng(90));
  wear(g, W, H, 0.3);
  g.fillStyle = b.ink;
  for (const x of [34, 44, W - 48, W - 38]) g.fillRect(x, H * 0.16, 2.5, H * 0.68);
  g.textBaseline = 'middle';
  const fit = (text, weight, size, track, maxW) => {
    for (let fs = size; ; fs--) {
      g.font = `${weight} ${fs}px Georgia, 'Times New Roman', serif`;
      const sp = track * fs;
      if (g.measureText(text).width + sp * (text.length - 1) <= maxW || fs <= 10) return sp;
    }
  };
  let sp = fit(b.title, 600, Math.round(H * 0.34), 0.2, W * 0.5);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  spaced(g, b.title, W * 0.41 + 1.5, H * 0.53 + 1.5, sp);
  g.fillStyle = b.ink;
  spaced(g, b.title, W * 0.41, H * 0.53, sp);
  sp = fit(b.author, 400, Math.round(H * 0.2), 0.12, W * 0.22);
  spaced(g, b.author, W * 0.8, H * 0.53, sp);
  return tex(c);
}

// The front board: a blind-stamped double frame and a small central ornament.
export function coverTexture(b) {
  const W = 512,
    H = 384;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = b.color;
  g.fillRect(0, 0, W, H);
  weave(g, W, H, 0.06);
  speckle(g, W, H, 1200, 'rgba(0,0,0,0.07)', 0.4, 1.4, rng(91));
  wear(g, W, H, 0.4);
  g.strokeStyle = b.ink;
  g.globalAlpha = 0.55;
  g.lineWidth = 3;
  g.strokeRect(30, 30, W - 60, H - 60);
  g.lineWidth = 1.2;
  g.strokeRect(42, 42, W - 84, H - 84);
  g.beginPath();
  const cx = W / 2,
    cy = H / 2;
  g.moveTo(cx, cy - 26);
  g.lineTo(cx + 20, cy);
  g.lineTo(cx, cy + 26);
  g.lineTo(cx - 20, cy);
  g.closePath();
  g.lineWidth = 2.2;
  g.stroke();
  g.globalAlpha = 1;
  return tex(c);
}

// A legal pad of cubing notes in blue ink.
export function notesTexture() {
  const W = 640,
    H = 840;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#fbf6e2';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(90,140,200,0.35)';
  g.lineWidth = 1.5;
  for (let y = 120; y < H - 20; y += 36) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.strokeStyle = 'rgba(210,80,80,0.45)';
  g.beginPath();
  g.moveTo(78, 0);
  g.lineTo(78, H);
  g.stroke();
  const lines = [
    [0, 'sub-15 plan', 34],
    [2, "sune   R U R' U R U2 R'", 26],
    [3, "T-perm  R U R' U' R' F R2 U' R' U' R U R' F'", 20],
    [4, "Y-perm  F R U' R' U' R U R' F' ...", 20],
    [6, 'F2L: slow down, look ahead', 26],
    [7, 'no rotations on the last pair', 26],
    [9, 'PB 14.21     ao5 16.40', 28],
  ];
  const r = rng(12);
  g.fillStyle = '#26356b';
  for (const [row, text, size] of lines) {
    g.save();
    g.translate(96 + r() * 8, 112 + row * 36 - 6);
    g.rotate((r() - 0.5) * 0.025);
    g.font = `italic ${size}px 'Bradley Hand', 'Segoe Print', 'Snell Roundhand', 'Comic Sans MS', cursive`;
    g.fillText(text, 0, 0);
    g.restore();
  }
  // A little sketch of a face with an arrow.
  g.strokeStyle = '#26356b';
  g.lineWidth = 2;
  const x0 = 420,
    y0 = 640,
    s = 34;
  for (let i = 0; i <= 3; i++) {
    g.beginPath();
    g.moveTo(x0, y0 + i * s);
    g.lineTo(x0 + 3 * s, y0 + i * s);
    g.stroke();
    g.beginPath();
    g.moveTo(x0 + i * s, y0);
    g.lineTo(x0 + i * s, y0 + 3 * s);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(x0 + 2.5 * s, y0 + 2.7 * s);
  g.lineTo(x0 + 2.5 * s, y0 + 0.3 * s);
  g.lineTo(x0 + 2.3 * s, y0 + 0.6 * s);
  g.moveTo(x0 + 2.5 * s, y0 + 0.3 * s);
  g.lineTo(x0 + 2.7 * s, y0 + 0.6 * s);
  g.stroke();
  return tex(c);
}

export function plasterTexture() {
  const S = 256;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const im = g.createImageData(S, S);
  const n1 = noise2D(31, 16, 16),
    n2 = noise2D(32, 64, 64),
    n3 = noise2D(33, 128, 128);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S,
        v = y / S;
      const t = 0.9 + 0.05 * n1(u * 16, v * 16) + 0.035 * n2(u * 64, v * 64) + 0.02 * n3(u * 128, v * 128);
      const i = (y * S + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.min(255, 255 * t);
      im.data[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return tex(c, { repeat: true });
}

// Stoneware glaze with iron speckle.
export function speckleTexture(base, speck, count = 2600, seed = 5) {
  const S = 512;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const r = rng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) {
    const x = r() * S,
      y = r() * S,
      rad = 30 + r() * 80;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
  }
  speckle(g, S, S, count, speck, 0.5, 1.8, r);
  return tex(c, { repeat: true });
}

export function corkTexture() {
  const S = 256;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const r = rng(44);
  g.fillStyle = '#b88a58';
  g.fillRect(0, 0, S, S);
  speckle(g, S, S, 2200, 'rgba(90,55,25,0.35)', 0.6, 2.4, r);
  speckle(g, S, S, 1600, 'rgba(235,200,150,0.3)', 0.5, 2, r);
  return tex(c, { repeat: true });
}

export function soilTexture() {
  const S = 128;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const r = rng(45);
  g.fillStyle = '#3a2a1e';
  g.fillRect(0, 0, S, S);
  speckle(g, S, S, 700, 'rgba(15,10,6,0.6)', 0.6, 2.2, r);
  speckle(g, S, S, 260, 'rgba(160,130,100,0.35)', 0.4, 1.3, r);
  return tex(c, { repeat: true });
}
