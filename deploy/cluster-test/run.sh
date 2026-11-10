#!/usr/bin/env bash
# k3d cluster test for the Canopy team deployment. Needs docker, k3d, helm, kubectl and envsubst.
# Usage: bash run.sh [--keep] [repo-path]
set -euo pipefail

KEEP=0
REPO=""
for a in "$@"; do
  case "$a" in
    --keep) KEEP=1 ;;
    *) REPO="$a" ;;
  esac
done
[ -n "$REPO" ] || REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CT="$REPO/deploy/cluster-test"
NS=canopy-test
SB=canopy-sandboxes
CLUSTER=canopy-test
LOGDIR=/tmp/agent-scratch/canopy-cluster-test
mkdir -p "$LOGDIR"
exec > >(tee "$LOGDIR/run.log") 2>&1

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); echo "PASS $1"; }
fail() { FAIL=$((FAIL + 1)); echo "FAIL $1: $2"; }
step() { echo "== $*"; }
k() { kubectl -n "$NS" "$@"; }
ks() { kubectl -n "$SB" "$@"; }

finish() {
  rc=$?
  echo "RESULT pass=$PASS fail=$FAIL"
  if [ "$KEEP" = 0 ]; then
    k3d cluster delete "$CLUSTER" >/dev/null 2>&1 || true
  else
    echo "cluster $CLUSTER left running (--keep)"
  fi
  sleep 1
  exit $((rc != 0 || FAIL != 0 ? 1 : 0))
}
trap finish EXIT

step "create cluster"
k3d cluster delete "$CLUSTER" >/dev/null 2>&1 || true
k3d cluster create "$CLUSTER" --wait --k3s-arg "--disable=traefik@server:0"
kubectl config use-context "k3d-$CLUSTER" >/dev/null

step "build images"
docker build -t canopy-team:test -f "$REPO/deploy/docker/Dockerfile" "$REPO"
docker build -t canopy-sandbox:test -f "$REPO/deploy/docker/Dockerfile.sandbox" --build-arg AGENT_CLIS= "$REPO"
docker build -t canopy-sandbox-test:test -f "$CT/Dockerfile.sandbox-test" "$CT"

step "import images"
INFRA_IMAGES="ghcr.io/dexidp/dex:v2.46.1 postgres:17-alpine redis:7-alpine otel/opentelemetry-collector:latest node:24-slim curlimages/curl:latest"
for i in $INFRA_IMAGES; do
  docker image inspect "$i" >/dev/null 2>&1 || docker pull "$i"
done
# docker save of a multi-platform image gives a tarball the node's ctr cannot import, so save the node's platform.
PLATFORM="$(docker version -f '{{.Server.Os}}/{{.Server.Arch}}')"
for i in canopy-team:test canopy-sandbox:test canopy-sandbox-test:test $INFRA_IMAGES; do
  docker save --platform "$PLATFORM" "$i" | docker exec -i "k3d-$CLUSTER-server-0" ctr -n k8s.io images import - >/dev/null
done

step "secrets"
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f -
export PG_PW
PG_PW="$(openssl rand -hex 16)"
SESSION_SECRET="$(openssl rand -hex 32)"
export DEX_CLIENT_SECRET
DEX_CLIENT_SECRET="$(openssl rand -hex 16)"
FAKE_AGENT_KEY="$(openssl rand -hex 16)"
k create secret generic pg-auth --from-literal=password="$PG_PW" >/dev/null
envsubst '${DEX_CLIENT_SECRET} ${PG_PW}' < "$CT/dex-config.tmpl.yaml" > "$LOGDIR/dex-config.yaml"
k create secret generic dex-config --from-file=config.yaml="$LOGDIR/dex-config.yaml" >/dev/null
rm -f "$LOGDIR/dex-config.yaml"
k create secret generic canopy-env \
  --from-literal=DATABASE_URL="postgres://canopy:${PG_PW}@postgres.canopy-test.svc.cluster.local:5432/canopy?sslmode=disable" \
  --from-literal=BUS_URL="redis://redis.canopy-test.svc.cluster.local:6379" \
  --from-literal=SESSION_SECRET="$SESSION_SECRET" >/dev/null
