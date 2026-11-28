# Content Type Designer

Usage: [README.md](README.md).

`dist/` is committed: after editing `src/`, run `npx tsc -p tsconfig.json` in this dir and commit both (not its package-lock.json). Serve it (`python3 -m http.server`) to test; ES modules won't load from file://. Cloud sessions have Playwright at /opt/node22/lib/node_modules/playwright. For sample research, the Met API is keyless and Europeana accepts the public demo key `wskey=api2demo`.
