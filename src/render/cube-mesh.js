// The 3D cube, built the way a stickerless speedcube is (dimensions in px at 160 px per tile):
//   - every face is 9 tiles, 160 px square and 20 px deep, butted together with no gap;
//   - corner radii: 5 px on outer corners, 40 px on the inner corners of edge tiles and all corners of
//     the centre tile, so edges read as U-shapes and the centre as a soft round;
//   - each tile's own edges roll 10 px (to 45 degrees), and the cube's 12 outer edges roll 20 px;
//     where both apply, whichever drops more wins, which keeps crisp points where tiles meet;
//   - each piece is a solid: its tiles sit on a dark inner body, so turning layers show solid walls.
// It is lit by its own environment: one large soft light over an ambient that runs from the colour
// below the cube to the colour above it, set per scene. The room's own lights barely touch it.
import * as THREE from 'three';
import { MOVE_DEFS, FACE_FRAMES as STICKER_FRAMES, rotVec } from '../cube/model.js';
import { rng } from '../lib/random.js';

// URFDLB, vivid.
export const FACE_HEX = ['#F7F8FA', '#EE2B30', '#00C26B', '#FFD81F', '#FF7A12', '#1F6FEA'];
export const FACE_CSS = FACE_HEX; // the same array: recolouring the cube (wood) recolours the interface
export const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
// Per-cube white balance, and how much the room's direct lights reach the cube (0: only its own light).
export const CUBE_WB = { value: new THREE.Vector3(1, 1, 1) };
export const CUBE_LIGHT = { direct: { value: 0 }, mats: [], detail: null };

const PX = 1 / 160;
const DEPTH = 20 * PX,
  R_MIN = 5 * PX,
  R_BIG = 40 * PX,
  R_TILE = 10 * PX,
  R_GLOBAL = 20 * PX;
const FACE_D = 1.5,
  FACE_OFF = FACE_D - DEPTH;
const BODY_HEX = '#111113';

