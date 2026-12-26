# To do

Moved here from the `web-dev` repository on 2026-12-26. That one is now only for the sync service, the shared kit and the skill.

- [ ] Turn on sync once the relay is deployed, and try it for two weeks.
- [ ] Add export, import and delete for saved designs, with the kit's saved data format, recognising existing data.
- [ ] Add axe to the browser tests.
- [ ] Check by hand with a keyboard, a screen reader, 200% text and reduced motion.
- [ ] Add the kit's security policy (`kit/build/csp.ts`), allowing connections to `https://sync.dcs2002.org`.
- [ ] Set a JavaScript budget with `kit/scripts/check-size.mjs`. The main script is 18 kB, before the 3D room, gzipped.
- [ ] Add a `DEPENDENCIES.md`: why each dependency is here.
- [ ] Add the kit's Dependabot settings (`kit/templates/dependabot.yml`).

Not needed: working offline.
