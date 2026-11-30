#!/usr/bin/env bash
set -euo pipefail

BRANCH="${WORKERS_CI_BRANCH:-}"
if [ -z "$BRANCH" ]; then
  echo "WORKERS_CI_BRANCH is missing; refusing to set Preview secrets." >&2
  exit 1
fi

: "${ARVAN_ACCESS_KEY:?Preview build secret ARVAN_ACCESS_KEY is missing}"
: "${ARVAN_SECRET_KEY:?Preview build secret ARVAN_SECRET_KEY is missing}"

# Build variables are not runtime bindings. Copy them into this branch's isolated
# Worker Preview without printing either credential to the build log.
printf '%s' "$ARVAN_ACCESS_KEY" | npx wrangler preview secret put ARVAN_ACCESS_KEY --name "$BRANCH"
printf '%s' "$ARVAN_SECRET_KEY" | npx wrangler preview secret put ARVAN_SECRET_KEY --name "$BRANCH"

# Publish the branch Preview only. Production continues to use its separate deploy command.
npx wrangler preview
