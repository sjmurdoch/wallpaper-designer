# Plan: realistic photos of the room

- A "Render photo" button makes one path-traced picture of the current design and view. It never runs unasked: changing the design or the view goes back to the quick view.
- Quality comes before speed. Each pixel gets 160 samples with up to 10 bounces, at up to twice the CSS resolution, followed by a denoising pass. The picture appears over the quick view once it is 10% done and gets clearer from there.
- The same room is used, with real light sources only: a low sun, the sky through the window, the fire, the lamp, and a second window behind the camera. Surfaces gain relief, and the open side of the room is closed so that light bounces back.
- WebGPU is required. Without it, or if the graphics hardware fails, the app says so and the quick view carries on.
- All of the extra code and the denoiser data load on the first photo, from the site itself.
- An oak writing table in the style of the period stands in the alcove, with a lamp, books and writing things. It appears in both the quick view and the photo.
- The exposure is set from the average lightness of the wallpaper, because pale paper brightens the whole room and would otherwise wash out.
- A finished or unfinished photo is kept until the view or the design really changes. A click or a change of window size does not discard it.
- Photos have their own surfaces (`photo-materials.ts`): quarter-sawn oak, brushed paint, trowelled plaster, woven cloth, tarnished brass, glazed tiles, veined leaves, glowing coals, a clock dial and a handwritten letter. Everything is drawn in code, so there is nothing to download.
- The vases and plant pot are jasperware (`relief.ts`). The ornament is drawn once in greys, and both the white clay and its relief come from that drawing.
- The quick view keeps its plain materials, so that it stays fast.
