#!/bin/sh
# Copies the OpenRogue engine (https://github.com/sirmmo/openrogue) into vendor/openrogue/: its
# modules (src/), the simulator and the checker (tools/), its licence; and notes the version and
# commit in vendor/openrogue/VERSION.
#   sh tools/vendor-openrogue.sh [path to an openrogue checkout]   (default: ../openrogue, or $OPENROGUE)
# Binario XVI changes nothing in vendor/: change the engine there, and copy it again.
set -e
cd "$(dirname "$0")/.."
src=${1:-${OPENROGUE:-../openrogue}}
[ -f "$src/src/engine.js" ] || { echo "no OpenRogue checkout at $src" >&2; exit 1; }
dst=vendor/openrogue
rm -rf "$dst"
mkdir -p "$dst/tools"
cp -r "$src/src" "$dst/"
cp "$src/LICENSE" "$src/package.json" "$dst/"
cp "$src/tools/simulate.mjs" "$src/tools/check.mjs" "$dst/tools/"
version=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$src/package.json")
commit=$(git -C "$src" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
dirty=$(git -C "$src" status --porcelain --untracked-files=no 2>/dev/null | grep -q . && echo " (with uncommitted changes)" || true)
printf 'openrogue %s\ncommit %s%s\ncopied %s by tools/vendor-openrogue.sh\n' "$version" "$commit" "$dirty" "$(date -u +%Y-%m-%d)" > "$dst/VERSION"
cat "$dst/VERSION"
