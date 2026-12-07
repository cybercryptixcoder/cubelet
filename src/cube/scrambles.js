// Scramble types. Random-state scrambles build a uniformly random position on the cubie level, then
// let the two-phase solver find a short sequence that reaches it from solved. Practice drills
// randomise only some pieces. Patterns are fixed sequences.
import { CubeModel, CUBIES, parseAlg, stickerIndexAt, simplify } from './model.js';
import { solve } from './solver.js';

export function cryptoRandom() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
}

// mulberry32, for reproducible scrambles (tests, previews, shared keys).
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rng, n) => Math.floor(rng() * n);

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function parity(perm) {
  let p = 0;
  for (let i = 0; i < perm.length; i++) for (let j = i + 1; j < perm.length; j++) if (perm[i] > perm[j]) p ^= 1;
  return p;
}

// ---------- cubie level (Kociemba's corner and edge numbering) ----------
const U = (n) => n - 1,
  R = (n) => 9 + n - 1,
  F = (n) => 18 + n - 1;
const D = (n) => 27 + n - 1,
  L = (n) => 36 + n - 1,
  B = (n) => 45 + n - 1;
const CORNER_FACELETS = [
  [U(9), R(1), F(3)],
  [U(7), F(1), L(3)],
  [U(1), L(1), B(3)],
  [U(3), B(1), R(3)],
  [D(3), F(9), R(7)],
  [D(1), L(9), F(7)],
  [D(7), B(9), L(7)],
  [D(9), R(9), B(7)],
];
const EDGE_FACELETS = [
  [U(6), R(2)],
  [U(8), F(2)],
  [U(4), L(2)],
  [U(2), B(2)],
  [D(6), R(8)],
  [D(2), F(8)],
  [D(4), L(8)],
  [D(8), B(8)],
  [F(6), R(4)],
  [F(4), L(6)],
  [B(6), L(4)],
  [B(4), R(6)],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets({ cp, co, ep, eo }) {
  const f = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'.split('');
  for (let i = 0; i < 8; i++)
    for (let k = 0; k < 3; k++) f[CORNER_FACELETS[i][(k + co[i]) % 3]] = CORNER_COLORS[cp[i]][k];
  for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) f[EDGE_FACELETS[i][(k + eo[i]) % 2]] = EDGE_COLORS[ep[i]][k];
  return f.join('');
}

const solvedCubies = () => ({
  cp: [0, 1, 2, 3, 4, 5, 6, 7],
  co: Array(8).fill(0),
  ep: [...Array(12).keys()],
  eo: Array(12).fill(0),
});

// Randomise the chosen pieces (positions, and orientations unless told not to), keeping the state
// solvable: orientations sum correctly, and corner and edge permutation parities match.
function scrambleSubset(s, { corners = [], edges = [], cornerOri = true, edgeOri = true }, rng) {
  const cs = shuffle(
    corners.map((i) => s.cp[i]),
    rng,
  );
  corners.forEach((i, k) => (s.cp[i] = cs[k]));
  const es = shuffle(
    edges.map((i) => s.ep[i]),
    rng,
  );
  edges.forEach((i, k) => (s.ep[i] = es[k]));
  if (cornerOri && corners.length) {
    let sum = 0;
    corners.forEach((i, k) => {
      if (k < corners.length - 1) {
        s.co[i] = randInt(rng, 3);
        sum += s.co[i];
      } else s.co[i] = (3 - (sum % 3)) % 3;
    });
  }
  if (edgeOri && edges.length) {
    let sum = 0;
    edges.forEach((i, k) => {
      if (k < edges.length - 1) {
        s.eo[i] = randInt(rng, 2);
        sum += s.eo[i];
      } else s.eo[i] = sum % 2;
    });
  }
  if (parity(s.cp) !== parity(s.ep)) {
    if (edges.length >= 2) [s.ep[edges[0]], s.ep[edges[1]]] = [s.ep[edges[1]], s.ep[edges[0]]];
    else if (corners.length >= 2) [s.cp[corners[0]], s.cp[corners[1]]] = [s.cp[corners[1]], s.cp[corners[0]]];
  }
  return s;
}

