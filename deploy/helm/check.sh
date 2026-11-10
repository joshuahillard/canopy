#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
chart="$here/canopy"
example="$chart/examples/values-example.yaml"
fails=0

pass() { echo "PASS $1"; }
fail() { echo "FAIL $1"; fails=$((fails + 1)); }

if helm lint --strict "$chart" -f "$example" >/dev/null 2>&1; then pass "lint --strict with example"; else fail "lint --strict with example"; fi

if rendered="$(helm template canopy "$chart" -f "$example" 2>&1)"; then
  pass "template with example"
  if printf '%s\n' "$rendered" | grep -Eq '^kind: Secret'; then fail "render has no kind: Secret"; else pass "render has no kind: Secret"; fi
else
  fail "template with example"
fi

expect_fail() {
  local name="$1"; shift
  if helm template canopy "$chart" -f "$example" "$@" >/dev/null 2>&1; then fail "$name"; else pass "$name"; fi
}

expect_fail "missing publicUrl" --set publicUrl=
expect_fail "publicUrl without scheme" --set publicUrl=canopy.example.internal
expect_fail "missing existingSecret" --set existingSecret=
expect_fail "missing oidc.issuer" --set oidc.issuer=
expect_fail "missing oidc.clientId" --set oidc.clientId=
expect_fail "missing oidc.existingSecret" --set oidc.existingSecret=
expect_fail "empty roleMap" --set auth.roleMap=null
expect_fail "roleMap value not a role" --set auth.roleMap.canopy-admins=superuser
expect_fail "enabled agent without credentials secret" --set agents.codex.enabled=true
expect_fail "enabled codex without a model" --set agents.codex.enabled=true --set agents.codex.credentials.existingSecret=canopy-codex
expect_fail "otel enabled without endpoint" --set otel.endpoint=
expect_fail "unknown top-level key" --set bogusKey=1
expect_fail "duplicate agent egress ports" --set agents.codex.egress.port=3128

if [ "$fails" -gt 0 ]; then echo "$fails case(s) failed"; exit 1; fi
echo "all cases passed"
