#!/bin/sh
# Core container entrypoint. ROLE is required: api or orchestrator.
# The model worker runs from the worker image (its own ENTRYPOINT), not via ROLE.
set -eu

if [ "${MIRA_PROCESS:-}" = "worker" ]; then
  echo "MIRA_PROCESS=worker is not valid in the core image; run the worker image instead." >&2
  exit 64
fi

echo "Starting mira (ROLE=${ROLE:?set ROLE to api or orchestrator})"
exec node dist/entrypoints/main.js
