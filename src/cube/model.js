// The cube as 54 stickers. Faces in URFDLB order, each read row by row as you look at it (the standard
// Kociemba facelet layout), so `facelets()` gives the string a two-phase solver expects.
// A move is { base, amount }: base is a face (U R F D L B), slice (M E S), wide turn (u r f d l b)
// or rotation (x y z); amount is 1, 2 or -1 (prime).

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE_INDEX = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

// For each face: its outward normal, and the cubie position of the sticker at (row, col).
export const FACE_FRAMES = [
  { n: [0, 1, 0], pos: (r, c) => [-1 + c, 1, -1 + r] },
  { n: [1, 0, 0], pos: (r, c) => [1, 1 - r, 1 - c] },
  { n: [0, 0, 1], pos: (r, c) => [-1 + c, 1 - r, 1] },
  { n: [0, -1, 0], pos: (r, c) => [-1 + c, -1, 1 - r] },
  { n: [-1, 0, 0], pos: (r, c) => [-1, 1 - r, -1 + c] },
  { n: [0, 0, -1], pos: (r, c) => [1 - c, 1 - r, -1] },
];

const STICKERS = [];
for (let face = 0; face < 6; face++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      STICKERS.push({ i: face * 9 + r * 3 + c, face, r, c, pos: FACE_FRAMES[face].pos(r, c), n: FACE_FRAMES[face].n });
    }
  }
}

const keyOf = (pos, n) => `${pos.join(',')}|${n.join(',')}`;
const STICKER_AT = new Map(STICKERS.map((s) => [keyOf(s.pos, s.n), s.i]));

// The 26 visible cubies, each with the stickers it carries.
export const CUBIES = (() => {
  const map = new Map();
  for (const s of STICKERS) {
    const k = s.pos.join(',');
    if (!map.has(k)) map.set(k, { pos: s.pos, stickers: [] });
    map.get(k).stickers.push(s.i);
  }
  return [...map.values()];
})();

// axis: 0 = x, 1 = y, 2 = z. layers: which slices turn. dir: the clockwise sense seen from that face.
export const MOVE_DEFS = {
  R: { axis: 0, layers: [1], dir: -1 },
  L: { axis: 0, layers: [-1], dir: 1 },
  M: { axis: 0, layers: [0], dir: 1 },
  x: { axis: 0, layers: [-1, 0, 1], dir: -1 },
  r: { axis: 0, layers: [0, 1], dir: -1 },
  l: { axis: 0, layers: [-1, 0], dir: 1 },
  U: { axis: 1, layers: [1], dir: -1 },
  D: { axis: 1, layers: [-1], dir: 1 },
  E: { axis: 1, layers: [0], dir: 1 },
  y: { axis: 1, layers: [-1, 0, 1], dir: -1 },
  u: { axis: 1, layers: [0, 1], dir: -1 },
  d: { axis: 1, layers: [-1, 0], dir: 1 },
  F: { axis: 2, layers: [1], dir: -1 },
  B: { axis: 2, layers: [-1], dir: 1 },
  S: { axis: 2, layers: [0], dir: -1 },
  z: { axis: 2, layers: [-1, 0, 1], dir: -1 },
  f: { axis: 2, layers: [0, 1], dir: -1 },
  b: { axis: 2, layers: [-1, 0], dir: 1 },
};

// Rotate an integer vector a number of counter-clockwise quarter turns about an axis.
export function rotVec([x, y, z], axis, quarters) {
  const k = ((quarters % 4) + 4) % 4;
  for (let i = 0; i < k; i++) {
    switch (axis) {
      case 0:
        [x, y, z] = [x, -z, y];
        break;
      case 1:
        [x, y, z] = [z, y, -x];
        break;
      default:
        [x, y, z] = [-y, x, z];
    }
  }
  return [x + 0, y + 0, z + 0]; // + 0 turns -0 into 0
}

