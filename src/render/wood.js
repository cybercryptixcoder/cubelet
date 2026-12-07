// The wooden finish: every face a real scanned board (Poly Haven, CC0), dyed vivid, under a glossy
// lacquer. Per face (URFDLB): a colour map with the dye baked in, a relief (normal) map and a roughness
// map. The lacquer reflects a softened photographed studio. The maps load only when wood is chosen.
import * as THREE from 'three';
import { balanced, CUBE_LIGHT } from './cube-mesh.js';

// Paths are spelled out in full so the single-file build can find and inline them.
const WOOD = {
  studio: { gain: 6.3, src: 'assets/wood/studio.jpg' },
  color: [
    'assets/wood/white-color.webp',
    'assets/wood/red-color.webp',
    'assets/wood/green-color.webp',
    'assets/wood/yellow-color.webp',
    'assets/wood/orange-color.webp',
    'assets/wood/blue-color.webp',
  ],
  normal: [
    'assets/wood/white-normal.webp',
    'assets/wood/red-normal.webp',
    'assets/wood/green-normal.webp',
    'assets/wood/yellow-normal.webp',
    'assets/wood/orange-normal.webp',
    'assets/wood/blue-normal.webp',
  ],
  roughness: [
    'assets/wood/white-roughness.webp',
    'assets/wood/red-roughness.webp',
    'assets/wood/green-roughness.webp',
    'assets/wood/yellow-roughness.webp',
    'assets/wood/orange-roughness.webp',
    'assets/wood/blue-roughness.webp',
  ],
  // How each face reads in the interface (the net, glyph and notation).
  ui: ['#ffffff', '#ee443d', '#0eb750', '#ffca10', '#ff900f', '#2561ff'],
};
// The grain runs along u on some boards and along v on others; the sheen follows it.
const GRAIN_ROTATION = [0, 0, Math.PI / 2, 0, 0, Math.PI / 2];

export const WOOD_THUMB = WOOD.color[1];

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

let pending = null;

// Resolves to { materials: six MeshPhysicalMaterials (URFDLB), ui: six hex colours for the interface }.
export function loadWood(anisotropy = 8) {
  if (pending) return pending;
  pending = (async () => {
    const tex = (img, srgb) => {
      const t = new THREE.Texture(img);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.needsUpdate = true;
      return t;
    };
    const [colors, normals, roughs, studio] = await Promise.all([
      Promise.all(WOOD.color.map(loadImage)),
      Promise.all(WOOD.normal.map(loadImage)),
      Promise.all(WOOD.roughness.map(loadImage)),
      loadImage(WOOD.studio.src),
    ]);
    CUBE_LIGHT.detail = { image: studio, gain: WOOD.studio.gain };
    const materials = colors.map((img, i) => {
      const m = balanced(
        new THREE.MeshPhysicalMaterial({
          map: tex(img, true),
          vertexColors: true, // each piece's own slight tone
          normalMap: tex(normals[i], false),
          normalScale: new THREE.Vector2(1.62, 1.62),
          roughnessMap: tex(roughs[i], false),
          roughness: 1,
          metalness: 0,
          specularIntensity: 0.66,
          anisotropy: 0.5,
          anisotropyRotation: GRAIN_ROTATION[i],
          clearcoat: 1,
          clearcoatRoughness: 0.07,
        }),
        { ao: true },
      );
      m.userData.detailEnv = true; // reflects a real room, not just the plain light
      m.userData.woodBoost = 1.7; // wood is darker than plastic: more light, stronger reflections
      return m;
    });
    return { materials, ui: WOOD.ui };
  })().catch((err) => {
    pending = null; // let a later attempt retry (e.g. after a dropped connection)
    throw err;
  });
  return pending;
}
