# Working on NWS Terminal

Notes for Claude sessions working in this repository. `README.md` says what the app is and where its keys live.

## Before a push to main

A push to `main` is live for everyone within about 20 seconds.

1. Ask the owner first. Every push to `main` needs his go-ahead, one release at a time.
2. Run `tests/run.sh` and get `RESULT: PASS`. A release that changes only the cameras may use `tests/run.sh cams` instead (about 3 minutes), and one that changes only Terminal TV (`tv.js`, `tv.css`) may use `tests/run.sh tv` (about 10 minutes); each refuses a build that touches anything else. For a change to the maps, also run `tests/run.sh compare` and read what it lists: it should be only what was meant to change.
3. After the push, run `tests/run.sh live`.

## A release

- The version is written in four places that must agree: `APP_VERSION` in `app.js`, `VERSION` in `_worker.js`, and the two `?v=` in `index.html`.
- Commit message: `vX.Y.Z: what changed, in plain words`, then a bulleted body.
- A change that does not touch the app (tests, notes) carries no version bump.

## Rules

- No key or token in any file here. The repository is public and every file in it is served by the site.
- A fix for a fault that reached the live site adds a check to `tests/` that would have caught it.
- A change must not take away something that worked. Say what else a change touches before making it.
