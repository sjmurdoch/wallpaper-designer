# Plan: wallpaper designer

A static, client-side app for GitHub Pages. Upload an image, choose how it repeats, transform it, and export a seamless tile or a finished wallpaper. Images never leave the browser.

## Design

- **Tiling model.** Every tiling is a rectangular repeat cell, a fundamental domain polygon, and a list of affine operations that place copies of the domain in the cell. This one model covers the grid, half-drop and brick repeats and all 17 wallpaper groups. Because the cell is always a rectangle, every design can be exported as a tile.
- **Two motif modes.** *Fill* paints the image through each copy of the domain, so there are no gaps. *Stamp* places the whole image at each copy, over a background colour, with overlaps allowed.
- **Rendering.** Canvas 2D draws one repeat cell at a whole number of pixels, then a canvas pattern repeats it. Preview, thumbnails and exports share this code.
- **Stack.** Vite and TypeScript with no UI framework. Vitest for unit tests, Playwright (Python, run by uv) for end-to-end tests.
- **Revision.** Vite reads `git rev-parse HEAD` at build time and the footer shows it. In GitHub Actions it links to the commit.

## Steps

1. Tiling engine, with tests that each tiling covers the plane exactly once and is a closed symmetry group.
2. Interface: source view, tiling gallery, transforms, colour, undo, export.
3. Revision stamp and GitHub Actions workflow (test, build, deploy).
4. End-to-end tests against the production build, served from a subpath as GitHub Pages does.
