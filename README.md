<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" width="860" alt="thock&co. — custom mechanical keyboard builds, tuning notes, and photography.">
</picture>

<br>

[thockco.com](https://thockco.com) &nbsp;·&nbsp; [Project notes](https://kaushrajesh.com/projects/thock-co/)

</div>

This is a photo archive of the custom mechanical keyboards I’ve built. Pick a board, then use ← and → to browse the rest.

<div align="center">

<img src="docs/readme/gallery.webp" width="860" alt="Custom mechanical keyboard builds: Bauer Lite, Azoth, Neo Ergo, and NuPhy 65.">

<sub>[Bauer Lite](https://thockco.com/builds/bauer-lite) &nbsp;·&nbsp; [Azoth](https://thockco.com/builds/azoth) &nbsp;·&nbsp; [Neo Ergo](https://thockco.com/builds/neo-ergo) &nbsp;·&nbsp; [NuPhy 65](https://thockco.com/builds/nuphy65)</sub>

</div>

The 3D keyboard at the bottom of the home page works. Click the keys to write me a message, or type on your own board and watch the keys light up.

## How it works

- **Archive.** One [TypeScript file](src/data/builds.ts) lists each board’s photos, parts and notes. React Router handles navigation. Vite writes an HTML file for each [route](src/routes.ts) with its own title and description.
- **3D views.** Three.js renders the [keyboard](src/system/Keyboard3D.tsx) and the [globe](src/components/GlobeBanner.tsx). On desktop, spin the globe on the [commissions page](https://thockco.com/commissions) to find Champaign, Illinois.
- **Sound tests.** Press Space to play or pause a typing recording. The [player](src/system/SoundTest.tsx) lights up the waveform as it plays. There are no board recordings yet, so `/system` includes a synthesized typing sample you can try locally.
- **Photos.** [The photo script](scripts/photos.mjs) runs automatically before dev and production builds. Sharp makes responsive WebP copies at 640 and 1600 px on the long edge, skipping unchanged files and never enlarging originals.

## Run locally

Use Node.js 22 and npm.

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

`npm test` covers site integrity and audio controls. The Node command runs the full suite. Use `npm run preview` to inspect the production build.

<details>
<summary>Adding a new keyboard build</summary>

<br>

1. Put originals in `photos/<slug>/`, for example `cover.jpg` and `1.jpg`. Add a typing recording as `sound.mp3` if you have one.
2. Add the board to [the build list](src/data/builds.ts). Reference photos without extensions, for example `<slug>/cover` and `<slug>/1`.
3. Run `npm run photos` to refresh the gallery while the dev server is running. Commit the originals. Git ignores the generated copies in `public/builds/`.

</details>

## License

[MIT](LICENSE) © 2026 Kaushal Rajesh
