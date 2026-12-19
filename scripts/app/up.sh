#!/usr/bin/env bash
# Start the full Mira Review Bot production stack.
source "$(dirname "$0")/../lib/common.sh"

require_not_root

load_env

missing=()
for key in GITLAB_BASE_URL GITLAB_TOKEN; do
  val="$(env_get "$key" 2>/dev/null || true)"
  if [ -z "$val" ]; then
    missing+=("$key")
  fi
done

if [ "${#missing[@]}" -gt 0 ]; then
  die "Required secrets are empty in $ENV_FILE: ${missing[*]}. Run scripts/app/gen-secrets.sh, then edit deploy/.env."
fi

if [ ! -f "$WORKER_ENV_FILE" ]; then
  die "Missing $WORKER_ENV_FILE. Run scripts/app/gen-secrets.sh."
fi
for key in WORKER_LLM_BASE_URL WORKER_MODELS; do
  val="$(sed -n "s/^${key}=//p" "$WORKER_ENV_FILE" | tail -n1)"
  if [ -z "$val" ]; then
    die "$key is empty in $WORKER_ENV_FILE. Fill it in before compose up."
  fi
done

for secret in worker_llm_api_key worker_git_token; do
  path="$MIRA_SECRETS_DIR/$secret"
  if [ ! -s "$path" ]; then
    die "Worker secret file missing or empty: $path. Run scripts/app/gen-secrets.sh, then fill it in."
  fi
done

config_file="$MIRA_CONFIG_DIR/config.yml"
if [ ! -f "$config_file" ]; then
  mkdir -p "$MIRA_CONFIG_DIR"
  cp "$REPO_ROOT/deploy/config.example.yml" "$config_file"
  log_warn "Created $config_file from deploy/config.example.yml — edit it with real pilot projects before relying on reviews."
fi

WORKERS="${1:-${MIRA_WORKERS:-2}}"
if ! [[ "$WORKERS" =~ ^[1-9][0-9]*$ ]]; then
  die "Worker count must be a positive integer, got: ${WORKERS}"
fi

if [ -n "${MIRA_CORE_IMAGE:-}" ] || [ -n "${MIRA_WORKER_IMAGE:-}" ]; then
  if [ -z "${MIRA_CORE_IMAGE:-}" ] || [ -z "${MIRA_WORKER_IMAGE:-}" ]; then
    die "Set both MIRA_CORE_IMAGE and MIRA_WORKER_IMAGE, or neither to build locally."
  fi
  log_info "Starting stack from published images with ${WORKERS} worker(s)…"
  compose pull
  compose up -d --no-build --scale worker="$WORKERS"
else
  log_info "Starting stack with ${WORKERS} worker(s)…"
  compose up -d --build --scale worker="$WORKERS"
fi
compose ps

log_ok "Stack is up."

cat <<EOF

Next steps
──────────
Check health:  scripts/tools/health.sh
View logs:     scripts/tools/logs.sh

EOF
