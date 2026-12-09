// The application: wires the 3D stage, the cube, the desk scene, sound and the interface together, and
// owns the state that the interface shows (the current sequence, the move timeline, history and times).
import { Quaternion, Vector3, Texture, SRGBColorSpace, LinearMipmapLinearFilter } from 'three';
import { CubeModel, parseAlg, fmtMove, fmtAlg, invertMove, sameMove, stickerIndexAt } from './cube/model.js';
import { MODES, MODE_GROUPS, modeById, generate, seeded } from './cube/scrambles.js';
import { initSolver, solve } from './cube/solver.js';
import { Stage } from './render/stage.js';
import { Cube3D, FACE_CSS, makeCubeEnv, setCubeEnv, lightFromImage } from './render/cube-mesh.js';
import { Interaction } from './render/controls.js';
import { loadWood, WOOD_THUMB } from './render/wood.js';
import { DeskScene } from './scenes/desk.js';
import { WALLPAPERS } from './scenes/wallpapers.js';
import { Sound, Ambient, TRACKS } from './audio.js';
import { isoSVG, netSVG, glyphSVG } from './ui/diagrams.js';
import { store } from './settings.js';
import { gallery, makePicture } from './gallery.js';
import { newKey, normalizeKey, keyRandom, keyLength, keyLengthCode } from './keys.js';
import { Ink } from './ui/ink.js';
import { cubeArt, keyArt, notebookArt, stopwatchArt } from './ui/art.js';

const $ = (s) => document.getElementById(s);
const SPEEDS = [0.25, 0.33, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, Infinity];
const DEFAULT_SPEED_IDX = 10;
const MOVE_LENGTHS = [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200];
const PAD_LENGTHS = [0, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200];
const speedLabel = (x) => {
  if (x === Infinity) {
    return 'Instant';
  }
  if (x < 1) {
    return `${+(1 / x).toFixed(1)} s per turn`;
  }
  if (x === 1) {
    return '1 turn/s';
  }
  return `${x} turns/s`;
};
const nearestIndex = (list, value) =>
  list.reduce((acc, item, index) => {
    if (Math.abs(item - value) < Math.abs(list[acc] - value)) {
      return index;
    }
    return acc;
  }, 0);
