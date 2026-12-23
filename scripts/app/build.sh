#!/usr/bin/env bash
# Build both images: mira-review-bot:core and mira-review-bot:worker-api.
source "$(dirname "$0")/../lib/common.sh"

require_not_root
require_cmd docker

log_info "Building mira-review-bot:core and mira-review-bot:worker-api…"
compose build "$@"
log_ok "Images built: mira-review-bot:core (api, orchestrator) and mira-review-bot:worker-api"

cat <<EOF

Next step
─────────
Start the stack:
  scripts/app/up.sh

EOF
