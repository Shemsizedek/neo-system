#!/usr/bin/env bash
# Start a standalone NEO AI Gateway node on any Linux host. No cloud account required.
# Reads configuration from the environment (or an env file you point to). Never prints values.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE="${NEO_ENV_FILE:-.env.node}"
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi

if [ -z "${NEO_PASS_JWT_SECRET:-}" ]; then
  echo "NEO_PASS_JWT_SECRET is not set (put it in $ENV_FILE or the host's secret store)." >&2
  exit 1
fi
command -v node >/dev/null || { echo "node (v22+; v24 preferred) is required." >&2; exit 1; }
[ -d node_modules ] || npm ci --omit=dev --no-audit --no-fund

export HOST="${HOST:-0.0.0.0}" PORT="${PORT:-8080}"
echo "starting neo-ai-gateway on ${HOST}:${PORT}"
echo "configured providers (names only):"
for v in ANTHROPIC_API_KEY OPENAI_API_KEY XAI_API_KEY GEMINI_API_KEY; do
  [ -n "${!v:-}" ] && echo "  - $v: set" || echo "  - $v: not set"
done
echo "  - OLLAMA_BASE_URL/OLLAMA_MODEL: ${OLLAMA_BASE_URL:+set}${OLLAMA_BASE_URL:-not set} / ${OLLAMA_MODEL:-not set}"
exec node server/neo-router/ai-gateway-start.mjs
