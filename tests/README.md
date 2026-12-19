# Tests

Checks to run on a build before it is pushed to `main`, where it goes live. They are not part of the app: nothing here is loaded by the site.

```
tests/run.sh                 quick, about 4 minutes
tests/run.sh full            thorough, about 10 minutes
tests/run.sh compare [ref] [quick|full] [width]   what this build draws differently from another (default: origin/main, quick, 1100 px)
tests/run.sh live [url]      after a push: the live site reports this version and works
```

The last line it prints is the answer: `RESULT: PASS`, `RESULT: FAIL. Do not push this build.`, or `RESULT: INCOMPLETE` when nothing failed but a data source was down and part of the app could not be tested (run it again).

## What is checked

**The files agree with each other** (no browser, a few seconds).
The scripts parse. The version number is the same in the four places a release writes it (`app.js`, `_worker.js`, and twice in `index.html`). Every file the page asks for exists. The map data is whole. No key or token is written into any file. The Worker's rule for NOAA's radar server passes the national mosaic and the single radars, and nothing else (v3.159.0). The forecast-zone files (v3.161.0) are whole: one for every state the start page offers, every zone code in the Weather Service's form, the index in step with the files.

**The live cameras** (the Worker's `/api/livecams` code run in Node, with YouTube and the YouTube Data API played by the check; no network, no key, a second or two).
Every camera names a known channel, has its own key and stream id, and sits in the United States. No camera takes another's stream: on a page holding every camera of its channel, each finds its own. A camera past the first page of its channel's Live tab is confirmed live by its own stream id in one Data API call, and is called off the air only when the API says so; with no key, or when the API refuses, it is "not checked", a note says why, and no answer carries the key. A whole first page costs no API call. A stream restarted under a new id is found by its title. The fault it guards against: in v3.102.0 YouTube's search was trusted to list every live stream on a channel, and it missed cameras past the first page (Boston and Maine Live's Boston cameras), which would have been called off the air; fixed in v3.103.0. Boston and Maine Live's real Live tab of 2 Dec 2026 (`livecams-bml-2026-12-02.json`, 83 live streams) is checked too: each of its 76 cameras finds its own stream, losing any one stream lets no other camera take a stream, and a live stream that matches no camera comes back under `unmatched` with its channel, for the app to list. The fault it guards against: its Fenway Park camera was live on no list and showed nowhere in the app; fixed in v3.105.0. A reading made without the key is stored apart from one made with it: preview builds have no key and share the live site's cache, and in v3.105.0 a preview's reading was served on the live site, calling cameras past a Live tab's first page "not confirmed"; fixed in v3.105.1. Only channels that cover one area list their unmatched streams: in v3.105.0 EarthCam's worldwide streams and Flightradar24's other airports were listed under Milwaukee's cameras; fixed in v3.106.0. A scheduled (Upcoming) stream at the top of a Live tab does not make its first page the whole list: in v3.138.0 Boston and Maine Live's stale Cape Porpoise tile had every camera past page one called off the air; fixed in v3.138.1. Boston and Maine Live's Live tab of 7 Dec 2026 (`livecams-bml-2026-12-07.json`) checks the Museum of Science cameras, the two Zakim Bridge views added in v3.139.0 among them (the Green Line view they followed was deleted from YouTube and retired, so the 2 Dec list's Green Line stream is set aside): each finds its own stream, and with either Zakim stream gone no camera takes the other, though both titles name the bridge.

