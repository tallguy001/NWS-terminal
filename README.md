# NWS Terminal

A weather web app on Cloudflare Pages (project `nws4`). The repository root is the site: the same files as a release zip (`index.html`, `app.js`, `app.css`, `_worker.js`, `sw.js`, `geo/`, `icons/` and the rest).

## Releases

The Pages project is connected to this repository. A push to `main` is deployed to production by Cloudflare; a push to any other branch gets its own preview address. There is no build step: the files are served as they are.

To go back to an earlier release, revert the commit on `main`; the revert deploys like any other push.

## Tests

`tests/run.sh` checks a build before it is pushed: the release's files agree with each other, every map frame draws cleanly, and the app works end to end. `tests/README.md` says what is checked and what is not. The tests are not part of the app.

`tools/zones.py <zone zip>` rebuilds `geo/zones/`, the forecast zones behind the state and zone maps, from the Weather Service's public forecast zone file (https://www.weather.gov/gis/PublicZones). The file in use is of 16 April 2026; the Weather Service replaces it a few times a year.

`tools/turbines.py <uswtdbCSV.zip>` rebuilds `geo/turbines.json`, where the country's wind turbines stand, from the U.S. Geological Survey's U.S. Wind Turbine Database (https://energy.usgs.gov/uswtdb/, public domain). The radar screens take wind farms off by it (the note at `CLUT` in `app.js` says how, and what else is taken off as not weather). The file in use is version 9.1 of 28 September 2026; the Survey puts out a new one about four times a year, and a wind farm built since then shows on the radar until the file is rebuilt.

`tools/shapes.py <cb_YYYY_us_county_500k.zip>` rebuilds `geo/shapes/`, the county and state lines the maps draw up close (from v3.230.0 the radar, the storm, state and severe maps too, through `REGMAP.shapes`) (one file a state, 10 to 90 KB on the wire; a map asks only for the states in its frame), from the Census Bureau's 1:500,000 county file (https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html). `geo/us-counties-10m.json` stays for the country's map and as the fallback. Use the 2021 file or an older one: from 2022 on it has Connecticut's planning regions in place of its counties, by which the Weather Service still warns.

`tools/lakes.py <folder with wtrbdyp010g.shp>` rebuilds `geo/lakes/`, each state's inland lakes of 0.6 square miles or more, from the U.S. Geological Survey's 1:1,000,000 waterbodies; loaded with the lines of the same states.

`tools/roads_close.py <folder with tl_YYYY_SS_prisecroads.zip>` rebuilds `geo/roads/`, every numbered highway of each state (interstates, US and state routes) from the Census Bureau's TIGER/Line primary and secondary roads, and `tools/rivers.py <folder with streaml010g.shp>` rebuilds `geo/rivers/`, each state's named streams of 12 miles or more from the U.S. Geological Survey's 1:1,000,000 streams (both v3.233.0). `CLOSEUP` in `app.js` reads them, a state at a time, for maps closer in than about 190 miles either side (US routes) and 100 (state routes and rivers); `geo/us-overlay.json` still draws the country.

The observed regional maps (v3.228.0) are shaded from NOAA's RTMA (`noaa-rtma-pds`, 2.5 km, every 15 minutes, about 17 minutes behind): `GRIBF.rtma` reads only the rows of the frame. The numbers are the stations' own. The surface map's isobars take their shape from the newest HRRR and are moved to the stations' pressures (`sfmPress` in `app.js`). All free. Since v3.229.0 today's highs and the peak gust are the analysis moved to the reports (`nudge`), moisture convergence and theta-e are worked out from it, and the gauges' and observers' rain lies over NOAA's radar and gauge analysis (MRMS) for the same 24 hours; the river forecast centers' rain is read back from their picture into amounts (`loadRain`), with MRMS standing in where a center has sent nothing. The RAP comes from GribStream: its files are JPEG 2000, which `grib-worker.js` does not read.

`tools/star_offsets.py --check` re-measures how far NOAA's cloud-type and fire satellite pictures sit from where they belong, against the table the radar screen corrects them by (`ST_FIX` in `app.js`), and exits 1 if NOAA has changed them. Run it now and then, and whenever those pictures look out of place against the map's lines.

## The severe portal

`#severe` opens the severe portal: `severe.js` and `severe.css`, fetched the first time it is opened, with MapLibre GL JS 6.23.1 (BSD 3-clause, `vendor/`). The note at the top of `severe.js` says how a storm keeps its number from warning to warning, how the radar is drawn and where each thing comes from. `#storm=<warning>` opens one storm, and `&at=2026-12-22T23:40Z` on either shows it as it was at a time in the past week. Streets come from OpenFreeMap (OpenStreetMap data, no key); without them the app's own highways and towns are there. Every marker, path and arrow is drawn at the time of the radar scan under it, at the place measured on that scan (the SYNC note in `severe.js`), and `radar-worker.js` unpacks the scans away from the page. To move to a newer map library, put its `maplibre-gl.mjs` and `maplibre-gl-worker.mjs` in `vendor/` as `.js` without their last (`sourceMappingURL`) line, and change the version named in `severe.js`.

## Terminal TV's sources

GribStream is paid for by the request, so Terminal TV asks free sources first and GribStream only when one of them fails (v3.205.0): the next six hours and the model comparison from Open-Meteo, future radar from Iowa State's pictures of the HRRR and from NOAA's own HRRR files, rain so far from NOAA's radar archive. `grib-worker.js` reads the models' own files, a few hundred kilobytes at a time out of the middle of files of 100 MB and more. Storm chances, the front map's pressure and the RRFS stay with GribStream. `&gs=1` in TV's address asks GribStream first, to compare the two. The rest of the app is as it was.

## Terminal TV's Models channel

`#tv&mode=models` (v3.206.0) is the weather models against each other and against the official forecast, for a place, all of it from free sources. The note at `MDL` in `tv.js` lists its screens and where each figure comes from. Its maps are the regional map's own drawing (`REGMAP.tvStill` in `app.js`) with a model's field on it, on a frame 400 miles across for the GFS and ECMWF and 240 for the HRRR; one map is of the whole country. A model's figure is never called the forecast there: the official one comes last, by itself. Since v3.226.0 it leads with simpler screens (the bottom line, ranges in place of a line for each model, one map at a time); the full tables and every line are behind "More detail" in TV's controls, or `&detail=1`. v3.227.0 adds the odds of what leads (`mdl-refs`, on the Storm channel too), from NOAA's REFS: fourteen forecasts at 2 miles, free; `REFSO` in `app.js` says where the files are and how far round a place each percentage reaches, and the site's own map of them is Forecast, Storms, Storm odds.

## Which way a camera looks

Each camera whose direction is known says it, with a small compass (north up): on its card and in its viewer, and in Terminal TV's caption (v3.211.0). Almost no owner publishes one, so for the YouTube and station cameras it was worked out by hand on 26 December 2026 from each camera's own picture: what it shows set against an aerial photo of its spot, where the sun stood in it, or the owner's words. The `look` on each camera in `LIVECAMS` (`_worker.js`) and `WVCAMS` (`app.js`) is the answer, and `tools/cam-look.json` has the evidence for each, by camera.

- `NE`: "Looking northeast". Its live picture, or its owner, settles it.
- `~NE`: "Usually looks northeast". It was read from a still the channel keeps (set since December 2024), so the camera may have been moved since; or it is a TV station's camera, which the station can steer.
- `turns`: "This camera turns". Its pictures over two hours that day look different ways.
- No `look`: not settled, and the app says nothing.

Airport weathercams use the heading AviationWX.org gives, and Windy webcams the direction in their title, where there is one. A road camera's "Northbound" is its side of the road, not the way it looks, so it is never shown as one. To add or correct a camera, change its `look` and its line in `tools/cam-look.json` together; `tests/check_livecams.cjs` fails when they differ.

## Terminal TV's live cameras

How many live cameras one visit airs goes by how many there are around the place (v3.207.0). The place's area is 15 miles, or 25, 40 or 62 when fewer than three cameras are nearer. The Cameras channel airs all of up to four, then half of the rest, ten at most; the other channels, where cameras are one stop in a round, air two to five. The ones on air the least go first, nearest first, so every camera of a big city has its turn before one comes round again; two at one spot are kept apart, and a town's only camera of its own always leads. Past four, each is on for 12 seconds in place of 15. The rules are `camArea`, `camCount` and `camPick` in `tv.js`; a storm's cameras go by `camCountStorm` and `camPickStorm`.

Live from a storm (v3.217.0): every storm numbered on National's map has cameras, when it has any. One counts when an alert for the storm's rain, snow, ice, wind or thunder is in force where it stands and the nearest airport, within 25 miles, reports something falling or a gust of 35 mph in the last 90 minutes. Up to sixteen of the storm's states are searched, the stormiest first (`tvCams` in `app.js`). National airs up to six from the first storm (eight when it is the only one), three from the second and two each from the third and fourth; the Cameras channel up to ten and six. The strongest leads; each next one is chosen for being strong, far from those already chosen and little seen, so a round crosses the storm and the next round shows other places.

## Terminal TV's narrator

Every Terminal TV screen has a spoken name, at every place: the words are in `TITLES` in `tv.js` and the recordings in `voice/`, one MP3 for each line, named for its words ("Current conditions." is `voice/current-conditions.mp3`). They are part of the site and need no task. A new screen needs a line and a file; `tests/check_static.cjs` says which is missing. What follows is about the full readings, for the home place only.

`tools/narrate.cjs` keeps the recorded readings of the home forecast on this repository's `narration` branch, which holds nothing else and is not a build. TV plays a recording only when its words are exactly what the screen would say at that moment.

## Keys

No API key belongs in this repository, which is public. The app's keys are Cloudflare secrets on the Pages project, read only by `_worker.js`: `GS_TOKEN`, `ANTHROPIC_API_KEY`, `WETHR_API_KEY`, `WINDY_WEBCAMS_KEY`, `LIGHTNING_KEY`, `RADAR_TILES_KEY`, `WI511_KEY`, `YOUTUBE_API_KEY`, and the optional `APP_PASSCODE`. "Settings & keys" in the app shows which are set.

Terminal TV's writer (v3.186.0) words the opening screen again with a language model, through `/api/tvscript` and the same `ANTHROPIC_API_KEY`. What leaves the site is the opening the script desk has already built: the place's name, the part of the day, the headline, the line under it, what the station reports falling, and the next three forecast periods. Nothing else is sent, and the answer airs only when every figure, day, place and kind of weather in it is in those words (`WRITER.accept` in `tv.js`); otherwise the desk's own words stay. It is never asked under an alert, or for storms, ice or flooding. Two plain variables on the Pages project (not secrets) steer it without a release: `TV_WRITER=off` switches it off for everyone, and `TV_WRITER_MODEL` names a model to try first. A viewer can switch it off with "AI wording off" in TV's controls or `&writer=0`.

Terminal TV's look is Marquee (v3.187.0, finished in v3.188.0): the frame, every screen's cards, and a four-second ident between one round of the rundown and the next. It is all at the end of `tv.css`, and none of it applies under a tornado warning. `&look=classic` in the link is the look before it; `&ident=0` leaves the ident out.

Terminal TV's rundown is one engine with three readers (v3.189.0). `TVM.show()` gives the show as data: the opening, and each screen's name, reason, length and words. The page edition (Read as a page in TV's controls, or `&page=1` in the link) lays a still of every screen of the round out on one page to scroll or print. A take (`&take=1`, or `&take=open,now,forecast` for those screens) airs one round with nothing on the glass but the programme and logs what was on when with the words; `node tools/take.cjs <site> "<place>" <out folder>` films one and writes the film and that log, for a video forecast to be cut and voiced from. None of the three holds or needs a key.
