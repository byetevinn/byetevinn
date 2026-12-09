#!/usr/bin/env bash
set -euo pipefail

# Fail-closed guard: disabled unless explicitly enabled by the maintainer.
if [[ "${BYETEVINN_WSL_SYNC_ENABLED:-0}" != "1" ]]; then
  echo "BLOCKED: BYETEVINN_WSL_SYNC_ENABLED!=1 (automation disabled)" >&2
  exit 3
fi

REPO_DIR="${BYETEVINN_REPO_DIR:?BYETEVINN_REPO_DIR is required}"
STATE_DIR="${BYETEVINN_STATE_DIR:?BYETEVINN_STATE_DIR is required}"
PUBLIC_DIR="${BYETEVINN_PUBLIC_DIR:-}"
BUDGET="${BYETEVINN_BUDGET:-300}"
LOCK_FILE="${XDG_RUNTIME_DIR:-/tmp}/byetevinn-wsl-sync.lock"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "SKIP: another local sync holds the lock" >&2
  exit 0
fi

cd "$REPO_DIR"

# Sync remote private state first (remote private state is source of truth; never force-push).
if [[ -d "$STATE_DIR/.git" ]]; then
  git -C "$STATE_DIR" fetch --quiet origin main
  git -C "$STATE_DIR" pull --ff-only --quiet origin main
fi

export BYETEVINN_SERIALIZED_RUNNER=1
set +e
pnpm metrics:sync --state-dir "$STATE_DIR" --budget "$BUDGET" --json
SYNC_EXIT=$?
set -e

if [[ "$SYNC_EXIT" -eq 1 || "$SYNC_EXIT" -eq 3 || "$SYNC_EXIT" -eq 64 ]]; then
  echo "ERROR: metrics:sync exited with $SYNC_EXIT" >&2
  exit "$SYNC_EXIT"
fi

# Persist checkpoints/state even on exit 2 (partial) using fast-forward CAS (never force).
if [[ -d "$STATE_DIR/.git" ]]; then
  git -C "$STATE_DIR" add -A -- . ':(exclude)lock'
  if ! git -C "$STATE_DIR" diff --cached --quiet; then
    git -C "$STATE_DIR" commit -q -m "chore(state): wsl incremental sync"
    if ! git -C "$STATE_DIR" push --quiet origin main; then
      echo "CONFLICT: remote state moved concurrently; aborting push without overwrite" >&2
      exit 5
    fi
  fi
fi

# Publish to public generated branch only when explicitly enabled and repo dir is configured.
if [[ "${BYETEVINN_PUBLISH_ENABLED:-0}" == "1" && -n "$PUBLIC_DIR" ]]; then
  pnpm publish:run --state "$STATE_DIR" --repo "$PUBLIC_DIR" --phase all
  if [[ -d "$STATE_DIR/.git" ]]; then
    git -C "$STATE_DIR" add -A -- . ':(exclude)lock'
    if ! git -C "$STATE_DIR" diff --cached --quiet; then
      git -C "$STATE_DIR" commit -q -m "chore(state): record disclosure state"
      git -C "$STATE_DIR" push --quiet origin main
    fi
  fi
fi

exit "$SYNC_EXIT"
