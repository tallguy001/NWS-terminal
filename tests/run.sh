#!/usr/bin/env bash
# The checks to run on a build before it is pushed. From the repository, on any machine with Node, Python 3 and Chrome:
#
#   tests/run.sh                 quick: the files agree, the live-camera code, every map frame for 5 places at desktop and phone widths, the app end to end  (about 25 minutes on two cores)
#   tests/run.sh cams            a release that changes only the cameras: what depends on them, after making sure nothing else changed  (about 3 minutes)
#   tests/run.sh tv              a release that changes only Terminal TV (tv.js, tv.css): every check of it, after making sure nothing else changed  (about 10 minutes)
#   tests/run.sh full            every map frame for 14 places at desktop, tablet and phone widths, every state's map at 12 sizes, the app for two places  (about 20)
#   tests/run.sh compare [ref] [quick|full] [width]   what this build draws differently from another (default origin/main, quick, 1100 px), with pictures
#   tests/run.sh live [url]      after a push: the live site reports this version and works end to end; it asks GribStream only for what a check reads
#   tests/run.sh live full [url] the same with nothing held back: after a change to Models > Compare or to what the app asks GribStream for
#
# NWST_SITE=<folder> tests a build that is somewhere else (an older release unpacked to a folder, say) with these checks.
#
# Exit 0 when every check passed, 1 when one failed, 3 when nothing failed but a part could not be tested (a source was
# down), 2 when the machine lacks what the tests need. Nothing is written into the repository: pictures, lists and the
# data cache go to $NWST_OUT (default: a folder under the system's temp folder).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SITE="${NWST_SITE:-$ROOT}"   # the build under test: this checkout, unless another folder is named
MODE="${1:-quick}"
OUT="${NWST_OUT:-${TMPDIR:-/tmp}/nwst-tests}"
LIVE_URL="https://nws4.pages.dev"
mkdir -p "$OUT"
CACHE="${NWST_CACHE:-$(mktemp -d "$OUT/cache.XXXXXX")}"   # fresh for each run, so no check is ever passed on yesterday's data
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; [ -z "${NWST_CACHE:-}" ] && rm -rf "$CACHE"; }
trap cleanup EXIT

RESULTS=()
FAILED=0
UNTESTED=0
note() { RESULTS+=("$1"); }
step() {   # step "name" command...   0 = pass, 3 = nothing could be tested (a source was down), anything else = fail
  local name="$1"; shift
  echo; echo "== $name"
  "$@"; local rc=$?
  if [ $rc -eq 0 ]; then note "PASS        $name"
  elif [ $rc -eq 3 ]; then note "NOT TESTED  $name (its sources did not answer)"; UNTESTED=1
  else note "FAIL        $name"; FAILED=1; fi
}