const ALL_CORNERS = [0, 1, 2, 3, 4, 5, 6, 7];
const ALL_EDGES = [...Array(12).keys()];
const D_CORNERS = [4, 5, 6, 7];
const D_EDGES = [4, 5, 6, 7];
const NON_CROSS_EDGES = [4, 5, 6, 7, 8, 9, 10, 11]; // the U cross stays (shown as white on D after z2)

function modelOf(s) {
  return new CubeModel().setFacelets(toFacelets(s));
}

// True if some D turn (including none) solves the cube: a drill that is really a skip.
function solvedByD(model, face) {
  for (let i = 0; i < 4; i++) {
    if (model.isSolved()) return true;
    model.apply({ base: face, amount: 1 });
  }
  return false;
}

// ---------- luck: pieces already home, and corner-edge pairs already joined ----------
const CORNER_PIECES = CUBIES.filter((c) => c.stickers.length === 3);
const EDGE_PIECES = CUBIES.filter((c) => c.stickers.length === 2);
const PAIRS = [];
for (const c of CORNER_PIECES) {
  for (const e of EDGE_PIECES) {
    const diff = [0, 1, 2].filter((k) => c.pos[k] !== e.pos[k]);
    if (diff.length === 1 && e.pos[diff[0]] === 0) {
      const shared = [0, 1, 2]
        .filter((k) => e.pos[k] !== 0)
        .map((k) => {
          const n = [0, 0, 0];
          n[k] = e.pos[k];
          return n;
        });
      PAIRS.push({ c: c.pos, e: e.pos, shared });
    }
  }
}

export function luckReport(model) {
  let solvedPieces = 0;
  for (const c of CUBIES) if (c.stickers.length > 1 && model.pieceSolved(c)) solvedPieces++;
  let pairs = 0;
  for (const p of PAIRS)
    if (p.shared.every((n) => model.c[stickerIndexAt(p.c, n)] === model.c[stickerIndexAt(p.e, n)])) pairs++;
  return { solvedPieces, pairs };
}

// The scramble for a cubie state: the solver's inverse solution, checked against the state.
function scrambleFor(s) {
  const target = toFacelets(s);
  const moves = solve(target, { inverse: true });
  if (new CubeModel().applyAlg(moves).facelets() !== target) throw new Error('Scramble verification failed');
  return moves;
}

// ---------- turn-by-turn scrambles ----------
const AXIS_OF = { U: 1, D: 1, R: 0, L: 0, F: 2, B: 2 };
const FACE_ORDER = 'URFDLB';

// No face twice in a row, opposite faces in a fixed order, and never three turns on one axis.
export function randomMoves(len, faces, rng = cryptoRandom) {
  const out = [];
  let guard = 0;
  while (out.length < len && guard++ < len * 50) {
    const f = faces[randInt(rng, faces.length)];
    const a = out[out.length - 1],
      b = out[out.length - 2];
    if (a && a.base === f) continue;
    if (
      a &&
      AXIS_OF[a.base] === AXIS_OF[f] &&
      (FACE_ORDER.indexOf(f) < FACE_ORDER.indexOf(a.base) || (b && AXIS_OF[b.base] === AXIS_OF[f]))
    )
      continue;
    out.push({ base: f, amount: [1, 2, -1][randInt(rng, 3)] });
  }
  return out;
}

