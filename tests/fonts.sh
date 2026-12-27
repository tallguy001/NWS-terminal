#!/usr/bin/env bash
# The two fonts Terminal TV's layout checks measure with, as fixed-weight files: Barlow Condensed (18) and Public Sans (18).
# Without them about ten steps of tests/run.sh fail on any build.
#   tests/fonts.sh check      0 when both are installed, 1 when not
#   tests/fonts.sh install    downloads them from GitHub into ~/.fonts/nwst (about a minute)
set -u
have() { command -v fc-list > /dev/null || return 0   # no fontconfig (a Mac): nothing to ask
  [ -n "$(fc-list 'Barlow Condensed:style=ExtraBold Italic' file)" ] && [ -n "$(fc-list 'Barlow Condensed:style=Black' file)" ] && [ -n "$(fc-list 'Public Sans:style=Bold' file)" ] && [ -n "$(fc-list 'Public Sans:style=SemiBold' file)" ]; }
case "${1:-check}" in
  check) have ;;
  install)
    d="$HOME/.fonts/nwst"; t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT; mkdir -p "$d"
    for w in Thin ExtraLight Light Regular Medium SemiBold Bold ExtraBold Black; do for i in "" Italic; do
      n="$w$i"; [ "$n" = RegularItalic ] && n=Italic
      curl -sSfL -m 60 -o "$d/BarlowCondensed-$n.ttf" "https://raw.githubusercontent.com/google/fonts/main/ofl/barlowcondensed/BarlowCondensed-$n.ttf" || exit 1
    done; done
    git clone -q --depth 1 https://github.com/uswds/public-sans "$t/ps" && cp "$t"/ps/fonts/ttf/PublicSans-*.ttf "$d/" || exit 1
    fc-cache -f; have && echo "Barlow Condensed and Public Sans are installed." ;;
  *) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
