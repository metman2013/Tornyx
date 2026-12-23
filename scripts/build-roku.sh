#!/usr/bin/env bash
# Packages the Roku app (roku/) as a .zip to sideload on a Roku in developer
# mode (docs/install-roku.md). Usage: scripts/build-roku.sh 1.7.1 [out-dir]
set -euo pipefail
version="${1:?version, e.g. 1.7.1}"
out="${2:-dist}"
IFS=.- read -r major minor patch _ <<< "$version"
root="$(cd "$(dirname "$0")/.." && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp -r "$root/roku/." "$stage/"
sed -i.bak -e "s/^major_version=.*/major_version=${major:-0}/" \
  -e "s/^minor_version=.*/minor_version=${minor:-0}/" \
  -e "s/^build_version=.*/build_version=${patch:-0}/" "$stage/manifest"
rm -f "$stage/manifest.bak"
mkdir -p "$out"
zipfile="$(cd "$out" && pwd)/Tornyx-${version}-roku.zip"
rm -f "$zipfile"
(cd "$stage" && zip -qr -X "$zipfile" manifest source components images fonts)
echo "$zipfile"

# The screensaver: the same app with the screensaver entry points and title
# (Roku's store doesn't allow one package to be both an app and a screensaver).
cp "$root/roku/screensaver/main.brs" "$stage/source/main.brs"
grep -v '^title=' "$stage/manifest" > "$stage/manifest.tmp"
cat "$root/roku/screensaver/manifest" "$stage/manifest.tmp" > "$stage/manifest"
rm -f "$stage/manifest.tmp"
ssfile="$(cd "$out" && pwd)/Tornyx-${version}-roku-screensaver.zip"
rm -f "$ssfile"
(cd "$stage" && zip -qr -X "$ssfile" manifest source components images fonts)
echo "$ssfile"
