<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" width="860" alt="thock&co. — custom mechanical keyboard builds, tuning notes, and photography.">
</picture>

<br>

[thockco.com](https://thockco.com)

</div>

## Featured builds

<div align="center">

<img src="docs/readme/gallery.webp" width="860" alt="Custom mechanical keyboard builds: Bauer Lite, Azoth, Neo Ergo, and NuPhy 65.">

<sub>Bauer Lite &nbsp;·&nbsp; Azoth &nbsp;·&nbsp; Neo Ergo &nbsp;·&nbsp; NuPhy 65</sub>

</div>

## Run locally

Built with React, TypeScript, Vite, Tailwind CSS, and Sharp for automatic responsive WebP builds.

```sh
npm install
npm run dev
```

Typecheck and build with `npm run typecheck` and `npm run build`.

<details>
<summary>Adding a new keyboard build</summary>

<br>

1. Drop source photos into `photos/<build-slug>/` (`cover.webp`, `1.webp`, `2.webp`, and an optional `sound.mp3`).
2. Add an entry to `builds` in `src/data/builds.ts` referencing `"<build-slug>/cover"` and its gallery images.
3. Run `npm run photos` (also runs automatically on `npm run dev` and `npm run build`) to generate `640px` and `1600px` WebP copies in `public/builds/`.

</details>