const FACE_OF = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5, u: 0, r: 1, f: 2, d: 3, l: 4, b: 5 };
const ROTATION_COLOR = '#6b737d';
const FLIPPED = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
const UPRIGHT = new Quaternion();
const GROUP_BLURBS = {
  scrambles: 'For a full solve. Random state is what competitions use.',
  practice:
    'Scrambles that skip ahead to the part you want to drill. Yellow-layer drills turn the cube over at the end so that layer faces up.',
  hardest: 'Positions that need the most moves even for a perfect solver.',
  patterns: 'Turn a solved cube into something worth looking at. Each one plays from solved.',
};
const PLASTIC_UI = [...FACE_CSS];
const moveColor = (x) => {
  if (x.base in FACE_OF) {
    return FACE_CSS[FACE_OF[x.base]];
  }
  return ROTATION_COLOR;
};
const moveInk = (x) => {
  if (x.base in FACE_OF && (FACE_OF[x.base] === 0 || FACE_OF[x.base] === 3)) {
    return '#1f2328';
  }
  return '#ffffff';
};
const easeInOutCubic = (x) => {
  if (x < 0.5) {
    return 4 * x * x * x;
  }
  return 1 - (-2 * x + 2) ** 3 / 2;
};
const easeInOutSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
function turnEasing(dur) {
  if (dur > 0.6) {
    return (i) => {
      let t = Math.min(1, i * 1.05);
      let e = i > 0.82 ? 0.016 * Math.sin((Math.PI * (i - 0.82)) / 0.18) : 0;
      return easeInOutSine(t) + e;
    };
  }
  if (dur <= 0.11) {
    return (i) => 1 - (1 - i) * (1 - i);
  }
  if (dur <= 0.24) {
    return (i) => {
      if (i < 0.5) {
        return 2 * i * i;
      }
      return 1 - (-2 * i + 2) ** 2 / 2;
    };
  }
  return (i) => {
    let t = Math.min(1, i * 1.1);
    let e = i > 0.72 ? 0.028 * Math.sin((Math.PI * (i - 0.72)) / 0.28) : 0;
    return easeInOutCubic(t) + e;
  };
}
function formatTime(ms) {
  let secs = ms / 1000;
  if (secs < 60) {
    return secs.toFixed(2);
  }
  let mins = Math.floor(secs / 60);
  return `${mins}:${(secs - mins * 60).toFixed(2).padStart(5, '0')}`;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    let ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
const DEFAULT_SETTINGS = {
  theme: null,
  sound: true,
  speedIdx: DEFAULT_SPEED_IDX,
  music: false,
  musicTrack: 'coffee',
  rain: false,
  musicVol: 0.8,
  sfxVol: 1,
  scene: 'desk',
  finish: 'plastic',
  defaultBg: null, // a scene id, or "custom:<picture id>", to open with
  defaultFinish: null,
  customId: null, // the picture last shown from the gallery
  lengths: {},
  mode: 'random-state',
  tip: false,
};

export class App {
  constructor() {
    this.settings = store.get('settings', { ...DEFAULT_SETTINGS, lengths: {} });
    if (!(this.settings.speedIdx >= 0 && this.settings.speedIdx < SPEEDS.length))
      this.settings.speedIdx = DEFAULT_SPEED_IDX;
    this.history = store.getList('history');
    this.times = store.getList('times');
    this.model = new CubeModel();
    this.timeline = [];
    this.cursor = 0;
    this.seq = null;
    this.queue = [];
    this.animIdx = -1;
    this.flourish = null;
    this.spinTween = null;
    this.lastActivity = performance.now();
    this.handTurns = 0;
    this.timer = { state: 'idle', start: 0, hold: null, shown: false };
    this.filter = 'all';
    this.sound = new Sound();
    this.sound.setEnabled(this.settings.sound);
    this.sound.setVolumes({ music: this.settings.musicVol, sfx: this.settings.sfxVol });
    this.sound.setMaterial(this.settings.defaultFinish || this.settings.finish);
    this.ambient = new Ambient(this.sound);
    this.ambient.setTrack(this.settings.musicTrack);
    this.key = null; // the key of the current Random-state scramble, if any
    this.pictures = []; // gallery records, oldest first
    this.pictureDefs = new Map(); // picture id -> wallpaper definition (object URL, light)
    this.currentPicture = null;
    let canvas = $('scene');
    this.stage = new Stage(canvas);
    this.cube = new Cube3D(this.stage.orbit);
    this.desk = new DeskScene(this.stage);
    this.stage.setEnvironment(this.desk);
    this.cubeWorld = new Vector3();
    this.cubePrev = new Vector3(0, 1.49, 0);
    this.cubeVel = new Vector3();
    this.prevYaw = 0;
    this.inter = new Interaction({
      stage: this.stage,
      cube: this.cube,
      canvas,
      hooks: {
        canTurn: () => !this.flourish && !this.cube.anim && this.queue.length === 0 && this.inter.presence === 'awake',
        onTurnCommit: (move) => this.handTurn(move),
        onDetent: () => this.sound.detent(),
        onPoke: () => this.sound.tap(),
        onActivity: () => this.activity(),
        onWakeRequest: () => this.wake(),
        onLift: () => {
          this.sound.lift();
          this.desk.onLift();
        },
        onLand: () => {
          this.sound.land();
          this.desk.onImpact(1);
          this.stage.shake = 1;
          this.refresh();
        },
        onAwake: () => this.refresh(),
        onDragTurnRelease: (dur, turned) => {
          if (turned && this.sound.ready) {
            this.sound.tock(this.sound.ctx.currentTime + dur * 0.8, 0.9, 1);
          }
        },
      },
    });
    let theme = this.settings.theme || document.documentElement.dataset.theme || 'light';
    this.applyTheme(theme, true);
    this.buildUI();
    this.layout();
    const finish = this.settings.defaultFinish || this.settings.finish;
    if (finish === 'wood') this.applyFinish('wood', true);
    else if (finish !== this.settings.finish) this.applyFinish(finish, true);
    const scene = this.settings.defaultBg || this.settings.scene;
    if (WALLPAPERS[scene]) this.applyScene(scene, true);
    else if (scene === 'desk') this.settings.scene = 'desk';
    this.restoreLooks();
    addEventListener('resize', () => this.layout());
    let observer = new ResizeObserver(() => this.layout());
    observer.observe($('dock'));
    observer.observe(document.querySelector('.topbar'));
    this.stage.frameHooks.push((dt, time) => this.frame(dt, time));
    this.refresh();
    this.renderStrip();
    this.renderKeyPanel();
    this.stage.renderer.render(this.stage.scene, this.stage.camera);
    requestAnimationFrame(() =>
      setTimeout(() => {
        initSolver();
        this.renderModeButton();
        let manual = /[?&]manual/.test(location.search);
        if (manual) {
          document.documentElement.classList.add('test-mode');
        }
        this.stage.start({ manual });
        this.intro();
      }, 30),
    );
    window.__cubelet = this;
  }
  buildUI() {
    let unlock = () => this.sound.unlock();
    addEventListener('pointerdown', unlock, { capture: true });
    addEventListener('keydown', unlock, { capture: true });
    addEventListener('pointermove', () => this.activity(), { passive: true });
    addEventListener('keydown', (ev) => this.onKey(ev));
    addEventListener('keyup', (ev) => this.onKeyUp(ev));
    let onClick = (id, fn, sound = 'press') =>
      $(id).addEventListener('click', (ev) => {
        if (sound) this.sound.ui(sound);
        fn(ev);
      });
    onClick('btn-scramble', () => this.newScramble());
    onClick('btn-solve', () => this.solveCube());
    onClick('btn-reset', () => this.resetCube());
    onClick('btn-mode', () => this.toggleSheet(), null);
    onClick('btn-history', () => this.toggleDrawer(), null);
    onClick('btn-scene', () => this.toggleScenePop(), null);
    $('btn-sound').addEventListener('change', () => this.toggleSound($('btn-sound').checked));
    document.querySelectorAll('#theme-seg [data-theme-opt]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const theme = btn.dataset.themeOpt;
        if (theme === document.documentElement.dataset.theme) return;
        this.sound.ui('notch');
        this.settings.theme = theme;
        this.applyTheme(theme);
        this.sound.theme(theme === 'dark');
        this.save();
      }),
    );
    // "Open with this scene / cube": remember the current one as the default.
    $('def-scene').addEventListener('change', () => {
      const id = this.currentSceneId();
      this.settings.defaultBg = $('def-scene').checked ? id : null;
      this.sound.ui('notch');
      this.save();
    });
    $('def-finish').addEventListener('change', () => {
      this.settings.defaultFinish = $('def-finish').checked ? this.settings.finish || 'plastic' : null;
      this.sound.ui('notch');
      this.save();
    });
    document.querySelectorAll('#scene-pop [data-scene]').forEach((el) =>
      el.addEventListener('click', () => {
        this.sound.ui('press');
        this.applyScene(el.dataset.scene);
      }),
    );
    document.querySelectorAll('#scene-pop [data-finish]').forEach((el) =>
      el.addEventListener('click', () => {
        this.sound.ui('press');
        this.applyFinish(el.dataset.finish);
      }),
    );
    $('fthumb-wood').style.backgroundImage = `url(${WOOD_THUMB})`;
    $('thumb-sunset').style.setProperty('--thumb', `url(${WALLPAPERS.sunset.src})`);
    $('thumb-zen').style.setProperty('--thumb', `url(${WALLPAPERS.zen.src})`);
    onClick('btn-help', () => this.toggleHelp(true), null);
    onClick('btn-timer', () => this.toggleTimerVisible());
    onClick('btn-prev', () => this.step(-1), 'notch');
    onClick('btn-next', () => this.step(1), 'notch');
    onClick('btn-play', () => this.playPause());
    onClick('btn-copy', () => this.copyScramble());
    onClick('net', () => $('net').classList.toggle('is-big'), null);
    addEventListener('pointerdown', (ev) => {
      if ($('net').classList.contains('is-big') && !$('net').contains(ev.target)) $('net').classList.remove('is-big');
    });
    onClick('btn-clear-history', () => this.clearHistory(), null);
    document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => this.closePanel()));
    this.buildPanels();
    document.querySelectorAll('.seg-btn[data-filter]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.filter = btn.dataset.filter;
        document.querySelectorAll('.seg-btn[data-filter]').forEach((other) => {
          other.classList.toggle('is-on', other === btn);
          other.setAttribute('aria-selected', other === btn);
        });
        this.sound.ui('notch');
        this.renderHistory();
      }),
    );
    let speed = $('speed');
    let length = $('length');
    speed.max = SPEEDS.length - 1;
    speed.value = this.settings.speedIdx;
    speed.addEventListener('input', () => {
      this.settings.speedIdx = +speed.value;
      this.sound.ui('notch');
      this.renderSliders();
      this.save();
    });
    length.addEventListener('input', () => {
      let mode = modeById(this.settings.mode);
      this.settings.lengths[mode.id] = this.lengthStops(mode)[+length.value];
      this.sound.ui('notch');
      this.renderSliders();
      this.save();
    });
    $('tokens').addEventListener('scroll', () => this.updateTokenMask(), { passive: true });
    $('tokens').addEventListener('click', (ev) => {
      let tok = ev.target.closest('.tok');
      if (tok) this.scrubTo(+tok.dataset.i);
    });
    let timerEl = $('timer');
    timerEl.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      if (this.timer.state === 'running') {
        this.stopTimer();
      } else {
        this.timerDown();
      }
    });
    timerEl.addEventListener('pointerup', () => this.timerUp());
    this.renderSliders();
    this.renderHistoryBadge(false);
    this.buildSoundUI();
    this.buildKeyUI();
    $('art-key').innerHTML = keyArt();
    $('timer-art').innerHTML = stopwatchArt();
    this.ink = new Ink();
    this.ink.setTheme(document.documentElement.dataset.theme);
    this.ink.start();
  }

  // ---- Panels. One open at a time, over a scrim: bottom sheets on phones, side sheets on bigger screens.
  // They close with the close button, the scrim, Escape, the phone's Back gesture, or a drag down.
  buildPanels() {
    $('scrim').addEventListener('click', () => this.closePanel());
    addEventListener('popstate', () => {
      if (this.backPending) {
        // the Back we asked for when a panel closed; open whatever was asked for meanwhile
        this.backPending = false;
        const next = this.queuedPanel;
        this.queuedPanel = null;
        if (next) this.openPanel(next);
        return;
      }
      if (this.openPanelId) this.closePanel({ fromHistory: true });
    });
    for (const panel of document.querySelectorAll('.panel')) {
      const head = panel.querySelector('.panel-head');
      let drag = null;
      head.addEventListener('pointerdown', (ev) => {
        if (!matchMedia('(max-width: 759px), (max-height: 599px)').matches) return;
        if (matchMedia('(max-height: 540px) and (orientation: landscape)').matches) return;
        if (ev.target.closest('button')) return;
        drag = { y: ev.clientY, t: performance.now(), dy: 0 };
        head.setPointerCapture?.(ev.pointerId);
        panel.classList.add('is-dragging');
      });
      head.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        drag.dy = Math.max(0, ev.clientY - drag.y);
        panel.style.transform = `translateY(${drag.dy}px)`;
      });
      const end = () => {
        if (!drag) return;
        const speed = drag.dy / Math.max(1, performance.now() - drag.t);
        panel.classList.remove('is-dragging');
        panel.style.transform = '';
        if (drag.dy > 110 || (drag.dy > 30 && speed > 0.6)) this.closePanel();
        drag = null;
      };
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
    }
  }

  openPanel(id) {
    if (this.openPanelId === id) return;
    if (this.backPending) {
      this.queuedPanel = id;
      return;
    }
    const wasOpen = !!this.openPanelId;
    if (wasOpen) this.closePanel({ quiet: true, keepHistory: true });
    const panel = $(id);
    this.panelReturn = document.activeElement;
    panel.classList.add('is-open');
    document.body.classList.add('has-panel');
    this.openPanelId = id;
    if (!wasOpen) history.pushState({ panel: id }, '');
    else history.replaceState({ panel: id }, '');
    this.syncPanelButtons();
    this.sound.ui('open');
    // focus the panel itself, so the keyboard lands inside it without popping a phone keyboard
    requestAnimationFrame(() => panel.focus({ preventScroll: true }));
  }

  closePanel({ quiet = false, fromHistory = false, keepHistory = false } = {}) {
    const id = this.openPanelId;
    if (!id) return;
    $(id).classList.remove('is-open');
    this.openPanelId = null;
    if (!keepHistory) {
      document.body.classList.remove('has-panel');
      if (!fromHistory && history.state?.panel) {
        this.backPending = true;
        history.back();
      }
      if (this.panelReturn?.focus && document.contains(this.panelReturn)) this.panelReturn.focus({ preventScroll: true });
    }
    this.syncPanelButtons();
    if (!quiet) this.sound.ui('close');
  }

  syncPanelButtons() {
    const id = this.openPanelId;
    for (const [btn, panel] of [
      ['btn-mode', 'sheet'],
      ['btn-history', 'drawer'],
      ['btn-scene', 'scene-pop'],
      ['key-chip', 'key-pop'],
    ]) {
      $(btn).classList.toggle('is-on', id === panel);
      $(btn).setAttribute('aria-expanded', id === panel);
    }
  }

  togglePanel(id, open) {
    const want = open ?? this.openPanelId !== id;
    if (want) this.openPanel(id);
    else if (this.openPanelId === id) this.closePanel();
    return want;
  }

  // The Sound section of the scene panel: a track (or Off), rain, and the two volumes.
  buildSoundUI() {
    document.querySelectorAll('#snd-tracks .snd-chip').forEach((chip) =>
      chip.addEventListener('click', () => {
        this.sound.ui('press');
        this.setTrack(chip.dataset.track);
      }),
    );
    const rain = $('snd-rain');
    rain.addEventListener('change', () => {
      this.sound.ui('notch');
      this.setRain(rain.checked);
      this.toast(rain.checked ? 'Rain outside' : 'Rain off');
    });
    const volume = (id, key) =>
      $(id).addEventListener('input', () => {
        this.settings[key] = +$(id).value / 100;
        this.sound.setVolumes({ music: this.settings.musicVol, sfx: this.settings.sfxVol });
        this.syncSoundUI();
        this.save();
      });
    volume('music-vol', 'musicVol');
    volume('sfx-vol', 'sfxVol');
    this.syncSoundUI();
  }

  // The key panel: show and copy the current key, load a friend's, and see the times on it.
  buildKeyUI() {
    $('key-chip').addEventListener('click', () => this.toggleKeyPop());
    $('btn-copy-key').addEventListener('click', async () => {
      if (this.key && (await copyText(this.key))) this.toast(`Key ${this.key} copied. Send it to a friend`);
    });
    $('btn-share-link').addEventListener('click', () => this.copyLink());
    const input = $('key-input');
    const load = () => {
      if (this.enterKey(input.value)) {
        input.value = '';
        this.toggleKeyPop(false);
      }
    };
    $('btn-key-load').addEventListener('click', load);
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation(); // typing a key must not turn the cube
      if (ev.key === 'Enter') {
        ev.preventDefault();
        load();
      }
      if (ev.key === 'Escape') this.toggleKeyPop(false);
    });
    input.addEventListener('keyup', (ev) => ev.stopPropagation());
    $('btn-copy-result').addEventListener('click', async () => {
      const scores = this.times.filter((t) => t.key === this.key);
      if (!scores.length) return;
      const best = Math.min(...scores.map((t) => t.ms));
      const n = scores.length;
      if (await copyText(`cubelet ${this.key}: best ${formatTime(best)} over ${n} ${n === 1 ? 'solve' : 'solves'}`)) {
        this.toast('Result copied');
      }
    });
  }

  toggleKeyPop(open) {
    if (this.togglePanel('key-pop', open)) this.renderKeyPanel();
  }

  save() {
    store.set('settings', this.settings);
  }
  layout() {
    let w = innerWidth;
    let h = innerHeight;
    let bar = document.querySelector('.topbar').getBoundingClientRect();
    let dock = $('dock').getBoundingClientRect();
    let side = matchMedia('(max-height: 540px) and (orientation: landscape)').matches;
    let docked = !side && (w < 760 || h < 600);
    $('dock').dataset.edge = docked ? 'top' : '';
    document.querySelectorAll('.panel').forEach((p) => (p.dataset.edge = docked ? 'top' : ''));
    let safe;
    if (side) {
      // phone on its side: the console is a column on the right
      safe = { top: Math.max(0, bar.bottom - 20), bottom: 0, left: 0, right: w - dock.left, bias: 1 };
    } else {
      let phone = w < 760 || h < 600;
      safe = { top: bar.bottom + (phone ? 4 : 8), bottom: h - dock.top + (phone ? 6 : 12), left: 0, right: 0, bias: phone ? 1 : 0.8 };
    }
    if (this.lastSize && this.lastSize[0] === w && this.lastSize[1] === h) {
      this.stage.setSafe(safe);
    } else {
      this.stage.resize(w, h, safe);
    }
    this.lastSize = [w, h];
  }
  intro() {
    setTimeout(() => document.body.classList.remove('intro'), 60);
    // Browsers only start audio after a gesture: begin the music and rain on the first one.
    if (this.settings.music || this.settings.rain) {
      let start = () => {
        removeEventListener('pointerdown', start, true);
        removeEventListener('keydown', start, true);
        if (this.settings.music) this.ambient.start();
        if (this.settings.rain) this.ambient.setRain(true);
      };
      addEventListener('pointerdown', start, true);
      addEventListener('keydown', start, true);
    }
    let params = new URLSearchParams(location.hash.slice(1));
    if (params.get('s')) {
      let moves = [];
      try {
        moves = parseAlg(decodeURIComponent(params.get('s')).replace(/_/g, ' '));
      } catch {
        this.toast('That link has a scramble this page cannot read');
      }
      if (moves.length) {
        let mode = modeById(params.get('m') || 'random-moves');
        setTimeout(() => {
          let entry = this.addHistory(mode, moves);
          this.playSequence(moves, { kind: 'scramble', modeId: mode.id, entryId: entry.id });
          this.toast('Loaded a shared scramble');
        }, 1500);
      }
    } else if (params.get('k')) {
      setTimeout(() => this.enterKey(params.get('k')), 1500);
    }
  }
  applyTheme(theme, instant = false) {
    document.documentElement.dataset.theme = theme;
    this.stage.setTheme(theme, instant);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#565343' : '#f7f5ee');
    this.ink?.setTheme(theme);
    if ($('theme-seg')) this.syncSoundUI();
  }
  toggleTheme() {
    let theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    this.settings.theme = theme;
    this.applyTheme(theme);
    this.sound.theme(theme === 'dark');
    this.save();
  }
  toggleSound(on) {
    this.settings.sound = on ?? !this.settings.sound;
    this.sound.setEnabled(this.settings.sound);
    $('btn-sound').checked = this.settings.sound;
    if (this.settings.sound) {
      this.sound.ui('open');
    }
    this.toast(this.settings.sound ? 'Sound effects on' : 'Sound effects off');
    this.save();
  }
  toggleScenePop(open) {
    if (this.togglePanel('scene-pop', open)) this.renderScenePop();
  }
  renderScenePop() {
    const scene = this.settings.scene || 'desk';
    document
      .querySelectorAll('#scene-pop [data-scene]')
      .forEach((el) => el.classList.toggle('is-on', el.dataset.scene === scene));
    document
      .querySelectorAll('#scene-pop [data-finish]')
      .forEach((el) => el.classList.toggle('is-on', el.dataset.finish === (this.settings.finish || 'plastic')));
    this.syncSoundUI();
    this.renderGallery();
  }

  // The scene on show, as stored in settings.defaultBg: a scene id, or "custom:<picture id>".
  currentSceneId() {
    const scene = this.settings.scene || 'desk';
    return scene === 'custom' && this.currentPicture ? 'custom:' + this.currentPicture : scene;
  }
  applyFinish(finish, quiet = false) {
    this.settings.finish = finish;
    this.save();
    this.renderScenePop();
    let token = (this.finishToken = (this.finishToken || 0) + 1);
    let apply = (materials, ui) => {
      if (token !== this.finishToken) {
        return;
      }
      let mat = this.cube.colorMats[0];
      setCubeEnv(mat.envMap, mat.envMapIntensity);
      this.cube.setFinish(materials);
      ui.forEach((hex, i) => (FACE_CSS[i] = hex)); // the interface follows the cube's colours
      this.lastKey = null;
      this.refresh();
      this.renderModeButton();
      this.renderStrip();
      this.syncDial();
      this.buildSheet(true);
      if (!quiet) {
        this.toast(finish === 'wood' ? 'Wooden cube' : 'Plastic cube');
      }
    };
    this.sound.setMaterial(finish);
    if (finish === 'wood') {
      loadWood(this.stage.renderer.capabilities.getMaxAnisotropy())
        .then((wood) => apply(wood.materials, wood.ui))
        .catch((err) => {
          console.error('wood finish failed:', err);
          this.toast('The wood textures could not be loaded');
          if (token === this.finishToken) this.applyFinish('plastic', true);
        });
    } else {
      apply(this.cube.colorMats, PLASTIC_UI);
    }
  }
  // ---- Your pictures: a gallery kept in IndexedDB, shown as wallpapers behind the cube.

  // The wallpaper definition for the picture on show, if any.
  customWallpaper() {
    return (this.currentPicture && this.pictureDefs.get(this.currentPicture)) || null;
  }

  pictureDef(rec) {
    let def = this.pictureDefs.get(rec.id);
    if (!def) {
      def = {
        name: rec.name || 'Picture',
        src: URL.createObjectURL(rec.blob),
        u: 0.5,
        v: 0.5,
        size: 0.3,
        el: 0.12,
        light: { key: [-5, 22, 26], color: '#ffffff', power: 3, size: 44, ambient: '#c0c5cc' },
      };
      this.pictureDefs.set(rec.id, def);
    }
    return def;
  }

  async loadPictures() {
    try {
      this.pictures = (await gallery.all()).sort((a, b) => a.addedAt - b.addedAt);
    } catch (err) {
      console.error('gallery unavailable:', err);
      this.pictures = [];
    }
    this.renderGallery(true);
    return this.pictures;
  }

  async showPicture(id, quiet = false) {
    const rec = this.pictures.find((r) => r.id === id) || (await gallery.get(id).catch(() => null));
    if (!rec) {
      if (!quiet) this.toast('That picture is gone');
      return false;
    }
    this.pictureDef(rec);
    this.currentPicture = id;
    this.settings.customId = id;
    this.applyScene('custom', quiet);
    return true;
  }

  async removePicture(id) {
    await gallery.delete(id).catch((err) => console.error(err));
    const def = this.pictureDefs.get(id);
    if (def) URL.revokeObjectURL(def.src);
    this.pictureDefs.delete(id);
    if (this.settings.customId === id) this.settings.customId = null;
    if (this.settings.defaultBg === 'custom:' + id) this.settings.defaultBg = null;
    if (this.currentPicture === id) {
      this.currentPicture = null;
      if (this.settings.scene === 'custom') this.applyScene('desk', true);
    }
    this.save();
    await this.loadPictures();
    this.toast('Picture removed');
  }

  async addPictures(files) {
    const list = [...(files || [])].filter((f) => f && f.type && f.type.startsWith('image/')).slice(0, 12);
    let last = null;
    let added = 0;
    for (const file of list) {
      try {
        const rec = await makePicture(file, file.name);
        await gallery.put(rec);
        last = rec;
        added++;
      } catch (err) {
        console.error(err);
        this.toast('A picture could not be added');
      }
    }
    if (!added) return 0;
    await this.loadPictures();
    await this.showPicture(last.id, true);
    this.toast(added === 1 ? 'Picture added' : `${added} pictures added`);
    return added;
  }

  pickWallpaper() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = () => this.addPictures(input.files);
    input.click();
  }

  // The picture tiles: click to show, star to open with it, x to remove; "+" adds more.
  renderGallery(force = false) {
    const box = $('bg-gallery');
    const sig = [
      this.pictures.map((r) => r.id).join('|'),
      this.settings.scene === 'custom' && this.currentPicture,
      this.settings.defaultBg,
    ].join('/');
    if (!force && this.gallerySig === sig) return;
    this.gallerySig = sig;
    for (const url of this.thumbUrls || []) URL.revokeObjectURL(url);
    this.thumbUrls = [];
    box.textContent = '';
    for (const rec of this.pictures) {
      const tile = document.createElement('button');
      const on = this.settings.scene === 'custom' && rec.id === this.currentPicture;
      tile.className = 'bg-thumb' + (on ? ' is-current' : '');
      tile.dataset.sk = 'frame';
      tile.title = rec.name || 'Picture';
      tile.setAttribute('aria-label', `Show ${rec.name || 'picture'}`);
      const url = URL.createObjectURL(rec.thumb || rec.blob);
      this.thumbUrls.push(url);
      tile.style.setProperty('--thumb', `url(${url})`);
      tile.addEventListener('click', () => {
        this.sound.ui('press');
        this.showPicture(rec.id);
      });
      const del = document.createElement('span');
      del.className = 'bg-del';
      del.title = 'Remove';
      del.setAttribute('role', 'button');
      del.setAttribute('aria-label', 'Remove this picture');
      del.innerHTML = '<svg><use href="#i-close"/></svg>';
      del.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.sound.ui('notch');
        this.removePicture(rec.id);
      });
      tile.append(del);
      box.appendChild(tile);
    }
    const add = document.createElement('button');
    add.className = 'bg-add';
    add.dataset.sk = 'box';
    add.title = 'Add pictures';
    add.setAttribute('aria-label', 'Add pictures');
    add.innerHTML = '<svg><use href="#i-plus"/></svg>';
    add.addEventListener('click', () => {
      this.sound.ui('press');
      this.pickWallpaper();
    });
    box.appendChild(add);
  }

  // Once the gallery has loaded, show the starred picture, or the last picture if that was the scene.
  async restoreLooks() {
    await this.loadPictures();
    const { defaultBg, scene, customId } = this.settings;
    const want = defaultBg?.startsWith('custom:')
      ? defaultBg.slice(7)
      : !defaultBg && scene === 'custom'
        ? customId
        : null;
    if (want && this.pictures.some((r) => r.id === want)) await this.showPicture(want, true);
    else if (want || (!defaultBg && scene === 'custom')) {
      const last = this.pictures[this.pictures.length - 1];
      if (last) await this.showPicture(last.id, true);
      else this.applyScene('desk', true);
    }
  }
  loadWall(def) {
    if (def.tex && def.texSrc === def.src) {
      return Promise.resolve(def.tex);
    }
    return new Promise((resolve) => {
      let image = new Image();
      image.onload = () => {
        let o = new Texture(image);
        o.colorSpace = SRGBColorSpace;
        o.minFilter = LinearMipmapLinearFilter;
        o.anisotropy = 4;
        o.needsUpdate = true;
        def.tex = o;
        def.texSrc = def.src;
        resolve(o);
      };
      image.onerror = () => resolve(null);
      image.src = def.src;
    });
  }
  applyScene(id, quiet = false) {
    let def = id === 'desk' ? null : id === 'custom' ? this.customWallpaper() : WALLPAPERS[id];
    if (id !== 'desk' && !def) {
      return this.applyScene('desk', quiet);
    }
    this.settings.scene = id;
    this.save();
    this.renderScenePop();
    let token = (this.sceneToken = (this.sceneToken || 0) + 1);
    if (!def) {
      this.stage.setWallpaper(null);
      this.desk.setVisible(true);
      this.desk.cubeEnvActive = true;
      this.desk.setThemeMix(this.stage.themeMix);
      this.inter.noRest = false;
      this.renderStrip();
      if (!quiet) {
        this.toast('Desk by the window');
      }
      return;
    }
    this.loadWall(def).then((tex) => {
      if (token === this.sceneToken) {
        if (!tex) {
          this.toast('That image could not be loaded');
          return this.applyScene('desk', true);
        }
        this.desk.setVisible(false);
        this.desk.cubeEnvActive = false;
        if (!def.env) {
          try {
            def.lightInfo = lightFromImage(tex.image, { u: def.u, v: def.v });
            def.env = makeCubeEnv(this.stage.renderer, def.lightInfo);
          } catch {
            def.env = makeCubeEnv(this.stage.renderer, def.light);
          }
        }
        setCubeEnv(def.env, 1);
        this.inter.noRest = true;
        if (this.inter.presence === 'rest' || this.inter.presence === 'settling') {
          this.inter.setAwake();
        }
        this.stage.setWallpaper({
          tex,
          aspect: tex.image.width / tex.image.height,
          u: def.u,
          v: def.v,
          size: def.size,
          el: def.el,
        });
        this.renderStrip();
        if (!quiet) {
          this.toast(def.name);
        }
      }
    });
  }
  // G: desk, the two wallpapers, then each of your pictures.
  cycleScene() {
    const list = ['desk', 'sunset', 'zen', ...this.pictures.map((r) => 'custom:' + r.id)];
    const now = this.settings.scene === 'custom' ? 'custom:' + this.currentPicture : this.settings.scene || 'desk';
    const next = list[(list.indexOf(now) + 1) % list.length];
    if (next.startsWith('custom:')) this.showPicture(next.slice(7));
    else this.applyScene(next);
  }
  toggleMusic(on) {
    let want = on ?? !this.settings.music;
    this.settings.music = want;
    if (want) {
      this.ambient.setTrack(this.settings.musicTrack);
      this.ambient.start();
    } else {
      this.ambient.stop();
    }
    this.syncSoundUI();
    this.toast(want ? `Music: ${TRACKS[this.ambient.track].name}` : 'Music off');
    this.save();
  }

  setTrack(id) {
    if (id === 'off' || !TRACKS[id]) return this.toggleMusic(false);
    this.settings.musicTrack = id;
    this.toggleMusic(true);
  }

  setRain(on) {
    this.settings.rain = !!on;
    this.save();
    this.ambient.setRain(this.settings.rain);
    this.syncSoundUI();
  }

  // Reflect the sound settings and the starred defaults in the scene panel.
  syncSoundUI() {
    const st = this.settings;
    document
      .querySelectorAll('#snd-tracks .snd-chip')
      .forEach((chip) => chip.classList.toggle('is-on', chip.dataset.track === (st.music ? st.musicTrack : 'off')));
    $('snd-rain').checked = !!st.rain;
    for (const [id, value] of [
      ['music-vol', st.musicVol],
      ['sfx-vol', st.sfxVol],
    ]) {
      const pct = Math.round(value * 100);
      $(id).value = pct;
      $(id).style.setProperty('--p', `${pct}%`);
      $(id + '-out').textContent = `${pct}%`;
    }
    $('btn-sound').checked = !!st.sound;
    $('def-scene').checked = !!st.defaultBg && st.defaultBg === this.currentSceneId();
    $('def-finish').checked = !!st.defaultFinish && st.defaultFinish === (st.finish || 'plastic');
    document.querySelectorAll('.switch').forEach((sw) => sw.classList.toggle('is-on', sw.checked));
    const theme = document.documentElement.dataset.theme;
    document.querySelectorAll('#theme-seg [data-theme-opt]').forEach((btn) => {
      btn.classList.toggle('is-on', btn.dataset.themeOpt === theme);
      btn.setAttribute('aria-checked', btn.dataset.themeOpt === theme);
    });
    document.querySelectorAll('#snd-tracks .snd-chip').forEach((chip) => chip.setAttribute('aria-checked', chip.classList.contains('is-on')));
  }
  activity() {
    this.lastActivity = performance.now();
  }
  frame(dt, time) {
    this.cube.update(dt);
    this.updateFlourish(dt);
    if (this.spinTween) {
      let o = this.spinTween;
      o.t = Math.min(1, o.t + dt / o.dur);
      this.stage.spin.rotation.y = o.from + (o.to - o.from) * o.ease(o.t);
      if (o.t >= 1) {
        this.spinTween = null;
        this.stage.spin.rotation.y = o.to % (Math.PI * 2);
      }
    }
    let busyScrambling = this.queue.length > 0 || !!this.cube.anim || !!this.flourish;
    this.inter.update(dt, time, { busyScrambling });
    this.envFrame(dt, time, busyScrambling);
    if (this.timer.state === 'running') {
      $('timer-time').textContent = formatTime(performance.now() - this.timer.start);
    }
    this.pump();
  }
  envFrame(dt, time, busy) {
    let cubePos = this.stage.float.getWorldPosition(this.cubeWorld);
    if (dt > 0) {
      this.cubeVel.copy(cubePos).sub(this.cubePrev).divideScalar(dt);
    }
    this.cubePrev.copy(cubePos);
    let yaw = this.stage.spin.rotation.y + this.inter.yaw;
    let spin = dt > 0 ? (yaw - this.prevYaw) / dt : 0;
    this.prevYaw = yaw;
    if (this.cube.anim) {
      spin += 2.5;
    }
    this.desk.update(dt, time, {
      cubePos,
      cubeVel: this.cubeVel,
      spin: Math.max(-12, Math.min(12, spin)),
      lift: this.inter.lift,
    });
    let now = performance.now();
    if (
      this.inter.presence === 'awake' &&
      !busy &&
      !this.spinTween &&
      !this.cube.drag &&
      this.inter.mode === 'idle' &&
      this.timer.state === 'idle'
    ) {
      let idle = now - this.lastActivity;
      if (idle > 50000 || (this.settleAt && now > this.settleAt && idle > 5000)) {
        this.settleAt = 0;
        this.rest();
      }
    }
  }
  wake(opts = {}) {
    this.activity();
    if (this.inter.presence === 'awake') {
      opts.midway?.();
      opts.done?.();
      return;
    }
    this.inter.wake({
      midway: opts.midway,
      done: () => {
        opts.done?.();
        this.pump();
        this.refresh();
      },
    });
    this.refresh();
  }
  rest() {
    if (this.inter.settle()) {
      if (this.sound.ready) {
        this.sound.swish(this.sound.ctx.currentTime, 1.3, 0.45);
      }
      this.refresh();
    }
  }
  enqueue(...items) {
    this.queue.push(...items);
    if (this.inter.presence !== 'awake') {
      this.wake();
    }
    this.pump();
    this.refresh();
  }
  resolve(item) {
    if (item.type === 'redo') {
      if (this.cursor < this.timeline.length) {
        return this.timeline[this.cursor];
      }
      return null;
    }
    if (item.type === 'undo') {
      if (this.cursor > 0) {
        return invertMove(this.timeline[this.cursor - 1]);
      }
      return null;
    }
    return item.move;
  }
  durationFor(item) {
    let speed = SPEEDS[this.settings.speedIdx] ?? 6;
    if (item.tag === 'scrub') {
      return 0.075;
    }
    if (item.tag === 'seq') {
      if (speed === Infinity) {
        return 0;
      }
      return 1 / speed;
    }
    return (item.tag === 'step' ? 0.21 : 0.17) / (1 + this.queue.length * 0.7);
  }
  pump() {
    if (this.draining || this.cube.busy || this.flourish || this.inter.presence !== 'awake') {
      return;
    }
    let instant = false;
    while (this.queue.length) {
      let item = this.queue[0];
      let move = this.resolve(item);
      this.queue.shift();
      if (!move) {
        continue;
      }
      let dur = this.durationFor(item);
      if (dur === 0) {
        this.cube.applyInstant(move);
        this.commit(item, move, true);
        instant = true;
        continue;
      }
      this.animIdx = this.seqIndexFor(item);
      this.sound.turn(dur, { half: move.amount === 2 });
      this.desk.onTurn(dur < 0.15 ? 0.6 : 1);
      this.ambient.moveNote(move, 1 / dur);
      this.cube.animate(move, dur, turnEasing(dur), () => {
        this.animIdx = -1;
        this.commit(item, move);
        this.pump();
      });
      this.renderStripState();
      return;
    }
    if (instant) {
      this.sound.seat();
      this.refresh();
    }
  }
  seqIndexFor(item) {
    if (!this.seq) {
      if (item.type === 'redo') {
        return this.cursor;
      }
      if (item.type === 'undo') {
        return this.cursor - 1;
      }
      return -1;
    }
    let at = this.cursor - this.seq.base;
    if (item.type === 'redo') {
      return at;
    }
    if (item.type === 'undo') {
      return at - 1;
    }
    return -1;
  }
  commit(item, move, instant = false) {
    let wasSolved = this.model.isSolved();
    this.model.apply(move);
    if (item.type === 'redo') {
      this.cursor++;
    } else if (item.type === 'undo') {
      this.cursor--;
      this.maybeReconverge();
    } else {
      let a = this.timeline[this.cursor];
      if (a && sameMove(a, move)) {
        this.cursor++;
      } else {
        if (this.seq) {
          let l = this.cursor - this.seq.base;
          if (l >= 0 && l < this.seq.moves.length && l < this.seq.divergeAt) {
            this.seq.divergeAt = l;
          }
        }
        this.timeline.length = this.cursor;
        this.timeline.push(move);
        this.cursor++;
      }
      this.handTurns++;
    }
    let isSolved = this.model.isSolved();
    if (instant) {
      return this.afterCommit(item, wasSolved, isSolved, true);
    }
    this.afterCommit(item, wasSolved, isSolved, false);
  }
  afterCommit(item, wasSolved, isSolved, instant) {
    if (!instant) {
      this.syncDial();
      this.renderStripState();
      this.refresh();
    }
    let seq = this.seq;
    let done = seq && this.seqProgress() === seq.moves.length && seq.divergeAt === Infinity;
    let counts = (seq && seq.kind === 'scramble') || this.handTurns >= 8;
    if (item.type === 'move' && isSolved && !wasSolved && counts) {
      this.celebrate(true);
    } else if (done && item.tag === 'seq' && !this.queue.some((r) => r.tag === 'seq')) {
      if (instant) {
        this.syncDial();
        this.renderStripState();
        this.refresh();
      }
      this.landed();
    } else if (instant && !this.queue.length) {
      this.syncDial();
      this.renderStripState();
      this.refresh();
    }
  }
  maybeReconverge() {
    let seq = this.seq;
    if (!(!seq || seq.divergeAt === Infinity)) {
      if (this.cursor - seq.base === seq.divergeAt) {
        this.timeline = this.timeline.slice(0, this.cursor).concat(seq.moves.slice(seq.divergeAt));
        seq.divergeAt = Infinity;
        this.renderStrip();
      }
    }
  }
  seqProgress() {
    let seq = this.seq;
    if (!seq) {
      return 0;
    }
    let n = Math.max(0, Math.min(seq.moves.length, this.cursor - seq.base));
    if (seq.divergeAt !== Infinity) {
      n = Math.min(n, seq.divergeAt);
    }
    return n;
  }
  extraTurns() {
    let seq = this.seq;
    if (seq) {
      if (seq.divergeAt !== Infinity) {
        return this.cursor - seq.base - seq.divergeAt;
      }
      return Math.max(0, this.cursor - seq.base - seq.moves.length);
    }
    return this.cursor;
  }
  stopAll() {
    this.queue = [];
    this.draining = true;
    if (this.cube.anim) {
      this.cube.finishNow();
    }
    this.draining = false;
    if (this.flourish) {
      if (!this.flourish.swapped) {
        this.flourish.cb();
      }
      this.stage.spin.rotation.y = 0;
      this.stage.spin.scale.setScalar(1);
      this.flourish = null;
    }
  }
  finishQueue() {
    this.draining = true;
    if (this.cube.anim) {
      this.cube.finishNow();
    }
    this.draining = false;
    if (this.flourish) {
      return;
    }
    let items = this.queue.splice(0);
    let last = null;
    for (let e of items) {
      let o = this.resolve(e);
      if (o) {
        this.cube.applyInstant(o);
        this.commit(e, o, true);
        last = e;
      }
    }
    if (last) {
      this.sound.seat();
      this.syncDial();
      this.renderStripState();
      this.refresh();
    }
  }
  flourishReset(midway, { quick = false } = {}) {
    if (this.inter.presence !== 'awake') {
      this.spinTween = null;
      this.wake({ midway: midway });
      return;
    }
    let s0 = this.stage.spin.rotation.y;
    let target = Math.ceil((s0 + Math.PI * 1.25) / (Math.PI * 2)) * Math.PI * 2;
    this.spinTween = null;
    this.flourish = { t: 0, dur: quick ? 0.46 : 0.74, s0, target, swapped: false, cb: midway };
    this.inter.goHome(UPRIGHT, this.flourish.dur);
    if (this.sound.ready) {
      this.sound.swish(this.sound.ctx.currentTime, quick ? 0.4 : 0.66, 1.4);
    }
  }
  updateFlourish(dt) {
    let flourish = this.flourish;
    if (!flourish) {
      return;
    }
    flourish.t += dt / flourish.dur;
    let k = Math.min(1, flourish.t);
    let eased = easeInOutCubic(k);
    this.stage.spin.rotation.y = flourish.s0 + (flourish.target - flourish.s0) * eased;
    this.stage.spin.scale.setScalar(1 - 0.07 * Math.sin(Math.PI * k));
    if (!flourish.swapped && k >= 0.5) {
      flourish.swapped = true;
      flourish.cb();
    }
    if (k >= 1) {
      this.stage.spin.rotation.y = 0;
      this.stage.spin.scale.setScalar(1);
      this.flourish = null;
      this.sound.seat();
      this.inter.nudge(0.6);
      this.pump();
    }
  }
  newScramble(modeId = this.settings.mode) {
    let mode = modeById(modeId);
    if (mode.id === 'random-state') {
      // Random-state scrambles get a key: the same key rebuilds the same scramble anywhere.
      const length = this.settings.lengths[mode.id] || 0;
      this.loadKey(newKey(keyLengthCode(PAD_LENGTHS.indexOf(length))));
    } else {
      let gen;
      try {
        gen = generate(mode.id, { length: this.settings.lengths[mode.id] });
      } catch (error) {
        console.error(error);
        this.toast('That scramble could not be built. Press Scramble to try again.');
        return;
      }
      let entry = this.addHistory(mode, gen.moves);
      this.playSequence(gen.moves, { kind: 'scramble', modeId: mode.id, entryId: entry.id });
    }
    if (!this.settings.tip) {
      this.settings.tip = true;
      this.save();
      if (!matchMedia('(pointer: coarse)').matches) {
        setTimeout(() => this.toast('Tip: hold Space to time your solve'), 2600);
      }
    }
  }

  // Build and play the Random-state scramble for a key. Returns false if it could not be built.
  loadKey(key) {
    let gen;
    try {
      gen = generate('random-state', { length: keyLength(key, PAD_LENGTHS), rng: keyRandom(key) });
    } catch (error) {
      console.error(error);
      this.toast('That scramble could not be built. Press Scramble to try again.');
      return false;
    }
    let entry = this.addHistory(modeById('random-state'), gen.moves, key);
    this.playSequence(gen.moves, { kind: 'scramble', modeId: 'random-state', entryId: entry.id, key });
    return true;
  }

  // A key typed in by hand (or from a #k= link): the same scramble a friend got.
  enterKey(raw) {
    const key = normalizeKey(raw);
    if (key.length < 3 || key.length > 6) {
      this.toast('Keys are 3 to 6 letters or numbers');
      return false;
    }
    if (!this.loadKey(key)) return false;
    if (this.settings.mode !== 'random-state') {
      this.settings.mode = 'random-state';
      this.save();
      this.renderModeButton();
    }
    this.toast(`Scramble ${key} loaded, the same one your friend has`);
    return true;
  }

  renderKeyPanel() {
    const key = this.key;
    const now = $('key-now');
    now.textContent = key || 'No key for this scramble';
    now.classList.toggle('is-empty', !key);
    $('key-hint').textContent = key
      ? 'Send the key to a friend. The same key builds the same scramble on any device, even offline.'
      : 'Random-state scrambles come with a key. Choose Random state and press Scramble to get one.';
    $('btn-copy-key').disabled = !key;
    $('btn-share-link').disabled = !(this.seq && this.seq.moves.length);
    const scores = key ? this.times.filter((t) => t.key === key) : [];
    const box = $('key-scores');
    if (!scores.length) {
      box.innerHTML = `<p class="empty-scores">${
        key
          ? 'No times on this key yet. Turn on the timer, solve, and your time shows up here.'
          : 'Load a friend\u2019s key to solve the same scramble they did.'
      }</p>`;
    } else {
      const best = Math.min(...scores.map((t) => t.ms));
      box.innerHTML = scores
        .slice(-5)
        .reverse()
        .map((t) => {
          const when = new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          const turns = t.mv ? `, ${t.mv} turns` : '';
          const mark = t.ms === best ? '<span class="best">Best</span>' : '';
          return `<div class="score"><span>${when}${turns}</span><span><b>${formatTime(t.ms)}</b>${mark}</span></div>`;
        })
        .join('');
    }
    $('btn-copy-result').hidden = !scores.length;
  }
  playSequence(moves, opts, { animate = true } = {}) {
    this.stopAll();
    this.activity();
    const entry = opts.entryId && this.history.find((h) => h.id === opts.entryId);
    this.key = opts.kind === 'scramble' ? opts.key || entry?.key || null : null;
    this.renderKeyPanel();
    this.dialFrozen = false;
    let quick = !animate || SPEEDS[this.settings.speedIdx] === Infinity;
    this.flourishReset(
      () => {
        this.model.reset();
        this.cube.reset();
        this.timeline = moves.slice();
        this.cursor = 0;
        this.handTurns = 0;
        this.seq = {
          moves: moves,
          kind: opts.kind,
          base: 0,
          divergeAt: Infinity,
          modeId: opts.modeId,
          entryId: opts.entryId,
        };
        this.renderStrip();
        if (quick) {
          for (let n of moves) {
            this.cube.applyInstant(n);
            this.model.apply(n);
          }
          this.cursor = moves.length;
          this.syncDial();
          this.renderStripState();
          this.refresh();
          this.pendingLand = true;
        } else {
          this.queue.push(...moves.map(() => ({ type: 'redo', tag: 'seq' })));
          this.refresh();
        }
        this.renderHistory();
      },
      { quick },
    );
    if (quick) {
      let n = () => {
        if (this.flourish || this.inter.presence !== 'awake') {
          return requestAnimationFrame(n);
        }
        if (this.pendingLand) {
          this.pendingLand = false;
          this.landed();
        }
      };
      requestAnimationFrame(n);
    }
  }
  landed() {
    let seq = this.seq;
    if (seq) {
      this.refresh();
      if (seq.kind === 'scramble') {
        this.sound.chime();
        this.inter.nudge(0.9);
        let mode = modeById(seq.modeId);
        if (mode.flip) {
          setTimeout(() => this.inter.goHome(FLIPPED), 220);
        }
        if (mode.pattern) {
          this.startSpin(1, 2.8, 350);
        }
      } else {
        if (seq.kind === 'solution') {
          this.celebrate(false);
        }
      }
    }
  }
  startSpin(turns, dur, delay = 0) {
    setTimeout(() => {
      if (this.flourish) {
        return;
      }
      let from = this.stage.spin.rotation.y;
      this.spinTween = { from, to: from + turns * Math.PI * 2, t: 0, dur, ease: easeInOutSine };
    }, delay);
  }
  solveCube() {
    if (this.flourish) {
      return;
    }
    this.finishQueue();
    if (this.model.isSolved()) {
      this.toast('Already solved');
      return;
    }
    let moves;
    try {
      moves = solve(this.model.facelets());
    } catch (error) {
      console.error(error);
      this.toast('The solver could not read this position.');
      return;
    }
    this.dialFrozen = false;
    this.timeline.length = this.cursor;
    this.timeline.push(...moves);
    this.seq = { moves: moves, kind: 'solution', base: this.cursor, divergeAt: Infinity };
    this.key = null;
    this.renderKeyPanel();
    this.renderStrip();
    if (SPEEDS[this.settings.speedIdx] === Infinity) {
      this.enqueue(...moves.map(() => ({ type: 'redo', tag: 'seq' })));
      this.finishQueue();
      this.landed();
    } else {
      this.enqueue(...moves.map(() => ({ type: 'redo', tag: 'seq' })));
    }
  }
  resetCube() {
    if (this.model.isSolved() && this.cursor === 0 && !this.queue.length) {
      this.inter.goHome();
      return;
    }
    let keep = this.seq && this.seq.kind === 'scramble' ? this.seq : null;
    this.stopAll();
    this.flourishReset(() => {
      this.model.reset();
      this.cube.reset();
      this.cursor = 0;
      this.handTurns = 0;
      if (keep) {
        keep.divergeAt = Infinity;
        this.seq = keep;
        this.timeline = keep.moves.slice();
      } else {
        this.seq = null;
        this.timeline = [];
        this.freeLen = 0;
      }
      this.renderStrip();
      this.refresh();
    });
  }
  handTurn(move) {
    if (move) {
      this.activity();
      this.commit({ type: 'move', tag: 'manual' }, move);
    }
  }
  keyTurn(move) {
    if (!this.flourish) {
      this.activity();
      this.enqueue({ type: 'move', move, tag: 'manual' });
    }
  }
  step(dir) {
    if (!(this.flourish || (dir < 0 && this.cursor === 0) || (dir > 0 && this.cursor >= this.timeline.length))) {
      this.enqueue({ type: dir < 0 ? 'undo' : 'redo', tag: 'step' });
    }
  }
  scrubTo(idx) {
    let seq = this.seq;
    if (this.flourish) {
      return;
    }
    if (!seq) {
      let l = idx + 1;
      if (l === this.cursor) {
        l--;
      }
      let r = Math.abs(l - this.cursor);
      let c = l > this.cursor ? 'redo' : 'undo';
      return this.enqueue(...Array.from({ length: r }, () => ({ type: c, tag: 'scrub' })));
    }
    let target = seq.base + idx + 1;
    if (seq.divergeAt !== Infinity && idx >= seq.divergeAt) {
      return this.toast('You turned off this sequence. Undo back to rejoin it.');
    }
    this.queue = this.queue.filter((l) => l.tag !== 'seq' && l.tag !== 'scrub');
    let cursor = this.cursor;
    if (target === cursor) {
      target = cursor - 1;
    }
    let count = Math.abs(target - cursor);
    let type = target > cursor ? 'redo' : 'undo';
    this.enqueue(...Array.from({ length: count }, () => ({ type: type, tag: 'scrub' })));
  }
  playPause() {
    let seq = this.seq;
    if (this.queue.some((e) => e.tag === 'seq' || e.tag === 'scrub')) {
      this.queue = this.queue.filter((e) => e.tag !== 'seq' && e.tag !== 'scrub');
      this.refresh();
      return;
    }
    if (!seq) {
      let e = this.timeline.length - this.cursor;
      if (e > 0) {
        this.enqueue(...Array.from({ length: e }, () => ({ type: 'redo', tag: 'scrub' })));
      }
      return;
    }
    let done = this.seqProgress();
    if (seq.divergeAt !== Infinity) {
      return this.toast('You turned off this sequence. Undo back to rejoin it.');
    }
    if (done >= seq.moves.length) {
      if (seq.kind === 'scramble') {
        this.playSequence(seq.moves, seq);
      }
      return;
    }
    this.enqueue(...Array.from({ length: seq.moves.length - done }, () => ({ type: 'redo', tag: 'seq' })));
  }
  celebrate(byHand) {
    this.dialFrozen = true;
    this.inter.celebrate();
    this.startSpin(1, 1.25, 60);
    this.desk.onCelebrate();
    this.ambient.resolve();
    this.syncDial();
    this.sound.solved();
    this.settleAt = performance.now() + 9000;
    if (this.timer.state === 'running') {
      this.stopTimer();
    }
    if (byHand && this.handTurns > 1) {
      this.toast(`Solved in ${this.handTurns} turns`);
    }
    this.refresh();
  }
  syncDial() {
    let canvas = $('print');
    if (!canvas) {
      return;
    }
    let seq = this.seq;
    let dpr = Math.min(2, window.devicePixelRatio || 1);
    let width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    let height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    let g = canvas.getContext('2d');
    g.clearRect(0, 0, width, height);
    if (!seq || !seq.moves.length) {
      return;
    }
    let length = seq.moves.length;
    let done = this.seqProgress();
    let gap = length > 90 ? 0 : Math.max(1, dpr);
    let barW = (width - gap * (length - 1)) / length;
    for (let u = 0; u < length; u++) {
      g.globalAlpha = this.dialFrozen || u < done ? 1 : u >= seq.divergeAt ? 0.1 : 0.2;
      g.fillStyle = moveColor(seq.moves[u]);
      let p = Math.round(u * (barW + gap));
      let m = Math.round(u * (barW + gap) + barW);
      g.fillRect(p, 0, Math.max(1, m - p), height);
    }
    g.globalAlpha = 1;
  }
  renderStrip() {
    let tokens = $('tokens');
    let seq = this.seq;
    let strip = $('strip');
    // A move token, coloured by its face.
    let token = (m, i) =>
      `<span class="tok" data-i="${i}" style="--face:${moveColor(m)};--face-ink:${moveInk(m)}" tabindex="-1">${fmtMove(m)}</span>`;
    let sizeClass = (n) => `tokens${n > 60 ? ' is-very-long' : n > 30 ? ' is-long' : ''}`;
    strip.classList.toggle('is-empty', !seq);
    if (!seq) {
      // No sequence: the strip shows your own turns.
      if (!this.timeline.length) {
        tokens.className = 'tokens';
        tokens.innerHTML = `<div class="empty"><span class="art">${(this.cubeArt ??= cubeArt())}</span><span>${
          this.settings.scene && this.settings.scene !== 'desk'
            ? 'Press Scramble for a new scramble, or drag a face of the cube to turn it.'
            : 'Press Scramble for a new scramble, or tap the cube to pick it up and turn it yourself.'
        }</span></div>`;
        this.tokEls = [];
        strip.classList.add('is-empty');
        return;
      }
      strip.classList.remove('is-empty');
      tokens.className = sizeClass(this.timeline.length);
      tokens.innerHTML = this.timeline.map(token).join('');
      this.tokEls = [...tokens.children];
      this.freeLen = this.timeline.length;
      this.renderStripState();
      return;
    }
    tokens.className = sizeClass(seq.moves.length);
    tokens.innerHTML = seq.moves.map(token).join('');
    this.tokEls = [...tokens.children];
    tokens.scrollTop = 0;
    this.renderStripState();
  }
  renderStripState() {
    let seq = this.seq;
    if (!seq && this.timeline.length !== (this.freeLen || 0)) {
      return this.renderStrip();
    }
    if (!seq && this.tokEls) {
      this.tokEls.forEach((l, r) => {
        l.classList.toggle('is-done', r < this.cursor);
        l.classList.toggle('is-now', r === this.animIdx);
      });
      let a = $('tokens');
      a.scrollTop = a.scrollHeight;
      this.updateTokenMask(a);
      return this.renderStripMeta();
    }
    if (!seq || !this.tokEls) {
      return this.renderStripMeta();
    }
    let done = this.seqProgress();
    let animIdx = this.animIdx;
    this.tokEls.forEach((a, l) => {
      a.classList.toggle('is-done', l < done);
      a.classList.toggle('is-stale', l >= seq.divergeAt);
      a.classList.toggle('is-now', l === animIdx && seq.divergeAt === Infinity);
    });
    let current = this.tokEls[animIdx >= 0 ? animIdx : Math.max(0, done - 1)];
    let tokens = $('tokens');
    this.updateTokenMask(tokens);
    if (current && tokens.scrollHeight > tokens.clientHeight) {
      let a = current.offsetTop - tokens.offsetTop;
      if (a < tokens.scrollTop || a > tokens.scrollTop + tokens.clientHeight - current.offsetHeight) {
        tokens.scrollTop = a - tokens.clientHeight / 2;
      }
    }
    this.renderStripMeta();
  }
  updateTokenMask(el = $('tokens')) {
    let scrolls = el.scrollHeight > el.clientHeight + 2;
    el.classList.toggle('is-scroll', scrolls);
    el.classList.toggle('at-top', el.scrollTop < 4);
    el.classList.toggle('at-bottom', el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
  }
  renderStripMeta() {
    this.syncDial();
    let seq = this.seq;
    let info = $('strip-info');
    let hint = $('strip-hint');
    let playing = this.queue.some((c) => c.tag === 'seq' || c.tag === 'scrub');
    let chip = $('key-chip');
    let keyed = !!(this.key && seq && seq.kind === 'scramble');
    chip.classList.toggle('is-empty', !keyed);
    chip.querySelector('span').textContent = keyed ? this.key : 'Key';
    chip.setAttribute('aria-label', keyed ? `Scramble key ${this.key}. Share this scramble` : 'Share a scramble or join a friend');
    $('btn-play')
      .querySelector('use')
      .setAttribute(
        'href',
        playing ? '#i-pause' : seq && this.seqProgress() >= seq.moves.length ? '#i-replay' : '#i-play',
      );
    $('btn-play').title = playing
      ? 'Pause (P)'
      : seq && this.seqProgress() >= seq.moves.length
        ? 'Replay from solved (P)'
        : 'Play (P)';
    $('btn-prev').disabled = this.cursor === 0;
    $('btn-next').disabled = this.cursor >= this.timeline.length;
    $('btn-play').disabled = !seq && this.cursor >= this.timeline.length && !playing;
    if (!seq) {
      info.innerHTML = this.timeline.length ? `Your turns, <b>${this.cursor}</b>` : '';
      hint.textContent = this.timeline.length ? 'Click a turn to rewind to it' : '';
      return;
    }
    let length = seq.moves.length;
    let done = this.seqProgress();
    let label = seq.kind === 'solution' ? 'Solution' : modeById(seq.modeId).pattern ? 'Pattern' : 'Scramble';
    if (seq.divergeAt !== Infinity) {
      info.innerHTML = `Off the ${label.toLowerCase()} after move <b>${seq.divergeAt}</b>`;
    } else if (done < length) {
      info.innerHTML = `${label}, <b>${done}</b> of ${length}`;
    } else {
      info.innerHTML = `${label}, <b>${length}</b> moves`;
    }
    let flip = seq.kind === 'scramble' && modeById(seq.modeId).flip;
    hint.textContent =
      seq.kind === 'solution'
        ? 'Found by two-phase search'
        : flip
          ? 'Hold white on top, green in front, then turn it over'
          : 'Hold white on top, green in front';
  }
  refresh() {
    let seq = this.seq;
    let solved = this.model.isSolved();
    let busy = this.queue.length > 0 || !!this.cube.anim;
    let status;
    if (this.flourish) {
      status = 'Resetting';
    } else if (busy && seq && this.queue.some((l) => l.tag === 'seq')) {
      let l = Math.min(seq.moves.length, this.seqProgress() + 1);
      status =
        seq.kind === 'solution'
          ? `Solving, move ${l} of ${seq.moves.length}`
          : `Scrambling, move ${l} of ${seq.moves.length}`;
    } else if (solved) {
      status = 'Solved';
    } else {
      let l = this.extraTurns();
      let r = seq && seq.kind === 'scramble' ? modeById(seq.modeId) : null;
      if (r && seq.divergeAt === Infinity && l === 0 && this.seqProgress() === seq.moves.length) {
        status = r.pattern ? r.name : `Scrambled, ${r.name.toLowerCase()}`;
      } else if (l > 0) {
        status = `${l} ${l === 1 ? 'turn' : 'turns'} in`;
      } else {
        status = 'Mid-sequence';
      }
    }
    if ($('status').textContent !== status) {
      $('status').textContent = status;
    }
    let c = this.model.c;
    let key = c.join('');
    if (key !== this.lastKey) {
      this.lastKey = key;
      $('glyph').innerHTML = glyphSVG(c.slice(0, 9));
      $('net').innerHTML = netSVG(c);
    }
    $('btn-solve').disabled = solved;
    $('btn-reset').disabled = solved && this.cursor === 0 && !busy;
    this.renderStripMeta();
  }
  toast(text) {
    let el = $('toast');
    el.textContent = text;
    el.classList.add('is-shown');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('is-shown'), 2200);
  }
  currentAlg() {
    if (this.seq) {
      return this.seq.moves;
    }
    return this.timeline.slice(0, this.cursor);
  }
  async copyScramble() {
    let seq = this.seq;
    let moves = this.currentAlg();
    if (!moves.length) {
      return this.toast('Nothing to copy yet');
    }
    let ok = await copyText(fmtAlg(moves));
    this.toast(
      ok
        ? seq?.kind === 'solution'
          ? 'Copied solution'
          : seq
            ? 'Copied scramble'
            : 'Copied your turns'
        : 'Copy is blocked here',
    );
  }
  async copyLink() {
    let seq = this.seq;
    let moves = this.currentAlg();
    if (!moves.length) {
      return this.toast('Nothing to link yet');
    }
    let base = location.href.split('#')[0];
    let url =
      this.key && seq?.kind === 'scramble'
        ? `${base}#k=${this.key}` // a keyed scramble travels as its key
        : `${base}#s=${encodeURIComponent(fmtAlg(moves).replace(/ /g, '_'))}${seq?.modeId ? `&m=${seq.modeId}` : ''}`;
    let ok = await copyText(url);
    this.toast(ok ? 'Copied link' : 'Copy is blocked here');
  }
  modePreview(mode) {
    if (!this.previewCache) {
      this.previewCache = new Map();
    }
    if (this.previewCache.has(mode.id)) {
      return this.previewCache.get(mode.id);
    }
    let colors;
    try {
      let gen = mode.generate(seeded(7 + mode.id.length * 31), mode.length ? mode.length.def : undefined);
      let model = new CubeModel().applyAlg(gen.moves);
      if (mode.flip) {
        model.apply({ base: 'z', amount: 2 });
      }
      colors = model.c;
    } catch {
      colors = new CubeModel().c;
    }
    this.previewCache.set(mode.id, colors);
    return colors;
  }
  renderModeButton() {
    let mode = modeById(this.settings.mode);
    $('mode-iso').innerHTML = isoSVG(this.modePreview(mode), 40);
    $('mode-name').textContent = mode.name;
    $('mode-sub').textContent = MODE_GROUPS.find((t) => t.id === mode.group).name;
    $('btn-scramble').firstChild.textContent = mode.pattern ? 'Make pattern ' : 'Scramble ';
    this.renderSliders();
  }
  lengthStops(mode) {
    if (mode.length) {
      return MOVE_LENGTHS;
    }
    return PAD_LENGTHS;
  }
  renderSliders() {
    let idx = Math.max(0, Math.min(SPEEDS.length - 1, this.settings.speedIdx));
    let speed = $('speed');
    if (+speed.value !== idx) {
      speed.value = idx;
    }
    speed.style.setProperty('--p', `${(idx / (SPEEDS.length - 1)) * 100}%`);
    $('speed-out').textContent = speedLabel(SPEEDS[idx]);
    let mode = modeById(this.settings.mode);
    let stops = this.lengthStops(mode);
    let slider = $('length');
    let ctl = $('ctl-length');
    let at = nearestIndex(stops, this.settings.lengths[mode.id] ?? (mode.length ? mode.length.def : 0));
    slider.min = 0;
    slider.max = stops.length - 1;
    if (+slider.value !== at) {
      slider.value = at;
    }
    slider.disabled = false;
    ctl.classList.remove('is-off');
    slider.style.setProperty('--p', `${(at / (stops.length - 1)) * 100}%`);
    let len = stops[at];
    $('length-out').textContent = len === 0 ? 'Auto' : `${len} moves`;
    ctl.title = mode.length
      ? 'Number of random moves'
      : len === 0
        ? 'As short as the solver can make it, usually about 20 moves. Slide right for a longer scramble to the same kind of position.'
        : 'Padded to about this many moves. The position it lands on is just as random.';
  }
  // The scramble-type sheet. Rebuilt when the cube's colours change, so the previews match.
  buildSheet(rebuild = false) {
    if (this.sheetBuilt === !rebuild || (rebuild && !this.sheetBuilt)) return;
    this.sheetBuilt = true;
    let body = $('sheet-body');
    body.innerHTML = MODE_GROUPS.map((group) => {
      let isPatterns = group.id === 'patterns';
      let items = MODES.filter((m) => m.group === group.id)
        .map((m) =>
          isPatterns
            ? `<button class="pat" data-sk="pick" data-mode="${m.id}" title="${m.blurb}">${isoSVG(this.modePreview(m), 66)}<span>${m.name}</span></button>`
            : `<button class="opt" data-sk="pick" data-mode="${m.id}">${isoSVG(this.modePreview(m), 48)}<span><span class="opt-name">${m.name}</span><span class="opt-blurb">${m.blurb}</span></span></button>`,
        )
        .join('');
      return `<section class="group"><h3>${group.name}</h3><p>${GROUP_BLURBS[group.id]}</p><div class="${isPatterns ? 'pats' : 'opts'}">${items}</div></section>`;
    }).join('');
    this.markSheet();
    if (body.dataset.bound) return;
    body.dataset.bound = '1';
    body.addEventListener('click', (ev) => {
      let opt = ev.target.closest('[data-mode]');
      if (opt) {
        this.sound.ui('press');
        this.settings.mode = opt.dataset.mode;
        this.save();
        this.renderModeButton();
        this.markSheet();
        this.toggleSheet(false);
        this.newScramble();
      }
    });
  }
  markSheet() {
    document
      .querySelectorAll('#sheet-body [data-mode]')
      .forEach((i) => i.classList.toggle('is-on', i.dataset.mode === this.settings.mode));
  }
  toggleSheet(open) {
    const want = open ?? this.openPanelId !== 'sheet';
    if (want) {
      this.buildSheet();
      this.markSheet();
    }
    if (this.togglePanel('sheet', want)) {
      const current = $('sheet').querySelector('#sheet-body .is-on');
      if (current) requestAnimationFrame(() => current.scrollIntoView({ block: 'center' }));
    }
  }
  addHistory(mode, moves, key = null) {
    let entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      mode: mode.id,
      moves: fmtAlg(moves),
      n: moves.length,
      fav: false,
    };
    if (key) entry.key = key;
    this.history.unshift(entry);
    if (this.history.length > 500) {
      let drop = this.history.findLastIndex((n) => !n.fav);
      if (drop >= 0) {
        this.history.splice(drop, 1);
      }
    }
    store.set('history', this.history);
    this.renderHistoryBadge(true);
    return entry;
  }
  renderHistoryBadge(bump) {
    let badge = $('history-count');
    let length = this.history.length;
    badge.textContent = length > 99 ? '99+' : length;
    badge.classList.toggle('is-shown', length > 0);
    if (bump) {
      badge.classList.remove('pop');
      badge.offsetWidth;
      badge.classList.add('pop');
    }
  }
  toggleDrawer(open) {
    const want = open ?? this.openPanelId !== 'drawer';
    if (want) this.openPanel('drawer');
    else if (this.openPanelId === 'drawer') this.closePanel();
    if (want) this.renderHistory();
  }
  renderHistory() {
    let list = $('history-list');
    if (!$('drawer').classList.contains('is-open')) {
      return;
    }
    let items = this.history.filter((h) => this.filter === 'all' || h.fav);
    if (!items.length) {
      list.innerHTML =
        this.filter === 'fav'
          ? `<div class="empty-list"><div class="art">${notebookArt()}</div><p>No starred scrambles. Star one to keep it here, and it survives <strong>Clear unstarred</strong>.</p></div>`
          : `<div class="empty-list"><div class="art">${notebookArt()}</div><p>No scrambles yet. Press <strong>Scramble</strong> and every one you make lands here, with the time, so you can replay it later.</p></div>`;
      return;
    }
    let dayOf = (at) => new Date(at).toDateString();
    let today = new Date().toDateString();
    let yesterday = new Date(Date.now() - 86400000).toDateString();
    let dayLabel = (at) => {
      let day = dayOf(at);
      if (day === today) return 'Today';
      if (day === yesterday) return 'Yesterday';
      return new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    };
    let bestOf = (id) => {
      let solves = this.times.filter((t) => t.entry === id);
      if (!solves.length) return '';
      let best = Math.min(...solves.map((t) => t.ms));
      return `Best <b>${formatTime(best)}</b> over ${solves.length} ${solves.length === 1 ? 'solve' : 'solves'}`;
    };
    let lastDay = null;
    let html = [];
    for (let h of items.slice(0, 250)) {
      let day = dayOf(h.at);
      if (day !== lastDay) {
        html.push(`<div class="day">${dayLabel(h.at)}</div>`);
        lastDay = day;
      }
      let mode = modeById(h.mode);
      let current = this.seq && this.seq.entryId === h.id;
      let time = new Date(h.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      let key = h.key
        ? `<button class="key-chip-e" data-act="key" title="Copy key ${h.key}">key ${h.key}</button>`
        : '';
      html.push(`<div class="entry${current ? ' is-current' : ''}" data-sk="pick" data-id="${h.id}" tabindex="0" role="button" aria-label="Replay scramble from ${time}">
      <div class="entry-top"><span class="entry-time">${time}</span><span class="entry-mode">${mode.name}</span>${h.fav ? '<svg class="star-mark"><use href="#i-star"/></svg>' : ''}<span class="entry-count">${h.n} moves</span></div>
      <div class="entry-seq">${h.moves}</div>${key}
      <div class="entry-bottom"><span class="entry-times">${bestOf(h.id)}</span>
        <span class="entry-actions">
          <button class="mini-btn" data-act="replay" title="Replay from solved" aria-label="Replay"><svg><use href="#i-replay"/></svg></button>
          <button class="mini-btn" data-act="load" title="Apply instantly" aria-label="Apply instantly"><svg><use href="#i-bolt"/></svg></button>
          <button class="mini-btn" data-act="copy" title="Copy" aria-label="Copy"><svg><use href="#i-copy"/></svg></button>
          <button class="mini-btn star-btn${h.fav ? ' is-on' : ''}" data-act="star" title="${h.fav ? 'Unstar' : 'Star'}" aria-label="Star"><svg><use href="#i-star"/></svg></button>
          <button class="mini-btn" data-act="delete" title="Delete" aria-label="Delete"><svg><use href="#i-trash"/></svg></button>
        </span></div></div>`);
    }
    list.innerHTML = html.join('');
    if (list.dataset.bound) return;
    list.dataset.bound = '1';
    let onAct = (ev) => {
      let el = ev.target.closest('.entry');
      if (!el) return;
      let h = this.history.find((x) => x.id === el.dataset.id);
      if (!h) return;
      let btn = ev.target.closest('[data-act]');
      let act = btn ? btn.dataset.act : 'replay';
      this.sound.ui(act === 'star' || act === 'delete' || act === 'key' ? 'notch' : 'press');
      if (act === 'replay' || act === 'load') {
        this.playSequence(
          parseAlg(h.moves),
          { kind: 'scramble', modeId: h.mode, entryId: h.id, key: h.key },
          { animate: act === 'replay' },
        );
        this.toggleDrawer(false);
      } else if (act === 'copy') {
        copyText(h.moves).then((ok) => this.toast(ok ? 'Copied scramble' : 'Copy is blocked here'));
      } else if (act === 'key') {
        copyText(h.key).then((ok) => this.toast(ok ? `Key ${h.key} copied` : 'Copy is blocked here'));
      } else if (act === 'star') {
        h.fav = !h.fav;
        store.set('history', this.history);
        this.renderHistory();
      } else if (act === 'delete') {
        this.history = this.history.filter((x) => x !== h);
        store.set('history', this.history);
        this.renderHistory();
        this.renderHistoryBadge(false);
      }
    };
    list.addEventListener('click', onAct);
    list.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && ev.target.classList.contains('entry')) {
        ev.stopPropagation();
        onAct(ev);
      }
    });
  }
  clearHistory() {
    let btn = $('btn-clear-history');
    let length = this.history.filter((e) => !e.fav).length;
    if (!length) {
      return this.toast('Nothing unstarred to clear');
    }
    if (!this.confirmClear) {
      this.confirmClear = true;
      btn.textContent = `Clear ${length} ${length === 1 ? 'scramble' : 'scrambles'}?`;
      clearTimeout(this.clearTimer);
      this.clearTimer = setTimeout(() => {
        this.confirmClear = false;
        btn.textContent = 'Clear unstarred';
      }, 3200);
      return;
    }
    this.confirmClear = false;
    btn.textContent = 'Clear unstarred';
    this.history = this.history.filter((e) => e.fav);
    store.set('history', this.history);
    this.renderHistory();
    this.renderHistoryBadge(false);
    this.toast(`Cleared ${length} ${length === 1 ? 'scramble' : 'scrambles'}`);
  }
  toggleHelp(open) {
    this.togglePanel('help', open);
  }
  toggleTimerVisible(show) {
    let want = show ?? !this.timer.shown;
    if (!(!want && this.timer.state === 'running')) {
      this.timer.shown = want;
      $('timer').classList.toggle('is-shown', want);
      $('btn-timer').classList.toggle('is-on', want);
      if (want && this.timer.state === 'idle') {
        this.renderTimerStats();
      }
      this.layout();
    }
  }
  timerDown() {
    if (this.timer.state === 'arming' || this.timer.state === 'ready') {
      return;
    }
    if (!this.timer.shown) {
      this.toggleTimerVisible(true);
    }
    this.timer.prev = this.timer.state;
    this.timer.state = 'arming';
    let el = $('timer');
    el.classList.add('is-arming');
    this.timer.hold = setTimeout(() => {
      this.timer.state = 'ready';
      el.classList.remove('is-arming');
      el.classList.add('is-ready');
      $('timer-time').textContent = '0.00';
      this.sound.timerReady();
    }, 320);
  }
  timerUp() {
    let el = $('timer');
    if (this.timer.state === 'ready') {
      el.classList.remove('is-ready');
      this.timer.state = 'running';
      this.timer.start = performance.now();
      document.body.classList.add('timing');
      $('timer-sub').textContent = matchMedia('(pointer: coarse)').matches ? 'Tap anywhere to stop' : 'Any key stops';
    } else if (this.timer.state === 'arming') {
      clearTimeout(this.timer.hold);
      el.classList.remove('is-arming');
      this.timer.state = this.timer.prev || 'idle';
    }
  }
  stopTimer() {
    let ms = performance.now() - this.timer.start;
    this.timer.state = 'stopped';
    document.body.classList.remove('timing');
    $('timer-time').textContent = formatTime(ms);
    let time = { ms: Math.round(ms), at: Date.now(), entry: this.seq?.entryId || null };
    if (this.key) Object.assign(time, { key: this.key, mv: this.handTurns }); // a time on a key, with its turn count
    this.times.push(time);
    if (this.times.length > 3000) {
      this.times.shift();
    }
    store.set('times', this.times);
    this.sound.timerStop();
    this.renderTimerStats(true);
    this.renderHistory();
    this.renderKeyPanel();
  }
  renderTimerStats(fresh) {
    let sub = $('timer-sub');
    let all = this.times.map((a) => a.ms);
    if (!all.length) {
      sub.textContent = matchMedia('(pointer: coarse)').matches
        ? 'Hold the digits, let go to start'
        : 'Hold Space, let go to start';
      return;
    }
    let best = Math.min(...all);
    let parts = [`<span>Best <b>${formatTime(best)}</b></span>`];
    if (all.length >= 5) {
      let a = all
        .slice(-5)
        .sort((l, r) => l - r)
        .slice(1, 4);
      parts.push(`<span>Average of 5 <b>${formatTime(a.reduce((acc, item) => acc + item, 0) / 3)}</b></span>`);
    }
    parts.push(`<span>${all.length} ${all.length === 1 ? 'solve' : 'solves'}</span>`);
    sub.innerHTML = parts.join('');
    if (fresh && all[all.length - 1] === best && all.length > 1) {
      this.toast('New best');
    }
  }
  onKey(ev) {
    this.activity();
    if (ev.metaKey || ev.ctrlKey) {
      if (ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        this.step(ev.shiftKey ? 1 : -1);
      } else if (ev.key.toLowerCase() === 'y') {
        ev.preventDefault();
        this.step(1);
      }
      return;
    }
    if (ev.altKey) {
      return;
    }
    if (this.timer.state === 'running' && !['Shift', 'CapsLock'].includes(ev.key)) {
      ev.preventDefault();
      this.stopTimer();
      return;
    }
    if (this.openPanelId) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        this.closePanel();
      }
      return;
    }
    let onButton = ev.target && ev.target.tagName === 'BUTTON';
    let onRange = ev.target && ev.target.type === 'range';
    if (ev.code === 'Space') {
      ev.preventDefault();
      if (onButton) {
        ev.target.blur();
      }
      if (!ev.repeat) {
        this.timerDown();
      }
      return;
    }
    if (ev.key === 'Escape') {
      if (document.body.classList.contains('zen')) {
        return this.toggleZen();
      }
      if ($('net').classList.contains('is-big')) {
        return $('net').classList.remove('is-big');
      }
      return this.finishQueue();
    }
    if (ev.key === 'Enter') {
      if (onButton || (ev.target && ev.target.classList?.contains('entry'))) {
        return undefined;
      }
      ev.preventDefault();
      this.sound.ui('press');
      return this.newScramble();
    }
    if (ev.key === 'ArrowLeft' && !onRange) {
      ev.preventDefault();
      return this.step(-1);
    }
    if (ev.key === 'ArrowRight' && !onRange) {
      ev.preventDefault();
      return this.step(1);
    }
    if (ev.key === 'Backspace') {
      ev.preventDefault();
      return this.step(-1);
    }
    if (ev.key === 'Delete') {
      return this.resetCube();
    }
    if (ev.key === '?') {
      return this.toggleHelp();
    }
    if (ev.repeat) {
      return;
    }
    let lower = ev.key.toLowerCase();
    let ch = ev.key.length === 1 ? lower : '';
    switch (ch) {
      case 'n':
        this.sound.ui('press');
        return this.newScramble();
      case 'h':
        return this.toggleDrawer();
      case 't':
        return this.toggleTheme();
      case 'a':
        return this.toggleSound();
      case 'v':
        return this.toggleZen();
      case 'k':
        return this.toggleMusic();
      case 'g':
        return this.cycleScene();
      case 'w':
        if (this.inter.presence === 'awake') {
          return this.rest();
        }
        return this.wake();
      case 'o':
        return this.toggleSheet();
      case 'c':
        return this.copyScramble();
      case 'p':
        return this.playPause();
      case '0':
        return this.inter.goHome();
    }
    let TURN_KEYS = { r: 'R', l: 'L', u: 'U', d: 'D', f: 'F', b: 'B', m: 'M', e: 'E', s: 'S', x: 'x', y: 'y', z: 'z' };
    if (TURN_KEYS[ch]) {
      ev.preventDefault();
      this.keyTurn({ base: TURN_KEYS[ch], amount: ev.shiftKey ? -1 : 1 });
    }
  }
  onKeyUp(ev) {
    if (ev.code === 'Space') {
      this.timerUp();
    }
  }
  toggleZen() {
    document.body.classList.toggle('zen');
    this.sound.ui(document.body.classList.contains('zen') ? 'close' : 'open');
  }
  verify3D() {
    let bad = 0;
    for (let t of this.cube.cubies) {
      for (let e of t.userData.tiles) {
        let o = e.userData.normal.clone().applyQuaternion(t.quaternion);
        let n = [Math.round(o.x), Math.round(o.y), Math.round(o.z)];
        let a = stickerIndexAt(
          t.userData.pos.map((l) => Math.round(l)),
          n,
        );
        if (this.model.c[a] !== e.userData.face) {
          bad++;
        }
      }
    }
    return bad;
  }
}