k create secret generic canopy-oidc --from-literal=client-secret="$DEX_CLIENT_SECRET" >/dev/null
kubectl create namespace "$SB" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
ks create secret generic canopy-claude-creds --from-literal=FAKE_AGENT_KEY="$FAKE_AGENT_KEY" >/dev/null

step "infra"
kubectl apply -f "$CT/infra.yaml"
for d in postgres redis otel-collector dex; do k rollout status "deploy/$d" --timeout=180s; done
kubectl -n canopy-outside rollout status deploy/outside --timeout=180s

step "chart check"
bash "$REPO/deploy/helm/check.sh"

step "helm install"
helm install canopy "$REPO/deploy/helm/canopy" -n "$NS" -f "$CT/values-test.yaml" --wait --timeout 5m

e2e_start() { # name mode [env-name env-value]
  k delete pod "$1" --ignore-not-found >/dev/null 2>&1 || true
  k create configmap e2e-script --from-file=e2e.mjs="$CT/e2e.mjs" --dry-run=client -o yaml | k apply -f - >/dev/null
  local ov='{"spec":{"containers":[{"name":"'"$1"'","image":"node:24-slim","imagePullPolicy":"IfNotPresent","command":["node","/e2e/e2e.mjs","'"$2"'"],"env":[{"name":"CANOPY_URL","value":"http://canopy.canopy-test.svc.cluster.local"},{"name":"'"${3:-UNUSED}"'","value":"'"${4:-}"'"}],"volumeMounts":[{"name":"s","mountPath":"/e2e"}]}],"volumes":[{"name":"s","configMap":{"name":"e2e-script"}}]}}'
  k run "$1" --image=node:24-slim --image-pull-policy=IfNotPresent --restart=Never --overrides="$ov" >/dev/null
}
e2e_wait() { # name [seconds]; --attach drops early lines, so wait for the pod to finish and read its log.
  for _ in $(seq 1 $(( ${2:-240} / 2 ))); do
    case "$(k get pod "$1" -o jsonpath='{.status.phase}')" in Succeeded|Failed) break ;; esac
    sleep 2
  done
  k logs "$1" 2>&1 || true
  k delete pod "$1" --wait=false >/dev/null 2>&1 || true
}
run_e2e() { e2e_start "$@"; e2e_wait "$1"; }
tally() { # log file
  PASS=$((PASS + $(grep -c '^PASS ' "$1" || true)))
  FAIL=$((FAIL + $(grep -c '^FAIL ' "$1" || true)))
  grep -q '^RESULT ' "$1" || fail "e2e-completed-$(basename "$1" .log)" "no RESULT line from e2e"
}

step "e2e main"
run_e2e e2e-main main | tee "$LOGDIR/e2e-main.log"
tally "$LOGDIR/e2e-main.log"

POD1="$(sed -n 's/^INFO session=.* pod=\(.*\)$/\1/p' "$LOGDIR/e2e-main.log" | head -1 | tr -d '\r')"

# Run curl inside the sandbox pod. Args: pod, then shell snippet.
in_pod() { ks exec "$1" -- sh -c "$2"; }
DIRECT='curl -sS -m 5 --noproxy "*" -o /dev/null -w "%{http_code}" http://outside.canopy-outside.svc.cluster.local'
VIA='curl -sS -m 8 -x "$HTTP_PROXY" -o /tmp/body -w "%{http_code}" http://outside.canopy-outside.svc.cluster.local'