// Face frames in the order tiles are built: +x, -x, +y, -y, +z, -z (n: normal, r: right, u: up).
const FRAMES = [
  { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
  { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
  { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
  { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
  { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
  { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
];
const GROUP_TO_FACE = [1, 4, 0, 3, 2, 5]; // +x→R, -x→L, +y→U, -y→D, +z→F, -z→B

// Patch a material so the cube answers only to its own light: the room's direct light is scaled by
// CUBE_LIGHT.direct and white-balanced by CUBE_WB. With ao, the tile shapes' baked occlusion (aAO)
// dims scattered light in the grooves.
export function balanced(mat, { ao = false } = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWB = CUBE_WB;
    shader.uniforms.uDirect = CUBE_LIGHT.direct;
    let f = shader.fragmentShader;
    f = f.replace('#include <lights_fragment_end>', 'irradiance *= uDirect;\n#include <lights_fragment_end>');
    f = f.replace(
      'vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;',
      'vec3 totalDiffuse = reflectedLight.directDiffuse * uDirect * uWB + reflectedLight.indirectDiffuse;',
    );
    f = f.replace(
      'vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
      'vec3 totalSpecular = reflectedLight.directSpecular * uDirect * uWB + reflectedLight.indirectSpecular;',
    );
    if (ao) {
      shader.vertexShader =
        'attribute float aAO;\nvarying float vAO;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAO = aAO;');
      f =
        'varying float vAO;\n' +
        f.replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vAO;\nreflectedLight.indirectSpecular *= mix(1.0, vAO, 0.9);\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect *= mix(1.0, vAO, 0.9);\n#endif',
        );
    }
    shader.fragmentShader = 'uniform vec3 uWB;\nuniform float uDirect;\n' + f;
    mat.userData.balanced =
      f.includes('directDiffuse * uDirect') && f.includes('irradiance *= uDirect') && (!ao || f.includes('*= vAO'));
  };
  mat.customProgramCacheKey = () => (ao ? 'cube-lit-ao' : 'cube-lit');
  CUBE_LIGHT.mats.push(mat);
  return mat;
}

// The cube's light: one large soft source over an ambient surround that runs from the colour below the
// cube to the colour above it. With a wallpaper, the picture itself also sits behind the cube (its
// highlights boosted), so the sun or glow in the image shows up as rim light on the edges. With
// detail (the wood), a photographed studio, tinted the same way, gives the lacquer something real to
// reflect.
const ENV_ARGS = new WeakMap(),
  DETAIL_ENVS = new WeakMap();
export function makeCubeEnv(renderer, opts = {}) {
  const {
    key = [-5, 22, 26],
    color = '#ffffff',
    power = 3.0,
    size = 44,
    ambient = '#c0c5cc',
    top,
    bottom,
    image,
    at = { u: 0.5, v: 0.5 },
    detail,
  } = opts;
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const amb = new THREE.Color(ambient);
  const lo = bottom ? new THREE.Color(bottom) : amb.clone().multiplyScalar(0.58);
  const hi = top ? new THREE.Color(top) : amb.clone().multiplyScalar(1.18);
  const shell = new THREE.BoxGeometry(90, 90, 90, 1, 12, 1);
  const sp = shell.attributes.position,
    cols = [],
    cc = new THREE.Color();
  for (let i = 0; i < sp.count; i++) {
    const t = sp.getY(i) / 90 + 0.5;
    cc.copy(lo).lerp(hi, t * t * (3 - 2 * t));
    cols.push(cc.r, cc.g, cc.b);
  }
  shell.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  sc.add(new THREE.Mesh(shell, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  let imgTex = null;
  if (image) {
    imgTex = new THREE.Texture(image);
    imgTex.colorSpace = THREE.SRGBColorSpace;
    imgTex.needsUpdate = true;
    const W = 120,
      H = W / (image.width / image.height);
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: imgTex } },
        vertexShader:
          'varying vec2 vUv;\nvoid main() {\nvUv = uv;\ngl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
        fragmentShader:
          'uniform sampler2D map;\nvarying vec2 vUv;\nvoid main() {\nvec3 c = texture2D(map, vUv).rgb;\nfloat l = dot(c, vec3(0.2126, 0.7152, 0.0722));\nc *= 0.85 * (1.0 + 5.0 * smoothstep(0.5, 0.95, l));\ngl_FragColor = vec4(c, 1.0);\n}',
        side: THREE.DoubleSide,
      }),
    );
    panel.position.set(-(at.u - 0.5) * W, (at.v - 0.5) * H, -42);
    sc.add(panel);
  }
  let detailTex = null;
  if (detail) {
    detailTex = new THREE.Texture(detail.image);
    detailTex.colorSpace = THREE.SRGBColorSpace;
    detailTex.needsUpdate = true;
    const sg = new THREE.SphereGeometry(44, 64, 32),
      spp = sg.attributes.position,
      dc = [],
      dcc = new THREE.Color();
    for (let i = 0; i < spp.count; i++) {
      const t = spp.getY(i) / 88 + 0.5;
      dcc
        .copy(lo)
        .lerp(hi, t * t * (3 - 2 * t))
        .multiplyScalar(detail.gain);
      dc.push(dcc.r, dcc.g, dcc.b);
    }
    sg.setAttribute('color', new THREE.Float32BufferAttribute(dc, 3));
    sc.add(
      new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: detailTex, vertexColors: true, side: THREE.BackSide })),
    );
  }
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(size / 2, 64),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
  );
  disc.position.set(key[0], key[1], key[2]).setLength(36);
  disc.lookAt(0, 0, 0);
  sc.add(disc);
  const tex = pm.fromScene(sc, 0.03).texture;
  pm.dispose();
  if (imgTex) imgTex.dispose();
  if (detailTex) detailTex.dispose();
  ENV_ARGS.set(tex, [renderer, opts]);
  return tex;
}

