// Small SVG pictures of the cube for the interface: an isometric view (mode menu), the unfolded net
// (top left) and the favicon-style glyph of the top face.
import { FACE_CSS } from '../render/cube-mesh.js';

const C30 = Math.cos(Math.PI / 6),
  S30 = 0.5;
// The cube spans x, y, z in [0, 3]; we see U (y = 3), F (z = 3) and R (x = 3).
const proj = (x, y, z) => [(x - z) * C30, (x + z) * S30 - y];

function inset(pts, k) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4,
    cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  return pts.map(([x, y]) => [cx + (x - cx) * (1 - k), cy + (y - cy) * (1 - k)]);
}
const poly = (pts) => pts.map((p) => p.map((v) => v.toFixed(3)).join(',')).join(' ');

export function isoSVG(colors, size = 44) {
  const faces = [];
  const tile = (i, corners, shade) => {
    const p = inset(
      corners.map((c) => proj(...c)),
      0.16,
    );
    faces.push(
      `<polygon points="${poly(p)}" fill="${FACE_CSS[colors[i]]}" stroke="${FACE_CSS[colors[i]]}" stroke-width="0.14" stroke-linejoin="round"/>`,
    );
    if (shade)
      faces.push(
        `<polygon points="${poly(p)}" fill="#000" opacity="${shade}" stroke="#000" stroke-opacity="${shade}" stroke-width="0.14" stroke-linejoin="round"/>`,
      );
  };
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      tile(
        0 + r * 3 + c,
        [
          [c, 3, r],
          [c + 1, 3, r],
          [c + 1, 3, r + 1],
          [c, 3, r + 1],
        ],
        0,
      ); // U
      tile(
        18 + r * 3 + c,
        [
          [c, 3 - r, 3],
          [c + 1, 3 - r, 3],
          [c + 1, 2 - r, 3],
          [c, 2 - r, 3],
        ],
        0.08,
      ); // F
      tile(
        9 + r * 3 + c,
        [
          [3, 3 - r, 3 - c],
          [3, 3 - r, 2 - c],
          [3, 2 - r, 2 - c],
          [3, 2 - r, 3 - c],
        ],
        0.2,
      ); // R
    }
  }
  const body = [proj(0, 3, 0), proj(3, 3, 0), proj(3, 0, 0), proj(3, 0, 3), proj(0, 0, 3), proj(0, 3, 3)];
  const w = 3 * C30 * 2 + 0.5;
  return `<svg class="iso" viewBox="${(-w / 2).toFixed(2)} -3.25 ${w.toFixed(2)} ${6.5}" width="${size}" height="${size}" aria-hidden="true">
<polygon points="${poly(body)}" fill="#15171b" stroke="#15171b" stroke-width="0.32" stroke-linejoin="round"/>${faces.join('')}</svg>`;
}

// Where each face sits in the unfolded cross (column, row in sticker units).
const NET_AT = [
  [3, 0],
  [6, 3],
  [3, 3],
  [3, 6],
  [0, 3],
  [9, 3],
];

export function netSVG(colors) {
  const parts = [];
  const t = 1,
    gap = 0.12,
    faceGap = 0.28;
  for (let f = 0; f < 6; f++) {
    const [cx, cy] = NET_AT[f];
    const fx = cx + Math.floor(cx / 3) * faceGap,
      fy = cy + Math.floor(cy / 3) * faceGap;
    parts.push(
      `<rect x="${fx - 0.08}" y="${fy - 0.08}" width="${3 * t + 0.16 - gap}" height="${3 * t + 0.16 - gap}" rx="0.34" class="net-face"/>`,
    );
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        parts.push(
          `<rect x="${fx + c * t}" y="${fy + r * t}" width="${t - gap}" height="${t - gap}" rx="0.2" fill="${FACE_CSS[colors[f * 9 + r * 3 + c]]}"/>`,
        );
      }
    }
  }
  return `<svg viewBox="-0.2 -0.2 ${12 + 3 * faceGap + 0.3} ${9 + 2 * faceGap + 0.3}" aria-hidden="true">${parts.join('')}</svg>`;
}

export function glyphSVG(colors) {
  const cells = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      cells.push(
        `<rect x="${c * 6 + 1}" y="${r * 6 + 1}" width="5" height="5" rx="1.3" fill="${FACE_CSS[colors[r * 3 + c]]}"/>`,
      );
    }
  }
  return `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="0" y="0" width="20" height="20" rx="4.4" fill="#15171b"/>${cells.join('')}</svg>`;
}
