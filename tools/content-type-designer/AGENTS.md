# Content Type Designer

Usage: [README.md](README.md).

`dist/` and `standalone.html` are committed: after editing `src/` or `index.html`, run `npm install` then `npm run build` in this dir (tsc, then `scripts/build_standalone.mjs`) and commit `dist/` and `standalone.html` together (not its package-lock.json). `npm run check:standalone` fails if `standalone.html` is stale. `standalone.html` opens from file://; `index.html` needs `python3 -m http.server` because its ES modules won't load from file://. Cloud sessions have Playwright at /opt/node22/lib/node_modules/playwright. For sample research, the Met API is keyless and Europeana accepts the public demo key `wskey=api2demo`.
