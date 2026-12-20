#!/bin/sh
# Usage: canopy-notify.sh --source S --title T [--id ID] [--key K] [--urgency now|today|fyi] [--body B] [--link URL] [--expires ISO]
source_= id= key= urgency= title= body= link= expires=
while [ $# -gt 1 ]; do
  case "$1" in
    --source) source_=$2 ;; --id) id=$2 ;; --key) key=$2 ;; --urgency) urgency=$2 ;;
    --title) title=$2 ;; --body) body=$2 ;; --link) link=$2 ;; --expires) expires=$2 ;;
    *) echo "canopy-notify: unknown flag $1" >&2; exit 2 ;;
  esac
  shift 2
done
line=$(python3 -c '
import json, sys
k = ["source", "sourceId", "dedupeKey", "urgency", "title", "body", "link", "expiresAt"]
print(json.dumps({n: v for n, v in zip(k, sys.argv[1:]) if v}))' "$source_" "$id" "$key" "$urgency" "$title" "$body" "$link" "$expires") || exit 1
if printf '%s' "$line" | curl -fsS -m 2 -X POST -H 'content-type: application/json' --data-binary @- "http://127.0.0.1:${CANOPY_PORT:-8790}/api/notify" >/dev/null 2>&1; then exit 0; fi
if [ -n "$CANOPY_NOTIFY_QUEUE" ]; then queue=$CANOPY_NOTIFY_QUEUE
elif [ -n "$CANOPY_DATA" ]; then queue=$(dirname "$CANOPY_DATA")/notify/queue.jsonl
elif [ -n "$CANOPY_DATA_ROOT" ]; then queue=$CANOPY_DATA_ROOT/notify/queue.jsonl
elif [ -d "$HOME/Library/Application Support/com.joshuahillard.canopy" ]; then queue="$HOME/Library/Application Support/com.joshuahillard.canopy/notify/queue.jsonl"
else queue="$HOME/Library/Application Support/CanopyData/notify/queue.jsonl"; fi
mkdir -p "$(dirname "$queue")" && printf '%s\n' "$line" >> "$queue"
