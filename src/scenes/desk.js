// The desk scene: a sunlit (or lamp-lit) wooden desk by a window, with books, a notepad, a mug of coffee,
// a plant, a lantern and drifting dust. Everything here is procedural: textures are painted on canvases
// (textures.js) and the scenery behind the window is a shader. The scene also reacts to the cube: it
// ripples the coffee on impact, stirs the dust as the cube moves, and celebrates a solve with birds by
// day or fireworks by night.
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  HemisphereLight,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  PlaneGeometry,
  Points,
  Quaternion,
  RGBADepthPacking,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { makeCubeEnv, setCubeEnv, CUBE_WB, CUBE_LIGHT, FACE_HEX } from '../render/cube-mesh.js';
import {
  bokehLeavesTexture,
  bookshelfTexture,
  clothTexture,
  corkTexture,
  coverTexture,
  notesTexture,
  pageEdgeTexture,
  plantLeafTexture,
  plasterTexture,
  puffTexture,
  radialTexture,
  rayTexture,
  soilTexture,
  speckleTexture,
  spineTexture,
  woodTextures,
} from './textures.js';

const BACKDROP_VS = `
varying vec2 vW;
void main() {
vec4 w = modelMatrix * vec4(position, 1.0);
vW = w.xy;
gl_Position = projectionMatrix * viewMatrix * w;
}`;
const BACKDROP_FS = `
uniform float uTime;
uniform float uNight;
varying vec2 vW;

float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise1(float x) { float i = floor(x), f = fract(x); float u = f * f * (3.0 - 2.0 * f); return mix(hash1(i), hash1(i + 1.0), u); }
float noise2(vec2 p) {
vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
float a = hash2(i), b = hash2(i + vec2(1.0, 0.0)), c = hash2(i + vec2(0.0, 1.0)), d = hash2(i + vec2(1.0, 1.0));
return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm2(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise2(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return v; }
float ridge(float x, float seed) {
float r = 0.0, a = 0.55, f = 1.0;
for (int i = 0; i < 5; i++) {
  float n = noise1(x * f + seed * 13.7);
  n = 1.0 - abs(n * 2.0 - 1.0);
  r += a * n * n;
  f *= 2.1; a *= 0.47;
}
return r;
}

vec3 range(vec3 col, float X, float Y, float base, float amp, float freq, float seed, vec3 cD, vec3 cN, float haze, float lights) {
float r = base + amp * ridge(X * freq, seed);
float w = fwidth(Y) * 1.5 + 0.35;
float m = smoothstep(r + w, r - w, Y);
vec3 hc = mix(cD, cN, uNight);
float depthT = clamp((r - Y) / (amp + 10.0), 0.0, 1.0);
vec3 c = mix(hc * 1.07, hc * 0.9, depthT);
float mist = exp(-pow((Y - base - 1.0) / 5.5, 2.0)) * (0.5 + 0.5 * noise2(vec2(X * 0.02 + uTime * 0.02 * (0.6 + seed * 0.3), Y * 0.08)));
vec3 mistC = mix(vec3(0.95, 0.96, 0.97), vec3(0.2, 0.26, 0.38), uNight);
c = mix(c, mistC, clamp(mist * haze, 0.0, 1.0));
if (lights > 0.0 && uNight > 0.01) {
  // Towns: lights cluster where a slow noise says there is a settlement.
  float town = smoothstep(0.45, 0.8, noise2(vec2(X * 0.025, seed * 7.0)));
  vec2 q = vec2(X / 1.5, Y / 1.1);
  vec2 g = floor(q);
  float s = hash2(g + seed * 31.0);
  vec2 f = fract(q) - 0.5 - (vec2(hash2(g + 5.3), hash2(g + 9.1)) - 0.5) * 0.5;
  float band = smoothstep(base + 10.0, base + 1.5, Y) * step(base - 3.0, Y) * m;
  float dens = lights * (0.05 + 0.55 * town);
  float L = step(1.0 - dens, s) * smoothstep(0.3, 0.0, length(f * vec2(1.0, 1.4))) * band;
  L *= 0.75 + 0.25 * sin(uTime * (0.6 + s * 2.0) + s * 20.0);
  vec3 lc = mix(vec3(1.0, 0.72, 0.38), vec3(1.0, 0.93, 0.8), step(0.72, fract(s * 7.0)));
  c += uNight * L * lc * 1.6;
}
return mix(col, c, m);
}

const vec2 MOON = vec2(22.0, 31.0);

vec3 view(float X, float Y) {
vec2 P = vec2(X, Y);
vec3 skyTop = mix(vec3(0.55, 0.69, 0.82), vec3(0.025, 0.05, 0.12), uNight);
vec3 skyHor = mix(vec3(0.93, 0.93, 0.92), vec3(0.1, 0.15, 0.26), uNight);
float h = clamp((Y + 10.0) / 120.0, 0.0, 1.0);
vec3 col = mix(skyHor, skyTop, pow(h, 0.8));
float dS = length(P - vec2(125.0, 56.0));
col += (1.0 - uNight) * vec3(1.0, 0.84, 0.62) * (0.28 * exp(-dS / 60.0) + 0.25 * exp(-dS / 12.0));
float dM = length(P - MOON);
col += uNight * vec3(0.55, 0.66, 0.88) * (0.22 * exp(-dM / 28.0) + 0.14 * exp(-dM / 8.0));
if (uNight > 0.01) {
  float band = exp(-pow((Y - 0.45 * X - 6.0) / 14.0, 2.0)) * (0.4 + 0.6 * fbm2(P * 0.07));
  col += uNight * vec3(0.5, 0.56, 0.72) * band * 0.09 * smoothstep(10.0, 40.0, Y);
  vec2 q = P / 1.6;
  vec2 g = floor(q);
  float s = hash2(g);
  vec2 f = fract(q) - 0.5 - (vec2(hash2(g + 3.1), hash2(g + 7.7)) - 0.5) * 0.6;
  float star = step(0.972, s) * smoothstep(0.15, 0.0, length(f)) * (0.55 + 0.45 * sin(uTime * (1.0 + s * 4.0) + s * 50.0));
  col += uNight * star * smoothstep(12.0, 40.0, Y) * mix(vec3(0.8, 0.86, 1.0), vec3(1.0, 0.9, 0.8), fract(s * 13.0)) * 1.3;
  // A shooting star now and then.
  float k = floor(uTime / 6.0);
  float hk = hash1(k * 17.3 + 1.0);
  float age = uTime - (k * 6.0 + hk * 3.5);
  if (hk > 0.25 && age > 0.0 && age < 0.9) {
    vec2 S0 = vec2(-10.0 + hash1(k * 3.1) * 110.0, 36.0 + hash1(k * 5.7) * 12.0);
    vec2 dir = normalize(vec2(hash1(k * 9.1) > 0.5 ? -0.85 : 0.85, -0.42));
    vec2 rel = P - (S0 + dir * age * 60.0);
    float along = dot(rel, -dir);
    float perp = abs(dot(rel, vec2(-dir.y, dir.x)));
    float tail = 18.0 * min(1.0, age * 3.0);
    float streak = step(0.0, along) * step(along, tail) * smoothstep(0.3, 0.0, perp) * (1.0 - along / tail);
    col += uNight * streak * smoothstep(0.0, 0.08, age) * smoothstep(0.9, 0.55, age) * vec3(0.92, 0.96, 1.0) * 1.8;
  }
  // A distant plane crossing, its beacon blinking.
  vec2 A = vec2(mod(uTime * 2.0, 280.0) - 70.0, 47.0);
  float blink = step(0.88, fract(uTime * 0.8));
  col += uNight * smoothstep(0.35, 0.0, length(P - A)) * (0.35 + blink * 1.6) * vec3(1.0, 0.4, 0.35);
}
float maria = 0.8 + 0.2 * fbm2((P - MOON) * 0.9 + 3.0);
col = mix(col, vec3(0.95, 0.95, 0.97) * maria, uNight * smoothstep(3.2, 2.9, dM));
// Clouds, drifting; silver-edged near the moon at night.
vec2 cq = vec2(X * 0.011 + uTime * 0.006, Y * 0.05);
float c1 = fbm2(cq + (fbm2(cq * 1.7 + uTime * 0.004) - 0.5) * 0.9);
float c0 = fbm2(cq + vec2(0.0, -0.09) + (fbm2(cq * 1.7 + vec2(0.0, -0.15) + uTime * 0.004) - 0.5) * 0.9);
float cov = smoothstep(0.5, 0.76, c1) * smoothstep(14.0, 30.0, Y);
float shade = clamp((c1 - c0) * 5.0 + 0.55, 0.0, 1.0);
vec3 cDay = mix(vec3(0.8, 0.84, 0.9), vec3(1.0, 0.99, 0.97), shade);
vec3 cNight = mix(vec3(0.06, 0.08, 0.14), vec3(0.28, 0.32, 0.42), shade) + vec3(0.3, 0.33, 0.4) * exp(-dM / 18.0) * shade;
col = mix(col, mix(cDay, cNight, uNight), cov * 0.88);
col = range(col, X, Y, 12.0, 24.0, 0.0055, 1.0, vec3(0.73, 0.79, 0.85), vec3(0.13, 0.18, 0.28), 0.9, 0.15);
col = range(col, X, Y, 8.0, 22.0, 0.0085, 2.0, vec3(0.63, 0.70, 0.78), vec3(0.1, 0.15, 0.24), 0.85, 0.3);
col = range(col, X, Y, 2.0, 14.0, 0.013, 3.0, vec3(0.5, 0.58, 0.65), vec3(0.075, 0.11, 0.19), 0.75, 0.8);
col = range(col, X, Y, -2.0, 7.0, 0.022, 4.0, vec3(0.38, 0.46, 0.45), vec3(0.045, 0.075, 0.13), 0.65, 1.0);
if (uNight > 0.01) {
  // A lakeside road strung with lamps.
  float rx = X / 1.8;
  float gi = floor(rx);
  float on = step(0.3, hash1(gi * 1.37)) * step(0.35, noise1(X * 0.02 + 3.0));
  float d = length(vec2((fract(rx) - 0.5) * 1.8, Y + 4.4 - 0.3 * sin(X * 0.045)));
  col += uNight * on * smoothstep(0.26, 0.0, d) * vec3(1.0, 0.82, 0.55) * 1.4;
}
return col;
}

void main() {
float X = vW.x, Y = vW.y;
vec3 col;
float lake = -5.0;
if (Y > lake) {
  col = view(X, Y);
} else {
  float d = lake - Y;
  float Xr = X + sin(Y * 1.7 + uTime * 0.8) * 0.4 + (noise2(vec2(X * 0.05, Y * 0.6 - uTime * 0.3)) - 0.5) * 1.6;
  col = view(Xr, lake + d * (1.0 + 0.35 * noise2(vec2(X * 0.3, Y * 2.0 - uTime)))) * mix(vec3(0.78, 0.84, 0.88), vec3(0.75, 0.8, 0.9), uNight);
  col = mix(col, mix(vec3(0.85, 0.89, 0.92), vec3(0.05, 0.08, 0.14), uNight), 0.22);
}
col += (hash2(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
#include <colorspace_fragment>
}`;
function createBackdrop() {
  let uniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
  let material = new ShaderMaterial({
    uniforms,
    vertexShader: BACKDROP_VS,
    fragmentShader: BACKDROP_FS,
    depthWrite: false,
    toneMapped: false,
  });
  let mesh = new Mesh(new PlaneGeometry(1500, 460), material);
  mesh.position.set(40, 60, -280);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
const lerp = (a, b, k) => a + (b - a) * k;
const resample = (points, step = 0.12) => {
  let out = [points[0]];
  for (let idx = 1; idx < points.length; idx++) {
    let p0 = points[idx - 1];
    let p1 = points[idx];
    let count = Math.max(1, Math.ceil(p0.distanceTo(p1) / step));
    for (let k = 1; k <= count; k++) {
      out.push(p0.clone().lerp(p1, k / count));
    }
  }
  return out;
};
export const CUBE_REST_Y = 1.49;
export const CUBE_HOVER_Y = 4.35;
const SUN_FROM = new Vector3(14, 24, -42);
const LAMP_COLOR = '#ffd29c';
const LOOK = {
  day: {
    sun: 2.5,
    sunC: '#ffdcb0',
    fill: 0.75,
    fillC: '#fff2e4',
    hemi: 0.7,
    sky: '#dfe9f2',
    ground: '#7f5b3f',
    lamp: 0,
    env: 0.75,
    wb: 0.4,
  },
  night: {
    sun: 0.1,
    sunC: '#9fb5dc',
    fill: 0,
    fillC: '#b8c6e0',
    hemi: 0.3,
    sky: '#4a4640',
    ground: '#1c140e',
    lamp: 300,
    env: 0.58,
    wb: 0.92,
  },
};
const whiteBalance = (hex, amount) => {
  let c = new Color(hex);
  let luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return new Vector3(lerp(1, luma / c.r, amount), lerp(1, luma / c.g, amount), lerp(1, luma / c.b, amount));
};
const GLOSSY_SHADER = {
  name: 'GlossyReflection',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uStrength: { value: 0.62 },
    uTexel: { value: new Vector2(1 / 800, 1 / 450) },
    uCenter: { value: new Vector2(0, -2) },
  },
  vertexShader: `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`,
  fragmentShader: `
  uniform sampler2D tDiffuse;
  uniform float uStrength;
  uniform vec2 uTexel;
  uniform vec2 uCenter;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vec2 uv = vUv.xy / vUv.w;
    vec3 acc = texture2D(tDiffuse, uv).rgb;
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      float a = fi * 2.39996;
      float r = sqrt((fi + 0.5) / 12.0);
      acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * r * uTexel * 10.0).rgb;
    }
    vec3 c = acc / 13.0;
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = 0.06 + 0.94 * pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
    float fade = smoothstep(26.0, 5.0, length(vWorld.xz - uCenter));
    gl_FragColor = vec4(c, clamp(uStrength * fres * fade, 0.0, 0.8));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
};
const COFFEE_VS = `
varying vec2 vP;
varying vec3 vWorld;
void main() {
vP = position.xy;
vec4 w = modelMatrix * vec4(position, 1.0);
vWorld = w.xyz;
gl_Position = projectionMatrix * viewMatrix * w;
}`;
const COFFEE_FS = `
uniform float uTime;
uniform vec4 uRip[4];
uniform vec3 uLight;
uniform float uNight;
varying vec2 vP;
varying vec3 vWorld;
void main() {
vec2 grad = vec2(0.0);
for (int i = 0; i < 4; i++) {
  vec4 R = uRip[i];
  float age = uTime - R.z;
  if (age > 0.0 && age < 5.0) {
    vec2 d = vP - R.xy;
    float r = length(d) + 1e-4;
    float front = smoothstep(age * 2.2 + 0.3, age * 2.2 - 0.3, r);
    float env = R.w * exp(-age * 1.3) * front;
    grad += cos(r * 7.0 - age * 11.0) * env * d / r;
  }
}
vec3 N = normalize(vec3(-grad.x * 0.35, 1.0, grad.y * 0.35));
vec3 V = normalize(cameraPosition - vWorld);
vec3 L = normalize(uLight);
vec3 H = normalize(L + V);
float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
vec3 base = vec3(0.075, 0.035, 0.018);
vec3 sky = mix(vec3(0.85, 0.88, 0.9), vec3(0.06, 0.08, 0.13), uNight);
vec3 spec = mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.7, 0.4), uNight) * pow(max(dot(N, H), 0.0), 140.0) * 2.5;
vec3 c = base * (0.6 + 0.4 * max(dot(N, L), 0.0)) + sky * fres * 0.5 + spec;
gl_FragColor = vec4(c, 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;
const MOTE_VS = `
attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uNight;
uniform float uPixel;
uniform vec3 uBeamP;
uniform vec3 uBeamD;
uniform vec3 uLampP;
varying float vB;
void main() {
vec4 mv = modelViewMatrix * vec4(position, 1.0);
gl_Position = projectionMatrix * mv;
vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
vec3 rel = w - uBeamP;
float along = dot(rel, uBeamD);
vec3 perp = rel - along * uBeamD;
float beam = exp(-dot(perp, perp) / 26.0) * smoothstep(0.0, 4.0, along);
vec3 dl = w - uLampP;
float lamp = exp(-dot(dl, dl) / 180.0);
float tw = 0.6 + 0.4 * sin(uTime * (0.8 + aSeed * 2.0) + aSeed * 30.0);
vB = mix(0.1 + beam * 1.5, 0.05 + lamp * 1.1, uNight) * tw;
gl_PointSize = aSize * uPixel * (22.0 / -mv.z);
}`;
const MOTE_FS = `
uniform vec3 uColor;
varying float vB;
void main() {
float d = length(gl_PointCoord - 0.5);
float a = smoothstep(0.5, 0.08, d) * vB;
gl_FragColor = vec4(uColor * a, a);
}`;
export class DeskScene {
  constructor(stage) {
    this.stage = stage;
    this.scene = stage.scene;
    this.renderer = stage.renderer;
    this.aniso = this.renderer.capabilities.getMaxAnisotropy();
    this.night = 0;
    this.wind = 0.3;
    this.gust = 0;
    this.time = 0;
    this.hiddenInReflection = [];
    let before = new Set(this.scene.children);
    this.buildEnv();
    this.buildLights();
    this.buildRoom();
    this.buildTable();
    this.buildProps();
    this.buildPlant();
    this.buildLantern();
    this.buildForeground();
    this.buildMotes();
    this.buildRays();
    this.fireworks = new Fireworks(this.scene);
    this.birds = new Birds(this.scene);
    this.hiddenInReflection.push(this.fireworks.points, this.birds.points);
    this.nextBirds = 14;
    this.objects = this.scene.children.filter((e) => !before.has(e));
    this.visible = true;
    this.cubeEnvActive = true;
    this.setThemeMix(0);
  }
  buildEnv() {
    let pmrem = new PMREMGenerator(this.renderer);
    let roomEnv = (night) => {
      let room = new Scene();
      let flat = (hex, gain = 1) =>
        new MeshBasicMaterial({ color: new Color(hex).multiplyScalar(gain), side: DoubleSide });
      let shell = new Mesh(
        new BoxGeometry(110, 70, 110),
        new MeshBasicMaterial({ color: night ? 0x0c0e13 : 0x77716a, side: BackSide }),
      );
      shell.position.y = 25;
      room.add(shell);
      let floor = new Mesh(new PlaneGeometry(110, 110), flat(night ? 0x1c120b : 0x6a4629));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.6;
      room.add(floor);
      let window = new Mesh(new PlaneGeometry(58, 32), flat(night ? 0x22324f : 0xe9f0f7, night ? 0.9 : 3.4));
      window.position.set(14, 18, -54);
      room.add(window);
      let back = new Mesh(new PlaneGeometry(80, 40), flat(night ? 0x14161b : 0xc9c1b6, night ? 1 : 0.9));
      back.position.set(0, 16, 54);
      back.rotation.y = Math.PI;
      room.add(back);
      let bulb = new Mesh(new SphereGeometry(5, 16, 8), flat(night ? 0xffe4c4 : 0xfff0d8, night ? 9 : 10));
      bulb.position.copy(night ? new Vector3(3, 23, 19) : new Vector3(20, 32, -50));
      room.add(bulb);
      return pmrem.fromScene(room, 0.025).texture;
    };
    this.envDay = roomEnv(false);
    this.envNight = roomEnv(true);
    this.cubeEnvDay = makeCubeEnv(this.renderer, {
      key: [9, 22, 24],
      color: '#fff4e4',
      power: 3,
      size: 44,
      top: '#e4eaf0',
      bottom: '#8f6a4e',
    });
    this.cubeEnvNight = makeCubeEnv(this.renderer, {
      key: [3, 22, 25],
      color: '#ffe8cf',
      power: 2.7,
      size: 42,
      top: '#4a5060',
      bottom: '#5a3e2c',
    });
    pmrem.dispose();
    this.scene.environment = this.envDay;
  }
  buildLights() {
    let scene = this.scene;
    let sun = (this.sun = new DirectionalLight(0xffffff, 2));
    sun.target.position.set(0, 0, 2);
    sun.position.copy(sun.target.position).add(SUN_FROM);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 140 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 7;
    sun.shadow.blurSamples = 16;
    scene.add(sun, sun.target);
    this.fill = new DirectionalLight(0xffffff, 1);
    this.fill.position.set(10, 12, 26);
    scene.add(this.fill);
    this.hemi = new HemisphereLight(0xffffff, 0, 1);
    scene.add(this.hemi);
    let lamp = (this.lamp = new SpotLight(LAMP_COLOR, 0, 0, 0.9, 1, 1.3));
    lamp.position.set(3, 23, 19);
    lamp.target.position.set(0, 2.8, -1);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024, 1024);
    lamp.shadow.radius = 9;
    lamp.shadow.bias = -0.0006;
    scene.add(lamp, lamp.target);
    this.sunDirIn = SUN_FROM.clone().normalize().negate();
  }
  buildRoom() {
    let scene = this.scene;
    let plaster = plasterTexture();
    plaster.repeat.set(7, 9);
    let wallMat = (this.wallMat = new MeshStandardMaterial({
      color: 0xdcd4c8,
      map: plaster,
      bumpMap: plaster,
      bumpScale: 0.6,
      roughness: 0.95,
    }));
    let wall = (sx, sy, x, y) => {
      let mesh = new Mesh(new BoxGeometry(sx, sy, 1), wallMat);
      mesh.position.set(x, y, -26.5);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    };
    wall(74, 100, -43, 40);
    wall(76, 100, 82, 40);
    wall(50, 3.6, 19, 1.8);
    wall(50, 60, 19, 64);
    let frameMat = new MeshStandardMaterial({ color: 0x2b2826, roughness: 0.5, metalness: 0.25 });
    let bar = (sx, sy, sz, x, y, z) => {
      let mesh = new Mesh(new BoxGeometry(sx, sy, sz), frameMat);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    };
    bar(51, 0.9, 1.4, 19, 34, -26);
    bar(0.9, 31, 1.4, -6, 18.8, -26);
    bar(0.9, 31, 1.4, 44, 18.8, -26);
    bar(0.55, 30.4, 1, 13.5, 18.8, -26);
    bar(0.55, 30.4, 1, 31, 18.8, -26);
    let sill = new Mesh(
      new RoundedBoxGeometry(52, 0.9, 5, 2, 0.2),
      new MeshStandardMaterial({ color: 0xece7de, map: plaster, bumpMap: plaster, bumpScale: 0.3, roughness: 0.62 }),
    );
    sill.position.set(19, 3.45, -24.3);
    sill.castShadow = sill.receiveShadow = true;
    scene.add(sill);
    let shelf = new Mesh(
      new PlaneGeometry(26, 40),
      new MeshStandardMaterial({ map: bookshelfTexture(), roughness: 0.9 }),
    );
    shelf.position.set(-20, 20, -25.9);
    shelf.receiveShadow = true;
    scene.add(shelf);
    this.backdrop = createBackdrop();
    scene.add(this.backdrop.mesh);
  }
  buildTable() {
    let scene = this.scene;
    let { map, bump } = woodTextures();
    for (let r of [map, bump]) {
      r.anisotropy = this.aniso;
      r.repeat.set(3, 2);
    }
    this.tableMat = new MeshPhysicalMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.18,
      roughness: 0.55,
      clearcoat: 0.3,
      clearcoatRoughness: 0.38,
      envMapIntensity: 0.55,
    });
    let edgeMat = new MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.6 });
    let slab = new Mesh(new BoxGeometry(160, 3, 56), [edgeMat, edgeMat, this.tableMat, edgeMat, edgeMat, edgeMat]);
    slab.position.set(0, -1.5, 2);
    slab.receiveShadow = true;
    scene.add(slab);
    this.reflector = new Reflector(new PlaneGeometry(76, 48), {
      textureWidth: 640,
      textureHeight: 400,
      clipBias: 0.002,
      multisample: 0,
      shader: GLOSSY_SHADER,
    });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.set(0, 0.015, -2);
    let material = this.reflector.material;
    material.transparent = true;
    material.depthWrite = false;
    let onBeforeRender = this.reflector.onBeforeRender;
    this.reflector.onBeforeRender = (...r) => {
      for (let c of this.hiddenInReflection) {
        c.visible = false;
      }
      onBeforeRender.apply(this.reflector, r);
      for (let c of this.hiddenInReflection) {
        c.visible = true;
      }
    };
    scene.add(this.reflector);
    this.blobMat = new MeshBasicMaterial({
      map: radialTexture([
        [0, 'rgba(0,0,0,0.9)'],
        [0.4, 'rgba(0,0,0,0.45)'],
        [1, 'rgba(0,0,0,0)'],
      ]),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.blob = new Mesh(new PlaneGeometry(5.4, 5.4), this.blobMat);
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.03;
    scene.add(this.blob);
    this.hiddenInReflection.push(this.blob);
  }
  buildProps() {
    let scene = this.scene;
    let white = new Color(0xffffff);
    let pageEdge = pageEdgeTexture();
    let books = [
      {
        w: 10.2,
        h: 1.35,
        d: 7.1,
        color: '#4b6250',
        ink: '#e7d49e',
        title: 'WALDEN',
        author: 'H. D. THOREAU',
        x: -10.5,
        z: -5.5,
        ry: 0.32,
      },
      {
        w: 9.6,
        h: 1.15,
        d: 6.7,
        color: '#9a5237',
        ink: '#f2e4c6',
        title: 'MEDITATIONS',
        author: 'MARCUS AURELIUS',
        x: -10.3,
        z: -5.6,
        ry: 0.2,
      },
      {
        w: 9,
        h: 1.3,
        d: 6.3,
        color: '#26344c',
        ink: '#d8bf86',
        title: 'ON GROWTH AND FORM',
        author: "D'ARCY THOMPSON",
        x: -10.6,
        z: -5.4,
        ry: 0.42,
      },
    ];
    let stackY = 0;
    books.forEach((book, index) => {
      let group = new Group();
      let board = 0.1;
      let inset = 0.16;
      let spineT = 0.18;
      let cloth = clothTexture(book.color, index);
      cloth.repeat.set(3, 2);
      let clothMat = new MeshPhysicalMaterial({
        color: white,
        map: cloth,
        bumpMap: cloth,
        bumpScale: 0.25,
        roughness: 0.8,
        sheen: 0.5,
        sheenRoughness: 0.75,
        sheenColor: new Color(book.color).lerp(white, 0.45),
      });
      let frontMat = clothMat.clone();
      frontMat.map = coverTexture(book);
      let spineMat = clothMat.clone();
      spineMat.map = spineTexture(book);
      let boardGeo = new RoundedBoxGeometry(book.w, board, book.d, 2, 0.035);
      let topBoard = new Mesh(boardGeo, [clothMat, clothMat, frontMat, clothMat, clothMat, clothMat]);
      topBoard.position.y = book.h - board / 2;
      let bottomBoard = new Mesh(boardGeo, clothMat);
      bottomBoard.position.y = board / 2;
      let spine = new Mesh(new RoundedBoxGeometry(book.w, book.h, spineT, 2, 0.06), [
        clothMat,
        clothMat,
        clothMat,
        clothMat,
        spineMat,
        clothMat,
      ]);
      spine.position.set(0, book.h / 2, book.d / 2 - spineT / 2);
      let blockW = book.w - 2 * inset;
      let blockH = book.h - 2 * board + 0.01;
      let blockD = book.d - inset - spineT;
      let edgeMap = pageEdge.clone();
      edgeMap.repeat.set(1, 1.6);
      edgeMap.needsUpdate = true;
      let edgeMat = new MeshStandardMaterial({ map: edgeMap, roughness: 0.92 });
      let paperMat = new MeshStandardMaterial({ color: 0xf1e9d6, roughness: 0.9 });
      let pageBlock = new Mesh(new BoxGeometry(blockW, blockH, blockD), [
        edgeMat,
        edgeMat,
        paperMat,
        paperMat,
        edgeMat,
        edgeMat,
      ]);
      pageBlock.position.set(0, book.h / 2, (inset - spineT) / 2);
      for (let part of [topBoard, bottomBoard, spine, pageBlock]) {
        part.castShadow = part.receiveShadow = true;
        group.add(part);
      }
      group.position.set(book.x, stackY, book.z);
      group.rotation.y = book.ry;
      stackY += book.h;
      scene.add(group);
    });
    let pad = new Group();
    let padEdge = pageEdge.clone();
    padEdge.repeat.set(1, 0.4);
    padEdge.needsUpdate = true;
    let padSide = new MeshStandardMaterial({ map: padEdge, roughness: 0.9 });
    let padBack = new MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.85 });
    let padBody = new Mesh(new BoxGeometry(6.4, 0.26, 8.6), [
      padSide,
      padSide,
      new MeshStandardMaterial({ color: 0xfbf6e2, roughness: 0.9 }),
      padBack,
      padSide,
      padSide,
    ]);
    padBody.position.y = 0.13;
    let sheet = new Mesh(
      new PlaneGeometry(6.35, 8.55),
      new MeshStandardMaterial({ map: notesTexture(), roughness: 0.88 }),
    );
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = 0.262;
    let binding = new Mesh(
      new RoundedBoxGeometry(6.5, 0.34, 0.8, 2, 0.06),
      new MeshStandardMaterial({ color: 0x7b4f33, roughness: 0.7 }),
    );
    binding.position.set(0, 0.17, -4);
    for (let g of [padBody, sheet, binding]) {
      g.castShadow = g.receiveShadow = true;
      pad.add(g);
    }
    pad.position.set(-7.4, 0, 2.2);
    pad.rotation.y = -0.28;
    scene.add(pad);
    let pen = new Group();
    let barrel = new Mesh(
      new CapsuleGeometry(0.14, 5.2, 6, 14),
      new MeshPhysicalMaterial({ color: 0x1c1d20, roughness: 0.25, clearcoat: 1 }),
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.castShadow = true;
    pen.add(barrel);
    let clip = new Mesh(
      new BoxGeometry(1.6, 0.05, 0.08),
      new MeshStandardMaterial({ color: 0xc9a86a, metalness: 1, roughness: 0.3 }),
    );
    clip.position.set(1.4, 0.15, 0);
    pen.add(clip);
    pen.rotation.y = 0.5;
    pen.position.set(-6.9, 0.41, 2.6);
    scene.add(pen);
    let coaster = new Mesh(
      new CylinderGeometry(3.3, 3.3, 0.2, 56),
      new MeshStandardMaterial({ map: corkTexture(), bumpMap: corkTexture(), bumpScale: 0.6, roughness: 0.95 }),
    );
    coaster.position.set(11.5, 0.1, -11.5);
    coaster.castShadow = coaster.receiveShadow = true;
    scene.add(coaster);
    let mugProfile = [
      [0, 0],
      [2.15, 0],
      [2.32, 0.12],
      [2.42, 0.45],
      [2.48, 5.1],
      [2.53, 5.55],
      [2.45, 5.72],
      [2.31, 5.62],
      [2.22, 5.2],
      [2.14, 0.75],
      [0, 0.62],
    ].map(([g, C]) => new Vector2(g, C));
    let glaze = speckleTexture('#2f3134', 'rgba(200,190,170,0.55)', 3200, 7);
    glaze.repeat.set(2, 1.9);
    let glazeMat = new MeshPhysicalMaterial({ map: glaze, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    let mug = (this.mug = new Group());
    mug.position.set(11.5, 0.2, -11.5);
    mug.rotation.y = -0.7;
    let mugBody = new Mesh(new LatheGeometry(resample(mugProfile), 64), glazeMat);
    mugBody.castShadow = mugBody.receiveShadow = true;
    mug.add(mugBody);
    let mugFoot = new Mesh(
      new LatheGeometry(
        [
          [2.16, 0],
          [2.335, 0.12],
          [2.43, 0.4],
        ].map(([g, C]) => new Vector2(g + 0.012, C)),
        64,
      ),
      new MeshStandardMaterial({ map: speckleTexture('#b9a386', 'rgba(90,70,50,0.5)', 1800, 8), roughness: 0.9 }),
    );
    mug.add(mugFoot);
    let handle = new Mesh(new TorusGeometry(1.3, 0.3, 16, 36, Math.PI), glazeMat);
    handle.rotation.z = -Math.PI / 2;
    handle.position.set(2.35, 2.9, 0);
    handle.castShadow = true;
    mug.add(handle);
    this.coffeeU = {
      uTime: { value: 0 },
      uRip: { value: [0, 1, 2, 3].map(() => new Vector4(0, 0, -99, 0)) },
      uLight: { value: new Vector3(0.3, 1, 0.4) },
      uNight: { value: 0 },
    };
    let coffee = new Mesh(
      new CircleGeometry(2.2, 48),
      new ShaderMaterial({ uniforms: this.coffeeU, vertexShader: COFFEE_VS, fragmentShader: COFFEE_FS }),
    );
    coffee.rotation.x = -Math.PI / 2;
    coffee.position.y = 4.75;
    mug.add(coffee);
    scene.add(mug);
    this.ripIdx = 0;
    let puffMap = puffTexture();
    this.steam = [];
    for (let g = 0; g < 6; g++) {
      let C = new Sprite(new SpriteMaterial({ map: puffMap, transparent: true, depthWrite: false, opacity: 0 }));
      C.userData = { age: (g / 6) * 4.8, seed: Math.random() * 10 };
      scene.add(C);
      this.steam.push(C);
      this.hiddenInReflection.push(C);
    }
  }
  buildPlant() {
    let scene = this.scene;
    let pot = new Mesh(
      new LatheGeometry(
        resample(
          [
            [0, 0],
            [1.3, 0],
            [1.55, 0.2],
            [1.75, 2.6],
            [1.85, 2.75],
            [1.6, 2.75],
            [0, 2.4],
          ].map(([i, leaf]) => new Vector2(i, leaf)),
        ),
        48,
      ),
      new MeshStandardMaterial({
        map: (() => {
          let i = speckleTexture('#ebe5da', 'rgba(110,95,80,0.55)', 2600, 9);
          i.repeat.set(2, 0.9);
          return i;
        })(),
        roughness: 0.5,
      }),
    );
    pot.position.set(17, 3.9, -24);
    pot.castShadow = pot.receiveShadow = true;
    scene.add(pot);
    let soil = new Mesh(new CircleGeometry(1.62, 40), new MeshStandardMaterial({ map: soilTexture(), roughness: 1 }));
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(17, 3.9 + 2.45, -24);
    scene.add(soil);
    let leafMap = plantLeafTexture();
    let leafMat = new MeshStandardMaterial({ map: leafMap, alphaTest: 0.45, side: DoubleSide, roughness: 0.6 });
    let leafDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: leafMap, alphaTest: 0.45 });
    let leafGeo = new PlaneGeometry(1.4, 4.2, 1, 10);
    let position = leafGeo.attributes.position;
    for (let i = 0; i < position.count; i++) {
      let leaf = position.getY(i) + 2.1;
      position.setY(i, leaf);
      position.setZ(i, (leaf / 4.2) ** 2 * 1.3);
    }
    leafGeo.computeVertexNormals();
    this.leaves = [];
    for (let i = 0; i < 12; i++) {
      let leaf = new Group();
      leaf.position.set(17, 6.4, -24);
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = i * 2.39996;
      let tilt = 0.25 + (i % 4) * 0.2;
      leaf.rotation.x = tilt;
      let blade = new Mesh(leafGeo, leafMat);
      blade.castShadow = true;
      blade.customDepthMaterial = leafDepth;
      blade.scale.setScalar(0.8 + (i % 3) * 0.18);
      leaf.add(blade);
      leaf.userData = { tilt, a: 0, v: 0, phase: i * 1.7 };
      scene.add(leaf);
      this.leaves.push(leaf);
    }
  }
  buildLantern() {
    let scene = this.scene;
    let lantern = (this.lantern = new Group());
    lantern.position.set(3.5, 3.9, -24);
    let metal = new MeshStandardMaterial({ color: 0x232323, roughness: 0.45, metalness: 0.6 });
    let glass = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.16,
      clearcoat: 1,
      depthWrite: false,
    });
    let pane = new Mesh(new BoxGeometry(2.2, 3, 2.2), glass);
    pane.position.y = 1.6;
    lantern.add(pane);
    for (let [c, h] of [
      [-1.1, -1.1],
      [1.1, -1.1],
      [-1.1, 1.1],
      [1.1, 1.1],
    ]) {
      let post = new Mesh(new BoxGeometry(0.14, 3.1, 0.14), metal);
      post.position.set(c, 1.6, h);
      post.castShadow = true;
      lantern.add(post);
    }
    let roof = new Mesh(new ConeGeometry(1.75, 0.9, 4), metal);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 3.55;
    roof.castShadow = true;
    lantern.add(roof);
    let base = new Mesh(new BoxGeometry(2.4, 0.18, 2.4), metal);
    base.position.y = 0.09;
    lantern.add(base);
    let candle = new Mesh(
      new CylinderGeometry(0.45, 0.45, 1.3, 24),
      new MeshStandardMaterial({ color: 0xf2eadb, roughness: 0.7 }),
    );
    candle.position.y = 0.83;
    lantern.add(candle);
    this.flame = new Sprite(
      new SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(255,240,200,1)'],
          [0.3, 'rgba(255,170,70,0.8)'],
          [1, 'rgba(255,120,30,0)'],
        ]),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.flame.position.y = 1.85;
    this.flame.scale.set(0.5, 0.9, 1);
    lantern.add(this.flame);
    this.halo = new Sprite(
      new SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(255,196,120,0.5)'],
          [0.35, 'rgba(255,150,70,0.16)'],
          [1, 'rgba(255,120,40,0)'],
        ]),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      }),
    );
    this.halo.position.y = 1.9;
    this.halo.scale.set(5, 5, 1);
    lantern.add(this.halo);
    scene.add(lantern);
  }
  buildForeground() {
    let makeLeaf = (variant) => {
      let material = new MeshBasicMaterial({
        map: bokehLeavesTexture(variant),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      let mesh = new Mesh(new PlaneGeometry(1, 1), material);
      mesh.renderOrder = 20;
      mesh.userData = { baseQ: new Quaternion(), phase: variant * 2.1 };
      this.scene.add(mesh);
      this.hiddenInReflection.push(mesh);
      return mesh;
    };
    this.fg = [makeLeaf(0), makeLeaf(1)];
  }
  placeForeground(view, aspect) {
    let fwd = view.look.clone().sub(view.pos).normalize();
    let right = new Vector3().crossVectors(fwd, new Vector3(0, 1, 0)).normalize();
    let up = new Vector3().crossVectors(right, fwd);
    let SPOTS = [
      { d: 6.2, x: -0.9, y: -0.72, s: 1.05 },
      { d: 7.5, x: 0.95, y: 0.8, s: 0.9 },
    ];
    this.fg.forEach((leaf, idx) => {
      let spot = SPOTS[idx];
      let halfH = spot.d * Math.tan(MathUtils.degToRad(view.fov / 2));
      let halfW = halfH * aspect;
      leaf.position
        .copy(view.pos)
        .addScaledVector(fwd, spot.d)
        .addScaledVector(right, halfW * spot.x)
        .addScaledVector(up, halfH * spot.y);
      leaf.scale.setScalar(halfH * spot.s * 1.6);
      leaf.lookAt(view.pos);
      leaf.userData.baseQ.copy(leaf.quaternion);
    });
  }
  buildMotes() {
    let count = (this.moteN = 240);
    let pos = new Float32Array(count * 3);
    let size = new Float32Array(count);
    let seed = new Float32Array(count);
    this.moteVel = new Float32Array(count * 3);
    this.box = { x0: -14, x1: 14, y0: 0.3, y1: 16, z0: -22, z1: 9 };
    for (let k = 0; k < count; k++) {
      pos[k * 3] = lerp(this.box.x0, this.box.x1, Math.random());
      pos[k * 3 + 1] = lerp(this.box.y0, this.box.y1, Math.random());
      pos[k * 3 + 2] = lerp(this.box.z0, this.box.z1, Math.random());
      size[k] = 0.8 + Math.random() * 1.8;
      seed[k] = Math.random();
    }
    let geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
    this.moteU = {
      uTime: { value: 0 },
      uNight: { value: 0 },
      uPixel: { value: 1 },
      uBeamP: { value: new Vector3() },
      uBeamD: { value: this.sunDirIn.clone() },
      uLampP: { value: new Vector3(2, 5, 0) },
      uColor: { value: new Color(1, 0.93, 0.8) },
    };
    let material = new ShaderMaterial({
      uniforms: this.moteU,
      vertexShader: MOTE_VS,
      fragmentShader: MOTE_FS,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.motes = new Points(geo, material);
    this.motes.frustumCulled = false;
    this.scene.add(this.motes);
    this.hiddenInReflection.push(this.motes);
    let origin = new Vector3(0, 4, 0);
    let dist = (-26 - origin.z) / this.sunDirIn.z;
    this.beamEntry = origin.clone().addScaledVector(this.sunDirIn, dist);
    this.moteU.uBeamP.value.copy(this.beamEntry);
  }
  buildRays() {
    let map = rayTexture();
    this.rays = [0, 1, 2].map((t) => {
      let e = new Mesh(
        new PlaneGeometry(1, 1),
        new MeshBasicMaterial({
          map: map,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          opacity: 0,
          toneMapped: false,
          color: 0xfff0d6,
        }),
      );
      e.userData = { off: (t - 1) * 3.2, w: [5, 7.5, 4][t], k: [0.05, 0.035, 0.045][t] };
      this.scene.add(e);
      this.hiddenInReflection.push(e);
      return e;
    });
  }
  setVisible(on) {
    this.visible = on;
    for (let obj of this.objects) {
      obj.visible = on;
    }
  }
  ripple(strength, x = (Math.random() - 0.5) * 1.6, z = (Math.random() - 0.5) * 1.6) {
    this.coffeeU.uRip.value[this.ripIdx++ % 4].set(x, z, this.time, strength);
  }
  puff(at, strength) {
    let array = this.motes.geometry.attributes.position.array;
    let vel = this.moteVel;
    for (let k = 0; k < this.moteN; k++) {
      let dx = array[k * 3] - at.x;
      let dy = array[k * 3 + 1] - at.y;
      let dz = array[k * 3 + 2] - at.z;
      let dist = Math.hypot(dx, dy, dz);
      if (dist < 9) {
        let push = (strength * (1 - dist / 9)) / (dist + 0.5);
        vel[k * 3] += dx * push;
        vel[k * 3 + 1] += Math.abs(dy) * push * 0.6 + 0.3 * push;
        vel[k * 3 + 2] += dz * push;
      }
    }
  }
  onImpact(power = 1) {
    this.gust += 0.35 * power;
    this.ripple(1 * power, 0, 0);
    this.puff(new Vector3(0, 0.6, 0), 2.2 * power);
    for (let leaf of this.leaves) {
      leaf.userData.v += (Math.random() - 0.5) * 0.4 * power;
    }
  }
  onLift() {
    this.gust += 0.15;
    this.ripple(0.35);
    this.puff(new Vector3(0, 0.8, 0), 1.2);
  }
  onTurn(power = 1) {
    this.gust += 0.025 * power;
    if (Math.random() < 0.25) {
      this.ripple(0.12 * power);
    }
  }
  onCelebrate() {
    if (this.night > 0.5) {
      this.fireworks.launch();
    } else {
      this.birds.flock(9);
    }
    this.gust += 0.9;
    this.ripple(1.2, 0, 0);
    this.puff(new Vector3(0, 4, 0), 3);
  }
  setThemeMix(mix) {
    this.night = mix;
    let day = LOOK.day;
    let night = LOOK.night;
    let mixColor = (a, l) => new Color(a).lerp(new Color(l), mix);
    this.sun.intensity = lerp(day.sun, night.sun, mix);
    this.sun.color.copy(mixColor(day.sunC, night.sunC));
    this.fill.intensity = lerp(day.fill, night.fill, mix);
    this.fill.color.copy(mixColor(day.fillC, night.fillC));
    this.hemi.intensity = lerp(day.hemi, night.hemi, mix);
    this.hemi.color.copy(mixColor(day.sky, night.sky));
    this.hemi.groundColor.copy(mixColor(day.ground, night.ground));
    this.lampBase = lerp(day.lamp, night.lamp, mix);
    this.lamp.intensity = this.lampBase;
    CUBE_WB.value.copy(whiteBalance(day.sunC, day.wb)).lerp(whiteBalance(LAMP_COLOR, night.wb), mix);
    CUBE_LIGHT.direct.value = 0;
    if (this.cubeEnvActive) {
      setCubeEnv(
        mix < 0.5 ? this.cubeEnvDay : this.cubeEnvNight,
        lerp(1, 0.9, mix) * (1 - 0.45 * Math.sin(Math.PI * mix)),
      );
    }
    this.halo.material.opacity = mix * 0.85;
    this.scene.environment = mix < 0.5 ? this.envDay : this.envNight;
    this.scene.environmentIntensity = lerp(day.env, night.env, mix) * (1 - 0.5 * Math.sin(Math.PI * mix));
    this.backdrop.uniforms.uNight.value = mix;
    this.coffeeU.uNight.value = mix;
    this.moteU.uNight.value = mix;
    this.moteU.uColor.value.copy(mixColor('#fff0d2', '#ffc98a'));
    let fgColor = mixColor('#e9efe4', '#1b221e');
    for (let a of this.fg) {
      a.material.color.copy(fgColor);
    }
    this.flame.material.opacity = mix;
    this.coffeeU.uLight.value.copy(mix > 0.5 ? new Vector3(0.6, 1, 0.5) : this.sunDirIn.clone().negate());
  }
  resize(width, height, dpr, camera, aspect) {
    let rw = Math.max(320, Math.round(width * dpr * 0.5));
    let rh = Math.max(200, Math.round(height * dpr * 0.5));
    this.reflector.getRenderTarget().setSize(rw, rh);
    this.reflector.material.uniforms.uTexel.value.set(1 / rw, 1 / rh);
    this.moteU.uPixel.value = dpr;
    let pxScale = (height * dpr) / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
    this.fireworks.u.uScale.value = pxScale;
    this.birds.u.uScale.value = pxScale;
    this.placeForeground(camera, aspect);
  }
  update(dt, time, state) {
    if (!this.visible) {
      return;
    }
    this.time = time;
    this.gust *= Math.exp(-dt * 1.4);
    this.wind = 0.3 + 0.18 * Math.sin(time * 0.37) + 0.1 * Math.sin(time * 1.13 + 1.7) + this.gust;
    this.backdrop.uniforms.uTime.value = time;
    this.coffeeU.uTime.value = time;
    this.moteU.uTime.value = time;
    for (let U of this.leaves) {
      let A = U.userData;
      let g = this.wind * 0.1 * Math.sin(time * 1.6 + A.phase) + this.wind * 0.05;
      A.v += ((g - A.a) * 30 - A.v * 5) * dt;
      A.a += A.v * dt;
      U.rotation.x = A.tilt + A.a;
      U.rotation.z = A.a * 0.4;
    }
    let quat = new Quaternion();
    let zAxis = new Vector3(0, 0, 1);
    for (let U of this.fg) {
      let A =
        Math.sin(time * 0.8 + U.userData.phase) * 0.02 * (0.6 + this.wind) +
        Math.sin(time * 2.3 + U.userData.phase) * 0.006 * this.wind;
      U.quaternion.copy(U.userData.baseQ).multiply(quat.setFromAxisAngle(zAxis, A));
    }
    let steamFrom = this.mug.localToWorld(new Vector3(0, 5.6, 0));
    for (let U of this.steam) {
      let A = U.userData;
      A.age += dt;
      if (A.age > 4.8) {
        A.age -= 4.8;
        A.seed = Math.random() * 10;
      }
      let g = A.age / 4.8;
      U.position.set(
        steamFrom.x +
          Math.sin(A.age * 1.3 + A.seed) * 0.4 +
          this.wind * g * 2.2 +
          (state.cubeVel ? state.cubeVel.x * 0.05 : 0),
        steamFrom.y + g * 7.5,
        steamFrom.z + Math.cos(A.age * 1.1 + A.seed) * 0.3,
      );
      U.scale.setScalar(1.4 + g * 4);
      U.material.opacity = Math.sin(Math.PI * g) * lerp(0.08, 0.16, this.night);
      U.material.rotation = A.seed + g * 0.8;
    }
    let flicker =
      0.86 + 0.08 * Math.sin(time * 12.7) + 0.05 * Math.sin(time * 23.1 + 1.3) + 0.03 * Math.sin(time * 5.3);
    this.flame.scale.set(0.48 * (0.95 + 0.1 * flicker), 0.9 * flicker, 1);
    this.halo.scale.setScalar(4.6 + 0.5 * flicker);
    this.fireworks.update(dt);
    this.birds.update(dt, time, 1 - this.night);
    this.nextBirds -= dt;
    if (this.nextBirds <= 0) {
      if (this.night < 0.5) {
        this.birds.flock(3 + Math.floor(Math.random() * 3));
      }
      this.nextBirds = 40 + Math.random() * 40;
    }
    let sunDirIn = this.sunDirIn;
    let beamMid = this.beamEntry.clone().addScaledVector(sunDirIn, 17);
    let toCam = this.stage.camera.position.clone().sub(beamMid);
    let across = toCam.sub(sunDirIn.clone().multiplyScalar(toCam.dot(sunDirIn))).normalize();
    let side = new Vector3().crossVectors(sunDirIn, across).normalize();
    let basis = new Matrix4().makeBasis(side, sunDirIn.clone().negate(), across);
    for (let U of this.rays) {
      let A = U.userData;
      U.position.copy(beamMid).addScaledVector(side, A.off);
      U.quaternion.setFromRotationMatrix(basis);
      U.scale.set(A.w, 34, 1);
      U.material.opacity = A.k * (1 - this.night) * (0.85 + 0.15 * Math.sin(time * 0.4 + A.off));
    }
    let array = this.motes.geometry.attributes.position.array;
    let vel = this.moteVel;
    let box = this.box;
    let cubePos = state.cubePos;
    let cubeVel = state.cubeVel || new Vector3();
    let spin = state.spin || 0;
    let damp = Math.exp(-dt * 0.9);
    for (let U = 0; U < this.moteN; U++) {
      let A = U * 3;
      vel[A] += (Math.sin(time * 0.3 + U) * 0.02 + this.wind * 0.012) * dt;
      vel[A + 1] += Math.cos(time * 0.23 + U * 1.7) * 0.016 * dt;
      vel[A + 2] += Math.sin(time * 0.27 + U * 2.3) * 0.016 * dt;
      let g = array[A] - cubePos.x;
      let C = array[A + 1] - cubePos.y;
      let V = array[A + 2] - cubePos.z;
      let f = g * g + C * C + V * V;
      if (f < 49) {
        let j = 1 - f / 49;
        vel[A] += (-V * spin * 0.06 + cubeVel.x * 0.35) * j * dt;
        vel[A + 1] += cubeVel.y * 0.35 * j * dt;
        vel[A + 2] += (g * spin * 0.06 + cubeVel.z * 0.35) * j * dt;
      }
      vel[A] *= damp;
      vel[A + 1] *= damp;
      vel[A + 2] *= damp;
      array[A] += vel[A] * dt;
      array[A + 1] += vel[A + 1] * dt;
      array[A + 2] += vel[A + 2] * dt;
      if (array[A] < box.x0) {
        array[A] = box.x1;
      } else if (array[A] > box.x1) {
        array[A] = box.x0;
      }
      if (array[A + 1] < box.y0) {
        array[A + 1] = box.y1;
      } else if (array[A + 1] > box.y1) {
        array[A + 1] = box.y0;
      }
      if (array[A + 2] < box.z0) {
        array[A + 2] = box.z1;
      } else if (array[A + 2] > box.z1) {
        array[A + 2] = box.z0;
      }
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
    let lift = state.lift || 0;
    this.blob.position.x = cubePos.x;
    this.blob.position.z = cubePos.z;
    let blobScale = 1 + lift * 0.7;
    this.blob.scale.set(blobScale, blobScale, blobScale);
    this.blobMat.opacity = lerp(0.62, 0.14, lift) * lerp(1, 0.8, this.night);
  }
}
const hexToRgb = (hex) => {
  let n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const SPARK_VS = `
attribute vec3 aColor;
attribute float aAlpha;
attribute float aSize;
uniform float uScale;
varying vec3 vC;
varying float vA;
void main() {
vec4 mv = modelViewMatrix * vec4(position, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = aAlpha > 0.0 ? max(1.5, aSize * uScale / -mv.z) : 0.0;
vC = aColor;
vA = aAlpha;
}`;
const SPARK_FS = `
varying vec3 vC;
varying float vA;
void main() {
float d = length(gl_PointCoord - 0.5);
float a = smoothstep(0.5, 0.0, d);
gl_FragColor = vec4(vC * a * a * vA, a * vA);
}`;
class Fireworks {
  constructor(scene) {
    let count = (this.N = 1800);
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.base = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.alpha = new Float32Array(count);
    this.size = new Float32Array(count);
    this.age = new Float32Array(count);
    this.life = new Float32Array(count);
    this.drag = new Float32Array(count);
    let geo = (this.geo = new BufferGeometry());
    let attr = (n, a) => new BufferAttribute(n, a).setUsage(DynamicDrawUsage);
    geo.setAttribute('position', attr(this.pos, 3));
    geo.setAttribute('aColor', attr(this.col, 3));
    geo.setAttribute('aAlpha', attr(this.alpha, 1));
    geo.setAttribute('aSize', attr(this.size, 1));
    this.u = { uScale: { value: 1000 } };
    this.points = new Points(
      geo,
      new ShaderMaterial({
        uniforms: this.u,
        vertexShader: SPARK_VS,
        fragmentShader: SPARK_FS,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.i = 0;
    this.t = 0;
    this.queue = [];
    this.rockets = [];
    this.live = 0;
    this.palette = FACE_HEX.map(hexToRgb);
  }
  spark(x, y, z, vx, vy, vz, rgb, life, size, drag = 1.1) {
    let slot = this.i++ % this.N;
    let k = slot * 3;
    this.pos[k] = x;
    this.pos[k + 1] = y;
    this.pos[k + 2] = z;
    this.vel[k] = vx;
    this.vel[k + 1] = vy;
    this.vel[k + 2] = vz;
    this.base[k] = rgb[0];
    this.base[k + 1] = rgb[1];
    this.base[k + 2] = rgb[2];
    this.age[slot] = 0;
    this.life[slot] = life;
    this.size[slot] = size;
    this.drag[slot] = drag;
    this.alpha[slot] = 1;
    this.live = 4;
  }
  launch() {
    for (let n = 0; n < 7; n++) {
      let palette = this.palette;
      this.queue.push({
        at: this.t + 0.15 + n * 0.6 + Math.random() * 0.25,
        x: -10 + Math.random() * 76,
        y: 8 + Math.random() * 10,
        z: -200 - Math.random() * 30,
        c: palette[Math.floor(Math.random() * 6)],
        c2: palette[Math.floor(Math.random() * 6)],
      });
    }
  }
  update(dt) {
    this.t += dt;
    this.queue = this.queue.filter((e) => {
      if (this.t < e.at) {
        return true;
      }
      this.rockets.push({ x: e.x + (Math.random() - 0.5) * 4, y: -4, z: e.z, ty: e.y, c: e.c, c2: e.c2 });
      return false;
    });
    this.rockets = this.rockets.filter((e) => {
      e.y += 30 * dt;
      this.spark(
        e.x + (Math.random() - 0.5) * 0.2,
        e.y,
        e.z,
        (Math.random() - 0.5) * 0.6,
        -2,
        0,
        [1, 0.8, 0.55],
        0.5,
        0.5,
        2,
      );
      if (e.y < e.ty) {
        return true;
      }
      for (let o = 0; o < 110; o++) {
        let n = Math.random() * 2 - 1;
        let a = Math.random() * Math.PI * 2;
        let l = Math.sqrt(1 - n * n);
        let r = 13 + Math.random() * 3.5;
        this.spark(
          e.x,
          e.y,
          e.z,
          l * Math.cos(a) * r,
          n * r,
          l * Math.sin(a) * r,
          o % 3 === 0 ? e.c2 : e.c,
          1.6 + Math.random() * 0.8,
          1.3,
        );
      }
      for (let o = 0; o < 26; o++) {
        let n = Math.random() * 2 - 1;
        let a = Math.random() * Math.PI * 2;
        let l = Math.sqrt(1 - n * n);
        let r = 5 + Math.random() * 4;
        this.spark(e.x, e.y, e.z, l * Math.cos(a) * r, n * r, l * Math.sin(a) * r, [1, 0.95, 0.85], 2.3, 0.45, 1.6);
      }
      return false;
    });
    if (!this.live) {
      return;
    }
    let alive = false;
    for (let e = 0; e < this.N; e++) {
      if (this.alpha[e] <= 0) {
        continue;
      }
      let o = e * 3;
      this.age[e] += dt;
      let n = this.age[e] / this.life[e];
      if (n >= 1) {
        this.alpha[e] = 0;
        continue;
      }
      alive = true;
      let a = Math.exp(-this.drag[e] * dt);
      this.vel[o] *= a;
      this.vel[o + 1] = this.vel[o + 1] * a - 7 * dt;
      this.vel[o + 2] *= a;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      let l = Math.max(0, 1 - n * 5);
      for (let r = 0; r < 3; r++) {
        this.col[o + r] = this.base[o + r] * (1 - l) + l;
      }
      this.alpha[e] = Math.max(
        0.001,
        (1 - n) ** 1.3 * (n > 0.62 ? 0.5 + 0.5 * Math.sin(this.age[e] * 40 + e) : 1) * 1.5,
      );
    }
    for (let e of ['position', 'aColor', 'aAlpha', 'aSize']) {
      this.geo.attributes[e].needsUpdate = true;
    }
    if (!alive && !this.rockets.length && !this.queue.length) {
      this.live--;
    }
  }
}
const BIRD_VS = `
attribute float aFlap;
attribute float aSize;
uniform float uScale;
varying float vFlap;
void main() {
vec4 mv = modelViewMatrix * vec4(position, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = aSize > 0.0 ? aSize * uScale / -mv.z : 0.0;
vFlap = aFlap;
}`;
const BIRD_FS = `
uniform vec3 uColor;
uniform float uOpacity;
varying float vFlap;
void main() {
vec2 p = gl_PointCoord - 0.5;
p.y = -p.y;
float ax = abs(p.x);
if (ax > 0.47) discard;
float y = vFlap * ax * 0.95 - 0.3 * ax * ax;
float th = 0.05 * (1.0 - ax / 0.5) + 0.012;
float a = smoothstep(th + 0.025, th, abs(p.y - y));
a = max(a, smoothstep(0.075, 0.045, length(p * vec2(1.0, 1.6))));
if (a < 0.02) discard;
gl_FragColor = vec4(uColor, a * uOpacity);
}`;
class Birds {
  constructor(scene) {
    let count = (this.N = 16);
    this.pos = new Float32Array(count * 3);
    this.flap = new Float32Array(count);
    this.size = new Float32Array(count);
    this.b = Array.from({ length: count }, () => ({ alive: false }));
    let geo = (this.geo = new BufferGeometry());
    let attr = (n, a) => new BufferAttribute(n, a).setUsage(DynamicDrawUsage);
    geo.setAttribute('position', attr(this.pos, 3));
    geo.setAttribute('aFlap', attr(this.flap, 1));
    geo.setAttribute('aSize', attr(this.size, 1));
    this.u = { uScale: { value: 1000 }, uColor: { value: new Color(0.2, 0.22, 0.26) }, uOpacity: { value: 1 } };
    this.points = new Points(
      geo,
      new ShaderMaterial({
        uniforms: this.u,
        vertexShader: BIRD_VS,
        fragmentShader: BIRD_FS,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  flock(n) {
    let height = 12 + Math.random() * 8;
    let k = 0;
    for (let bird of this.b) {
      if (!(bird.alive || k >= n)) {
        Object.assign(bird, {
          alive: true,
          x: 86 + k * 2.4 + Math.random() * 2,
          y: height + (k % 2 ? 1 : -1) * k * 0.35 + Math.random() * 0.6,
          z: -150 - Math.random() * 12,
          sp: 4.2 + Math.random() * 0.9,
          ph: Math.random() * 6,
          f: 6 + Math.random() * 2,
        });
        k++;
      }
    }
  }
  update(dt, time, opacity) {
    this.u.uOpacity.value = opacity;
    this.b.forEach((bird, k) => {
      if (bird.alive) {
        bird.x -= bird.sp * dt;
        bird.y += Math.sin(time * 0.6 + bird.ph) * 0.25 * dt;
        if (bird.x < -40) {
          bird.alive = false;
        }
      }
      let gliding = Math.sin(time * 0.35 + (bird.ph || 0)) > 0.55;
      this.pos[k * 3] = bird.x || 0;
      this.pos[k * 3 + 1] = bird.y || 0;
      this.pos[k * 3 + 2] = bird.z || -150;
      this.flap[k] = gliding
        ? 0.12 + 0.05 * Math.sin(time * 2 + bird.ph)
        : 0.55 * Math.sin(time * (bird.f || 6) + (bird.ph || 0));
      this.size[k] = bird.alive ? 1.5 : 0;
    });
    for (let o of ['position', 'aFlap', 'aSize']) {
      this.geo.attributes[o].needsUpdate = true;
    }
  }
}
