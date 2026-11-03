#!/usr/bin/env bash
# Removes the Canopy login items and agent hooks on macOS and Linux. Your data folder stays.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(uname)" = "Darwin" ]; then
  for label in com.canopy.server com.canopy.tailer; do
    launchctl bootout "gui/$UID/$label" >/dev/null 2>&1 || true
    rm -f "$HOME/Library/LaunchAgents/$label.plist"
    echo "Removed $label"
  done
fi

python3 -I "$REPO/tools/install_hooks.py" --remove
echo "Done. Data stays in the Canopy data folder; delete it by hand to remove history."
