#!/usr/bin/env bash
# Wrangler with a login that lives only in this project (.wrangler/xdg, gitignored),
# so it never uses or overwrites the global login of other projects.
# Usage: scripts/cf.sh login | scripts/cf.sh whoami | scripts/cf.sh deploy
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.local/bin:$PATH"
export XDG_CONFIG_HOME="$root/.wrangler/xdg"
cd "$root"
exec npx --yes wrangler@4 "$@"
