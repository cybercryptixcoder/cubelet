// Builds the site into dist/: one minified script and stylesheet, the page, the font and the assets.
//   node build.mjs            the site (what Cloudflare Pages serves)
//   node build.mjs --single   also dist-single/cubelet.html, one self-contained file that runs offline
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const out = path.join(root, 'dist');
const FONT =
  'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2';
const FONT_LICENSE = 'node_modules/@fontsource-variable/bricolage-grotesque/LICENSE';

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });

// Third-party licenses ship in THIRD-PARTY-NOTICES.txt rather than as comments in the bundle.
const common = {
  bundle: true,
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  target: ['es2022', 'safari16'],
};
await build({
  ...common,
  entryPoints: [path.join(root, 'src/main.js')],
  outfile: path.join(out, 'app.js'),
  format: 'iife',
});
await build({
  ...common,
  entryPoints: [path.join(root, 'src/styles.css')],
  outfile: path.join(out, 'app.css'),
  external: ['fonts/*', 'assets/*'],
});

fs.copyFileSync(path.join(root, 'src/index.html'), path.join(out, 'index.html'));
fs.copyFileSync(path.join(root, FONT), path.join(out, 'fonts/bricolage-grotesque.woff2'));
fs.copyFileSync(path.join(root, FONT_LICENSE), path.join(out, 'fonts/OFL.txt'));
fs.copyFileSync(path.join(root, 'THIRD-PARTY-NOTICES.md'), path.join(out, 'THIRD-PARTY-NOTICES.txt'));
fs.cpSync(path.join(root, 'public'), out, { recursive: true });

if (process.argv.includes('--single')) {
  // Inline everything: the stylesheet with its font, the script, and every asset the script names.
  const dataUri = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
  const types = { '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' };
  let css = fs.readFileSync(path.join(out, 'app.css'), 'utf8');
  css = css.replace(
    /fonts\/bricolage-grotesque\.woff2/g,
    dataUri(path.join(out, 'fonts/bricolage-grotesque.woff2'), 'font/woff2'),
  );
  css = css.replace(/assets\/[a-z0-9/_-]+\.(jpg|webp|png)/g, (p) => dataUri(path.join(out, p), types[path.extname(p)]));
  let js = fs.readFileSync(path.join(out, 'app.js'), 'utf8');
  js = js.replace(/assets\/[a-z0-9/_-]+\.(jpg|webp|png)/g, (p) => dataUri(path.join(out, p), types[path.extname(p)]));
  let html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  html = html
    .replace(/<link rel="(icon|apple-touch-icon|canonical)"[^>]*>\n/g, '')
    .replace('<link rel="stylesheet" href="app.css">', () => `<style>${css}</style>`)
    .replace('<script defer src="app.js"></script>', '')
    .replace('</body>', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`)
    .replace(
      '<body',
      () =>
        `<!--\n${fs.readFileSync(path.join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8').replace(/--/g, '- -')}\n-->\n<body`,
    );
  fs.mkdirSync(path.join(root, 'dist-single'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist-single/cubelet.html'), html);
}

const size = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB';
console.log(`built dist/: app.js ${size('app.js')}, app.css ${size('app.css')}`);
