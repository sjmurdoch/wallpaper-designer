# Wallpaper designer

Upload an image and turn it into a seamless repeating wallpaper. Everything runs in the browser, and images are never uploaded to a server.

- Grid, drop and brick repeats, plus all 17 wallpaper symmetry groups, with live thumbnails of your own image.
- Crop the original image by dragging its edges, or with sliders.
- Fill each cell with part of the image, or stamp the whole image over a background.
- Zoom, rotate, move, stretch, slant and flip, with hue, saturation, brightness and contrast.
- See the design at real scale in a 3D sitting room of the 1870s, the time of William Morris. The room follows every change if the device is fast enough. If not, it redraws when you press "Update room". The "Live" checkbox overrides the choice.
- Render a realistic picture of the room with "Render photo". It traces how light bounces between surfaces, which takes from under a minute to a few minutes. It needs a browser with WebGPU, and runs only when you press the button.
- Export one seamless tile, or a finished wallpaper at common screen sizes. Wallpapers use the size shown in the preview, where one copy is that many pixels wide.
- Save designs by name, and share them between your devices with **Saved designs → Sync**. It is turned on once with an invite link, and each further device joins with a link made on the first. Designs are encrypted before they leave the device. The image is not saved or shared. **Your data** exports them to a file, imports one, and deletes everything. The service is in the `web-dev` repository.
- Download a specification: a [TOML](https://toml.io) file with the image's name and size, the crop, the tiling and its parameters, the colours and the room view. Load it, or drop it on the page, to return to the design. The image is not in the file, so open that too, in either order.

## Deploy

1. Push the repository to GitHub with `main` as the default branch.
2. In the repository, open Settings, then Pages, and set Source to "GitHub Actions".
3. Push to `main`, or run the "Build and deploy" workflow by hand.

The workflow tests, builds and deploys the site. The footer shows the commit it was built from, linked to GitHub. A local build with uncommitted changes is marked "(modified)".

## Opening the room in Blender

In the Export section, "Export to Blender" saves the furnished room, with your design on the walls, as a `.glb` file. It was tested with Blender 5.3.

1. In a new Blender file, press A and then Delete to clear the starting cube, light and camera.
2. Choose File > Import > glTF 2.0, and pick the file.
3. Select "View from the app" in the list of objects, then choose View > Cameras > Set Active Object as Camera.
4. In the render properties, set the render engine to Cycles, then choose Render > Render Image.

Each piece of furniture is a separate object. Colours are a little softer than in the app, because Blender handles them differently. The photographs of the fireplace tiles are © Victoria and Albert Museum, London, and are for non-commercial use only. How the export works is described in `docs/PLAN-blender.md`.

## Develop

Needs Node 22.18 or later, and [uv](https://docs.astral.sh/uv/) for the browser tests.

```bash
npm ci
npm run dev
```

Packages published less than 7 days ago are not used, in case one was compromised. `.npmrc` stops `npm install` choosing one, which needs npm 11.10 or later, and the workflow checks the lockfile.

Run the tests:

```bash
npm test
uv run --project e2e playwright install chromium
npm run build && npm run e2e
```

The tilings are defined in `src/tilings.ts`, and drawing is in `src/render.ts`. The room is in `src/room`, uses Three.js, and is downloaded only when first opened. Its furniture and textures are generated in code, except for the carpet and the fireplace tiles. The carpet is a public-domain photograph of [William Morris's Holland Park carpet](https://www.metmuseum.org/art/collection/search/222094) from the Metropolitan Museum of Art. The fireplace has six Morris & Co. bird tiles, attributed to Philip Webb, from photographs © Victoria and Albert Museum, London, which are for non-commercial use only. The vases are modelled on two Wedgwood vases in the V&A: [the Dancing Hours](https://collections.vam.ac.uk/item/O1768927/) on the mantelpiece, and [Apollo and the Muses](https://collections.vam.ac.uk/item/O148583/vase-josiah-wedgwood-and/) on the round table. Photos use [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) and Intel's Open Image Denoise, through [oidn-webgpu](https://github.com/pissang/oidn-webgpu). Their code, and 1.8 MB of denoiser data, are downloaded only when the first photo is rendered. The automated tests start photos but do not finish them, because software rendering is too slow. The designs are described in the plans in `docs`.
