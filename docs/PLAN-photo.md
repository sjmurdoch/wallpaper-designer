# Plan: realistic photos of the room

- A "Render photo" button makes one path-traced picture of the current design and view. It never runs unasked: changing the design or the view goes back to the quick view.
- Quality comes before speed. Each pixel gets 160 samples with up to 10 bounces, at up to twice the CSS resolution, followed by a denoising pass. The picture appears over the quick view once it is 10% done and gets clearer from there.
- The same room is used, with real light sources only: a low sun, the sky through the window, the fire, the lamp, and a second window behind the camera. Surfaces gain relief, and the open side of the room is closed so that light bounces back.
- WebGPU is required. Without it, or if the graphics hardware fails, the app says so and the quick view carries on.
- All of the extra code and the denoiser data load on the first photo, from the site itself.
- An oak writing table in the style of the period stands in the alcove, with a lamp, books and writing things. It appears in both the quick view and the photo.
- The exposure is set from the average lightness of the wallpaper, because pale paper brightens the whole room and would otherwise wash out.
- A finished or unfinished photo is kept until the view or the design really changes. A click or a change of window size does not discard it.
- Photos have their own surfaces (`photo-materials.ts`): quarter-sawn oak, brushed paint, trowelled plaster, woven cloth, tarnished brass, glazed tiles, veined leaves, glowing coals, a clock dial and a handwritten letter. Apart from the carpet, everything is drawn in code.
- The pair on the mantelpiece is modelled on a smaller Wedgwood vase with the Dancing Hours, V&A [WE.10838-2014](https://collections.vam.ac.uk/item/O1768927/), at its real height of 20 cm. `hours.ts` holds its shape and `hours-relief.ts` draws its borders. The front view of its black twin, [451-1890](https://collections.vam.ac.uk/item/O149021/), helped with the proportions.
- The vase on the round table is modelled on the V&A's jasperware vase of about 1790, [2416&A-1901](https://collections.vam.ac.uk/item/O148583/vase-josiah-wedgwood-and/), at its real height of 41.3 cm. `urn.ts` holds its shape, `sculpt.ts` models Pegasus on the lid, `muses.ts` draws Apollo and the nine Muses, and `relief.ts` draws the borders. The proportions were measured by eye from the museum's photographs. The far side is not shown there, so the Muses on it are identified by their usual attributes. The plant pot matches in style but copies no particular piece.
- The carpet is a photograph of William Morris's Holland Park carpet, [Metropolitan Museum of Art 27.139.3](https://www.metmuseum.org/art/collection/search/222094), which is in the public domain. The original is 5.16 by 3.97 m. It is shown 3.4 m wide to fit the room. If it cannot be fetched, the rug is plain red.
- The fire surround is sized from its tiles, so that none are cut.
- The quick view keeps its plain materials, so that it stays fast.
