#!/usr/bin/env bash
set -euo pipefail

# Two-phase quiescence + CAS transfer of global writer authority ('wsl' <-> 'actions').
# Refuses transfer while published/pending.json exists on remote or while local WSL lock is held.
TARGET="${1:-}"
STATE_DIR="${2:-${BYETEVINN_STATE_DIR:-}}"
REPO_DIR="${BYETEVINN_REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
LOCK_FILE="${XDG_RUNTIME_DIR:-/tmp}/byetevinn-wsl-sync.lock"

if [[ "$TARGET" != "wsl" && "$TARGET" != "actions" ]] || [[ -z "$STATE_DIR" ]]; then
  echo "Usage: $0 <wsl|actions> <state-dir>" >&2
  exit 64
fi

# Ensure no local WSL sync is in-flight during transfer.
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "BLOCKED: local WSL sync is currently active; wait for drain before transferring" >&2
  exit 3
fi

sync_remote() {
  if [[ ! -d "$STATE_DIR/.git" ]] || [[ "$(git -C "$STATE_DIR" symbolic-ref --short HEAD)" != main ]]; then
    echo "BLOCKED: private state must be a Git main checkout" >&2
    exit 3
  fi
  git -C "$STATE_DIR" fetch --quiet origin main
  git -C "$STATE_DIR" pull --ff-only --quiet origin main
  if [[ "$(git -C "$STATE_DIR" rev-parse HEAD)" != "$(git -C "$STATE_DIR" rev-parse origin/main)" ]]; then
    echo "BLOCKED: private state requires reconciliation with remote" >&2
    exit 3
  fi
}

push_authority() {
  local msg="$1"
  if [[ -d "$STATE_DIR/.git" ]]; then
    git -C "$STATE_DIR" add -- ops/writer-authority.json
    git -C "$STATE_DIR" commit -q -m "$msg"
    if ! git -C "$STATE_DIR" push --quiet origin main; then
      echo "CONFLICT: remote state moved during authority transfer; aborting without overwrite" >&2
      exit 5
    fi
  fi
}

cd "$REPO_DIR"
sync_remote

# Phase 1: Drain (blocks new runs on both sides; fails if published/pending.json is open).
pnpm --silent exec tsx scripts/ops/writer-authority.ts set --state-dir "$STATE_DIR" --target "$TARGET" --state draining --by "drain-$TARGET"
push_authority "chore(ops): drain writer authority before transfer to $TARGET"

# Phase 2: Re-sync remote, re-verify no pending publication, then activate new writer.
sync_remote
pnpm --silent exec tsx scripts/ops/writer-authority.ts set --state-dir "$STATE_DIR" --target "$TARGET" --state active --by "transfer-$TARGET"
push_authority "chore(ops): activate writer authority for $TARGET"
