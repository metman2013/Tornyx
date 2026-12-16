#!/usr/bin/env bash
# Tornyx installer for Linux hosts, VMs and LXC containers.
#
#   curl -fsSL https://raw.githubusercontent.com/metman2013/Vortex/main/deploy/install.sh | sudo bash
#   curl -fsSL .../install.sh | sudo bash -s -- --docker      # run in Docker instead
#
# Or, from a clone of the repository (needed while the repository is private):
#   sudo bash deploy/install.sh [options]
#
# Options:
#   --native     (default) install Node.js + a systemd service in /opt/tornyx
#   --docker     install Docker if needed and run the container with compose
#   --demo       start with demo data (switch to your station later in the env file)
#   --port N     port to listen on (default 8080)
#   --ref REF    git branch/tag to install (default: the latest release, or main if none)
#   --uninstall  remove the native install (keeps /etc/tornyx and /var/lib/tornyx)
set -euo pipefail

MODE=native PORT=8080 REF= DEMO=0 REPO="${VORTEX_REPO:-https://github.com/metman2013/Vortex}"
while [ $# -gt 0 ]; do
  case "$1" in
    --native) MODE=native ;;
    --docker) MODE=docker ;;
    --demo) DEMO=1 ;;
    --port) PORT="$2"; shift ;;
    --ref) REF="$2"; shift ;;
    --uninstall) MODE=uninstall ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"

pkg_install() {
  if command -v apt-get >/dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
  elif command -v dnf >/dev/null; then dnf install -y -q "$@"
  elif command -v apk >/dev/null; then apk add --no-cache "$@"
  elif command -v pacman >/dev/null; then pacman -Sy --noconfirm "$@"
  else die "no supported package manager; install $* yourself"; fi
}

# When run from inside a checkout, install that copy instead of cloning.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
LOCAL_SRC=""
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/../server/index.js" ]; then LOCAL_SRC="$(cd "$SCRIPT_DIR/.." && pwd)"; fi

fetch_source() {
  local dest="$1"
  if [ -n "$LOCAL_SRC" ]; then
    if [ "$LOCAL_SRC" != "$dest" ]; then
      say "Installing from local copy $LOCAL_SRC"
      mkdir -p "$dest"
      tar -C "$LOCAL_SRC" --exclude=.git --exclude=node_modules --exclude=desktop/build --exclude=android --exclude=data --exclude=.env -cf - . | tar -C "$dest" -xf -
    fi
    return
  fi
  command -v git >/dev/null || pkg_install git
  if [ -z "$REF" ]; then
    # Newest release tag (vX.Y.Z); main if nothing has been released yet.
    REF="$(git ls-remote --tags --refs "$REPO" 'v*' 2>/dev/null | sed 's#.*refs/tags/##' | grep -E '^v[0-9]+(\.[0-9]+)*$' | sort -V | tail -n1 || true)"
    REF="${REF:-main}"
  fi
  say "Fetching Tornyx ($REF)"
  if [ -d "$dest/.git" ]; then
    git -C "$dest" fetch -q --depth 1 origin "$REF" && git -C "$dest" reset -q --hard FETCH_HEAD
  else
    rm -rf "$dest"; git clone -q --depth 1 --branch "$REF" "$REPO" "$dest"
  fi
}

write_env() {
  local file="$1" src="$2"
  if [ ! -f "$file" ]; then
    install -m 600 "$src" "$file"
    sed -i "s/^TORNYX_PORT=.*/TORNYX_PORT=$PORT/" "$file"
    grep -q '^PORT=' "$file" || echo "PORT=$PORT" >> "$file"
    [ "$DEMO" = 1 ] && sed -i 's/^DATA_SOURCE=.*/DATA_SOURCE=demo/' "$file"
    say "Created $file: add your station type, keys and location there"
  else
    say "Keeping existing $file"
  fi
}

ip_addr() { hostname -I 2>/dev/null | awk '{print $1}' || echo localhost; }

case "$MODE" in
  native)
    if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
      say "Installing Node.js"
      pkg_install nodejs
      [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || die "Node.js 18+ required; install it from https://nodejs.org and re-run"
    fi
    fetch_source /opt/tornyx
    id tornyx >/dev/null 2>&1 || useradd --system --home /var/lib/tornyx --shell /usr/sbin/nologin tornyx
    install -d -o tornyx -g tornyx /var/lib/tornyx
    install -d -m 755 /etc/tornyx
    write_env /etc/tornyx/tornyx.env /opt/tornyx/.env.example
    chown root:tornyx /etc/tornyx/tornyx.env; chmod 640 /etc/tornyx/tornyx.env
    install -m 644 /opt/tornyx/deploy/tornyx.service /etc/systemd/system/tornyx.service
    systemctl daemon-reload
    systemctl enable --now tornyx
    systemctl restart tornyx
    say "Tornyx is running: http://$(ip_addr):$PORT"
    say "Edit /etc/tornyx/tornyx.env, then: sudo systemctl restart tornyx"
    say "Station upload URL (local mode): http://$(ip_addr):$PORT/data/report/"
    ;;
  docker)
    if ! command -v docker >/dev/null; then
      say "Installing Docker"
      if command -v apt-get >/dev/null; then pkg_install docker.io docker-compose-v2 || pkg_install docker.io docker-compose-plugin
      else pkg_install docker docker-compose; fi
      systemctl enable --now docker
    fi
    fetch_source /opt/tornyx
    write_env /opt/tornyx/.env /opt/tornyx/.env.example
    cd /opt/tornyx
    # Use the published image if it can be pulled; otherwise build it here.
    if docker compose pull -q 2>/dev/null; then docker compose up -d; else say "Building the image locally"; docker compose up -d --build; fi
    say "Tornyx is running: http://$(ip_addr):$PORT"
    say "Edit /opt/tornyx/.env, then: cd /opt/tornyx && sudo docker compose up -d"
    ;;
  uninstall)
    systemctl disable --now tornyx 2>/dev/null || true
    rm -f /etc/systemd/system/tornyx.service; systemctl daemon-reload
    rm -rf /opt/tornyx
    say "Removed. Config (/etc/tornyx) and history (/var/lib/tornyx) were kept."
    ;;
esac
