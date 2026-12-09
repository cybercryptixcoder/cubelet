// Ink: the interface is drawn by hand. Every outlined control gets its own pen-drawn outline (rough.js),
// sized to the element and redrawn when it resizes, changes state or the theme flips. Icons in the sprite
// are re-inked once at start. Lines are drawn into a data-URI image set as the element's --sk background.
import rough from 'roughjs';

const gen = rough.generator();

export const INK = {
  light: { ink: '#1c1c19', soft: 'rgba(28,28,25,0.55)', accent: '#e3f21b', hatch: 'rgba(28,28,25,0.35)' },
  dark: { ink: '#f6f4ec', soft: 'rgba(246,244,236,0.6)', accent: '#e3f21b', hatch: 'rgba(246,244,236,0.35)' },
};

// Short numbers keep the data URIs small.
const trim = (d) => d.replace(/(\d+\.\d)\d+/g, '$1');

function hash(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return (h % 100000) + 1;
}

export function rrect(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M${x},${y} H${x + w} V${y + h} H${x} Z`;
  return (
    `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} ` +
    `A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} ` +
    `A${r},${r} 0 0 1 ${x + r},${y} Z`
  );
}

// Drawables to SVG path markup. A path with a fill is a solid fill; hachure comes back as strokes.
export function toSVG(drawable, attrs = {}) {
  return gen
    .toPaths(drawable)
    .map((p) => {
      const fill = p.fill && p.fill !== 'none' ? p.fill : 'none';
      const stroke = p.stroke && p.stroke !== 'none' ? p.stroke : 'none';
      const extra = Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join('');
      return `<path d="${trim(p.d)}" fill="${fill}" stroke="${stroke}" stroke-width="${p.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
    })
    .join('');
}

// What each kind of element looks like. `on` is the selected or active state.
//   outline: draw the outline;  fill: 'accent' | 'hatch' | null;  edge: 'top' draws only the top edge.
function look(el, kind) {
  const on = el.classList.contains('is-on') || el.classList.contains('is-current') || el.getAttribute('aria-pressed') === 'true';
  switch (kind) {
    case 'primary':
      return { outline: true, fill: 'accent', weight: 2 };
    case 'toggle': // a control that lights up when on
      return { outline: true, fill: on ? 'accent' : null };
    case 'select': // filled with highlighter when chosen
      return on ? { outline: true, fill: 'accent', weight: 1.6 } : null;
    case 'pick': // a list row: outlined only when it is the chosen one
      return on ? { outline: true, weight: 1.8 } : null;
    case 'frame': // a picture: an inked frame, thicker when chosen
      return { outline: true, weight: on ? 2.4 : 1.2, pad: 1 };
    case 'sheet':
      return { outline: true, edge: el.dataset.edge || null, weight: 1.6, roughness: 1.4 };
    case 'field':
      return { outline: true, fill: null, weight: 1.3 };
    default:
      return { outline: true, fill: null };
  }
}

