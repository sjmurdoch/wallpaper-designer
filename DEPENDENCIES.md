# Dependencies

Add a line here with any new one: what it does, and why it is better than writing it or using the platform.

These reach the browser. Only the font and the kit are loaded before they are needed:

| Package | Why |
|---|---|
| `three` | Draws the 3D room, and exports it for Blender |
| `three-gpu-pathtracer`, `three-mesh-bvh` | Trace light for "Render photo" |
| `oidn-webgpu`, `oidn-weights` | Remove the noise from photos, which would otherwise take many times longer |
| `smol-toml` | Reads specifications, which people may have edited by hand |
| `@fontsource-variable/hanken-grotesk` | The font, served from the site instead of a font service |

These do not:

| Package | Why |
|---|---|
| `vite`, `typescript` | Build and type checking |
| `vitest` | Unit tests, sharing Vite's TypeScript handling |
| `axe-core` | Automated accessibility rules, in the browser tests |
| `@types/three`, `@types/node` | Types |

The kit, in `kit/`, is copied from the `web-dev` repository. The browser tests use Playwright for Python: see `e2e/pyproject.toml`.

Nothing published less than 7 days ago is used, including indirect dependencies. `.npmrc` stops `npm install` choosing one (with npm 11.10 or later), CI checks the lockfile before installing, and Dependabot waits 7 days except for security fixes. To take one of those early, review it and record it in `lock-exceptions.json`.
