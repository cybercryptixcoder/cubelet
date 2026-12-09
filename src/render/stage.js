// The renderer, the camera, and the frame loop. The cube hangs in a small hierarchy so that each kind of
// motion stays independent: float (position, bob, hop) > tilt (leans toward the cursor) > spin
// (flourishes) > orbit (the viewing angle) > the cube.
import * as THREE from 'three';

const V3 = THREE.Vector3;
// Camera framing: a little back and high while the cube rests on the desk, closer once it wakes.
const POSES = {
  rest: { pos: new V3(0, 8.4, 21.5), look: new V3(0, 2.4, -1.5) },
  awake: { pos: new V3(0, 6.3, 19.6), look: new V3(0, 3.7, -0.6) },
};
const BASE_FOV = 31;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.VSMShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 3000);

    this.float = new THREE.Group();
    this.tilt = new THREE.Group();
    this.spin = new THREE.Group();
    this.orbit = new THREE.Group();
    this.scene.add(this.float);
    this.float.add(this.tilt);
    this.tilt.add(this.spin);
    this.spin.add(this.orbit);

    this.lift = 0;
    this.parallax = { x: 0, y: 0 };
    this.shake = 0;
    this.theme = 'light';
    this.themeMix = 0;
    this.themeTarget = 0;
    this.frameHooks = [];
    this.layout = { w: 1, h: 1, cx: 0, cy: 0 };
    this.safe = { top: 90, bottom: 220 };
    this.time = undefined;
  }

  setEnvironment(env) {
    this.env = env;
    env.setThemeMix(this.themeMix);
  }

  setTheme(theme, instant = false) {
    this.theme = theme;
    this.themeTarget = theme === 'dark' ? 1 : 0;
    if (instant) {
      this.themeMix = this.themeTarget;
      this.env?.setThemeMix(this.themeMix);
    }
  }

  pose(k) {
    const e = k * k * (3 - 2 * k);
    return {
      pos: POSES.rest.pos.clone().lerp(POSES.awake.pos, e),
      look: POSES.rest.look.clone().lerp(POSES.awake.look, e),
    };
  }

  fovFor(pose, aspect) {
    // Narrow screens widen the lens so the cube and a little of the room stay in frame.
    const dist = pose.pos.distanceTo(pose.look);
    let tanHalf = Math.max(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)), 4.6 / (dist * aspect));
    // Phones: also make sure the cube fits the free area between the top bar and the controls (and, on a
    // phone held sideways, to the left of the controls).
    const sf = this.safeNow || this.safe;
    if (sf && sf.bias === 1) {
      const band = this.layout.h - sf.top - sf.bottom;
      if (band > 60) tanHalf = Math.max(tanHalf, (5.5 * this.layout.h) / (2 * dist * 0.86 * band));
      const across = this.layout.w - (sf.left || 0) - (sf.right || 0);
      if (across > 60 && across < this.layout.w) tanHalf = Math.max(tanHalf, (5.5 * this.layout.h) / (2 * dist * 0.86 * across));
    }
    return THREE.MathUtils.radToDeg(2 * Math.atan(tanHalf));
  }

  // safe: { top, bottom, left, right } pixels taken by the interface, and bias, how strongly to centre
  // the cube in the space left between them (1 on phones).
  resize(w, h, safe = this.safe) {
    this.safe = safe;
    if (!this.safeNow) this.safeNow = { ...safe };
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, this.maxPixelRatio || 2));
    this.renderer.setSize(w, h, false);
    this.layout = { w, h, cx: w / 2, cy: h / 2 };
    this.updateCamera();
    const awake = this.pose(1);
    this.env?.resize(w, h, this.renderer.getPixelRatio(), { ...awake, fov: this.fovFor(awake, w / h) }, w / h);
  }

  // The free band between the top chrome and the controls. Changes glide rather than jump.
  setSafe(safe) {
    this.safe = safe;
    if (!this.safeNow) this.safeNow = { ...safe };
    this.updateCamera();
  }

  updateCamera() {
    const { w, h } = this.layout;
    const aspect = w / h;
    const p = this.pose(this.lift);
    const cam = this.camera;
    if (this.wall) return this.wallCamera(w, h);
    const px = this.parallax.x,
      py = this.parallax.y;
    cam.position.copy(p.pos).add(new V3(px * 0.5, -py * 0.28 + this.shake * 0.05 * Math.sin((this.time || 0) * 60), 0));
    cam.lookAt(p.look.clone().add(new V3(px * 0.12, -py * 0.06, 0)));
    cam.fov = this.fovFor(p, aspect);
    cam.aspect = aspect;
    // Shift the frame so the cube sits in the space between the top chrome and the toolbar.
    const sf = this.safeNow || this.safe;
    const offsetY = ((sf.bottom - sf.top) / 2) * (sf.bias ?? 0.55);
    const offsetX = (((sf.right || 0) - (sf.left || 0)) / 2) * (sf.bias ?? 0.55);
    cam.setViewOffset(w, h, offsetX, offsetY, w, h);
    cam.updateProjectionMatrix();
    const c = this.project(this.float.getWorldPosition(new V3()));
    this.layout.cx = c.x;
    this.layout.cy = c.y;
  }

  // Wallpaper mode: a still image fills the screen (cover-fit), and the camera is placed so the cube
  // floats at the image's chosen spot and size. wp: { tex, aspect, u, v, size, el }.
  setWallpaper(wp) {
    if (!this.bgMesh) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTex: { value: null },
          uScale: { value: new THREE.Vector2(1, 1) },
          uOffset: { value: new THREE.Vector2() },
        },
        vertexShader:
          'varying vec2 vUv;\nvoid main() {\nvUv = position.xy * 0.5 + 0.5;\ngl_Position = vec4(position.xy, 1.0, 1.0);\n}',
        fragmentShader:
          'uniform sampler2D uTex;\nuniform vec2 uScale;\nuniform vec2 uOffset;\nvarying vec2 vUv;\nvoid main() {\ngl_FragColor = texture2D(uTex, vUv * uScale + uOffset);\n#include <colorspace_fragment>\n}',
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      this.bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      this.bgMesh.frustumCulled = false;
      this.bgMesh.renderOrder = -1000;
      this.scene.add(this.bgMesh);
    }
    this.wall = wp || null;
    this.bgMesh.visible = !!wp;
    if (wp) this.bgMesh.material.uniforms.uTex.value = wp.tex;
    if (this.layout.w > 1) this.updateCamera();
  }

  wallCamera(w, h) {
    const wp = this.wall,
      cam = this.camera;
    const As = w / h,
      Ai = wp.aspect;
    let sx = 1,
      sy = 1,
      ox = 0,
      oy = 0;
    if (Ai > As) {
      sx = As / Ai;
      ox = (1 - sx) / 2;
    } else {
      sy = Ai / As;
      oy = (1 - sy) / 2;
    }
    const U = this.bgMesh.material.uniforms;
    U.uScale.value.set(sx, sy);
    U.uOffset.value.set(ox, oy);
    const sfw = this.safeNow || this.safe;
    const freeL = sfw.left || 0,
      freeR = w - (sfw.right || 0);
    let tx = Math.min(w * 0.8, Math.max(w * 0.2, ((wp.u - ox) / sx) * w));
    let ty = Math.min(h * 0.72, Math.max(h * 0.28, (1 - (1 - wp.v - oy) / sy) * h));
    let px = Math.min((h / sy) * wp.size, Math.min(w, h) * 0.62);
    // Keep the cube inside the free band (on phones the controls take a large share of the screen).
    const sf = this.safeNow || this.safe,
      band = h - sf.top - sf.bottom;
    const phone = w < 760 || h < 600;
    const extent = phone ? 5.0 : 4.3; // the tilted cube's on-screen height, in cube units
    if (band > 0) px = Math.min(px, band * (phone ? 0.7 : 0.8));
    if (band > 0 && phone) ty = Math.min(h - sf.bottom - px * 0.62, Math.max(sf.top + px * 0.6, ty));
    if (freeR - freeL < w) {
      px = Math.min(px, (freeR - freeL) * 0.7);
      tx = (freeL + freeR) / 2;
    }
    const fov = 30,
      tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const d = (extent * h) / (2 * tanHalf * px);
    const target = new V3(0, 4.35, 0);
    const el = wp.el ?? 0.12;
    cam.position.set(this.parallax.x * 0.25, target.y + Math.sin(el) * d - this.parallax.y * 0.12, Math.cos(el) * d);
    cam.lookAt(target);
    cam.fov = fov;
    cam.aspect = w / h;
    cam.setViewOffset(w, h, w / 2 - tx, h / 2 - ty, w, h);
    cam.updateProjectionMatrix();
    const c = this.project(this.float.getWorldPosition(new V3()));
    this.layout.cx = c.x;
    this.layout.cy = c.y;
  }

  // manual: no animation loop (the test harness steps time itself with advance()).
  start({ manual = false } = {}) {
    this.time = 0;
    this.last = performance.now();
    this.manual = manual;
    if (manual) return this.renderer.render(this.scene, this.camera);
    this.slow = 0;
    this.renderer.setAnimationLoop(() => {
      const now = performance.now();
      const raw = (now - this.last) / 1000;
      this.last = now;
      this.adaptQuality(raw);
      this.step(Math.min(raw, 1 / 20));
      this.renderer.render(this.scene, this.camera);
    });
  }

  // Only if the GPU genuinely can't keep up do we lower resolution, and never below a floor that keeps
  // edges clean on high-density screens.
  adaptQuality(raw) {
    if (this.time < 5 || this.qualityLocked || document.hidden) return;
    this.slow = raw > 0.034 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 120) {
      this.slow = 0;
      const floor = (window.devicePixelRatio || 1) >= 2 ? 1.5 : 1;
      const pr = this.renderer.getPixelRatio();
      const next = Math.max(floor, Math.round((pr - 0.25) * 100) / 100);
      if (next < pr) {
        this.maxPixelRatio = next;
        this.resize(this.layout.w, this.layout.h);
      } else this.qualityLocked = true;
    }
  }

  step(dt) {
    this.time += dt;
    if (Math.abs(this.themeMix - this.themeTarget) > 0.001) {
      this.themeMix += (this.themeTarget - this.themeMix) * Math.min(1, dt * 2.2);
      if (Math.abs(this.themeMix - this.themeTarget) < 0.002) this.themeMix = this.themeTarget;
      this.env?.setThemeMix(this.themeMix);
    }
    this.shake *= Math.exp(-dt * 10);
    if (this.safeNow) {
      for (const k of ['top', 'bottom', 'left', 'right'])
        this.safeNow[k] = (this.safeNow[k] || 0) + ((this.safe[k] || 0) - (this.safeNow[k] || 0)) * Math.min(1, dt * 6);
      this.safeNow.bias = this.safe.bias;
    }
    for (const hook of this.frameHooks) hook(dt, this.time);
    this.updateCamera();
  }

  advance(seconds, render = true, dt = 1 / 60) {
    for (let t = 0; t < seconds; t += dt) this.step(dt);
    this.last = performance.now();
    if (render) this.renderer.render(this.scene, this.camera);
  }

  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.layout.w, y: (-p.y * 0.5 + 0.5) * this.layout.h };
  }
}
