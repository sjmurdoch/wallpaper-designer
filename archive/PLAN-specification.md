# Plan: save and load a specification

- "Download specification" saves a TOML file with everything needed to make the design again from the same image: the crop, tiling, size, transform, colours and room view, with the app's revision.
- The names follow the labels in the app, with units in comments. Settings that the chosen tiling or image use ignores are left out. `format` is raised if the meaning of a name ever changes.
- The room view is the turn, tilt and distance of the camera around a fixed point. If the room has not been opened, it is the opening view.
- The image is not included, only its name and size.
- Loading replaces every setting, and can be undone, apart from the room view. Settings that are missing take their defaults, because the file leaves out those with no effect.
- A file that is not TOML, not a specification or of another format changes nothing. Single settings that are misspelt or out of range are ignored or adjusted, and named in a message.
- Opening an image normally resets its placement and crop. If a loaded specification was made for an image of that name, its settings are kept instead.
