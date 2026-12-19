# The outbreak of 14 December 2026, kept for replay

Not part of `tests/run.sh`. These are the files the audit of Severe live (v3.158.0) and the build of v3.159.0 and v3.160.0 were tested with, kept because one of them cannot be fetched again.

- `alerts.json`: every tornado and severe thunderstorm warning message of the evening of 14 December 2026 (110 messages, 20 tornado and 43 severe thunderstorm warnings), as api.weather.gov served them. The NWS feed drops a message about seven days after it is sent, so this copy was taken on 18 December.
- `replay_srv.py`: a small server that answers as the sources did at a chosen moment: `/alerts?now=<ms>` from `alerts.json`, the national radar mosaic and the radars' storm-cell tables from the Iowa Environmental Mesonet's archive.
- `harness.cjs`: opens the app in Chromium with the clock set to that evening and the app's requests answered from the replay server, NOAA's Level II archive (listed as it stood at that moment) and, for Storm view, a live feed played back from three archived KHTX volumes (`KHTX20261215_002039_V06`, `_002718_V06`, `_003410_V06`, from the public `unidata-nexrad-level2` bucket).
- `ta.cjs` (the board's repairs), `tc.cjs` (Storm view on the played-back live feed), `td.cjs` (its controls), `te.cjs` (three storms, any screen size), `tf.cjs` (the `#storm=` link), `tg.cjs` (a warning that ends while it is followed).

They are as they were run, in the build session's own folders: the paths and the two ports (8799 for the replay server, 8781 for the site) are written into them and need changing before they run anywhere else. Making this a mode of `tests/run.sh` is open work.

What the replay found is in the commit messages of v3.159.0 and v3.160.0.