// Read a background picture: where its light is (relative to where the cube floats), what colour it
// is, and the colours above and below the cube. Returns options for makeCubeEnv.
export function lightFromImage(img, at = { u: 0.5, v: 0.5 }) {
  const W = 64,
    H = Math.max(8, Math.round((64 * img.height) / img.width));
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const N = W * H,
    lum = new Float32Array(N);
  const top = [0, 0, 0, 0],
    bot = [0, 0, 0, 0];
  let mean = 0;
  for (let i = 0; i < N; i++) {
    const r = d[i * 4] / 255,
      gg = d[i * 4 + 1] / 255,
      b = d[i * 4 + 2] / 255;
    lum[i] = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    mean += lum[i] / N;
    const y = Math.floor(i / W) / H;
    const acc = y < 0.45 ? top : y > 0.55 ? bot : null;
    if (acc) {
      acc[0] += r;
      acc[1] += gg;
      acc[2] += b;
      acc[3]++;
    }
  }
  // The brightest 3% of the picture: where it is, and what colour.
  const thr = Float32Array.from(lum).sort()[Math.floor(N * 0.97)];
  let sx = 0,
    sy = 0,
    ws = 0;
  const kc = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    if (lum[i] < thr) continue;
    const w = lum[i] - thr + 0.02;
    sx += ((i % W) / W) * w;
    sy += (Math.floor(i / W) / H) * w;
    for (let k = 0; k < 3; k++) kc[k] += (d[i * 4 + k] / 255) * w;
    ws += w;
  }
  const su = sx / ws,
    sv = sy / ws,
    contrast = thr - mean;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hex = (c) =>
    '#' +
    c
      .map((v) =>
        Math.round(clamp(v, 0, 1) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const avg = (a) => [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
  const fit = (c, lo, hi) => {
    const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const k = l > 0 ? clamp(l, lo, hi) / l : 1;
    return c.map((v) => v * k);
  };
  // Light colour: the bright region's hue, eased toward white so it tints rather than paints.
  const m = Math.max(...kc) || 1;
  const color = kc.map((v) => (v / m) * 0.65 + 0.35);
  // Light position: on the side and at the height of the picture's light, kept in front of the cube so
  // the faces you see are lit; the picture behind supplies the true back and rim light.
  let key = [-4, 24, 24];
  if (contrast > 0.1) {
    const dx = su - at.u,
      dy = at.v - sv;
    key = [clamp(dx * 2.4, -1.1, 1.1) * 28, clamp(0.45 + dy * 1.6, 0.25, 1.3) * 28, 0.85 * 28];
  }
  return {
    key,
    color: hex(color),
    power: 3.0,
    size: 44,
    top: hex(fit(avg(top), 0.5, 0.82)),
    bottom: hex(fit(avg(bot), 0.32, 0.6)),
    image: img,
    at,
    info: { light: [+su.toFixed(2), +sv.toFixed(2)], contrast: +contrast.toFixed(2) },
  };
}

// Point every cube material at an environment. Materials that want real-world reflection detail
// (userData.detailEnv) get a matching environment built with it; userData.woodBoost brightens them.
export function setCubeEnv(tex, intensity = 1) {
  for (const m of CUBE_LIGHT.mats) {
    let t = tex;
    if (m.userData.detailEnv && CUBE_LIGHT.detail && ENV_ARGS.has(tex)) {
      t = DETAIL_ENVS.get(tex);
      if (!t) {
        const [r, o] = ENV_ARGS.get(tex);
        t = makeCubeEnv(r, { ...o, detail: CUBE_LIGHT.detail });
        DETAIL_ENVS.set(tex, t);
      }
    }
    if (m.envMap !== t) {
      m.envMap = t;
      m.needsUpdate = true;
    }
    m.envMapIntensity = intensity * (m.userData.woodBoost || 1);
  }
}

// One tile, in face coordinates: x, y across the face, z out of it (0 = back, DEPTH = surface).
// posX, posY is the tile's slot on the face (-1, 0, 1), which fixes its corner radii and where the cube's
// outer-edge roll reaches it. Each vertex also gets baked ambient occlusion (aAO): the rolled lip darkens
// as it curves into a groove, and the groove walls fall into shadow toward the bottom.
function tileGeometry(posX, posY, segs = 40) {
  const kind = posX === 0 && posY === 0 ? 'center' : posX === 0 || posY === 0 ? 'edge' : 'corner';
  const inner = (cx, cy) => (posX !== 0 && cx === -Math.sign(posX)) || (posY !== 0 && cy === -Math.sign(posY));
  const rad = (cx, cy) => (kind === 'center' || (kind === 'edge' && inner(cx, cy)) ? R_BIG : R_MIN);
  const rTR = rad(1, 1),
    rTL = rad(-1, 1),
    rBR = rad(1, -1),
    rBL = rad(-1, -1);
  const s = 0.5;
  const geo = new THREE.BoxGeometry(1, 1, DEPTH, segs, segs, 2);
  const pos = geo.attributes.position;
  // Put more vertices near the tile's edges, where the rolls and corners are.
  const warp = (v) => {
    const t = v / s;
    return Math.sign(t) * (1 - Math.pow(1 - Math.abs(t), 1.5)) * s;
  };
  const clamp1 = (v) => Math.min(1, Math.max(-1, v));
  const tileStart = s - R_TILE,
    globalStart = FACE_D - R_GLOBAL;
  const roll = (a, start, R) => {
    const th = ((Math.abs(a) - start) / R) * (Math.PI / 4);
    return [Math.sign(a) * (start + R * Math.sin(th)), R * (1 - Math.cos(th))];
  };
  // Returns [new coordinate, drop, drop caused by the tile's own roll (0 at the cube's outer edge)].
  const axis = (a, off) => {
    let na = a,
      drop = 0,
      tileDrop = 0;
    if (Math.abs(a) > tileStart) [na, drop] = roll(a, tileStart, R_TILE);
    tileDrop = drop;
    const g = a + off;
    if (Math.abs(g) > globalStart) {
      const [ng, dg] = roll(g, globalStart, R_GLOBAL);
      if (dg > drop) {
        na = ng - off;
        drop = dg;
        tileDrop = 0; // the cube's own outer edge: open to the world, not a groove
      }
    }
    return [na, drop, tileDrop];
  };
  const n0 = geo.attributes.normal,
    ao = new Float32Array(pos.count);
  const LIP = R_TILE * (1 - Math.cos(Math.PI / 4));
  for (let i = 0; i < pos.count; i++) {
    let x = warp(pos.getX(i)),
      y = warp(pos.getY(i));
    const z = pos.getZ(i) + DEPTH / 2;
    const nz0 = n0.getZ(i);
    // Round the in-plane corners (each corner quadrant mapped square-to-disc).
    let r = 0,
      cx = 0,
      cy = 0;
    if (x > s - rTR && y > s - rTR) [r, cx, cy] = [rTR, s - rTR, s - rTR];
    else if (x < -s + rTL && y > s - rTL) [r, cx, cy] = [rTL, -s + rTL, s - rTL];
    else if (x > s - rBR && y < -s + rBR) [r, cx, cy] = [rBR, s - rBR, -s + rBR];
    else if (x < -s + rBL && y < -s + rBL) [r, cx, cy] = [rBL, -s + rBL, -s + rBL];
    if (r > 0) {
      const u = clamp1((x - cx) / r),
        v = clamp1((y - cy) / r);
      x = cx + u * Math.sqrt(1 - (v * v) / 2) * r;
      y = cy + v * Math.sqrt(1 - (u * u) / 2) * r;
    }
    // The tile roll and the cube's outer-edge roll; the larger drop wins on each axis.
    const [nx, dx, tx] = axis(x, posX),
      [ny, dy, ty] = axis(y, posY);
    pos.setXYZ(i, nx, ny, z - Math.max(dx, dy));
    const lip = Math.min(1, Math.max(tx, ty) / LIP);
    if (nz0 > 0.5) ao[i] = 1 - 0.42 * Math.pow(lip, 1.4);
    else if (nz0 < -0.5) ao[i] = 0.2;
    else ao[i] = 0.58 - 0.48 * (1 - z / DEPTH);
  }
  geo.computeVertexNormals();
  geo.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
  return geo;
}

// Wood mapping: each face of the solved cube is one square of wood cut into nine, so a tile's texture
// coordinates are its ninth of the face texture, found from its sticker row and column. A solved face
// reads as one board; scrambled pieces carry their patch with them. (Plastic ignores uv.)
function faceUV(geo, frame, pos, face) {
  const uv = geo.attributes.uv;
  const at = STICKER_FRAMES[face].pos;
  let rc = null;
  for (let r = 0; r < 3 && !rc; r++) {
    for (let c = 0; c < 3; c++) {
      const p = at(r, c);
      if (p[0] === pos[0] && p[1] === pos[1] && p[2] === pos[2]) {
        rc = [r, c];
        break;
      }
    }
  }
  const u0 = (rc ? rc[1] : 0) / 3,
    v0 = (rc ? rc[0] : 0) / 3;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 3, v0 + uv.getY(i) / 3);
  uv.needsUpdate = true;
}

const _m = new THREE.Matrix4();
function snapQuaternion(q) {
  _m.makeRotationFromQuaternion(q);
  const e = _m.elements;
  for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] = Math.round(e[i]);
  q.setFromRotationMatrix(_m).normalize();
}

