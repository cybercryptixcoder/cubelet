![cubelet: a scrambled 3D cube floating above a wooden desk by a sunlit window](docs/screenshot.jpg)

# cubelet

A quiet cube scrambler for speedcubers that runs in the browser. I wanted scrambling to feel like
picking a cube up off a desk, so cubelet is a small 3D room: the cube rests by a window, springs up
when you tap it, and turns with real-feeling clicks. It makes competition-style random-state
scrambles and practice drills, solves any position in about 20 moves, times your solves, and gives
every scramble a short key you can send a friend so you both solve exactly the same cube.

**Live:** https://cubelet.apparentlyworks.com

## What it does

- **Scrambles:** random state (the WCA method), random moves, and practice drills that skip ahead to
  the part you want to train (cross solved, last layer, PLL, edges or corners only, two-generator),
  plus the hardest positions and a set of patterns.
- **Turn it yourself:** drag a face to turn that layer, drag the background to look around, or use the
  keyboard (R L U D F B, M E S, x y z; Shift for counter-clockwise).
- **Solver:** a two-phase search finds a short solution, usually 20 moves or fewer, and plays it back.
- **Timer:** hold Space (or the digits on a phone), let go to start, any key stops it.
- **Scramble keys:** every random-state scramble has a short key of five or six characters. The same key builds the same
  scramble on any device, offline, so friends can race on one cube and compare times.
- **History:** every scramble you make, with its best time, to replay, copy or star.
- **Scenes and sound:** the desk by the window (day and night), two wallpapers or your own pictures,
  a plastic or wooden cube, and four slow generative music tracks with optional rain outside.

Everything stays in your browser: history, times, settings and your pictures are kept in its local
storage and never uploaded. There are no accounts and no cookies.

## Run it locally

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
npm install
npm start          # builds into dist/ and serves it at http://localhost:8080
npm test           # cube model, scrambles, padding and keys
```

`npm run build` builds the site into `dist/`. `npm run build:single` also writes
`dist-single/cubelet.html`, one self-contained file that runs offline straight from disk.

## How it is built

Plain JavaScript modules bundled with [esbuild](https://esbuild.github.io), rendered with
[three.js](https://threejs.org), solved with [min2phase.js](https://github.com/cs0x7f/min2phase.js).
The interface is drawn by hand at runtime with [Rough.js](https://roughjs.com): every outline and icon
is a pen stroke on a paper texture.
The desk scene is procedural (its textures are painted on canvases at load) and every sound is
synthesised in the browser, so the only downloaded assets are the two wallpapers, the wood maps and two small paper tiles.

```
src/
  app.js            the app: state, interface, sequences, history, timer, keys, gallery
  cube/             cube model and notation, scramble types, solver
  render/           stage and camera, the cube mesh, pointer controls, the wooden finish
  scenes/           the desk scene, its textures, the wallpapers
  audio.js          sound effects and the music engine
  keys.js           scramble keys
  gallery.js        your pictures (IndexedDB)
public/             wallpapers, wood maps, icons, share image, response headers
```

## Credits

Built by Shreyas Naik. The wallpapers are AI-generated images I made for this project. The wood
textures and studio light come from [Poly Haven](https://polyhaven.com) (CC0), and the interface
font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (SIL Open Font License).
See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

Copyright (c) 2026 Shreyas Naik. All rights reserved. See [LICENSE](LICENSE).
