# Wallpaper designer

Upload an image and turn it into a seamless repeating wallpaper. Everything runs in the browser, and images are never uploaded to a server.

- Grid, drop and brick repeats, plus all 17 wallpaper symmetry groups, with live thumbnails of your own image.
- Fill each cell with part of the image, or stamp the whole image over a background.
- Zoom, rotate, move, stretch, slant and flip, with hue, saturation, brightness and contrast.
- Export one seamless tile, or a finished wallpaper at common screen sizes. Wallpapers use the size shown in the preview, where one copy is that many pixels wide.

## Deploy

1. Push the repository to GitHub with `main` as the default branch.
2. In the repository, open Settings, then Pages, and set Source to "GitHub Actions".
3. Push to `main`, or run the "Build and deploy" workflow by hand.

The workflow tests, builds and deploys the site. The footer shows the commit it was built from, linked to GitHub. A local build with uncommitted changes is marked "(modified)".

## Develop

Needs Node 22 or later, and [uv](https://docs.astral.sh/uv/) for the browser tests.

```bash
npm ci
npm run dev
```

Run the tests:

```bash
npm test
uv run --project e2e playwright install chromium
npm run build && npm run e2e
```

The tilings are defined in `src/tilings.ts`, and drawing is in `src/render.ts`. The design is described in `docs/PLAN.md`.