// ---------- patterns ----------
export const PATTERNS = [
  { id: 'checkerboard', name: 'Checkerboard', blurb: 'An X on every face. Six half turns.', alg: 'M2 E2 S2' },
  { id: 'cross', name: 'Crosses', blurb: 'A plus sign on every face.', alg: "U F B' L2 U2 L2 F' B U2 L2 U" },
  {
    id: 'six-spots',
    name: 'Six spots',
    blurb: 'Every centre swapped for a neighbour colour.',
    alg: "U D' R L' F B' U D'",
  },
  {
    id: 'four-spots',
    name: 'Four spots',
    blurb: 'Spots on four faces, two faces untouched.',
    alg: "F2 B2 U D' R2 L2 U D'",
  },
  {
    id: 'cube-in-cube',
    name: 'Cube in a cube',
    blurb: 'A small cube tucked into a corner.',
    alg: "F L F U' R U F2 L2 U' L' B D' B' L2 U",
  },
  {
    id: 'cube-in-cube-in-cube',
    name: 'Cube in a cube in a cube',
    blurb: 'Nested three deep.',
    alg: "U' L' U' F' R2 B' R F U B2 U B' L U' F U R F'",
  },
  {
    id: 'superflip',
    name: 'Superflip',
    blurb: 'Every edge flipped in place.',
    alg: "R L U2 F U' D F2 R2 B2 L U2 F' B' U R2 D F2 U R2 U",
  },
  {
    id: 'anaconda',
    name: 'Anaconda',
    blurb: 'A snake coiled around the cube.',
    alg: "L U B' U' R L' B R' F B' D R D' F'",
  },
  { id: 'python', name: 'Python', blurb: 'A longer, lazier snake.', alg: "F2 R' B' U R' L F' L F' B D' R B L2" },
  {
    id: 'black-mamba',
    name: 'Black mamba',
    blurb: 'A snake that zig-zags through the corners.',
    alg: "R D L F' R L' D R' U D' B U' R' D'",
  },
  {
    id: 'green-mamba',
    name: 'Green mamba',
    blurb: 'The mamba, wound the other way.',
    alg: "R D R F R' F' B D R' U' B' U D2",
  },
  {
    id: 'twister',
    name: 'Twister',
    blurb: 'A band that twists around the middle.',
    alg: "F R' U L F' L' F U' R U L' U' L F'",
  },
  {
    id: 'vertical-stripes',
    name: 'Vertical stripes',
    blurb: 'Stripes running top to bottom.',
    alg: "F U F R L2 B D' R D2 L D' B R2 L F U F",
  },
  {
    id: 'wire',
    name: 'Wire',
    blurb: 'A thin wire looping around four faces.',
    alg: 'R L F B R L F B R L F B R2 B2 L2 R2 B2 L2',
  },
  { id: 'tetris', name: 'Tetris', blurb: 'Interlocking blocks on every face.', alg: "L R F B U' D' L' R'" },
  {
    id: 'plus-minus',
    name: 'Plus minus',
    blurb: 'Pluses front and back, bars on the sides.',
    alg: 'U2 R2 L2 U2 R2 L2',
  },
  {
    id: 'kilt',
    name: 'Kilt',
    blurb: 'Tartan-like bands on the sides.',
    alg: "U' R2 L2 F2 B2 U' R L F B' U F2 D2 R2 L2 F2 U2 F2 U' F2",
  },
  {
    id: 'exchanged-peaks',
    name: 'Exchanged peaks',
    blurb: 'Pointed peaks trading places.',
    alg: "F2 R2 D R2 U D F2 D' R' D' F L2 F' D R U'",
  },
  {
    id: 'spiral',
    name: 'Spiral',
    blurb: 'A pinwheel curling out of each face.',
    alg: "L' B' D U R U' R' D2 R2 D L D' L' R' F U",
  },
  {
    id: 'flipped-tips',
    name: 'Flipped tips',
    blurb: 'Corner tips turned inside out.',
    alg: "U B D' F2 D B' U' R2 D F2 D' R2 D F2 D' R2",
  },
];