step "runner token"
if [ -n "$POD1" ]; then
  if ks get pod "$POD1" -o jsonpath='{.spec.containers[*].env[*].name}' | tr ' ' '\n' | grep -qx CANOPY_RUNNER_TOKEN; then fail token-not-in-env "CANOPY_RUNNER_TOKEN is in the pod spec"; else pass token-not-in-env; fi
  owner="$(ks get secret "$POD1-token" -o jsonpath='{.metadata.ownerReferences[0].kind}/{.metadata.ownerReferences[0].name}' 2>/dev/null || true)"
  if [ "$owner" = "Pod/$POD1" ]; then pass token-secret-owned-by-pod; else fail token-secret-owned-by-pod "owner '$owner'"; fi
fi
can="$(kubectl auth can-i get secrets -n "$SB" --as="system:serviceaccount:$NS:canopy" 2>/dev/null || true)"
if [ "$can" = no ]; then pass server-cannot-read-secrets; else fail server-cannot-read-secrets "can-i get secrets: '$can'"; fi

step "egress before allowlist"
if [ -z "$POD1" ]; then
  fail egress-pod "no session pod in e2e output"
else
  if in_pod "$POD1" "$DIRECT" >/dev/null 2>&1; then fail egress-direct-blocked "direct request succeeded"; else pass egress-direct-blocked; fi
  code="$(in_pod "$POD1" "$VIA" 2>/dev/null || true)"
  if [ "$code" = 403 ]; then pass egress-proxy-denied; else fail egress-proxy-denied "status '$code'"; fi
fi

step "egress public allowlist refuses a private address"
helm upgrade canopy "$REPO/deploy/helm/canopy" -n "$NS" --reuse-values \
  --set 'agents.claude.egress.allowHosts={outside.canopy-outside.svc.cluster.local,github.com}' --wait --timeout 5m
k rollout status deploy/canopy-egress --timeout=180s
if [ -n "$POD1" ]; then
  code="$(in_pod "$POD1" "$VIA" 2>/dev/null || true)"
  if [ "$code" = 403 ]; then pass egress-private-denied; else fail egress-private-denied "status '$code'"; fi
  if k logs -l app.kubernetes.io/component=egress-proxy --tail=-1 --prefix=false | grep '"host":"outside.canopy-outside.svc.cluster.local"' | grep -q '"reason":"private address"'; then pass egress-private-reason; else fail egress-private-reason "no deny with reason private address"; fi
fi

step "repo clone"
run_e2e e2e-clone clone CLONE_REPO https://github.com/octocat/Hello-World | tee "$LOGDIR/e2e-clone.log"
tally "$LOGDIR/e2e-clone.log"

step "egress after private allowlist"
helm upgrade canopy "$REPO/deploy/helm/canopy" -n "$NS" --reuse-values \
  --set 'agents.claude.egress.allowHosts={}' \
  --set 'agents.claude.egress.allowPrivateHosts={outside.canopy-outside.svc.cluster.local}' --wait --timeout 5m
k rollout status deploy/canopy-egress --timeout=180s
run_e2e e2e-session session | tee "$LOGDIR/e2e-session.log"
POD2="$(sed -n 's/^INFO session=.* pod=\(.*\)$/\1/p' "$LOGDIR/e2e-session.log" | head -1 | tr -d '\r')"
if [ -z "$POD2" ]; then
  fail egress-pod2 "no session pod after upgrade"
else
  ks wait --for=condition=Ready "pod/$POD2" --timeout=120s >/dev/null 2>&1 || true
  code="$(in_pod "$POD2" "$VIA" 2>/dev/null || true)"
  body="$(in_pod "$POD2" 'cat /tmp/body' 2>/dev/null || true)"
  if [ "$code" = 200 ] && [ "$body" = "outside-ok" ]; then pass egress-proxy-allowed; else fail egress-proxy-allowed "status '$code' body '$body'"; fi
  if in_pod "$POD2" "$DIRECT" >/dev/null 2>&1; then fail egress-direct-still-blocked "direct request succeeded"; else pass egress-direct-still-blocked; fi
fi

