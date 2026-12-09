// Little ink drawings for empty states and sheet headers: a cube, a key through two speech bubbles, a
// notebook and a stopwatch. Drawn once with rough.js; ink follows currentColor and the highlighter colour
// comes from CSS (.hl), so they suit both themes.
import rough from 'roughjs';
import { toSVG } from './ink.js';

const gen = rough.generator();
const INK = 'currentColor';
const pen = (seed, extra = {}) => ({ seed, roughness: 1, bowing: 1, stroke: INK, strokeWidth: 1.6, ...extra });
const hl = (seed, extra = {}) => ({ seed, roughness: 0.9, stroke: 'none', fill: '#e3f21b', fillStyle: 'solid', ...extra });
const hatch = (seed, extra = {}) => ({ seed, roughness: 1, stroke: 'none', fill: INK, fillStyle: 'hachure', hachureGap: 4.5, fillWeight: 1, hachureAngle: -50, ...extra });
const solid = (seed) => ({ seed, roughness: 0.8, stroke: 'none', fill: INK, fillStyle: 'solid' });

const draw = (d, cls = '') => toSVG(d, cls ? { class: cls } : {});
const svg = (w, h, body, label) =>
  `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}" class="art-svg">${body}</svg>`;

// A four-pointed sparkle.
function sparkle(cx, cy, r, seed) {
  const k = r * 0.22;
  const d = `M${cx},${cy - r} Q${cx + k},${cy - k} ${cx + r},${cy} Q${cx + k},${cy + k} ${cx},${cy + r} Q${cx - k},${cy + k} ${cx - r},${cy} Q${cx - k},${cy - k} ${cx},${cy - r} Z`;
  return draw(gen.path(d, pen(seed, { strokeWidth: 1.3, roughness: 0.6 })));
}
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// An isometric cube: one sticker highlighted, the right face shaded with hatching.
export function cubeArt() {
  const T = [60, 16], R = [96, 35], F = [60, 54], L = [24, 35];
  const R2 = [96, 75], F2 = [60, 95], L2 = [24, 75];
  let b = '';
  b += draw(gen.polygon([R, R2, F2, F], hatch(3)));
  // the highlighted sticker: middle row, right column of the top face
  const at = (u, v) => lerp(lerp(L, F, v), lerp(T, R, v), 1 - u);
  const s = (u0, v0, u1, v1) => [at(u0, v0), at(u0, v1), at(u1, v1), at(u1, v0)];
  b += draw(gen.polygon(s(0.06, 0.39, 0.28, 0.61), hl(5)), 'hl');
  b += draw(gen.polygon([T, R, F, L], pen(7)));
  b += draw(gen.polygon([L, F, F2, L2], pen(9)));
  b += draw(gen.polygon([F, R, R2, F2], pen(13)));
  for (const t of [1 / 3, 2 / 3]) {
    b += draw(gen.line(...lerp(T, R, t), ...lerp(L, F, t), pen(20 + t * 9, { strokeWidth: 1.1 })));
    b += draw(gen.line(...lerp(T, L, t), ...lerp(R, F, t), pen(30 + t * 9, { strokeWidth: 1.1 })));
    b += draw(gen.line(...lerp(L, F, t), ...lerp(L2, F2, t), pen(40 + t * 9, { strokeWidth: 1.1 })));
    b += draw(gen.line(...lerp(L, L2, t), ...lerp(F, F2, t), pen(50 + t * 9, { strokeWidth: 1.1 })));
  }
  b += sparkle(108, 14, 7, 61) + sparkle(14, 88, 5, 63);
  b += draw(gen.curve([[8, 104], [30, 100], [44, 107], [58, 101], [70, 104]], pen(67, { strokeWidth: 1.2 })));
  return svg(120, 112, b, 'A drawing of a cube');
}