par() {   # a step beside another, two at a time; what it printed and its result come out in order from gather
  local n=${#PNAME[@]}; PNAME+=("$1"); shift; PCMD+=("$(printf '%q ' "$@")")
  while [ "$(jobs -rp | wc -l)" -ge $((${#PIDS[@]} + 2)) ]; do sleep 0.3; done
  ( "$@" > "$OUT/par-$n.log" 2>&1; echo $? > "$OUT/par-$n.rc" ) &
  PJOB+=("$!")
}
gather() {   # a step that failed beside another is run again by itself, and that run counts: some of them time what they see
  local n rc; for n in "${!PNAME[@]}"; do
    wait "${PJOB[$n]}" 2>/dev/null; rc="$(cat "$OUT/par-$n.rc" 2>/dev/null || echo 1)"
    if [ "$rc" = 0 ]; then echo; echo "== ${PNAME[$n]}"; cat "$OUT/par-$n.log"; note "PASS        ${PNAME[$n]}"; else PAGAIN+=("$n"); fi
  done
  for n in "${PAGAIN[@]:-}"; do [ -n "$n" ] || continue; echo; echo "-- failed beside another step, now by itself:"; grep -E "FAIL|Error" "$OUT/par-$n.log" | head -5; step "${PNAME[$n]}" bash -c "${PCMD[$n]}"; done
}
tv_steps() {   # everything Terminal TV is checked by; the same list for quick and tv
  PNAME=(); PCMD=(); PJOB=(); PAGAIN=(); rm -f "$OUT"/par-*
  par "Terminal TV titles, tickers and alerts (local fixtures)" node "$ROOT/tests/check_tv.cjs" "$BASE"
  par "Terminal TV 2.0 presets, rotation, maps and music (local fixtures)" node "$ROOT/tests/check_tv_studio.cjs" "$BASE"
  par "Terminal TV 2.1 Pro forecast graphics (local fixtures)" node "$ROOT/tests/check_tv_pro.cjs" "$BASE"
  par "Terminal TV Pro and Storm (local fixtures)" node "$ROOT/tests/check_tv_desks.cjs" "$BASE"
  par "Terminal TV Storm editions and fallback rules (local fixtures)" node "$ROOT/tests/check_tv_coverage.cjs" "$BASE"
  par "Terminal TV weather startup, retry and NWS fallback (local fixtures)" node "$ROOT/tests/check_tv_weather.cjs" "$BASE"
  par "Terminal TV radar playback on slow connections (local images)" node "$ROOT/tests/check_tv_radar.cjs" "$BASE"
  par "Terminal TV satellite and future radar playback (local images and forecasts)" node "$ROOT/tests/check_tv_loops.cjs" "$BASE"
  par "Terminal TV maps and the week's headline (local fixtures)" node "$ROOT/tests/check_tv_maps.cjs" "$BASE"
  par "Terminal TV warnings as the hazard they are for (local fixtures)" node "$ROOT/tests/check_tv_hazards.cjs" "$BASE"
  par "Terminal TV under a tornado warning: nothing else on (made-up warnings)" node "$ROOT/tests/check_tv_tornado.cjs" "$BASE"
  par "Terminal TV under the other warnings that cannot wait, and a storm heading this way (made-up warnings)" node "$ROOT/tests/check_tv_takeover.cjs" "$BASE"
  par "Terminal TV narrator (made-up recordings)" node "$ROOT/tests/check_tv_voice.cjs" "$BASE"
  par "Terminal TV's songs go round after one tap, by an iPad's rule (made-up songs)" node "$ROOT/tests/check_tv_music.cjs" "$BASE"
  par "Terminal TV my places (made-up answers)" node "$ROOT/tests/check_tv_places.cjs" "$BASE"
  par "Terminal TV plan your day (made-up forecasts)" node "$ROOT/tests/check_tv_day.cjs" "$BASE"
  par "Terminal TV My Weather: the opening and rundown follow the weather (made-up evenings)" node "$ROOT/tests/check_tv_live.cjs" "$BASE"
  par "Terminal TV stories that begin and end, and a reason on every screen (made-up evenings)" node "$ROOT/tests/check_tv_story.cjs" "$BASE"
  par "Terminal TV: no two screens disagree; the forecasters' fog, the week's title, the station's normals, the moon, a storm's top report (made-up evenings)" node "$ROOT/tests/check_tv_agree.cjs" "$BASE"
  par "Terminal TV: one story, and a round edited around it (made-up evenings)" node "$ROOT/tests/check_tv_lead.cjs" "$BASE"
  par "Terminal TV: screens fill the glass and read across a room, maps in the shape of their room, an echo that is there (made-up evenings)" node "$ROOT/tests/check_tv_fill.cjs" "$BASE"
  par "Terminal TV's live layer: moments, the one line, the radar in the corner, upstream, what just happened (made-up evenings)" node "$ROOT/tests/check_tv_nowl.cjs" "$BASE"
  par "Terminal TV National: the rundown the day's storms make (made-up storms)" node "$ROOT/tests/check_tv_national.cjs" "$BASE"
  par "A large storm followed, on the page and on Terminal TV: cities under their own zone's alerts, its parts and places, when each gets it, the map that plays, the close-ups at six sizes (made-up storm)" node "$ROOT/tests/check_stormtour.cjs" "$BASE"
  par "A flash flood warning told in full, the highways and rivers under every close-up, winds and visibility on My Weather, the RRFS in the UKMO's place, a large storm over home followed there (the real warnings of 30 December 2026)" node "$ROOT/tests/check_flood.cjs" "$BASE"
  par "Terminal TV fits the glass when an iPad is turned, whatever the device says of it, and long lines are made to fit" node "$ROOT/tests/check_tv_turn.cjs" "$BASE"
  par "Terminal TV's map of the country: rain and snow told apart, the ground to every edge, the stories numbered where they are, and a storm close up (made-up weather)" node "$ROOT/tests/check_tv_natmap.cjs" "$BASE"
  par "Terminal TV on the air: storms named and placed, one camera at a time, the news bar, the songs, the words (made-up storms and players)" node "$ROOT/tests/check_tv_air.cjs" "$BASE"
  par "Terminal TV after dark: tonight once the sun is down, the overnight screen left alone, rivers in flood, whole sentences, no lake-effect requests (made-up evenings)" node "$ROOT/tests/check_tv_evening.cjs" "$BASE"
  par "Terminal TV Chase and Cameras, and National's travel and coming-here screens (made-up warnings and storms)" node "$ROOT/tests/check_tv_chase.cjs" "$BASE"
  par "Terminal TV's Watches channel: watches, discussions, the local offices' watches (real products of 22 and 28 December 2026)" node "$ROOT/tests/check_tv_watches.cjs" "$BASE"
  par "Terminal TV: the watches and discussions in force around home, on My Weather and its radar" node "$ROOT/tests/check_tv_inforce.cjs" "$BASE"
  par "Terminal TV editions by the clock, the overnight screen, Since you last looked, the narrator's headline (made-up days)" node "$ROOT/tests/check_tv_edition.cjs" "$BASE"
  par "Terminal TV's script desk: the dictionary, and every line of My Weather's screens through its check (made-up days)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_script.cjs" "$BASE"
  par "Terminal TV's writer: its check on every figure, the Worker's route with a made-up model, the opening on air (made-up mornings)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_writer.cjs" "$BASE"
  par "Terminal TV's Marquee look: the frame, the cards and the ident at four screen sizes, alerts and tornado warnings left alone, the news bar clear of the cards (made-up evenings)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_marquee.cjs" "$BASE"
  par "Terminal TV's one engine: the show as data, the page edition and a take (made-up evening)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_engine.cjs" "$BASE"
  par "Terminal TV on free sources: the next six hours, the models, rain so far, future radar, and GribStream standing in (made-up answers)" node "$ROOT/tests/check_tv_free.cjs" "$BASE"
  par "Terminal TV's Models channel: what the weather puts first, the storm by four models, close-ups, lines, the blend, the jet, 51 runs, the thermometer (made-up models and days)" node "$ROOT/tests/check_tv_models.cjs" "$BASE"
  par "Terminal TV: every channel keeps to its own job, My Weather in the order it happens, the days ahead on the map, the cameras' map (made-up week and storm)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_silos.cjs" "$BASE"
  par "Terminal TV: the days ahead one at a time, and the maps brought to it (made-up week, grids and areas)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_daybyday.cjs" "$BASE"
  par "Terminal TV: the surface map of a day ahead, moving (made-up weather whose way is known)" node "$ROOT/tests/check_tv_moveday.cjs" "$BASE"
  par "Terminal TV: the 2-minute round (made-up week and storm)" node "$ROOT/tests/check_tv_short.cjs" "$BASE"
  par "Terminal TV: two kinds of storm at once, wind on its own, a warning next door, a storm on its way (made-up alerts and storms)" node "$ROOT/tests/check_tv_kinds.cjs" "$BASE"
  par "Terminal TV: maps that go to what they are about, and the outlooks' frame (made-up rivers, guidance and areas)" node "$ROOT/tests/check_tv_spot.cjs" "$BASE"
  par "Terminal TV: after the week, rain or snow by name, the WPC and SPC maps of the area, and the odds beside their day (made-up forecasts and areas)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_extended.cjs" "$BASE"
  par "Terminal TV's controls: eleven buttons a finger can press at six screen sizes (made-up evening)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_controls.cjs" "$BASE"
  gather
}
preflight() {   # a machine without the tools is not a failed build: say what is missing and test nothing
  command -v node > /dev/null || { echo "Node is not installed, so nothing was tested."; exit 2; }
  python3 -c 'import requests' 2> /dev/null || { echo "Python 3 with the requests package is needed (pip install requests), so nothing was tested."; exit 2; }
  node "$ROOT/tests/lib.cjs" || { echo "A browser could not be started, so nothing was tested. tests/README.md says what the machine needs."; exit 2; }
}
fonts() {   # asked before anything runs: without them ten layout steps fail at the end of a long run, whatever the build
  "$ROOT/tests/fonts.sh" check || { echo "Barlow Condensed and Public Sans are not installed, so nothing was tested. Run tests/fonts.sh install."; exit 2; }
}
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
serve() {   # serve <site folder> -> sets BASE to its address
  local port; port="$(free_port)"
  python3 "$ROOT/tests/server.py" "$1" "$port" "$CACHE" > "$OUT/server-$port.log" 2>&1 &
  PIDS+=("$!")
  BASE="http://127.0.0.1:$port"
  for _ in $(seq 1 50); do curl -s --noproxy '*' "$BASE/__ping" 2>/dev/null | grep -q ok && return 0; sleep 0.2; done
  echo "the test server did not start: see $OUT/server-$port.log"; cat "$OUT/server-$port.log"; exit 2
}
version_of() { sed -n "s/.*var APP_VERSION = '\([^']*\)'.*/\1/p" "$1/app.js" | head -1; }
live_version() {   # the live site must be running the version in this checkout, and steadily: for some seconds after a push a server can still hold the release before
  local want got same=0 looks=0; want="$(version_of "$SITE")"
  while [ "$looks" -lt 30 ]; do   # three looks in a row, four seconds apart; two minutes at most
    got="$(curl -s -m 30 "$1/api/health?look=$looks" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')"; looks=$((looks + 1))
    if [ -n "$got" ] && [ "$want" = "$got" ]; then same=$((same + 1)); [ "$same" -ge 3 ] && break; else same=0; fi
    sleep 4
  done
  echo "  this checkout is $want; $1 reports ${got:-nothing} ($same looks in a row, $looks in all)"
  [ "$same" -ge 3 ]
}

case "$MODE" in quick|full|compare|live|cams|tv) preflight ;; esac
case "$MODE" in quick|full|cams|tv) fonts ;; esac
case "$MODE" in
  cams)
    if [ "$SITE" = "$ROOT" ]; then git -C "$ROOT" fetch -q origin main || { echo "main could not be read, so nothing was tested."; exit 2; }; fi
    node "$ROOT/tests/check_scope.cjs" cams "${2:-origin/main}" || { echo "RESULT: FAIL. The short tests do not cover this build. Run tests/run.sh."; exit 1; }
    step "The release's files agree with each other" node "$ROOT/tests/check_static.cjs" "$SITE"
    step "Live cameras: matching and the stream checks (no network)" node "$ROOT/tests/check_livecams.cjs" "$SITE"
    serve "$SITE"
    step "Live cams by state: nearest first, and a new place opens its own state (no network)" node "$ROOT/tests/check_livecams_page.cjs" "$BASE" "$SITE"
    step "Terminal TV on the air: storms named and placed, one camera at a time, the news bar, the songs, the words (made-up storms and players)" node "$ROOT/tests/check_tv_air.cjs" "$BASE"
    step "Terminal TV Chase and Cameras, and National's travel and coming-here screens (made-up warnings and storms)" node "$ROOT/tests/check_tv_chase.cjs" "$BASE"
    step "Terminal TV's Watches channel: watches, discussions, the local offices' watches (real products of 22 and 28 December 2026)" node "$ROOT/tests/check_tv_watches.cjs" "$BASE"
    step "Terminal TV: the watches and discussions in force around home, on My Weather and its radar" node "$ROOT/tests/check_tv_inforce.cjs" "$BASE"
    ;;
  tv)
    if [ "$SITE" = "$ROOT" ]; then git -C "$ROOT" fetch -q origin main || { echo "main could not be read, so nothing was tested."; exit 2; }; fi
    node "$ROOT/tests/check_scope.cjs" tv "${2:-origin/main}" || { echo "RESULT: FAIL. The short tests do not cover this build. Run tests/run.sh."; exit 1; }
    step "The release's files agree with each other" node "$ROOT/tests/check_static.cjs" "$SITE"
    serve "$SITE"
    tv_steps
    ;;
  quick)
    step "The release's files agree with each other" node "$ROOT/tests/check_static.cjs" "$SITE"
    step "Live cameras: matching and the stream checks (no network)" node "$ROOT/tests/check_livecams.cjs" "$SITE"
    step "Radar Pro: the Level II reader against MetPy (no network)" node "$ROOT/tests/check_l2.cjs" "$SITE"
    step "Wind farms and other clutter taken off the radar (real scans, no network)" node "$ROOT/tests/check_clutter.cjs" "$SITE"
    step "Rotation and hail tracks: the file reader against ecCodes, clutter left out (no network)" node "$ROOT/tests/check_tracks.cjs" "$SITE"
    step "The weather models' own files: the reader against ecCodes (real fields, no network)" node "$ROOT/tests/check_grib.cjs" "$SITE"
    step "Map navigation, Terminal TV and beam angles (no network)" node "$ROOT/tests/check_app_cases.cjs" "$SITE"
    step "Phone notifications: one run of the timer (no network)" node "$ROOT/tests/check_push.cjs" "$SITE"
    step "The app's error log (no network)" node "$ROOT/tests/check_errors.cjs" "$SITE"
    step "Wisconet: the station list and its checks (no network)" node "$ROOT/tests/check_wisconet.cjs" "$SITE"
    serve "$SITE"
    step "The app reports how smoothly it ran, with no place in it (no network)" env NWST_SITE="$SITE" node "$ROOT/tests/check_perf.cjs" "$BASE"
    step "One shaded ground under every map (no network)" env NWST_SITE="$SITE" node "$ROOT/tests/check_ground.cjs" "$BASE"
    step "The Now page and the Radar screen agree with the weather they describe; the day's station records (made-up weather)" env NWST_SITE="$SITE" node "$ROOT/tests/check_now.cjs" "$BASE"
    step "The Radar page asks again for a picture NOAA holds or refuses, and says so when it does not come (made-up pictures)" node "$ROOT/tests/check_hr_retry.cjs" "$BASE"
    step "The towns the Radar page names, from Chicago to empty country (made-up pictures)" node "$ROOT/tests/check_towns.cjs" "$BASE"
    step "The town that was typed, not the county of the same name (recorded answers)" node "$ROOT/tests/check_place_search.cjs" "$BASE"
    step "Without a signal: the app's own copy and the saved forecast (the site's own server, switched off)" node "$ROOT/tests/check_offline.cjs" "$SITE"
    step "Phone notifications: quiet hours, own limits, a changed forecast (made-up nights)" node "$ROOT/tests/check_push_own.cjs" "$BASE" "$SITE"
    step "Ask's own lookups, and what the Worker passes on (made-up model and sources)" node "$ROOT/tests/check_ask.cjs" "$BASE" "$SITE"
    step "One set of facts on every screen: the high, the fog, faint echoes, alerts, storm names, TV's quieter frame (made-up weather)" node "$ROOT/tests/check_facts.cjs" "$BASE"
    step "The frame round every map, and the faults of the 31 December 2026 audit (made-up answers)" env NWST_SITE="$SITE" node "$ROOT/tests/check_mapframe.cjs" "$BASE"
    step "The maps of v3.235.0 and the northern lights card (made-up answers)" env NWST_SITE="$SITE" node "$ROOT/tests/check_newmaps.cjs" "$BASE"
    step "The radar's next 90 minutes: made-up storms, four real days, the words (no network)" node "$ROOT/tests/check_nowcast.cjs" "$BASE"
    step "Storm mode: the storm at the head of the Now page (made-up storms)" node "$ROOT/tests/check_storm.cjs" "$BASE"
    step "What the app opens on, the folded duplicates, the page's own error reporter" node "$ROOT/tests/check_open.cjs" "$BASE"
    step "The top of every model tab: the opening and the surface snapshot, and rain added up right for each model (made-up runs)" node "$ROOT/tests/check_model_tops.cjs" "$BASE"
    step "Live cams by state: nearest first, and a new place opens its own state (no network)" node "$ROOT/tests/check_livecams_page.cjs" "$BASE" "$SITE"
    step "Map frames, desktop width (5 places)" node "$ROOT/tests/check_frames.cjs" "$BASE" --mode quick --width 1100 --json "$OUT/frames-1100.json"
    step "Map frames, phone width (5 places)" node "$ROOT/tests/check_frames.cjs" "$BASE" --mode quick --width 390 --json "$OUT/frames-390.json"
    step "The app end to end (Oconomowoc)" node "$ROOT/tests/check_app.cjs" "$BASE" "Oconomowoc, WI"
    step "A new warning, watch and discussion on every screen, timed (made-up alerts)" node "$ROOT/tests/check_alerts.cjs" "$BASE"
    step "The maps carry weather only, no market tags (local fixtures)" node "$ROOT/tests/check_map_tags.cjs" "$BASE"
    step "The source's own grid under the regional maps (made-up fields)" node "$ROOT/tests/check_fine.cjs" "$BASE"
    step "The maps of what stations report: isobars, station plots, colours, the coast (made-up reports)" node "$ROOT/tests/check_sfcmap.cjs" "$BASE" "$SITE"
    step "The coast, the counties and the lakes close up (the site's own files)" node "$ROOT/tests/check_lines.cjs" "$BASE"
    step "The ensemble snow map: its cost, its range, one run (made-up storm)" node "$ROOT/tests/check_ens.cjs" "$BASE"
    step "Storm odds: the fourteen forecasts counted, the miles they cover, what is asked for (made-up files)" node "$ROOT/tests/check_refs.cjs" "$BASE"
    step "The severe portal: storms, timeline, radar (22 December 2026 replayed, no network)" node "$ROOT/tests/check_severe.cjs" "$BASE"
    tv_steps
    ;;
  full)
    step "The release's files agree with each other" node "$ROOT/tests/check_static.cjs" "$SITE"
    step "Live cameras: matching and the stream checks (no network)" node "$ROOT/tests/check_livecams.cjs" "$SITE"
    step "Radar Pro: the Level II reader against MetPy (no network)" node "$ROOT/tests/check_l2.cjs" "$SITE"
    step "Wind farms and other clutter taken off the radar (real scans, no network)" node "$ROOT/tests/check_clutter.cjs" "$SITE"
    step "Rotation and hail tracks: the file reader against ecCodes, clutter left out (no network)" node "$ROOT/tests/check_tracks.cjs" "$SITE"
    step "The weather models' own files: the reader against ecCodes (real fields, no network)" node "$ROOT/tests/check_grib.cjs" "$SITE"
    step "Map navigation, Terminal TV and beam angles (no network)" node "$ROOT/tests/check_app_cases.cjs" "$SITE"
    step "Phone notifications: one run of the timer (no network)" node "$ROOT/tests/check_push.cjs" "$SITE"
    step "The app's error log (no network)" node "$ROOT/tests/check_errors.cjs" "$SITE"
    step "Wisconet: the station list and its checks (no network)" node "$ROOT/tests/check_wisconet.cjs" "$SITE"
    serve "$SITE"
    step "The app reports how smoothly it ran, with no place in it (no network)" env NWST_SITE="$SITE" node "$ROOT/tests/check_perf.cjs" "$BASE"
    step "One shaded ground under every map (no network)" env NWST_SITE="$SITE" node "$ROOT/tests/check_ground.cjs" "$BASE"
    step "The top of every model tab: the opening and the surface snapshot, and rain added up right for each model (made-up runs)" node "$ROOT/tests/check_model_tops.cjs" "$BASE"
    step "Map frames, desktop width (14 places)" node "$ROOT/tests/check_frames.cjs" "$BASE" --mode full --width 1100 --json "$OUT/frames-1100.json"
    step "Map frames, tablet width (14 places)" node "$ROOT/tests/check_frames.cjs" "$BASE" --mode full --width 760 --json "$OUT/frames-760.json"
    step "Map frames, phone width (14 places)" node "$ROOT/tests/check_frames.cjs" "$BASE" --mode full --width 390 --json "$OUT/frames-390.json"
    step "State maps: names and dots at 12 sizes (every map, 708 layouts)" node "$ROOT/tests/check_state_labels.cjs" "$BASE"
    step "The app end to end (Oconomowoc)" node "$ROOT/tests/check_app.cjs" "$BASE" "Oconomowoc, WI"
    step "The app end to end (Boston)" node "$ROOT/tests/check_app.cjs" "$BASE" "Boston, MA"
    step "A new warning, watch and discussion on every screen, timed (made-up alerts)" node "$ROOT/tests/check_alerts.cjs" "$BASE"
    step "Terminal TV titles, tickers and alerts (local fixtures)" node "$ROOT/tests/check_tv.cjs" "$BASE"
    step "Terminal TV 2.0 presets, rotation, maps and music (local fixtures)" node "$ROOT/tests/check_tv_studio.cjs" "$BASE"
    step "Terminal TV 2.1 Pro forecast graphics (local fixtures)" node "$ROOT/tests/check_tv_pro.cjs" "$BASE"
    step "Terminal TV Pro and Storm (local fixtures)" node "$ROOT/tests/check_tv_desks.cjs" "$BASE"
    step "Terminal TV Storm editions and fallback rules (local fixtures)" node "$ROOT/tests/check_tv_coverage.cjs" "$BASE"
    step "Terminal TV weather startup, retry and NWS fallback (local fixtures)" node "$ROOT/tests/check_tv_weather.cjs" "$BASE"
    step "Terminal TV radar playback on slow connections (local images)" node "$ROOT/tests/check_tv_radar.cjs" "$BASE"
    step "Terminal TV satellite and future radar playback (local images and forecasts)" node "$ROOT/tests/check_tv_loops.cjs" "$BASE"
    step "The maps carry weather only, no market tags (local fixtures)" node "$ROOT/tests/check_map_tags.cjs" "$BASE"
    step "The source's own grid under the regional maps (made-up fields)" node "$ROOT/tests/check_fine.cjs" "$BASE"
    step "The maps of what stations report: isobars, station plots, colours, the coast (made-up reports)" node "$ROOT/tests/check_sfcmap.cjs" "$BASE" "$SITE"
    step "The coast, the counties and the lakes close up (the site's own files)" node "$ROOT/tests/check_lines.cjs" "$BASE"
    step "The ensemble snow map: its cost, its range, one run (made-up storm)" node "$ROOT/tests/check_ens.cjs" "$BASE"
    step "Storm odds: the fourteen forecasts counted, the miles they cover, what is asked for (made-up files)" node "$ROOT/tests/check_refs.cjs" "$BASE"
    step "Terminal TV maps and the week's headline (local fixtures)" node "$ROOT/tests/check_tv_maps.cjs" "$BASE"
    step "Terminal TV warnings as the hazard they are for (local fixtures)" node "$ROOT/tests/check_tv_hazards.cjs" "$BASE"
    step "Terminal TV under a tornado warning: nothing else on (made-up warnings)" node "$ROOT/tests/check_tv_tornado.cjs" "$BASE"
    step "Terminal TV under the other warnings that cannot wait, and a storm heading this way (made-up warnings)" node "$ROOT/tests/check_tv_takeover.cjs" "$BASE"
    step "The severe portal: storms, timeline, radar (22 December 2026 replayed, no network)" node "$ROOT/tests/check_severe.cjs" "$BASE"
    step "Terminal TV narrator (made-up recordings)" node "$ROOT/tests/check_tv_voice.cjs" "$BASE"
    step "Terminal TV's songs go round after one tap, by an iPad's rule (made-up songs)" node "$ROOT/tests/check_tv_music.cjs" "$BASE"
    step "Terminal TV my places (made-up answers)" node "$ROOT/tests/check_tv_places.cjs" "$BASE"
    step "Terminal TV plan your day (made-up forecasts)" node "$ROOT/tests/check_tv_day.cjs" "$BASE"
    step "Terminal TV My Weather: the opening and rundown follow the weather (made-up evenings)" node "$ROOT/tests/check_tv_live.cjs" "$BASE"
    step "Terminal TV stories that begin and end, and a reason on every screen (made-up evenings)" node "$ROOT/tests/check_tv_story.cjs" "$BASE"
    step "Terminal TV's live layer: moments, the one line, the radar in the corner, upstream, what just happened (made-up evenings)" node "$ROOT/tests/check_tv_nowl.cjs" "$BASE"
    step "Terminal TV National: the rundown the day's storms make (made-up storms)" node "$ROOT/tests/check_tv_national.cjs" "$BASE"
    step "Terminal TV's map of the country: rain and snow told apart, the ground to every edge, the stories numbered where they are, and a storm close up (made-up weather)" node "$ROOT/tests/check_tv_natmap.cjs" "$BASE"
    step "Terminal TV on the air: storms named and placed, one camera at a time, the news bar, the songs, the words (made-up storms and players)" node "$ROOT/tests/check_tv_air.cjs" "$BASE"
    step "Terminal TV after dark: tonight once the sun is down, the overnight screen left alone, rivers in flood, whole sentences, no lake-effect requests (made-up evenings)" node "$ROOT/tests/check_tv_evening.cjs" "$BASE"
    step "Terminal TV Chase and Cameras, and National's travel and coming-here screens (made-up warnings and storms)" node "$ROOT/tests/check_tv_chase.cjs" "$BASE"
    step "Terminal TV's Watches channel: watches, discussions, the local offices' watches (real products of 22 and 28 December 2026)" node "$ROOT/tests/check_tv_watches.cjs" "$BASE"
    step "Terminal TV: the watches and discussions in force around home, on My Weather and its radar" node "$ROOT/tests/check_tv_inforce.cjs" "$BASE"
    step "Terminal TV editions by the clock, the overnight screen, Since you last looked, the narrator's headline (made-up days)" node "$ROOT/tests/check_tv_edition.cjs" "$BASE"
    step "Terminal TV's script desk: the dictionary, and every line of My Weather's screens through its check (made-up days)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_script.cjs" "$BASE"
    step "Terminal TV's writer: its check on every figure, the Worker's route with a made-up model, the opening on air (made-up mornings)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_writer.cjs" "$BASE"
    step "Terminal TV's Marquee look: the frame, the cards and the ident at four screen sizes, alerts and tornado warnings left alone, the news bar clear of the cards (made-up evenings)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_marquee.cjs" "$BASE"
    step "Terminal TV's one engine: the show as data, the page edition and a take (made-up evening)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_engine.cjs" "$BASE"
    step "Terminal TV on free sources: the next six hours, the models, rain so far, future radar, and GribStream standing in (made-up answers)" node "$ROOT/tests/check_tv_free.cjs" "$BASE"
    step "Terminal TV's Models channel: what the weather puts first, the storm by four models, close-ups, lines, the blend, the jet, 51 runs, the thermometer (made-up models and days)" node "$ROOT/tests/check_tv_models.cjs" "$BASE"
    step "Terminal TV: every channel keeps to its own job, My Weather in the order it happens, the days ahead on the map, the cameras' map (made-up week and storm)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_silos.cjs" "$BASE"
    step "Terminal TV: the days ahead one at a time, and the maps brought to it (made-up week, grids and areas)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_daybyday.cjs" "$BASE"
    step "Terminal TV: the surface map of a day ahead, moving (made-up weather whose way is known)" node "$ROOT/tests/check_tv_moveday.cjs" "$BASE"
    step "Terminal TV: the 2-minute round (made-up week and storm)" node "$ROOT/tests/check_tv_short.cjs" "$BASE"
    step "Terminal TV: maps that go to what they are about, and the outlooks' frame (made-up rivers, guidance and areas)" node "$ROOT/tests/check_tv_spot.cjs" "$BASE"
    step "Terminal TV: after the week, rain or snow by name, the WPC and SPC maps of the area, and the odds beside their day (made-up forecasts and areas)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_extended.cjs" "$BASE"
    step "Terminal TV's controls: eleven buttons a finger can press at six screen sizes (made-up evening)" env NWST_SITE="$SITE" node "$ROOT/tests/check_tv_controls.cjs" "$BASE"
    ;;
  compare)
    REF="${2:-origin/main}"
    OLD="$OUT/build-old"; rm -rf "$OLD" "$OUT/compare"; mkdir -p "$OLD"
    git -C "$ROOT" archive "$REF" | tar -x -C "$OLD" || { echo "could not read $REF from the repository"; exit 2; }
    serve "$OLD"; OLD_BASE="$BASE"
    serve "$SITE"
    echo "Comparing $REF ($(version_of "$OLD")) with this build ($(version_of "$SITE")), both drawn from the same data."
    node "$ROOT/tests/compare.cjs" "$OLD_BASE" "$BASE" "$OUT/compare" --mode "${3:-quick}" --width "${4:-1100}"
    exit $?
    ;;
  live)
    ALL=""; if [ "${2:-}" = "full" ]; then ALL="--all-gribstream"; shift; fi
    URL="${2:-$LIVE_URL}"
    step "The live site is running this version" live_version "$URL"
    step "The live app end to end (Oconomowoc)" node "$ROOT/tests/check_app.cjs" "$URL" "Oconomowoc, WI" $ALL
    ;;
  *)
    sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 2
    ;;
esac

echo; echo "== Summary ($MODE, version $(version_of "$SITE"))"
for r in "${RESULTS[@]}"; do echo "  $r"; done
if [ $FAILED -ne 0 ]; then echo "RESULT: FAIL. Do not push this build."; exit 1; fi
if [ $UNTESTED -ne 0 ]; then echo "RESULT: INCOMPLETE. Nothing failed, but part of it could not be tested. Run it again before pushing."; exit 3; fi
echo "RESULT: PASS"
