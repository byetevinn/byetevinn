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
ANCHOR_FILE="${BYETEVINN_ANCHOR_FILE:-}"
LOCK_FILE="${XDG_RUNTIME_DIR:-/tmp}/byetevinn-wsl-sync.lock"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "SKIP: another local sync holds the lock" >&2
  exit 0
fi

# F2: only declare serialized runner AFTER acquiring local flock.
export BYETEVINN_STATE_SERIALIZED=1

cd "$REPO_DIR"

checkpoint_sqlite_wal() {
  if [[ -f "$STATE_DIR/state.sqlite" ]]; then
    node --input-type=module -e '
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.argv[1]);
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      db.close();
    ' "$STATE_DIR/state.sqlite"
  fi
}

stage_and_commit_state() {
  local msg="$1"
  [[ -d "$STATE_DIR/.git" ]] || return 0
  checkpoint_sqlite_wal

  # F4: strict allowlist only (never git add -A).
  local allowed_paths=(
    "manifest.json"
    "events"
    "checkpoints"
    "coverage"
    "published"
    "indexes/consolidation-conflicts.json"
    "indexes/source-quarantine.json"
    "indexes/code-enrichment.json"
    "indexes/recovery"
    "ops/writer-authority.json"
    "inventory/latest.json"
    "cache/etags.json"
    "signals/seen.json"
    "state.sqlite"
  )
  for p in "${allowed_paths[@]}"; do
    if [[ -e "$STATE_DIR/$p" ]] || git -C "$STATE_DIR" ls-files --error-unmatch "$p" >/dev/null 2>&1; then
      git -C "$STATE_DIR" add -A -- "$p"
    fi
  done

  # Verify staged paths contain zero forbidden/unexpected files.
  local bad=0
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
      manifest.json|events/*|checkpoints/*|coverage/*|published/*|indexes/consolidation-conflicts.json|indexes/source-quarantine.json|indexes/code-enrichment.json|indexes/recovery/*|ops/writer-authority.json|inventory/latest.json|cache/etags.json|signals/seen.json|state.sqlite) ;;
      *) echo "BLOCKED: forbidden or unexpected staged path: $f" >&2; bad=1 ;;
    esac
    case "$f" in
      *authorization*|*.key|*seal*|*.sqlite-wal|*.sqlite-shm|lock/*|backups/*|journal/*|staging/*|*.log|.env*|*sync.env)
        echo "BLOCKED: forbidden sensitive/transient path staged: $f" >&2; bad=1 ;;
    esac
  done < <(git -C "$STATE_DIR" diff --cached --name-only)

  if [[ "$bad" -ne 0 ]]; then
    git -C "$STATE_DIR" reset -q
    exit 1
  fi

  if ! git -C "$STATE_DIR" diff --cached --quiet; then
    git -C "$STATE_DIR" commit -q -m "$msg"
    if ! git -C "$STATE_DIR" push --quiet origin main; then
      echo "CONFLICT: remote state moved concurrently; aborting push without overwrite" >&2
      exit 5
    fi
  fi
}

# Pull remote private state (source of truth) and verify global WSL writer authority (F1).
if [[ -d "$STATE_DIR/.git" ]]; then
  git -C "$STATE_DIR" fetch --quiet origin main
  git -C "$STATE_DIR" pull --ff-only --quiet origin main
fi
pnpm --silent exec tsx scripts/ops/writer-authority.ts check --state-dir "$STATE_DIR" --expect wsl

# F2: fail-closed if seal key is missing for persisting run.
if [[ -z "${BYETEVINN_SEAL_KEY:-}" ]]; then
  echo "BLOCKED: seal-key-missing" >&2
  exit 3
fi

SYNC_ARGS=(--state-dir "$STATE_DIR" --budget "$BUDGET" --json)
[[ -n "$ANCHOR_FILE" ]] && SYNC_ARGS+=(--anchor-file "$ANCHOR_FILE")
[[ "${BYETEVINN_BOOTSTRAP:-0}" == "1" ]] && SYNC_ARGS+=(--bootstrap)

set +e
SYNC_OUT=$(pnpm --silent metrics:sync "${SYNC_ARGS[@]}")
SYNC_EXIT=$?
set -e

node -e "try{const r=JSON.parse(process.argv[1]);console.log(JSON.stringify({exitCode:r.exitCode,blocked:r.blocked,requests:r.requests,gaps:r.gaps,publish:r.publish}))}catch{console.log('collect_output_non_json')}" "$SYNC_OUT"

if [[ "$SYNC_EXIT" -eq 1 || "$SYNC_EXIT" -eq 64 ]]; then
  echo "ERROR: metrics:sync exited with $SYNC_EXIT" >&2
  exit "$SYNC_EXIT"
fi

# Persist collected state/checkpoints/approved/invalidation via CAS before any public action.
stage_and_commit_state "chore(state): wsl incremental sync"

WRITTEN=$(node -e "try{const r=JSON.parse(process.argv[1]);console.log(r.publish?.written?'true':'false')}catch{console.log('false')}" "$SYNC_OUT" 2>/dev/null || echo "false")
PENDING_JSON=$(pnpm --silent exec tsx scripts/ops/pending-publish.ts --state-dir "$STATE_DIR" 2>/dev/null || echo '{"pending":false}')
PENDING=$(node -e "try{console.log(JSON.parse(process.argv[1]).pending?'true':'false')}catch{console.log('false')}" "$PENDING_JSON" 2>/dev/null || echo "false")

NEEDS_PUBLISH=false
if [[ "$WRITTEN" == "true" || "$SYNC_EXIT" -eq 3 || "$PENDING" == "true" ]]; then
  NEEDS_PUBLISH=true
fi

# F3: remote-first begin -> CAS push -> push -> CAS push (never --phase all blindly).
if [[ "$NEEDS_PUBLISH" == "true" && "${BYETEVINN_PUBLISH_ENABLED:-0}" == "1" && -n "$PUBLIC_DIR" ]]; then
  pnpm --silent publish:run --state "$STATE_DIR" --repo "$PUBLIC_DIR" --phase begin
  stage_and_commit_state "chore(state): registrar intenção de publicação (wsl)"

  # Re-verify authority right before public push (F1).
  pnpm --silent exec tsx scripts/ops/writer-authority.ts check --state-dir "$STATE_DIR" --expect wsl
  pnpm --silent publish:run --state "$STATE_DIR" --repo "$PUBLIC_DIR" --phase push
  stage_and_commit_state "chore(state): registrar divulgação (wsl)"
fi

exit "$SYNC_EXIT"
