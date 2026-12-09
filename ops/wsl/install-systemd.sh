#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$UNIT_DIR"

install -m 0644 "$SCRIPT_DIR/byetevinn-sync.service" "$UNIT_DIR/byetevinn-sync.service"
install -m 0644 "$SCRIPT_DIR/byetevinn-sync.timer" "$UNIT_DIR/byetevinn-sync.timer"

systemctl --user daemon-reload
echo "Installed systemd user units in $UNIT_DIR (not started; enable only after N3 gate):"
echo "  systemctl --user enable --now byetevinn-sync.timer"
