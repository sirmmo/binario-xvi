#!/bin/sh
# Assembles a build of Binario XVI into a folder (for the site, Wavedash and itch.io alike):
#   sh tools/assemble.sh <folder>
# the page, its code, the engine's modules, the game folder, the atlas, the fonts and icons, and the
# achievements (their list and the openachievements library). The service worker is not copied:
# the site adds it (Pages workflow); the platforms do without.
set -e
cd "$(dirname "$0")/.."
out=${1:?usage: sh tools/assemble.sh <folder>}
mkdir -p "$out/vendor/openrogue" "$out/vendor/openachievements" "$out/art"
cp -r index.html style.css manifest.webmanifest achievements.json icons js game fonts "$out/"
cp art/atlas.png art/atlas.json "$out/art/"
cp -r vendor/openrogue/src vendor/openrogue/LICENSE vendor/openrogue/VERSION "$out/vendor/openrogue/"
cp vendor/openachievements/openachievements.js vendor/openachievements/openachievements.wasm vendor/openachievements/LICENSE-MIT.txt vendor/openachievements/VERSION "$out/vendor/openachievements/"
# The engine's simulator and Node loader are not needed in a browser build.
rm -f "$out/vendor/openrogue/src/node.js"
