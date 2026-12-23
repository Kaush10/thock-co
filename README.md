<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" width="860" alt="thock&amp;co. custom mechanical keyboard builds, tuning notes, and photography.">
</picture>

<br>

[thockco.com](https://thockco.com) &nbsp;·&nbsp; [Project notes](https://kaushrajesh.com/projects/thock-co/)

</div>

A photo archive of the custom mechanical keyboards I have built, published at [thockco.com](https://thockco.com). Pick a board, then use the left and right arrow keys to browse the rest. The 3D keyboard at the bottom of the home page responds to clicks and live typing on your own board.

<div align="center">

<a href="https://thockco.com/builds/bauer-lite"><img src="docs/readme/builds/bauer-lite.webp" width="49%" alt="Bauer Lite"></a>
<a href="https://thockco.com/builds/azoth"><img src="docs/readme/builds/azoth.webp" width="49%" alt="Azoth"></a>
<a href="https://thockco.com/builds/azoth-dev"><img src="docs/readme/builds/azoth-dev.webp" width="49%" alt="Azoth Dev"></a>
<a href="https://thockco.com/builds/azoth-gmk"><img src="docs/readme/builds/azoth-gmk.webp" width="49%" alt="Azoth GMK"></a>
<a href="https://thockco.com/builds/neo-ergo"><img src="docs/readme/builds/neo-ergo.webp" width="49%" alt="Neo Ergo"></a>
<a href="https://thockco.com/builds/nuphy65"><img src="docs/readme/builds/nuphy65.webp" width="49%" alt="NuPhy 65"></a>

</div>

## How it works

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/architecture-dark.svg">
  <img src="docs/readme/architecture-light.svg" width="860" alt="How it works: photos and src/data/builds.ts pass through scripts/photos.mjs and src/routes.ts to thockco.com.">
</picture>

</div>

- **Archive.** [`src/data/builds.ts`](src/data/builds.ts) holds every board's photos, parts list, and notes. React Router handles navigation, and Vite writes a static HTML file for each route in [`src/routes.ts`](src/routes.ts).
- **3D views.** Three.js renders the interactive keyboard in [`src/system/Keyboard3D.tsx`](src/system/Keyboard3D.tsx) and the globe in [`src/components/GlobeBanner.tsx`](src/components/GlobeBanner.tsx) on the commissions page.
- **Sound tests.** Type on any two boards side by side in [`src/system/KeySampler.tsx`](src/system/KeySampler.tsx), or sort all six by sound on the builds page. [`src/lib/acoustics.ts`](src/lib/acoustics.ts) synthesizes each key and measures its peak, decay, pitch and spectrum from the same samples. The commission form plays the same boards, so a request can name one. Visitors can also record their own board, or add an audio file, and compare it with mine. [`src/lib/recording.ts`](src/lib/recording.ts) finds the key presses and measures them the same way. All of that happens in the browser, and nothing is uploaded or stored. Once a board has a typing recording, [`src/system/SoundTest.tsx`](src/system/SoundTest.tsx) plays it instead. With sound on, press Space to play or pause it. While board recordings are being added, `/system` includes a synthesized sample you can test locally.
- **Photos.** [`scripts/photos.mjs`](scripts/photos.mjs) runs before dev and production builds. Sharp writes responsive WebP copies at 640 px, 1600 px, and 2560 px wide, skipping unchanged files and never enlarging originals.

## Run locally

Requires Node.js 22 and npm.

```sh
npm ci
npm run dev
```

### Checks

```sh
npm run typecheck
npm test
node --test "scripts/test-*.mjs"
npm run build
```

`npm test` checks site integrity, audio controls, the sound test, photos, and routes. The Node command runs the full script test suite. Run `npm run preview` to inspect the production build.

<details>
<summary>Adding a keyboard build</summary>

<br>

1. Place original photos in `photos/<slug>/`, such as `cover.jpg` and `1.jpg`. Add a typing recording as `sound.mp3` if available.
2. Add the board entry to [`src/data/builds.ts`](src/data/builds.ts) and reference photos without file extensions, such as `<slug>/cover`.
3. Run `npm run photos` to regenerate WebP assets while the dev server is running. Commit originals only; Git ignores generated copies in `public/builds/`.

</details>

## License

[MIT License](LICENSE). Copyright 2026 Kaushal Rajesh.