export class Ink {
  constructor() {
    this.theme = 'light';
    this.els = new Set();
    this.ro = new ResizeObserver((entries) => {
      for (const e of entries) this.draw(e.target);
    });
    this.mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes') this.draw(r.target);
        else for (const n of r.addedNodes) if (n.nodeType === 1) this.attach(n);
      }
    });
  }

  get colors() {
    return INK[this.theme] || INK.light;
  }

  start(root = document.body) {
    // switches have no class for their state of their own; mirror it so the drawing can follow
    document.addEventListener(
      'change',
      (ev) => {
        if (ev.target.matches?.('.switch')) ev.target.classList.toggle('is-on', ev.target.checked);
      },
      true,
    );
    document.querySelectorAll('.switch').forEach((sw) => sw.classList.toggle('is-on', sw.checked));
    this.attach(root);
    this.mo.observe(root, { childList: true, subtree: true });
    this.inkSprite();
    this.setRule();
  }

  attach(node) {
    if (node.matches?.('[data-sk]')) this.watch(node);
    node.querySelectorAll?.('[data-sk]').forEach((el) => this.watch(el));
  }

  watch(el) {
    if (this.els.has(el)) return;
    this.els.add(el);
    this.ro.observe(el);
    this.mo.observe(el, { attributes: true, attributeFilter: ['class', 'aria-pressed', 'data-edge'] });
    this.draw(el);
  }

  setTheme(theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    for (const el of this.els) {
      if (!el.isConnected) {
        this.els.delete(el);
        continue;
      }
      el._skKey = null;
      this.draw(el);
    }
    this.setRule();
  }

  draw(el) {
    if (!el.isConnected) return;
    const w = Math.round(el.offsetWidth);
    const h = Math.round(el.offsetHeight);
    if (!w || !h) return;
    const kind = el.dataset.sk;
    const spec = look(el, kind);
    const r = spec ? parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 : 0;
    const key = `${w}x${h}|${r}|${this.theme}|${JSON.stringify(spec)}`;
    if (el._skKey === key) return;
    el._skKey = key;
    if (!spec) {
      el.style.setProperty('--sk', 'none');
      return;
    }
    const c = this.colors;
    const seed = hash(el.id || kind + (el.dataset.mode || el.dataset.scene || el.dataset.finish || el.dataset.track || el.textContent.slice(0, 16)));
    const pad = spec.pad ?? 2;
    // on highlighter the pen is always dark, whatever the theme
    const stroke = spec.fill === 'accent' ? INK.light.ink : c.ink;
    const base = { seed, roughness: spec.roughness ?? 1, bowing: 0.9, stroke, strokeWidth: spec.weight ?? 1.5 };
    let body = '';
    if (spec.fill === 'accent') {
      body += toSVG(gen.path(rrect(pad + 1, pad + 1, w - 2 * pad - 2, h - 2 * pad - 2, r), { ...base, stroke: 'none', fill: c.accent, fillStyle: 'solid', roughness: 0.8 }));
    } else if (spec.fill === 'hatch') {
      body += toSVG(gen.path(rrect(pad + 2, pad + 2, w - 2 * pad - 4, h - 2 * pad - 4, r), { ...base, stroke: 'none', fill: c.hatch, fillStyle: 'hachure', hachureGap: 5, fillWeight: 1 }));
    }
    if (spec.outline) {
      if (spec.edge === 'top') {
        const rr = Math.min(r, h / 2);
        const d = `M${pad},${h} V${pad + rr} A${rr},${rr} 0 0 1 ${pad + rr},${pad} H${w - pad - rr} A${rr},${rr} 0 0 1 ${w - pad},${pad + rr} V${h}`;
        body += toSVG(gen.path(d, base));
      } else {
        body += toSVG(gen.path(rrect(pad, pad, w - 2 * pad, h - 2 * pad, r), base));
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
    el.style.setProperty('--sk', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }

  // A long pen rule, stretched across section dividers.
  setRule() {
    const c = this.colors;
    const line = toSVG(gen.line(2, 4, 598, 4, { seed: 11, roughness: 1.6, bowing: 2, stroke: c.soft, strokeWidth: 1.4 }));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="8" viewBox="0 0 600 8" preserveAspectRatio="none">${line}</svg>`;
    document.documentElement.style.setProperty('--rule', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }

  // Re-ink every icon in the sprite with a slightly wobbly pen. Filled shapes stay filled.
  inkSprite() {
    document.querySelectorAll('svg defs symbol').forEach((sym, i) => {
      const parts = [];
      for (const node of sym.children) {
        const filled = node.getAttribute('fill') === 'currentColor';
        let d = null;
        if (node.tagName === 'path') d = node.getAttribute('d');
        else if (node.tagName === 'circle') {
          const cx = +node.getAttribute('cx');
          const cy = +node.getAttribute('cy');
          const r = +node.getAttribute('r');
          d = `M${cx - r},${cy} A${r},${r} 0 1 0 ${cx + r},${cy} A${r},${r} 0 1 0 ${cx - r},${cy} Z`;
        } else if (node.tagName === 'rect') {
          d = rrect(+node.getAttribute('x'), +node.getAttribute('y'), +node.getAttribute('width'), +node.getAttribute('height'), +(node.getAttribute('rx') || 0));
        }
        if (!d) continue;
        const opts = { seed: 101 + i * 7 + parts.length, roughness: 0.55, bowing: 0.7, strokeWidth: 1.75, stroke: 'currentColor', disableMultiStroke: true };
        if (filled) Object.assign(opts, { fill: 'currentColor', fillStyle: 'solid', strokeWidth: 1.2 });
        parts.push(toSVG(gen.path(d, opts)));
      }
      if (parts.length) sym.innerHTML = parts.join('');
    });
  }
}
