# Plan: cropping and the room view

## Cropping

- The crop is four trims (left, right, top, bottom) stored as fractions in the design, so undo, redo and reset cover it. At least 5% of the image always remains.
- Crop mode turns the source view into a crop editor with draggable edges, corners and interior. Four sliders give the same control from the keyboard.
- The image is recoloured once, then cropped, so dragging the crop stays quick. Everything after that point treats the cropped image as the original.
- A crop belongs to one image, so it is cleared by a new upload and not restored from saved settings.

## Room

- A sitting room of the 1870s and 1880s, when Morris & Co. was at its height: painted dado panelling, picture rail and plain frieze, tiled fireplace, oak floor and patterned rug, a rush-seated Sussex chair, an adjustable-back armchair, an oil lamp and a leaded window.
- Three.js, loaded only when the room is first opened. All furniture and textures are generated in code, so there are no model or image downloads.
- The wallpaper is the same seamless tile as the export, mapped at real scale. The size slider reads in centimetres in the room.
- The scene has no animation, so it draws only when something changes.

## Live or on demand

- On first opening, time several full updates (new wallpaper texture plus a drawn frame). Try full resolution, then a lower one.
- If the median is within 50 ms, the room follows every change. Otherwise it redraws only when the person presses "Update room" or finishes moving the view.
- The person can override the choice with a "Live" checkbox. If live updates become slow without an override, switch to on demand and say so.

## Steps

1. Crop logic and editor, with tests.
2. Room scene, view and live or on-demand switching, with tests.
