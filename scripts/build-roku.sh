#!/usr/bin/env bash
# Packages the Roku app (roku/) as a .zip to sideload on a Roku in developer
# mode (docs/install-roku.md). Usage: scripts/build-roku.sh 1.8.0 [out-dir]
set -euo pipefail
version="${1:?version, e.g. 1.8.0}"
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