step "otel"
trace_ok=0
for _ in $(seq 1 30); do
  k logs deploy/otel-collector --tail=-1 > "$LOGDIR/otel.log" 2>&1 || true
  if grep -q 'service.name: Str(canopy)' "$LOGDIR/otel.log" && grep -q '/api/sessions' "$LOGDIR/otel.log"; then trace_ok=1; break; fi
  sleep 2
done
if [ "$trace_ok" = 1 ]; then pass otel-trace; else fail otel-trace "no canopy span with /api/sessions in collector logs"; fi
if grep -q 'LogRecord' "$LOGDIR/otel.log" && grep -Eq 'auth\.sign_in|session\.start' "$LOGDIR/otel.log"; then pass otel-logs; else fail otel-logs "no audit log record in collector logs"; fi

step "audit stdout"
k logs -l app.kubernetes.io/name=canopy --tail=-1 --prefix=false --max-log-requests=10 > "$LOGDIR/canopy.log" 2>&1 || true
for a in auth.sign_in session.start session.prompt session.tool; do
  if grep '"type":"audit"' "$LOGDIR/canopy.log" | grep "\"action\":\"$a\"" | grep '"user"' | grep -q '"role"'; then
    pass "audit-stdout-$a"
  else
    fail "audit-stdout-$a" "no JSON audit line with user and role"
  fi
done

step "disabled agent"
if [ -z "$(ks get pods -l canopy.dev/agent=codex -o name)" ]; then pass no-codex-pod; else fail no-codex-pod "codex pod exists"; fi

step "token secret removed with its pod"
if [ -n "$POD1" ]; then
  ks delete pod "$POD1" --wait=true --timeout=60s >/dev/null 2>&1 || true
  gone=0
  for _ in $(seq 1 30); do ks get secret "$POD1-token" >/dev/null 2>&1 || { gone=1; break; }; sleep 2; done
  if [ "$gone" = 1 ]; then pass token-secret-collected; else fail token-secret-collected "secret $POD1-token still exists"; fi
fi

step "provider group change without a new sign-in"
e2e_start e2e-groups groups
ready=0
for _ in $(seq 1 60); do k logs e2e-groups 2>/dev/null | grep -q '^INFO ready' && { ready=1; break; }; sleep 2; done
if [ "$ready" = 1 ]; then
  # Alice moves from canopy-admins to canopy-devs, and bob's tokens are revoked at the provider.
  # Dex answers a refresh for a deleted local user with a 500, which the server treats as an outage,
  # so revoking bob's refresh tokens is how this test makes the provider refuse him.
  envsubst '${DEX_CLIENT_SECRET} ${PG_PW}' < "$CT/dex-config.tmpl.yaml" \
    | sed 's/groups: \[canopy-admins\]/groups: [canopy-devs]/' > "$LOGDIR/dex-config.yaml"
  k create secret generic dex-config --from-file=config.yaml="$LOGDIR/dex-config.yaml" --dry-run=client -o yaml | k apply -f - >/dev/null
  rm -f "$LOGDIR/dex-config.yaml"
  k rollout restart deploy/dex >/dev/null
  k rollout status deploy/dex --timeout=180s
  k exec deploy/postgres -- psql -U canopy -d canopy -qc "DELETE FROM refresh_token WHERE claims_email='bob@example.test'"
else
  fail groups-ready "e2e groups never signed in"
fi
e2e_wait e2e-groups 300 | tee "$LOGDIR/e2e-groups.log"
tally "$LOGDIR/e2e-groups.log"
k logs -l app.kubernetes.io/name=canopy --tail=-1 --prefix=false --max-log-requests=10 > "$LOGDIR/canopy.log" 2>&1 || true
for a in auth.role_changed auth.refresh_denied; do
  if grep '"type":"audit"' "$LOGDIR/canopy.log" | grep -q "\"action\":\"$a\""; then pass "audit-$a"; else fail "audit-$a" "no audit line"; fi
done
