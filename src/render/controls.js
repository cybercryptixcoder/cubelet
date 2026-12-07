// Pointer handling and the cube's body language. Dragging on a sticker turns a layer, dragging anywhere else
// orbits the view, a tap pokes the cube. The cube rests on the desk until it is picked up ("waking"), floats
// while awake, and settles back down when left alone. Small springs add tilt toward the cursor, parallax,
// squash on impact and a hop on celebration.
import { Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { AXES, moveFromLayerTurn } from './cube-mesh.js';
import { CUBE_REST_Y, CUBE_HOVER_Y } from '../scenes/desk.js';

const QUARTER = Math.PI / 2;
const DRAG_THRESHOLD = 7;
const HOME_YAW = -0.78;
const HOME_PITCH = 0.46;
const REST_YAW = -0.55;
const PITCH_LIMIT = 1.45;
const qPitch = new Quaternion();
const qYaw = new Quaternion();
const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const easeInOutCubic = (x) => {
  if (x < 0.5) {
    return 4 * x * x * x;
  }
  return 1 - (-2 * x + 2) ** 3 / 2;
};
const easeOutBack = (x, overshoot = 1.25) => 1 + (overshoot + 1) * (x - 1) ** 3 + overshoot * (x - 1) ** 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
class Spring {
  constructor(stiffness = 70, damping = 13) {
    this.x = 0;
    this.v = 0;
    this.target = 0;
    this.k = stiffness;
    this.d = damping;
  }
  step(dt) {
    let force = (this.target - this.x) * this.k - this.v * this.d;
    this.v += force * dt;
    this.x += this.v * dt;
    return this.x;
  }
}
export class Interaction {
  constructor({ stage, cube, canvas, hooks }) {
    this.stage = stage;
    this.cube = cube;
    this.canvas = canvas;
    this.hooks = hooks;
    this.ray = new Raycaster();
    this.ndc = new Vector2();
    this.mode = 'idle';
    this.tiltX = new Spring(55, 11);
    this.tiltY = new Spring(55, 11);
    this.shiftX = new Spring(40, 10);
    this.shiftY = new Spring(40, 10);
    this.parX = new Spring(18, 8);
    this.parY = new Spring(18, 8);
    this.squash = new Spring(260, 12);
    this.hop = new Spring(90, 9);
    this.orbitVel = new Vector2();
    this.homing = null;
    this.presence = 'rest';
    this.lift = 0;
    this.awakeK = 0;
    this.yaw = REST_YAW;
    this.pitch = 0;
    this.base = new Quaternion();
    this.applyOrbit();
    this.cursor = null;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.tiltStrength = 1;
    this.bind();
  }
  get awake() {
    return this.presence === 'awake';
  }
  bind() {
    let canvas = this.canvas;
    canvas.addEventListener('pointerdown', (ev) => this.down(ev));
    window.addEventListener('pointermove', (ev) => this.move(ev));
    window.addEventListener('pointerup', (ev) => this.up(ev));
    window.addEventListener('pointercancel', (ev) => this.up(ev));
    canvas.addEventListener('dblclick', (ev) => {
      if (this.awake && !this.pick(ev.clientX, ev.clientY)) {
        this.goHome();
      }
    });
    document.addEventListener('mouseleave', () => (this.cursor = null));
    window.addEventListener('blur', () => (this.cursor = null));
  }
  pick(x, y) {
    let rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.stage.camera);
    return this.cube.hit(this.ray);
  }
  down(ev) {
    if (ev.button !== 0 && ev.pointerType === 'mouse') {
      return;
    }
    this.hooks.onActivity?.();
    let hit = this.pick(ev.clientX, ev.clientY);
    if (!this.awake) {
      if (hit && this.presence === 'rest') {
        this.hooks.onWakeRequest?.();
      }
      return;
    }
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch {}
    this.start = { x: ev.clientX, y: ev.clientY, t: performance.now(), hit, id: ev.pointerId };
    this.last = { x: ev.clientX, y: ev.clientY, t: performance.now() };
    this.homing = null;
    this.orbitVel.set(0, 0);
    this.mode = hit && this.hooks.canTurn() ? 'pending-turn' : 'pending-orbit';
    this.canvas.classList.add('is-grabbing');
    this.cube.setHover(null);
  }
  move(ev) {
    let now = performance.now();
    this.cursor = { x: ev.clientX, y: ev.clientY };
    if (this.mode === 'idle') {
      if (ev.pointerType === 'mouse' && ev.target === this.canvas) {
        let stepX = this.pick(ev.clientX, ev.clientY);
        this.cube.setHover(stepX && this.awake && !this.cube.busy ? stepX : null);
        this.canvas.classList.toggle('is-over-cube', !!stepX);
      } else {
        this.cube.setHover(null);
      }
      return;
    }
    if (!this.start || ev.pointerId !== this.start.id) {
      return;
    }
    let dx = ev.clientX - this.start.x;
    let dy = ev.clientY - this.start.y;
    if (this.mode === 'pending-turn' || this.mode === 'pending-orbit') {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return;
      }
      if (this.mode === 'pending-turn' && this.beginTurn(dx, dy)) {
        this.mode = 'turning';
      } else {
        this.mode = 'orbiting';
      }
    }
    if (this.mode === 'orbiting') {
      let stepX = ev.clientX - this.last.x;
      let stepY = ev.clientY - this.last.y;
      let secs = Math.max(1, now - this.last.t) / 1000;
      this.rotateOrbit(stepX, stepY);
      this.orbitVel
        .set(stepX / secs, stepY / secs)
        .multiplyScalar(0.5)
        .add(this.orbitVel.clone().multiplyScalar(0.5));
    } else {
      if (this.mode === 'turning') {
        this.updateTurn(dx, dy, now);
      }
    }
    this.last = { x: ev.clientX, y: ev.clientY, t: now };
  }
  up(ev) {
    if (!this.start || (ev.pointerId !== undefined && ev.pointerId !== this.start.id)) {
      return;
    }
    this.canvas.classList.remove('is-grabbing');
    let wasTap = this.mode === 'pending-turn' || this.mode === 'pending-orbit';
    if (this.mode === 'turning') {
      this.endTurn();
    }
    if (this.mode === 'orbiting' && performance.now() - this.last.t > 80) {
      this.orbitVel.set(0, 0);
    }
    if (wasTap && this.start.hit) {
      this.poke();
    }
    this.mode = 'idle';
    this.start = null;
  }
  applyOrbit(base = this.base) {
    qPitch.setFromAxisAngle(AXES[0], this.pitch);
    qYaw.setFromAxisAngle(AXES[1], this.yaw);
    this.stage.orbit.quaternion.copy(qPitch).multiply(qYaw).multiply(base);
  }
  rotateOrbit(dx, dy) {
    this.yaw += dx * 0.0072;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + dy * 0.0072));
    this.applyOrbit();
  }
  goHome(base = this.base, duration = 0.75) {
    let TAU = Math.PI * 2;
    let delta = (HOME_YAW - this.yaw) % TAU;
    if (delta > Math.PI) {
      delta -= TAU;
    }
    if (delta < -Math.PI) {
      delta += TAU;
    }
    this.homing = {
      yaw0: this.yaw,
      yaw1: this.yaw + delta,
      pitch0: this.pitch,
      base0: this.base.clone(),
      base1: base.clone(),
      t: 0,
      duration,
    };
    this.orbitVel.set(0, 0);
  }
  wake(opts = {}) {
    if (this.presence === 'awake') {
      opts.midway?.();
      opts.done?.();
      return;
    }
    if (this.presence === 'waking') {
      let w = this.waking;
      let prevMidway = w.midway;
      let prevDone = w.done;
      w.midway = () => {
        prevMidway?.();
        opts.midway?.();
      };
      w.done = () => {
        prevDone?.();
        opts.done?.();
      };
      return;
    }
    if (this.presence === 'settling') {
      this.presence = 'waking';
      this.waking = {
        t: 0.35,
        from: { yaw: this.yaw, pitch: this.pitch, lift: this.lift },
        twirl: 0,
        midway: opts.midway,
        done: opts.done,
        midFired: false,
      };
      return;
    }
    this.presence = 'waking';
    this.homing = null;
    this.orbitVel.set(0, 0);
    this.squash.v -= 2.6;
    this.waking = {
      t: 0,
      from: { yaw: this.yaw, pitch: 0, lift: 0 },
      twirl: this.reduced ? 0 : -Math.PI * 2,
      midway: opts.midway,
      done: opts.done,
      midFired: false,
      lifted: false,
    };
  }
  settle() {
    if (this.presence !== 'awake' || this.noRest) {
      return false;
    }
    this.presence = 'settling';
    this.homing = null;
    this.orbitVel.set(0, 0);
    this.cube.setHover(null);
    let delta = (REST_YAW - this.yaw) % (Math.PI / 2);
    if (delta > Math.PI / 4) {
      delta -= Math.PI / 2;
    }
    if (delta < -Math.PI / 4) {
      delta += Math.PI / 2;
    }
    this.settling = { t: 0, yaw0: this.yaw, yaw1: this.yaw + delta, pitch0: this.pitch, lift0: this.lift };
    return true;
  }
  setAwake() {
    this.presence = 'awake';
    this.waking = this.settling = null;
    this.homing = null;
    this.lift = 1;
    this.awakeK = 1;
    this.bobK = 1;
    this.yaw = HOME_YAW;
    this.pitch = HOME_PITCH;
    this.applyOrbit();
  }
  poke() {
    this.squash.v -= 3.2;
    this.hooks.onPoke?.();
  }
  celebrate() {
    if (!this.reduced) {
      this.hop.v += 4.2;
    }
  }
  nudge(power = 1) {
    this.squash.v -= 1.4 * power;
  }
  screenDir(point, axis) {
    let group = this.cube.group;
    let tangent = new Vector3().crossVectors(AXES[axis], point);
    let p0 = group.localToWorld(point.clone());
    let p1 = group.localToWorld(point.clone().addScaledVector(tangent, 0.1));
    let s0 = this.stage.project(p0);
    let s1 = this.stage.project(p1);
    return new Vector2((s1.x - s0.x) / 0.1, (s1.y - s0.y) / 0.1);
  }
  beginTurn(dx, dy) {
    let hit = this.start.hit;
    let dir = new Vector2(dx, dy).normalize();
    let best = null;
    for (let axis = 0; axis < 3; axis++) {
      if (axis === hit.normalAxis) {
        continue;
      }
      let dirOnScreen = this.screenDir(hit.point, axis);
      let len = dirOnScreen.length();
      if (len < 0.001) {
        continue;
      }
      let score = Math.abs(dir.dot(dirOnScreen) / len);
      if (!best || score > best.score) {
        best = { axis, s: dirOnScreen, score };
      }
    }
    if (!best) {
      return false;
    }
    let layer = Math.max(-1, Math.min(1, Math.round(hit.cubie.userData.pos[best.axis])));
    this.cube.beginLayer(best.axis, [layer]);
    this.cube.drag = true;
    this.turn = { axis: best.axis, layer, s: best.s, angle: 0, lastQuarter: 0, vel: 0, lastT: performance.now() };
    this.hooks.onDragTurnStart?.();
    return true;
  }
  updateTurn(dx, dy, now) {
    let turn = this.turn;
    let angle = new Vector2(dx, dy).dot(turn.s) / turn.s.lengthSq();
    let secs = Math.max(1, now - turn.lastT) / 1000;
    turn.vel = turn.vel * 0.6 + ((angle - turn.angle) / secs) * 0.4;
    turn.lastT = now;
    turn.angle = angle;
    this.cube.setLayerAngle(turn.axis, angle);
    let quarter = Math.round(angle / QUARTER);
    if (quarter !== turn.lastQuarter) {
      turn.lastQuarter = quarter;
      this.hooks.onDetent?.();
    }
  }
  endTurn() {
    let turn = this.turn;
    this.turn = null;
    let flick = Math.max(-0.45, Math.min(0.45, turn.vel * 0.06));
    let quarters = Math.round(turn.angle / QUARTER + flick);
    let remaining = Math.abs(quarters * QUARTER - turn.angle);
    let duration = Math.max(0.09, Math.min(0.26, remaining * 0.22 + 0.07));
    this.cube.drag = null;
    this.cube.settle(turn.axis, turn.angle, quarters, duration, easeOutCubic, () => {
      let move = moveFromLayerTurn(turn.axis, turn.layer, quarters);
      this.hooks.onTurnCommit(move);
    });
    this.hooks.onDragTurnRelease?.(duration, quarters !== 0);
  }
  update(dt, time, { busyScrambling }) {
    let stage = this.stage;
    if (this.presence === 'waking') {
      let st = this.waking;
      st.t = Math.min(1, st.t + dt / 0.95);
      let k = clamp01((st.t - 0.12) / 0.88);
      if (k > 0 && !st.lifted) {
        st.lifted = true;
        this.hooks.onLift?.();
      }
      this.lift = st.from.lift + (1 - st.from.lift) * easeOutBack(k, 1.1);
      let eased = easeOutCubic(k);
      this.yaw = st.from.yaw + (HOME_YAW + st.twirl - st.from.yaw) * eased;
      this.pitch = st.from.pitch + (HOME_PITCH - st.from.pitch) * easeInOutCubic(k);
      this.applyOrbit();
      if (k >= 0.5 && !st.midFired) {
        st.midFired = true;
        st.midway?.();
      }
      if (st.t >= 1) {
        this.yaw = HOME_YAW;
        this.pitch = HOME_PITCH;
        this.applyOrbit();
        this.lift = 1;
        this.presence = 'awake';
        if (!st.midFired) {
          st.midway?.();
        }
        this.waking = null;
        st.done?.();
        this.hooks.onAwake?.();
      }
    } else if (this.presence === 'settling') {
      let st = this.settling;
      st.t = Math.min(1, st.t + dt / 1.5);
      let k = easeInOutCubic(st.t);
      this.lift = st.lift0 * (1 - st.t ** 2.2);
      this.yaw = st.yaw0 + (st.yaw1 - st.yaw0) * k;
      this.pitch = st.pitch0 * (1 - k);
      this.applyOrbit();
      if (st.t >= 1) {
        this.lift = 0;
        this.presence = 'rest';
        this.settling = null;
        this.squash.v -= 2.2;
        this.hooks.onLand?.();
      }
    }
    let target = this.presence === 'awake' || this.presence === 'waking' ? 1 : 0;
    this.awakeK += (target - this.awakeK) * Math.min(1, dt * 3);
    // Let a flicked orbit coast to a stop.
    if (this.awake && this.mode !== 'orbiting' && this.orbitVel.lengthSq() > 1) {
      this.rotateOrbit(this.orbitVel.x * dt, this.orbitVel.y * dt);
      this.orbitVel.multiplyScalar(Math.exp(-dt * 4.2));
    }
    // Ease back to the home view (double-click on the background, or after a solve).
    if (this.awake && this.homing) {
      let st = this.homing;
      st.t = Math.min(1, st.t + dt / st.duration);
      let k = easeInOutCubic(st.t);
      this.yaw = st.yaw0 + (st.yaw1 - st.yaw0) * k;
      this.pitch = st.pitch0 + (HOME_PITCH - st.pitch0) * k;
      let eased = new Quaternion().slerpQuaternions(st.base0, st.base1, k);
      if (st.t >= 1) {
        this.base.copy(st.base1);
        this.homing = null;
        this.applyOrbit();
      } else {
        this.applyOrbit(eased);
      }
    }
    let layout = stage.layout;
    let cx = 0;
    let cy = 0;
    let px = 0;
    let py = 0;
    if (this.cursor && !this.reduced) {
      cx = Math.max(-1, Math.min(1, (this.cursor.x - layout.cx) / (layout.w * 0.5)));
      cy = Math.max(-1, Math.min(1, (this.cursor.y - layout.cy) / (layout.h * 0.5)));
      px = Math.max(-1, Math.min(1, (this.cursor.x / layout.w) * 2 - 1));
      py = Math.max(-1, Math.min(1, (this.cursor.y / layout.h) * 2 - 1));
    }
    let calm = this.mode === 'turning' || this.mode === 'orbiting' ? 0.35 : 1;
    let tilt = this.tiltStrength * calm * this.awakeK;
    this.tiltY.target = cx * 0.16 * tilt;
    this.tiltX.target = cy * 0.11 * tilt;
    this.shiftX.target = cx * 0.1 * tilt;
    this.shiftY.target = -cy * 0.06 * tilt;
    stage.tilt.rotation.y = this.tiltY.step(dt);
    stage.tilt.rotation.x = this.tiltX.step(dt);
    stage.tilt.position.x = this.shiftX.step(dt);
    stage.tilt.position.z = this.shiftY.step(dt) * 0.5;
    this.parX.target = px;
    this.parY.target = py;
    stage.parallax.x = this.parX.step(dt);
    stage.parallax.y = this.parY.step(dt);
    let bobTarget = this.reduced ? 0 : busyScrambling ? 0.025 : 0.07;
    this.bobAmp = (this.bobAmp ?? bobTarget) + (bobTarget - (this.bobAmp ?? bobTarget)) * Math.min(1, dt * 2);
    let bob = (Math.sin(time * 1.05) * this.bobAmp + this.bobAmp) * (this.presence === 'awake' ? 1 : 0);
    this.bobK = (this.bobK ?? 0) + ((this.presence === 'awake' ? 1 : 0) - (this.bobK ?? 0)) * Math.min(1, dt * 1.5);
    let hop = this.hop.step(dt);
    let squash = this.squash.step(dt) * 0.05;
    let sy = 1 + squash;
    let y = CUBE_REST_Y + (CUBE_HOVER_Y - CUBE_REST_Y) * this.lift + bob * this.bobK + Math.max(0, hop);
    let sink = (1 - Math.min(1, this.lift * 3)) * (1 - sy) * 1.49;
    stage.float.position.set(0, y - sink, 0);
    stage.float.rotation.z = Math.sin(time * 0.6) * 0.012 * (this.reduced ? 0 : this.bobK);
    stage.float.scale.set(1 - squash * 0.5, sy, 1 - squash * 0.5);
    stage.lift = this.lift;
  }
}