// length: false for state-based modes (length then means padding, see generate). flip: the cube is
// turned over after the scramble so the drilled layer faces up.
export const MODES = [
  {
    id: 'random-state',
    group: 'scrambles',
    name: 'Random state',
    blurb: 'A uniformly random position, solved and inverted. The official WCA method; usually 18–20 moves.',
    length: false,
    generate(rng) {
      return { moves: scrambleFor(scrambleSubset(solvedCubies(), { corners: ALL_CORNERS, edges: ALL_EDGES }, rng)) };
    },
  },
  {
    id: 'random-moves',
    group: 'scrambles',
    name: 'Random moves',
    blurb: 'Classic turn-by-turn scramble. No immediate cancellations. You choose the length.',
    length: { min: 5, max: 200, def: 25 },
    generate(rng, len) {
      return { moves: randomMoves(len, 'URFDLB', rng) };
    },
  },
  {
    id: 'no-luck',
    group: 'practice',
    name: 'No lucky starts',
    blurb:
      'Random state with nothing pre-solved: no piece already home, no corner–edge pair already joined. Every step is earned.',
    length: false,
    generate(rng) {
      for (let i = 0; i < 400; i++) {
        const s = scrambleSubset(solvedCubies(), { corners: ALL_CORNERS, edges: ALL_EDGES }, rng);
        const luck = luckReport(modelOf(s));
        if (luck.solvedPieces === 0 && luck.pairs === 0) return { moves: scrambleFor(s) };
      }
      throw new Error('No-luck search exhausted');
    },
  },
  {
    id: 'cross-solved',
    group: 'practice',
    name: 'Cross solved',
    blurb: 'White cross already done; corners and the rest scrambled. Drills F2L into the last layer.',
    length: false,
    flip: 'z2',
    generate(rng) {
      const s = scrambleSubset(solvedCubies(), { corners: ALL_CORNERS, edges: NON_CROSS_EDGES }, rng);
      return { moves: scrambleFor(s) };
    },
  },
  {
    id: 'last-layer',
    group: 'practice',
    name: 'Last layer',
    blurb: 'First two layers solved, the yellow layer fully random. OLL then PLL, never a skip.',
    length: false,
    flip: 'z2',
    generate(rng) {
      for (;;) {
        const s = scrambleSubset(solvedCubies(), { corners: D_CORNERS, edges: D_EDGES }, rng);
        if (!solvedByD(modelOf(s), 'D')) return { moves: scrambleFor(s) };
      }
    },
  },
  {
    id: 'pll',
    group: 'practice',
    name: 'PLL',
    blurb: 'Yellow face already oriented; only the permutation is left. One of the 21 cases.',
    length: false,
    flip: 'z2',
    generate(rng) {
      for (;;) {
        const s = scrambleSubset(
          solvedCubies(),
          { corners: D_CORNERS, edges: D_EDGES, cornerOri: false, edgeOri: false },
          rng,
        );
        if (!solvedByD(modelOf(s), 'D')) return { moves: scrambleFor(s) };
      }
    },
  },
  {
    id: 'edges-only',
    group: 'practice',
    name: 'Edges only',
    blurb: 'Corners untouched, all twelve edges scrambled. For blindfolded edge practice.',
    length: false,
    generate(rng) {
      for (;;) {
        const s = scrambleSubset(solvedCubies(), { edges: ALL_EDGES }, rng);
        if (parity(s.ep)) [s.ep[0], s.ep[1]] = [s.ep[1], s.ep[0]]; // corners can't absorb the parity
        if (!modelOf(s).isSolved()) return { moves: scrambleFor(s) };
      }
    },
  },
  {
    id: 'corners-only',
    group: 'practice',
    name: 'Corners only',
    blurb: 'Edges untouched, all eight corners scrambled. For blindfolded corner practice.',
    length: false,
    generate(rng) {
      for (;;) {
        const s = scrambleSubset(solvedCubies(), { corners: ALL_CORNERS }, rng);
        if (parity(s.cp)) [s.cp[0], s.cp[1]] = [s.cp[1], s.cp[0]];
        if (!modelOf(s).isSolved()) return { moves: scrambleFor(s) };
      }
    },
  },
  {
    id: 'two-gen',
    group: 'practice',
    name: '⟨R, U⟩ only',
    blurb: 'Nothing but R and U turns. Builds finger-trick fluency for the moves you use most.',
    length: { min: 5, max: 200, def: 20 },
    generate(rng, len) {
      return { moves: randomMoves(len, 'RU', rng) };
    },
  },
  {
    id: 'superflip',
    group: 'hardest',
    name: 'Superflip',
    blurb: 'Every edge flipped. Even a perfect solve needs 20 moves, the most any position requires (God’s number).',
    length: false,
    generate() {
      return { moves: parseAlg("R L U2 F U' D F2 R2 B2 L U2 F' B' U R2 D F2 U R2 U") };
    },
  },
  {
    id: 'superflip-fourspot',
    group: 'hardest',
    name: 'Superflip + four spot',
    blurb: 'The only known position needing 26 quarter turns, the maximum when half turns count as two.',
    length: false,
    generate() {
      return { moves: parseAlg("R2 D2 B U2 F L2 R2 F L2 F L' R D F2 L2 B' F' U2 R' D' U'") };
    },
  },
  ...PATTERNS.map((p) => ({
    id: 'pattern:' + p.id,
    group: 'patterns',
    name: p.name,
    blurb: p.blurb,
    length: false,
    pattern: true,
    generate() {
      return { moves: parseAlg(p.alg) };
    },
  })),
];

