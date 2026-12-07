// Two-phase solving with min2phase (Chen Shuang's port of Kociemba's algorithm, MIT).
// The tables take about a quarter of a second to build, so they are built once, on first use.
import min2phase from 'min2phase.js';
import { parseAlg } from './model.js';

let ready = false;
let search = null;

export function initSolver() {
  if (ready) return;
  min2phase.initFull();
  search = new min2phase.Search();
  ready = true;
}

// facelets: a 54-letter URFDLB string. With inverse, returns the scramble that reaches this state
// from solved rather than the solution. A first pass finds any solution of at most 21 moves; if that
// is longer than target, a bounded second search (probe nodes) tries for a shorter one.
export function solve(facelets, { inverse = false, target = 20, probe = 6000 } = {}) {
  initSolver();
  const flags = inverse ? min2phase.INVERSE_SOLUTION : 0;
  let s = search.solution(facelets, 21, 1e9, 0, flags);
  if (s.startsWith('Error')) throw new Error(`Solver: ${s}`);
  if (parseAlg(s).length > target) {
    const better = search.solution(facelets, target, probe, 0, flags);
    if (!better.startsWith('Error')) s = better;
  }
  return parseAlg(s);
}
