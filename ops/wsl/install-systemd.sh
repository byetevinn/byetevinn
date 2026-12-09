#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_REPO="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPO_DIR="$DEFAULT_REPO"
ENV_FILE="${XDG_CONFIG_HOME:-$HOME/.config}/byetevinn/sync.env"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo-dir) REPO_DIR="$(cd "$2" && pwd)"; shift 2 ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --unit-dir) UNIT_DIR="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 64 ;;
  esac
done

for bin in node pnpm flock git; do
  command -v "$bin" >/dev/null 2>&1 || { echo "Missing required binary: $bin" >&2; exit 1; }
done

[[ -f "$REPO_DIR/package.json" && -x "$REPO_DIR/ops/wsl/run-sync.sh" ]] || {
  echo "Invalid operational checkout: $REPO_DIR" >&2
  exit 1
}

if [[ -f "$ENV_FILE" ]]; then
  chmod 0600 "$ENV_FILE"
fi

mkdir -p "$UNIT_DIR"
NODE_BIN_DIR="$(dirname "$(command -v node)")"
PNPM_BIN_DIR="$(dirname "$(command -v pnpm)")"
EXEC_PATH="$NODE_BIN_DIR:$PNPM_BIN_DIR:/usr/local/bin:/usr/bin:/bin"

sed \
  -e "s|__REPO_DIR__|$REPO_DIR|g" \
  -e "s|__ENV_FILE__|$ENV_FILE|g" \
  -e "s|__EXEC_PATH__|$EXEC_PATH|g" \
  "$SCRIPT_DIR/byetevinn-sync.service" > "$UNIT_DIR/byetevinn-sync.service"
chmod 0644 "$UNIT_DIR/byetevinn-sync.service"
install -m 0644 "$SCRIPT_DIR/byetevinn-sync.timer" "$UNIT_DIR/byetevinn-sync.timer"

if command -v systemd-analyze >/dev/null 2>&1; then
  systemd-analyze verify "$UNIT_DIR/byetevinn-sync.service" "$UNIT_DIR/byetevinn-sync.timer" 2>/dev/null || true
fi

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload || true
fi

echo "Installed systemd user units in $UNIT_DIR (not started; enable only after N3 gate):"
echo "  systemctl --user enable --now byetevinn-sync.timer"