// A key passing through two speech bubbles: the same scramble, from one person to another.
export function keyArt() {
  let b = '';
  const bubble = (x, seed) => {
    let s = '';
    const body = `M${x + 8},16 H${x + 54} Q${x + 62},16 ${x + 62},24 V64 Q${x + 62},72 ${x + 54},72 H${x + 30} L${x + 20},84 L${x + 22},72 H${x + 8} Q${x},72 ${x},64 V24 Q${x},16 ${x + 8},16 Z`;
    s += draw(gen.path(`M${x + 14},10 H${x + 60} Q${x + 68},10 ${x + 68},18 V58`, pen(seed + 1, { strokeWidth: 1.3 })));
    s += draw(gen.path(body, pen(seed)));
    s += draw(gen.circle(x + 31, 38, 9, solid(seed + 2)));
    s += draw(gen.polygon([[x + 28, 40], [x + 34, 40], [x + 36, 54], [x + 26, 54]], solid(seed + 3)));
    return s;
  };
  b += bubble(62, 20) + bubble(132, 40);
  // the key: a bow on the left, a long shaft through both keyholes, teeth on the right
  b += draw(gen.circle(34, 44, 30, hl(71)), 'hl');
  b += draw(gen.circle(34, 44, 30, pen(72)));
  b += draw(gen.circle(30, 44, 8, pen(73, { strokeWidth: 1.3 })));
  b += draw(gen.rectangle(48, 40, 160, 8, hl(74)), 'hl');
  b += draw(gen.rectangle(48, 40, 160, 8, pen(75, { roughness: 0.8 })));
  b += draw(gen.polygon([[190, 48], [198, 48], [198, 58], [190, 58]], hl(76)), 'hl');
  b += draw(gen.polygon([[190, 48], [198, 48], [198, 58], [190, 58]], pen(77, { strokeWidth: 1.3 })));
  b += draw(gen.polygon([[178, 48], [184, 48], [184, 54], [178, 54]], pen(78, { strokeWidth: 1.3 })));
  b += sparkle(214, 20, 7, 81) + sparkle(120, 96, 5, 83) + sparkle(12, 14, 5, 85);
  b += draw(gen.curve([[200, 66], [214, 80], [196, 94], [176, 98], [160, 92]], pen(87, { strokeWidth: 1.2 })));
  return svg(230, 104, b, 'A key passing through two speech bubbles');
}

// A notebook with a pencil: the scrambles you have made.
export function notebookArt() {
  let b = '';
  b += draw(gen.path('M22,26 L98,20 L104,92 L28,98 Z', pen(3)));
  b += draw(gen.path('M26,100 L106,94', pen(4, { strokeWidth: 1.2 })));
  b += draw(gen.path('M27,103 L107,97', pen(5, { strokeWidth: 1 })));
  for (let i = 0; i < 6; i++) b += draw(gen.circle(32 + i * 12, 24 - i, 6, pen(10 + i, { strokeWidth: 1.2 })));
  for (let i = 0; i < 4; i++) {
    const y = 42 + i * 12;
    b += draw(gen.line(36, y - i * 0.5, 88 - (i === 3 ? 22 : 0), y - 4 - i * 0.5, pen(20 + i, { strokeWidth: 1.1 })));
  }
  // the pencil, lying across the page
  const p = [[70, 104], [128, 52], [136, 60], [78, 112]];
  b += draw(gen.polygon(p, hl(31)), 'hl');
  b += draw(gen.polygon(p, pen(32)));
  b += draw(gen.polygon([[70, 104], [78, 112], [62, 118]], pen(33, { strokeWidth: 1.3 })));
  b += draw(gen.polygon([[64, 114], [66, 116], [62, 118]], solid(34)));
  b += draw(gen.line(122, 58, 130, 66, pen(35, { strokeWidth: 1.2 })));
  b += sparkle(128, 22, 7, 41) + sparkle(12, 70, 5, 43);
  return svg(144, 124, b, 'A notebook and a pencil');
}

// A stopwatch, with the time so far shaded in highlighter.
export function stopwatchArt() {
  let b = '';
  b += draw(gen.arc(60, 66, 80, 80, -Math.PI / 2, Math.PI / 5, true, hl(3)), 'hl');
  b += draw(gen.circle(60, 66, 80, pen(4, { strokeWidth: 1.8 })));
  b += draw(gen.rectangle(54, 14, 12, 10, pen(5, { strokeWidth: 1.4 })));
  b += draw(gen.rectangle(48, 8, 24, 7, pen(6, { strokeWidth: 1.4 })));
  b += draw(gen.line(88, 32, 95, 25, pen(7)));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    b += draw(gen.line(60 + Math.sin(a) * 33, 66 - Math.cos(a) * 33, 60 + Math.sin(a) * 38, 66 - Math.cos(a) * 38, pen(10 + i, { strokeWidth: 1.4 })));
  }
  b += draw(gen.line(60, 66, 60 + Math.sin(Math.PI * 0.7) * 26, 66 - Math.cos(Math.PI * 0.7) * 26, pen(20, { strokeWidth: 2 })));
  b += draw(gen.circle(60, 66, 5, solid(21)));
  b += sparkle(106, 20, 7, 31) + sparkle(14, 104, 5, 33) + sparkle(108, 98, 4, 35);
  return svg(120, 116, b, 'A stopwatch');
}
