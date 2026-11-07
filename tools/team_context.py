#!/usr/bin/env python3
"""Print team context from the local Canopy server for SessionStart hooks."""
import os
import sys
import urllib.error
import urllib.request


def main():
    port = os.environ.get("PORT", "8790")
    url = f"http://127.0.0.1:{port}/api/team/context"
    try:
        with urllib.request.urlopen(url, timeout=2) as res:
            if res.status != 200:
                return 0
            body = res.read().decode("utf-8", errors="replace").strip()
            if body:
                sys.stdout.write(body)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError):
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
