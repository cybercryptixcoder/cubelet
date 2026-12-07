// Core logic: the cube model, scramble generation, padding and scramble keys.  Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CubeModel, parseAlg, fmtAlg, invertMove } from '../src/cube/model.js';
import { MODES, generate, padScramble, seeded } from '../src/cube/scrambles.js';
import { solve } from '../src/cube/solver.js';
import { newKey, keyLength, keyLengthCode, keyRandom, normalizeKey } from '../src/keys.js';

const PAD_LENGTHS = [0, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200];
const facelets = (moves) => new CubeModel().applyAlg(moves).facelets();

test('a sequence followed by its inverse returns to solved', () => {
  const moves = parseAlg("R U R' U' F2 D' L B2 M E' S x y' z2 Rw u'");
  const m = new CubeModel().applyAlg(moves);
  assert.equal(m.isSolved(), false);
  m.applyAlg(moves.slice().reverse().map(invertMove));
  assert.equal(m.isSolved(), true);
});

test('four quarter turns of any face are the identity; notation round-trips', () => {
  for (const f of 'URFDLB') {
    const m = new CubeModel().applyAlg(parseAlg(`${f} ${f} ${f} ${f}`));
    assert.equal(m.isSolved(), true, f);
  }
  assert.equal(fmtAlg(parseAlg("R U2 F' x")), "R U2 F' x");
});

test('the solver solves random positions in at most 21 moves', () => {
  const rng = seeded(42);
  for (let i = 0; i < 10; i++) {
    const scramble = generate('random-moves', { length: 30, rng }).moves;
    const m = new CubeModel().applyAlg(scramble);
    const sol = solve(m.facelets());
    assert.ok(sol.length <= 21);
    assert.equal(m.applyAlg(sol).isSolved(), true);
  }
});

test('every scramble type builds a non-empty sequence in standard notation', () => {
  for (const mode of MODES) {
    const { moves } = generate(mode.id, { rng: seeded(7) });
    assert.ok(moves.length > 0, mode.id);
    assert.equal(fmtAlg(parseAlg(fmtAlg(moves))), fmtAlg(moves), mode.id);
  }
});

test('padding lengthens a scramble but keeps the position', () => {
  const rng = seeded(3);
  const base = generate('random-state', { rng }).moves;
  for (const length of [30, 60, 100]) {
    const padded = padScramble(base, length, seeded(length));
    assert.equal(facelets(padded), facelets(base));
    assert.ok(padded.length >= length - 4 && padded.length <= length + 4, `${padded.length} vs ${length}`);
  }
});

test('the same key builds the same scramble; different keys differ', () => {
  const build = (key) =>
    fmtAlg(generate('random-state', { length: keyLength(key, PAD_LENGTHS), rng: keyRandom(key) }).moves);
  assert.equal(build('k7m2p'), build('k7m2p'));
  assert.notEqual(build('k7m2p'), build('k7m2q'));
});

test('a sixth key character carries the scramble length', () => {
  const key = newKey(keyLengthCode(PAD_LENGTHS.indexOf(40)));
  assert.equal(key.length, 6);
  assert.equal(keyLength(key, PAD_LENGTHS), 40);
  assert.equal(keyLength(key.slice(0, 5), PAD_LENGTHS), 0);
  assert.equal(normalizeKey(' K7-M2P '), 'k7m2p');
});
