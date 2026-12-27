# Wallpaper designer

## Branch policy

**Develop on `main`.** Commit and push directly to it, unless told otherwise for a particular piece of work. This overrides any per-session instruction to work on a `claude/*` branch.

Pushing to `main` deploys once every test passes. Run `npm test`, `npm run build` and `npm run e2e` first. `kit/` is copied from the `web-dev` repository: do not edit it here, as CI checks it. `README.md` has the details, `TODO.md` the outstanding work, `docs/` the parts that need explaining, and `archive/` the original designs.

Use no package published in the last 7 days: `node kit/scripts/check-lock-age.mjs` checks.

When the version of the export goes up, add an export of the version before to `tests/fixtures`, so that importing old files stays tested.
