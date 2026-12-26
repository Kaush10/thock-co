# thock&co.

I built and photographed six mechanical keyboards, live at [thockco.com](https://thockco.com). You can also compare your board's sound with mine in the browser.

<p align="center">
  <a href="https://thockco.com/builds/bauer-lite"><img src="docs/readme/builds/bauer-lite.webp" width="49%" alt="Close-up of the left half of the Bauer Lite custom mechanical keyboard in dark lighting."></a>
  <a href="https://thockco.com/builds/neo-ergo"><img src="docs/readme/builds/neo-ergo.webp" width="49%" alt="Neo Ergo, a one-piece board with the keys angled into two halves, under purple light."></a>
</p>

[Bauer Lite](https://thockco.com/builds/bauer-lite) · [Azoth](https://thockco.com/builds/azoth) · [Azoth Dev](https://thockco.com/builds/azoth-dev) · [Azoth GMK](https://thockco.com/builds/azoth-gmk) · [Neo Ergo](https://thockco.com/builds/neo-ergo) · [NuPhy 65](https://thockco.com/builds/nuphy65)

Use the left and right arrow keys to move between builds. On the home page, type on your keyboard and watch the 3D keys move.

## Compare your keyboard

Drop in a typing clip and your browser compares it locally with six sounds I synthesized. Nothing is uploaded. Pitch, decay, and spectrum count equally, so treat the result as a rough match.

![The browser compares a recorded keyboard with six synthesized boards. Azoth Dev is the closest match.](https://raw.githubusercontent.com/Kaush10/kaush10.github.io/08e192278a3284b0932971fbfeda0d18bb0bfbf8/src/content/projects/thock-co/analyzer.webp)

## Run locally

Requires Node.js 22 and npm.

```sh
npm ci
npm run dev
```

Run checks and build:

```sh
npm run typecheck
npm test
node --test "scripts/test-*.mjs"
npm run build
npm run preview
```

## License

[MIT License](LICENSE). Copyright 2026 Kaushal Rajesh.
