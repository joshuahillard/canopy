#!/usr/bin/env bash
# Canopy install for macOS and Linux. Safe to re-run.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
URL="http://localhost:8790"
cd "$REPO"

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing $1. Install it and run this again." >&2; exit 1; }; }
need node; need npm; need python3

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "Node 24 or newer is required (found $(node -v))." >&2
  exit 1
fi

echo "Installing packages and building the web app..."
npm install
(cd web && npm ci && npm run build)

echo "Installing agent hooks..."
python3 -I tools/install_hooks.py --url "$URL"

if [ "$(uname)" != "Darwin" ]; then
  echo
  echo "Linux: start Canopy yourself, or add these to your session startup:"
  echo "  cd $(printf '%q' "$REPO") && node server/server.mjs"
  echo "  python3 $(printf '%q' "$REPO/tailer/tailer.py") --url $URL"
  echo "Then open $URL"
  exit 0
fi

NODE_BIN="$(command -v node)"
PY_BIN="$(command -v python3)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/Canopy"
mkdir -p "$AGENTS" "$LOGS"

xe() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&apos;/g"; }

write_plist() { # label, log name, program args...
  local label="$1" log="$2"; shift 2
  local plist="$AGENTS/$label.plist" args=""
  for a in "$@"; do args="$args    <string>$(xe "$a")</string>"$'\n'; done
  cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xe "$label")</string>
  <key>ProgramArguments</key>
  <array>
$args  </array>
  <key>WorkingDirectory</key><string>$(xe "$REPO")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xe "$PATH")</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$(xe "$LOGS/$log.log")</string>
  <key>StandardErrorPath</key><string>$(xe "$LOGS/$log.log")</string>
</dict>
</plist>
PLIST
  launchctl bootout "gui/$UID/$label" >/dev/null 2>&1 || true
  # bootout is asynchronous, so the first bootstrap can fail with I/O error 5.
  local ok=0
  for _ in 1 2 3 4 5; do
    launchctl bootstrap "gui/$UID" "$plist" && { ok=1; break; }
    sleep 1
  done
  [ "$ok" = 1 ] || { echo "Could not start $label." >&2; exit 1; }
  echo "Started $label"
}

write_plist com.canopy.server server "$NODE_BIN" "$REPO/server/server.mjs"
write_plist com.canopy.tailer tailer "$PY_BIN" "$REPO/tailer/tailer.py"

echo
echo "Canopy is running at $URL and starts at login."
echo "Logs: $LOGS"
