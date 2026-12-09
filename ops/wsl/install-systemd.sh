#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_REPO="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPO_DIR="$DEFAULT_REPO"
ENV_FILE="${XDG_CONFIG_HOME:-$HOME/.config}/byetevinn/sync.env"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
ALLOW_DIRTY=0
SKIP_SYSTEMD_RELOAD=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo-dir) REPO_DIR="$(cd "$2" && pwd)"; shift 2 ;;
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --unit-dir) UNIT_DIR="$2"; shift 2 ;;
    --allow-dirty) ALLOW_DIRTY=1; shift ;;
    --skip-systemd-reload) SKIP_SYSTEMD_RELOAD=1; shift ;;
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

[[ -f "$REPO_DIR/apps/collector/dist/index.js" ]] || {
  echo "Operational checkout is not built (missing apps/collector/dist/index.js): $REPO_DIR" >&2
  exit 1
}

if [[ "$ALLOW_DIRTY" -eq 0 && -d "$REPO_DIR/.git" ]]; then
  if [[ -n "$(git -C "$REPO_DIR" status --porcelain)" ]]; then
    echo "Operational checkout has uncommitted changes: $REPO_DIR" >&2
    exit 1
  fi
fi

CODE_SHA="untracked"
if [[ -d "$REPO_DIR/.git" ]]; then
  CODE_SHA="$(git -C "$REPO_DIR" rev-parse HEAD)"
fi

if [[ -f "$ENV_FILE" ]]; then
  chmod 0600 "$ENV_FILE"
else
  echo "Missing EnvironmentFile: $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$UNIT_DIR"
NODE_BIN_DIR="$(dirname "$(command -v node)")"
PNPM_BIN_DIR="$(dirname "$(command -v pnpm)")"
EXEC_PATH="$NODE_BIN_DIR:$PNPM_BIN_DIR:/usr/local/bin:/usr/bin:/bin"

sed \
  -e "s|__REPO_DIR__|$REPO_DIR|g" \
  -e "s|__ENV_FILE__|$ENV_FILE|g" \
  -e "s|__EXEC_PATH__|$EXEC_PATH|g" \
  -e "s|__CODE_SHA__|$CODE_SHA|g" \
  "$SCRIPT_DIR/byetevinn-sync.service" > "$UNIT_DIR/byetevinn-sync.service"
chmod 0644 "$UNIT_DIR/byetevinn-sync.service"
install -m 0644 "$SCRIPT_DIR/byetevinn-sync.timer" "$UNIT_DIR/byetevinn-sync.timer"

if [[ "$SKIP_SYSTEMD_RELOAD" -eq 0 ]]; then
  command -v systemd-analyze >/dev/null 2>&1 || { echo "Missing systemd-analyze" >&2; exit 1; }
  command -v systemctl >/dev/null 2>&1 || { echo "Missing systemctl" >&2; exit 1; }
  systemd-analyze verify "$UNIT_DIR/byetevinn-sync.service" "$UNIT_DIR/byetevinn-sync.timer"
  systemctl --user daemon-reload
fi

echo "Installed systemd user units in $UNIT_DIR (SHA=$CODE_SHA; not started, enable only after N3 gate):"
echo "  systemctl --user enable --now byetevinn-sync.timer"