**Radar Pro's reader** (no network, a second or two).
The Level II reader in `app.js` (L2) is run in Node on the front of a real volume scan (`l2-KMKX20261215_200234-front.ar2v`, KMKX at 20:02 UTC on 15 December 2026: the radar's settings and the whole 0.5 degree beam), with the bytes served the way S3 serves ranges. It must find the volume's nine beam angles and scan pattern, every radial of the lowest beam for reflectivity, velocity, CC and ZDR, values that agree with MetPy's at 40 points (`l2-KMKX20261215_200234-expected.json`), and read only the front of the file when one beam is asked for. A dish still settling into the first cut (the fixture's first radials made to report 0.69 and 0.70 degrees, as KMLB's did on 15 December 2026) must not end the lowest beam after one radial: until v3.159.0 it did, and Radar Pro drew nothing from that radar. For Storm view (v3.160.0) the fixture is cut into the pieces NOAA's live feed holds, and one piece read by itself must name its cut and give the same values as the whole file.

**Every map frame** (the app's own drawing code, run in a real browser against live NOAA data).
All 50 SPC, WPC and CPC outlook maps, the national frame and the My region frame, and radar and satellite at several zooms, for a set of places chosen because their maps are crowded in the awkward corners. On each frame:

| Check | The fault it guards against |
| --- | --- |
| No place name or route shield sits under the colour key | 32 of 700 regional outlook maps had one, fixed in v3.92.2 |
| Highways look as they do on the regional maps: cream lines and shields, no orange lines, no "I-94" tags | fixed in v3.92.1 |
| A shield does not get in the way of a tap on the map under it | a requirement of v3.92.1, checked by hand until now |
| Satellite state lines are not the colour of the highways | found while building v3.92.1 |
| The interstates are current: I-41 and the others opened since 2015 are in the road data, and I-41 has its shield on the home radar | the road data dated from 2010 until v3.92.3 |
| On a phone, radar, satellite and the outlook maps use the narrow frame (620 by 600 units), and no name sits under the colour key or the zoom buttons | a phone got the wide frame at a third of its size, and a single radar's key covered the bottom row of names: radar until v3.93.0, the outlook maps until v3.93.1 |
| The map finder lists every map of every screen (each outlook product, radar product, upper-air level and Windy layer), each choice opens its screen with that map showing, and its box finds maps by subject, name, source or level | added with the finder in v3.94.0, so a map added to any screen later is caught if it is left out of the finder |
| NOAA's cloud-type and fire pictures carry their colour key, and no name sits under it | added with those pictures in v3.95.0 |
| No text runs off the frame or out of its title card | added with the outlook maps' narrow frame, where the source line under the title wraps |
| The national outlook map still names the Gulf of Mexico; a regional frame names the loaded place | a first attempt at the v3.92.2 fix dropped the Gulf label from 26 maps |
| The frame drew, with its title and key, and no script error was thrown | |

**The app end to end** (a place loaded by its link, each screen opened in turn).
Radar draws with its shields; Save image and zoom work; satellite draws from the Imagery choice; NOAA's true-colour picture is redrawn to fill the frame and Save image takes it, and its cloud-type picture shows its colour key (v3.95.0); every saved picture can be written out, not blocked as another site's; the regional maps draw; on Models, Compare draws its table of days and its two charts, every Open-Meteo run-time file it names is under two days old, and on the live site NBM, GFS, HRRR, ECMWF and UKMO come from GribStream with their runs named (v3.134.0: the page read GEM's global run from a file Open-Meteo stopped updating on 26 May 2026 and called it "00z Tue, running behind"), and the ECMWF ensemble draws its table of days and at least 40 of its 51 runs (v3.96.3; from GribStream it timed out on the live site in v3.96.0 and v3.96.1); the surface forecast map draws its pressure lines, its rain and snow key and the readout at the place (v3.97.0; it needs GribStream, so it runs on the live site and is skipped on the test server); the GFS rain total on the Weather maps draws its stations and its shading, with a slider that reaches 10 days (v3.98.0; GribStream too); the HRRR wind chill and the GFS freezing rain draw at the stations (v3.99.0; GribStream too); each outlook section draws; all 19 sections open; the Windy map screen offers no retired model (the NAM button went in v3.92.3); on a phone the radar and an outlook map open in their narrow frame, radar zooms, and both save a picture of that shape; the map finder opens every map it lists; the sounding window's Bufkit source draws the HRRR and GFS at the nearest Bufkit site, from the Iowa Environmental Mesonet (v3.116.0; skipped when IEM does not answer); the Iowa Environmental Mesonet's other products draw: storm cells on the radar, the airports' TAF and station MOS, WPC's heavy-rain discussions, flash flood guidance, rain and temperature against normal with the drought monitor, and the history at the place (v3.117.0 to v3.127.0; each skipped when IEM does not answer); the radar offers a Warnings overlay drawn over the map (v3.137.0); a tapped storm cell is ringed on the map, its pop-up says where it is and Ask is told which cell it is (v3.128.0); the storm-cell choice draws no more cells for Strongest (at most 15) than for Hail or rotation, no more for that than for All, and none for Off (v3.129.0); the surface forecast map draws from the HRRR (to 48 hours) and the RRFS (to 60), with the levels aloft disabled for them (v3.130.0; GribStream, so live only); a copy of the Tallahassee Tornado Warning of 4 December 2026 draws as a warning graphic with its tag, its storm motion and its time zone, and can be saved, and the Storm Zone's warning graphics either draw the warnings in force with radar or say that none are in force (v3.132.0; skipped when the NWS alert feed does not answer); a storm-based warning is drawn and tested as its own area, not its whole county: the Houston County, Alabama Tornado Warning of 4 December 2026 holds Cottonwood but not Dothan, and a spot opened from a map says "No alerts at this spot near Dothan", not its coordinates (v3.132.1); the US map zooms in with + (its frame's viewBox follows) and back to the whole country with the house button, and Happening now lists the events beside it (v3.135.0); from Severe live a town's forecast shows a way back whose Back button returns to Severe live (v3.138.0); Severe live (#severe) lists the warnings in force, ranked, or says there are none (v3.136.0; skipped when the NWS alert feed does not answer); on the national map the names CANADA, MEXICO and BAHAMAS each sit, with a margin, clear of the lower 48 (v3.133.1); the HRRR and RRFS maps stop where the freshest run stops, checked on the runs of 5 December and, with GribStream, on the RRFS rain total (v3.133.1); tapping a warning graphic opens the biggest town inside the warning, or the storm's spot, by its coordinates (v3.133.0); no script error anywhere. Severe live's repairs (v3.159.0), with a warning made by the check standing in for the alert feed: the board counts thunderstorm reports only; the national radar mosaic's times are read and the map's radar says which source it came from and how old it is; a warning's own text is in its detail and stays open when the list redraws; the Radar screen, shown a list with a scan newer than the one on show, ends on that scan by itself. Storm view (v3.160.0), on the same test warning: Follow opens it with reflectivity beside velocity on the nearest radar; its lowest sweeps are drawn (skipped when NOAA's radar buckets do not answer); the places the warning names are listed; three cuts at the lowest angle with a settling dish make one whole sweep; it fits an upright tablet; and the way back leaves the storm followed. The zone maps (v3.161.0): Wisconsin's map opens from its address with its 74 zones, a tap at Oconomowoc opens the Waukesha zone's card with its zone forecast (skipped when api.weather.gov does not answer), Closer look opens the zone up close and Back returns to the state with the zone still picked; and made-up alerts are placed by zone code, by county code and by polygon.

Quick mode uses 5 places at desktop and phone widths: 332 frames at each. Full mode uses 14 places at desktop, tablet and phone widths, 4,431 frames, and runs the end-to-end check for two places.

## What is not checked

- **Whether the weather is right.** The checks look at how the maps are drawn, not at the forecast, the radar picture or any number.
- **The Worker's own routes** (`/api/...`: GribStream models, cameras, lightning, Kalshi, the keys). The local test server does not have the keys, so those answer "not available" and the app treats them as a source that is down. `tests/run.sh live` is the check that covers them, after a push. The live-camera route's own logic is the exception, checked above without the network; whether YouTube's pages still read the same way is not.
- **Screens other than the maps**, beyond opening without an error.

## Reading a result

- A frame or a screen whose data source did not answer is **skipped**, counted, and named. That is NOAA's server, not the app, and it is not a failure. If more than 15% of the frames are skipped, or a whole part could not be tested, the result is `INCOMPLETE`.
- The app catches its own errors and shows "could not be loaded" with the reason. When the reason is a crash in the app's own code and not a source that failed to answer, the check fails.
- `compare` is a report, not a pass or fail: a change is meant to change something. It lists every frame that came out different between the two builds, says what changed (names, shields, the key), and saves before-and-after pictures in one page. Both builds are drawn from the same saved data, so any difference is the code's. Use it to confirm a change did only what it was meant to.

## What the machine needs

Node 18 or later, Python 3 with `requests`, Chrome or Chromium, and Playwright (`npm i -g playwright-core`; the tests use the Chrome already installed). Pictures, lists and the saved data go to a temp folder (`$NWST_OUT`), never into the repository.

## Keeping them useful

When a fault reaches the live site and is fixed, add a check here that would have caught it, in the same release. The table above is the record of that.

## The files

| File | What it is |
| --- | --- |
| `run.sh` | The one command |
| `check_static.cjs` | The files agree with each other |
| `check_frames.cjs` | Every map frame |
| `check_app.cjs` | The app end to end |
| `compare.cjs` | What changed between two builds |
| `lib.cjs` | Shared: the places, opening a build, reading a drawn frame |
| `server.py` | A local stand-in for the live site, which fetches each piece of NOAA data once and keeps it for the run |
