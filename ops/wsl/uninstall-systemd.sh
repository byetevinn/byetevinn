#!/usr/bin/env bash
set -euo pipefail

UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
systemctl --user disable --now byetevinn-sync.timer 2>/dev/null || true
systemctl --user stop byetevinn-sync.service 2>/dev/null || true
rm -f "$UNIT_DIR/byetevinn-sync.timer" "$UNIT_DIR/byetevinn-sync.service"
systemctl --user daemon-reload
echo "Uninstalled byetevinn-sync systemd user units."
