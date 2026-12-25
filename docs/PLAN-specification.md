# Plan: export a specification

- "Download specification" saves a TOML file with everything needed to make the design again from the same image: the crop, tiling, size, transform, colours and room view, with the app's revision.
- The names follow the labels in the app, with units in comments. Settings that the chosen tiling or image use ignores are left out. `format` is raised if the meaning of a name ever changes.
- The room view is the turn, tilt and distance of the camera around a fixed point. If the room has not been opened, it is the opening view.
- The image is not included, only its name and size.