const LAYER_BASE = {
  '0,1': 'R',
  '0,-1': 'L',
  '0,0': 'M',
  '1,1': 'U',
  '1,-1': 'D',
  '1,0': 'E',
  '2,1': 'F',
  '2,-1': 'B',
  '2,0': 'S',
};
export function moveFromLayerTurn(axis, layer, quarters) {
  const base = LAYER_BASE[axis + ',' + layer];
  const k = (((quarters * MOVE_DEFS[base].dir) % 4) + 4) % 4;
  if (!k) return null;
  return { base, amount: k === 3 ? -1 : k };
}
export function quartersOf(move) {
  return MOVE_DEFS[move.base].dir * (move.amount === 2 ? 2 : move.amount);
}

export class Cube3D {
  constructor(parent) {
    this.group = new THREE.Group();
    parent.add(this.group);
    this.pivot = new THREE.Group();
    this.group.add(this.pivot);

    // Matte plastic with a thin, soft clear-coat that catches the single large light.
    const plastic = {
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.5,
      clearcoatRoughness: 0.13,
      specularIntensity: 0.6,
      envMapIntensity: 1,
    };
    this.colorMats = FACE_HEX.map((hex) =>
      balanced(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(hex), ...plastic })),
    );
    this.tileMats = this.colorMats;
    this.internalMat = balanced(new THREE.MeshStandardMaterial({ color: BODY_HEX, roughness: 0.85, metalness: 0 }));
    this.faceLin = FACE_HEX.map((h) => new THREE.Color(h));

    // Nine tile shapes per face (by slot), shared by all six faces.
    const tiles = {};
    const rand = rng(20240928);
    this.tileMeshes = [];
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) tiles[a + ',' + b] = tileGeometry(a, b);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const inset = 0.003;

    this.cubies = [];
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          if (!x && !y && !z) continue;
          const p = [x, y, z];
          const cubie = new THREE.Group();
          cubie.position.set(x, y, z);
          cubie.userData = {
            home: [x, y, z],
            pos: [x, y, z],
            isCubie: true,
            tiles: [],
            hover: 0,
            hoverTarget: 0,
            hoverN: new THREE.Vector3(),
          };
          // The solid inner body: fills the piece's cell up to the back of its tiles.
          const lo = p.map((k) => (k === -1 ? -(FACE_OFF - 1) : -0.5 + inset));
          const hi = p.map((k) => (k === 1 ? FACE_OFF - 1 : 0.5 - inset));
          const body = new THREE.Mesh(
            new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]),
            this.internalMat,
          );
          body.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
          body.castShadow = true;
          cubie.add(body);
          FRAMES.forEach((F, fi) => {
            if (dot(p, F.n) !== 1) return;
            const geo = tiles[dot(p, F.r) + ',' + dot(p, F.u)].clone();
            faceUV(geo, F, p, GROUP_TO_FACE[fi]);
            // Each piece its own slight tone, as separate blocks of wood are (plastic ignores it).
            const tone = 0.93 + rand() * 0.12,
              warm = (rand() - 0.5) * 0.04;
            const tc = new Float32Array(geo.attributes.position.count * 3);
            for (let q = 0; q < tc.length; q += 3) {
              tc[q] = tone * (1 + warm);
              tc[q + 1] = tone;
              tc[q + 2] = tone * (1 - warm);
            }
            geo.setAttribute('color', new THREE.BufferAttribute(tc, 3));
            const tile = new THREE.Mesh(geo, this.colorMats[GROUP_TO_FACE[fi]]);
            tile.userData.face = GROUP_TO_FACE[fi];
            this.tileMeshes.push(tile);
            tile.quaternion.setFromRotationMatrix(
              new THREE.Matrix4().makeBasis(
                new THREE.Vector3(...F.r),
                new THREE.Vector3(...F.u),
                new THREE.Vector3(...F.n),
              ),
            );
            tile.position.set(...F.n).multiplyScalar(FACE_OFF - 1);
            tile.castShadow = true;
            cubie.add(tile);
            cubie.userData.tiles.push({ userData: { face: GROUP_TO_FACE[fi], normal: new THREE.Vector3(...F.n) } });
          });
          this.group.add(cubie);
          this.cubies.push(cubie);
        }
      }
    }
    this.anim = null;
    this.drag = null;
    this.hovered = null;
  }

  // Swap the tiles' surface (plastic or wood): six materials in URFDLB order.
  setFinish(materials) {
    for (const t of this.tileMeshes) t.material = materials[t.userData.face];
  }

  get busy() {
    return !!this.anim || !!this.drag;
  }
  clearHover() {
    this.hovered = null;
  }
  beginLayer(axis, layers) {
    this.pivot.quaternion.identity();
    for (const c of this.cubies) if (layers.includes(Math.round(c.userData.pos[axis]))) this.pivot.attach(c);
    return { axis, layers };
  }
  setLayerAngle(axis, angle) {
    this.pivot.quaternion.setFromAxisAngle(AXES[axis], angle);
  }
  endLayer(axis, quarters) {
    this.pivot.quaternion.setFromAxisAngle(AXES[axis], (quarters * Math.PI) / 2);
    this.pivot.updateMatrixWorld(true);
    for (const c of [...this.pivot.children]) {
      this.group.attach(c);
      c.position.set(Math.round(c.position.x), Math.round(c.position.y), Math.round(c.position.z));
      snapQuaternion(c.quaternion);
      c.userData.pos = rotVec(c.userData.pos, axis, quarters);
    }
    this.pivot.quaternion.identity();
  }
  applyInstant(move) {
    const d = MOVE_DEFS[move.base];
    this.beginLayer(d.axis, d.layers);
    this.endLayer(d.axis, quartersOf(move));
  }
  animate(move, duration, ease, onDone) {
    const d = MOVE_DEFS[move.base];
    const q = quartersOf(move);
    this.beginLayer(d.axis, d.layers);
    this.anim = { axis: d.axis, from: 0, to: (q * Math.PI) / 2, q, t: 0, duration, ease, onDone };
  }
  settle(axis, fromAngle, q, duration, ease, onDone) {
    this.anim = { axis, from: fromAngle, to: (q * Math.PI) / 2, q, t: 0, duration, ease, onDone };
  }
  finishNow() {
    if (!this.anim) return;
    const a = this.anim;
    this.anim = null;
    this.endLayer(a.axis, a.q);
    a.onDone && a.onDone();
  }
  update(dt) {
    if (!this.anim) return;
    const a = this.anim;
    a.t += dt / a.duration;
    if (a.t >= 1) {
      this.anim = null;
      this.endLayer(a.axis, a.q);
      a.onDone && a.onDone();
    } else this.setLayerAngle(a.axis, a.from + (a.to - a.from) * a.ease(a.t));
  }
  setHover(hit) {
    this.hovered = hit ? hit.cubie : null;
  }
  reset() {
    this.anim = null;
    for (const c of [...this.pivot.children]) this.group.attach(c);
    this.pivot.quaternion.identity();
    for (const c of this.cubies) {
      c.position.set(...c.userData.home);
      c.quaternion.identity();
      c.userData.pos = [...c.userData.home];
    }
  }
  hit(raycaster) {
    const hits = raycaster.intersectObjects(this.cubies, true);
    if (!hits.length) return null;
    const h = hits[0];
    const cubie = h.object.userData.isCubie ? h.object : h.object.parent;
    if (!cubie || !cubie.userData.isCubie) return null;
    const local = this.group.worldToLocal(h.point.clone());
    const ax = [Math.abs(local.x), Math.abs(local.y), Math.abs(local.z)];
    const a = ax.indexOf(Math.max(...ax));
    return { cubie, point: local, normalAxis: a, normalSign: Math.sign([local.x, local.y, local.z][a]) };
  }
}
