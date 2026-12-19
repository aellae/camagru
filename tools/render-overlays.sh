#!/bin/sh
# Renders design/overlays-src/*.svg to 640x480 transparent PNGs in assets/overlays/ using headless Chrome.
# Dev tool only: the app itself just serves the PNG files.
set -e
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p assets/overlays
for src in design/overlays-src/*.svg; do
  name=$(basename "$src" .svg)
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --default-background-color=00000000 --window-size=640,480 \
    --screenshot="assets/overlays/$name.png" "file://$PWD/$src" >/dev/null 2>&1
  echo "rendered assets/overlays/$name.png"
done
