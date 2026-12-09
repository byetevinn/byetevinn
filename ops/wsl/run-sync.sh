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

# F3: enforce pinned 40-hex operational SHA and clean checkout before any collection or state write.
PINNED_SHA="${1:-}"
CODE_SHA="${BYETEVINN_CODE_SHA:-}"
if [[ -n "$PINNED_SHA" && "$CODE_SHA" != "$PINNED_SHA" ]]; then
  echo "BLOCKED: service pin differs from configured SHA" >&2
  exit 3
fi
if ! [[ "$CODE_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "BLOCKED: BYETEVINN_CODE_SHA must be a 40-hex immutable SHA" >&2
  exit 3
fi

cd "$REPO_DIR"
if [[ ! -d "$REPO_DIR/.git" ]]; then
  echo "BLOCKED: operational checkout is not a git repository: $REPO_DIR" >&2
  exit 3
fi
if [[ -n "$(git -C "$REPO_DIR" status --porcelain)" ]]; then
  echo "BLOCKED: operational checkout has uncommitted or untracked changes" >&2
  exit 3
fi
ACTUAL_HEAD="$(git -C "$REPO_DIR" rev-parse HEAD)"
if [[ "$ACTUAL_HEAD" != "$CODE_SHA" ]]; then
  echo "BLOCKED: operational HEAD ($ACTUAL_HEAD) != BYETEVINN_CODE_SHA ($CODE_SHA)" >&2
  exit 3
fi
if [[ ! -f "$REPO_DIR/apps/collector/dist/index.js" ]]; then
  echo "BLOCKED: operational checkout is not built (missing apps/collector/dist/index.js)" >&2
  exit 3
fi

checkpoint_sqlite_wal() {
  if [[ -f "$STATE_DIR/state.sqlite" ]]; then
    node --input-type=module -e '
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.argv[1]);
      const row = db.prepare("PRAGMA wal_checkpoint(TRUNCATE);").get();
      db.close();
      if (!row || row.busy !== 0) {
        console.error("BLOCKED: sqlite wal_checkpoint incomplete (busy)");
        process.exit(1);
      }
    ' "$STATE_DIR/state.sqlite"
  fi
}

stage_and_commit_state() {
  local msg="$1"
  [[ -d "$STATE_DIR/.git" ]] || return 0
  checkpoint_sqlite_wal

  # B: fail if unexpected files were pre-staged before our allowlisted staging.
  if ! git -C "$STATE_DIR" diff --cached --quiet; then
    echo "BLOCKED: pre-existing staged changes in state repository" >&2
    git -C "$STATE_DIR" reset -q
    exit 1
  fi

  # B: strict durable allowlist (includes published/seal.json & anchor/, excludes secrets/WAL/lock/backups).
  local allowed_paths=(
    "manifest.json"
    "events"
    "checkpoints"
    "coverage"
    "published"
    "anchor"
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

  # Verify staged paths contain zero forbidden/unexpected files (never block published/seal.json).
  local bad=0
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
      manifest.json|events/*|checkpoints/*|coverage/*|published/*|anchor/*|indexes/consolidation-conflicts.json|indexes/source-quarantine.json|indexes/code-enrichment.json|indexes/recovery/*|ops/writer-authority.json|inventory/latest.json|cache/etags.json|signals/seen.json|state.sqlite) ;;
      *) echo "BLOCKED: unexpected staged path: $f" >&2; bad=1 ;;
    esac
    case "$f" in
      *authorization*|*.key|seal.key|*.pem|*.sqlite-wal|*.sqlite-shm|lock/*|backups/*|journal/*|staging/*|*.log|.env*|*sync.env)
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

# A: real publication always uses the private Git main as the remote authority.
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

# C: strict JSON parse — non-JSON or unknown exit code is a hard failure (never false success).
PARSED_META=$(node -e '
  try {
    const r = JSON.parse(process.argv[1]);
    if (typeof r.exitCode !== "number") process.exit(1);
    const change = r.publish?.change ?? "none";
    const written = Boolean(r.publish?.written);
    const relevant = written && change !== "status-only" && change !== "none";
    console.log(JSON.stringify({ exitCode: r.exitCode, blocked: r.blocked ?? null, requests: r.requests ?? 0, gaps: r.gaps ?? 0, change, written, relevant }));
  } catch {
    process.exit(1);
  }
' "$SYNC_OUT") || { echo "ERROR: metrics:sync produced invalid JSON (exit=$SYNC_EXIT)" >&2; exit 1; }

echo "$PARSED_META"

if [[ "$SYNC_EXIT" -ne 0 && "$SYNC_EXIT" -ne 2 && "$SYNC_EXIT" -ne 3 ]]; then
  echo "ERROR: metrics:sync exited with unexpected code $SYNC_EXIT" >&2
  exit "$SYNC_EXIT"
fi

# Persist collected state/checkpoints/approved/invalidation via CAS before any public action.
stage_and_commit_state "chore(state): wsl incremental sync"

RELEVANT=$(node -e 'console.log(JSON.parse(process.argv[1]).relevant ? "true" : "false")' "$PARSED_META")
STATE_PUB_JSON=$(pnpm --silent exec tsx scripts/ops/pending-publish.ts --state-dir "$STATE_DIR") || {
  echo "ERROR: pending-publish check failed" >&2
  exit 1
}
read -r PENDING INV_PENDING STATE_NEEDS_PUB < <(node -e '
  try {
    const p = JSON.parse(process.argv[1]);
    if (typeof p.pending !== "boolean" || typeof p.invalidationPending !== "boolean" || typeof p.needsPublish !== "boolean") process.exit(1);
    console.log(p.pending, p.invalidationPending, p.needsPublish);
  } catch { process.exit(1); }
' "$STATE_PUB_JSON") || { echo "ERROR: pending-publish output invalid" >&2; exit 1; }

if [[ "$SYNC_EXIT" -eq 3 && "$INV_PENDING" != "true" && "$PENDING" != "true" ]]; then
  echo "BLOCKED: metrics:sync blocked ($SYNC_EXIT)" >&2
  exit 3
fi

NEEDS_PUBLISH=false
if [[ "$RELEVANT" == "true" || "$STATE_NEEDS_PUB" == "true" ]]; then
  NEEDS_PUBLISH=true
fi

# F3 + A: remote-first begin -> CAS push (locks transfer-authority via published/pending.json) -> push -> CAS push.
if [[ "$NEEDS_PUBLISH" == "true" && "${BYETEVINN_PUBLISH_ENABLED:-0}" == "1" && -n "$PUBLIC_DIR" ]]; then
  pnpm --silent publish:run --state "$STATE_DIR" --repo "$PUBLIC_DIR" --phase begin
  stage_and_commit_state "chore(state): registrar intenção de publicação (wsl)"

  # Re-verify remote authority right before public push (pending.json on remote prevents concurrent transfer).
  if [[ -d "$STATE_DIR/.git" ]]; then
    git -C "$STATE_DIR" fetch --quiet origin main
    git -C "$STATE_DIR" pull --ff-only --quiet origin main
  fi
  pnpm --silent exec tsx scripts/ops/writer-authority.ts check --state-dir "$STATE_DIR" --expect wsl
  # A begin may recover an already verified publication, including a withdrawal with no baseline.
  # Never execute a push phase unless the remotely persisted intent/withdrawal still protects it.
  PUB_GUARD=$(pnpm --silent exec tsx scripts/ops/pending-publish.ts --state-dir "$STATE_DIR")
  HAS_GUARD=$(node -e 'const p=JSON.parse(process.argv[1]);if(typeof p.pending!=="boolean"||typeof p.invalidationPending!=="boolean")process.exit(1);console.log(p.pending||p.invalidationPending?"true":"false")' "$PUB_GUARD")
  if [[ "$HAS_GUARD" == true ]]; then
    pnpm --silent publish:run --state "$STATE_DIR" --repo "$PUBLIC_DIR" --phase push
    stage_and_commit_state "chore(state): registrar divulgação (wsl)"
  fi
fi

exit "$SYNC_EXIT"
