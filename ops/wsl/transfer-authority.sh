#!/usr/bin/env bash
set -euo pipefail

# Transfers global writer authority ('wsl' <-> 'actions') in the private state repository via fast-forward CAS.
TARGET="${1:-}"
STATE_DIR="${2:-${BYETEVINN_STATE_DIR:-}}"
REPO_DIR="${BYETEVINN_REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"

if [[ "$TARGET" != "wsl" && "$TARGET" != "actions" ]] || [[ -z "$STATE_DIR" ]]; then
  echo "Usage: $0 <wsl|actions> <state-dir>" >&2
  exit 64
fi

if [[ -d "$STATE_DIR/.git" ]]; then
  git -C "$STATE_DIR" fetch --quiet origin main
  git -C "$STATE_DIR" pull --ff-only --quiet origin main
fi

cd "$REPO_DIR"
pnpm --silent exec tsx scripts/ops/writer-authority.ts set --state-dir "$STATE_DIR" --target "$TARGET" --by "transfer-$TARGET"

if [[ -d "$STATE_DIR/.git" ]]; then
  git -C "$STATE_DIR" add -- ops/writer-authority.json
  git -C "$STATE_DIR" commit -q -m "chore(ops): transfer writer authority to $TARGET"
  if ! git -C "$STATE_DIR" push --quiet origin main; then
    echo "CONFLICT: remote state moved during authority transfer; aborting without overwrite" >&2
    exit 5
  fi
fi