export const MODE_GROUPS = [
  { id: 'scrambles', name: 'Scrambles' },
  { id: 'practice', name: 'Practice' },
  { id: 'hardest', name: 'Farthest from solved' },
  { id: 'patterns', name: 'Patterns' },
];

export const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];

// length: for turn-by-turn modes, the number of moves. For every other mode, a target length: the
// scramble is padded to about that many moves while reaching exactly the same position.
export function generate(modeId, { length, rng = cryptoRandom } = {}) {
  const mode = modeById(modeId);
  const len = mode.length ? Math.max(mode.length.min, Math.min(mode.length.max, length || mode.length.def)) : undefined;
  const res = mode.generate(rng, len);
  if (!mode.length && length && length > res.moves.length + 2)
    return { ...res, moves: padScramble(res.moves, length, rng), padded: true, mode };
  return { ...res, mode };
}

// Lengthen a scramble without changing where it lands: a random prefix P (about length - 20 moves),
// then the shortest bridge M from P's state to the target, so P + M reaches exactly the same
// position. The final state is as random as before; the sequence is simply longer.
const OPP = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
export function padScramble(moves, length, rng = cryptoRandom) {
  const target = new CubeModel().applyAlg(moves);
  const key = String(target.facelets());
  const faceOnly = moves.every((m) => 'URFDLB'.includes(m.base));
  const sB = faceOnly ? moves : solve(target.facelets(), { inverse: true });
  const inv = (a) =>
    a
      .slice()
      .reverse()
      .map((m) => ({ base: m.base, amount: m.amount === 2 ? 2 : -m.amount }));
  let best = moves,
    extra = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const P = [];
    while (P.length < length - 20 + extra) {
      const f = 'URFDLB'[Math.floor(rng() * 6)];
      const a = P[P.length - 1],
        b = P[P.length - 2];
      if (a && (a.base === f || (a.base === OPP[f] && b && b.base === f))) continue;
      P.push({ base: f, amount: [1, 2, -1][Math.floor(rng() * 3)] });
    }
    const S = new CubeModel().applyAlg(inv(P)).applyAlg(sB);
    const M = solve(S.facelets(), { inverse: true });
    const out = simplify([...P, ...M]);
    if (String(new CubeModel().applyAlg(out).facelets()) !== key) continue;
    if (Math.abs(out.length - length) < Math.abs(best.length - length)) best = out;
    if (Math.abs(out.length - length) <= 3) return out;
    extra += length - out.length;
  }
  return best;
}