// One quarter turn of each move as a sticker permutation: sticker i goes to PERMS[base][i].
const PERMS = {};
for (const [base, def] of Object.entries(MOVE_DEFS)) {
  const quarters = def.dir > 0 ? 1 : 3;
  const perm = new Int8Array(54);
  for (const s of STICKERS) {
    perm[s.i] = def.layers.includes(s.pos[def.axis])
      ? STICKER_AT.get(keyOf(rotVec(s.pos, def.axis, quarters), rotVec(s.n, def.axis, quarters)))
      : s.i;
  }
  PERMS[base] = perm;
}

// ---------- notation ----------
const MOVE_RE = /^([URFDLBMESxyzurfdlb])(w?)(\d*)(['’′]?)\d*$/;

function parseMove(token) {
  const m = MOVE_RE.exec(token.trim());
  if (!m) return null;
  let base = m[1];
  if (m[2] === 'w') {
    if (!'URFDLB'.includes(base)) return null;
    base = base.toLowerCase(); // Rw is r
  }
  let n = m[3] ? parseInt(m[3], 10) : 1;
  if (m[4]) n = -n;
  n = ((n % 4) + 4) % 4;
  if (n === 0) return null;
  return { base, amount: n === 3 ? -1 : n };
}

export function parseAlg(text) {
  if (!text) return [];
  return text
    .replace(/[()[\]{},]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(parseMove)
    .filter(Boolean);
}

export const fmtMove = (m) => m.base + (m.amount === 2 ? '2' : m.amount === -1 ? "'" : '');
export const fmtAlg = (moves) => moves.map(fmtMove).join(' ');
export const invertMove = (m) => ({ base: m.base, amount: m.amount === 2 ? 2 : -m.amount });
export const sameMove = (a, b) => a && b && a.base === b.base && a.amount === b.amount;

// Merge consecutive turns of the same layer (R R' cancels, R R becomes R2).
export function simplify(moves) {
  const out = [];
  for (const m of moves) {
    const last = out[out.length - 1];
    if (last && last.base === m.base) {
      const q = ((((last.amount === -1 ? 3 : last.amount) + (m.amount === -1 ? 3 : m.amount)) % 4) + 4) % 4;
      out.pop();
      if (q) out.push({ base: m.base, amount: q === 3 ? -1 : q });
    } else out.push({ ...m });
  }
  return out;
}

export class CubeModel {
  constructor() {
    this.c = new Uint8Array(54);
    this.reset();
  }
  reset() {
    for (let i = 0; i < 54; i++) this.c[i] = STICKERS[i].face;
    return this;
  }
  clone() {
    const m = new CubeModel();
    m.c.set(this.c);
    return m;
  }
  apply(move) {
    const perm = PERMS[move.base];
    const turns = move.amount === 2 ? 2 : move.amount === 1 ? 1 : 3;
    for (let t = 0; t < turns; t++) {
      const next = new Uint8Array(54);
      for (let i = 0; i < 54; i++) next[perm[i]] = this.c[i];
      this.c = next;
    }
    return this;
  }
  applyAlg(moves) {
    for (const m of moves) this.apply(m);
    return this;
  }
  isSolved() {
    for (let f = 0; f < 6; f++) {
      const o = f * 9;
      for (let i = 1; i < 9; i++) if (this.c[o + i] !== this.c[o]) return false;
    }
    return true;
  }
  // Colours named by the face whose centre carries them, so slices and rotations still read correctly.
  facelets() {
    const name = [];
    for (let f = 0; f < 6; f++) name[this.c[f * 9 + 4]] = FACES[f];
    return Array.from(this.c, (c) => name[c]).join('');
  }
  setFacelets(str) {
    for (let i = 0; i < 54; i++) this.c[i] = FACE_INDEX[str[i]];
    return this;
  }
  equals(other) {
    for (let i = 0; i < 54; i++) if (this.c[i] !== other.c[i]) return false;
    return true;
  }
  pieceSolved(cubie) {
    for (const s of cubie.stickers) if (this.c[s] !== this.c[STICKERS[s].face * 9 + 4]) return false;
    return true;
  }
  stickerAt(pos, normal) {
    return this.c[STICKER_AT.get(keyOf(pos, normal))];
  }
}

// Index of the sticker at a cubie position facing a given way.
export function stickerIndexAt(pos, normal) {
  return STICKER_AT.get(keyOf(pos, normal));
}
