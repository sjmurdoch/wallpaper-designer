# Export to Blender

The Export section has an "Export to Blender" button. It opens the room if need be, and saves a binary glTF file (`.glb`), which Blender opens with File > Import > glTF 2.0. The browser cannot write Blender's own `.blend` format.

## What is in the file

- The room as photos show it, with the current design on the walls and a camera at the current view. Sizes are in metres.
- Each piece of furniture is its own object, with its origin where it stands, so that it can be moved. `Builder.part` marks where a piece begins and ends. The quick view and photos ignore it and still merge everything by material.
- The walls, floor and other fixed things are one object for each material.

## What has to be translated

Blender's importer leaves out some of what the app uses, so `src/room/blender.ts` replaces it:

- Bump maps become normal maps. Their slope depends on the height of the relief in metres and on how many metres the texture covers, which is measured from the meshes.
- Area lights become a glowing panel (the window behind the camera) and a spotlight (the fire).
- The sun becomes a Blender sun. In a photo, the garden picture is told to let the sun past. Blender cannot be told so in this format, so the picture is moved further back, with a gap where the sunbeam passes. The gap is out of sight from every view that the app allows.
- glTF measures lights in lumens and Blender divides by 683 to get watts, so lights are multiplied by 683.
- The photo's exposure is built into the strength of the lights, because the format has no place for it.

## Limits

- Blender's default colour handling (AgX) is softer than the app's, so colours look a little different.
- The tile photographs are © Victoria and Albert Museum, London, for non-commercial use. The file's copyright field says so.
