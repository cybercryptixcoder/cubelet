// Small deterministic random helpers shared by the scrambles, the procedural textures and the audio.

// mulberry32: a fast seeded generator returning floats in [0, 1).
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Periodic value noise: tiles seamlessly with the given lattice periods.
export function noise2D(seed, px, py) {
  const r = rng(seed);
  const g = new Float32Array(px * py);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    const fx = x - xi,
      fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    const X0 = ((xi % px) + px) % px,
      X1 = (X0 + 1) % px;
    const Y0 = ((yi % py) + py) % py,
      Y1 = (Y0 + 1) % py;
    const a = g[Y0 * px + X0],
      b = g[Y0 * px + X1],
      c = g[Y1 * px + X0],
      d = g[Y1 * px + X1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
