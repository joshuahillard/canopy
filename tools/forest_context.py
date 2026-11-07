#!/usr/bin/env python3
"""Print Forest context from the local Canopy server for SessionStart hooks."""
import argparse
import os
import sys
import urllib.error
import urllib.request


def canopy_base(argv=None):
    p = argparse.ArgumentParser(add_help=False)
    p.add_argument("base_url", nargs="?", default=None)
    args, _ = p.parse_known_args(argv if argv is not None else sys.argv[1:])
    base = args.base_url or os.environ.get("CANOPY_URL") or "http://127.0.0.1:8790"
    return base.rstrip("/")


def main(argv=None):
    url = f"{canopy_base(argv)}/api/forest/context"
    try:
        with urllib.request.urlopen(url, timeout=2) as res:
            if res.status != 200:
                return 0
            ctype = (res.getheader("Content-Type") or "").lower()
            if "text/markdown" not in ctype and "text/plain" not in ctype:
                return 0
            body = res.read().decode("utf-8", errors="replace").strip()
            if body:
                out = getattr(sys.stdout, "buffer", None)
                if out is None:
                    sys.stdout.write(body)
                else:
                    out.write(body.encode("utf-8"))
                    out.flush()
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError):
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
