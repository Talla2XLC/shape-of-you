#!/bin/sh
set -eu

REPOSITORY_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../../../.." && pwd)
DETECTOR="$REPOSITORY_ROOT/deploy/staging/scripts/detect-identity-change.sh"
DEPLOY_SOURCE="$REPOSITORY_ROOT/deploy/staging/scripts/deploy.sh"
TEST_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/shape-of-you-identity-change.XXXXXX")

cleanup() {
  rm -rf "$TEST_ROOT"
}

trap cleanup EXIT HUP INT TERM

# Only model the two read operations the detector needs. Neither hooks nor
# inherited Git environment variables can redirect writes to a real checkout.
mkdir "$TEST_ROOT/bin"
cat > "$TEST_ROOT/bin/git" <<'GIT'
#!/bin/sh
set -eu
[ "$1" = -C ] && [ "$2" = "$REPOSITORY_ROOT" ] || exit 2
shift 2
case "$1" in
  cat-file)
    [ "$2" = -e ] && [ "$3" = "$BEFORE^{commit}" ] ||
      { [ "$3" = "$AFTER^{commit}" ] && [ "$SCENARIO" != missing ]; }
    ;;
  diff)
    [ "$2" = --quiet ] && [ "$3" = "$BEFORE" ] && [ "$4" = "$AFTER" ] && [ "$5" = -- ] || exit 2
    shift 5
    [ "$SCENARIO" != failure ] || exit 2
    for path do
      case "$SCENARIO" in "$path"|"$path"/*) exit 1 ;; esac
    done
    ;;
  *) exit 2 ;;
esac
GIT
chmod 0755 "$TEST_ROOT/bin/git"
BEFORE=1111111111111111111111111111111111111111
AFTER=2222222222222222222222222222222222222222
export BEFORE AFTER
check_detection() {
  actual=$(PATH="$TEST_ROOT/bin:$PATH" REPOSITORY_ROOT="$TEST_ROOT" SCENARIO="$1" \
    sh "$DETECTOR" "${3:-$BEFORE}" "$AFTER")
  [ "$actual" = "$2" ] || { echo "Unexpected Identity decision for $1" >&2; exit 1; }
}
check_detection apps/api/source.ts false
check_detection apps/web/app/app.vue false
for input in apps/identity/source.ts deploy/staging/compose.identity.yaml .dockerignore \
  package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json missing failure; do
  check_detection "$input" true
done
check_detection initial true 0000000000000000000000000000000000000000
check_detection invalid true invalid

DEPLOY_PACKAGE="$TEST_ROOT/deploy-package"
DEPLOY_ROOT="$TEST_ROOT/runtime"
RELEASE_ID=fedcba9876543210fedcba9876543210fedcba98
FAKE_BIN="$TEST_ROOT/fake-bin"
FAKE_DOCKER_LOG="$TEST_ROOT/docker.log"
FAKE_SMOKE_LOG="$TEST_ROOT/smoke.log"
export FAKE_DOCKER_LOG FAKE_SMOKE_LOG

mkdir -p "$DEPLOY_PACKAGE/scripts" "$FAKE_BIN"
cp "$DEPLOY_SOURCE" "$DEPLOY_PACKAGE/scripts/deploy.sh"
touch "$DEPLOY_PACKAGE/compose.yaml" \
  "$DEPLOY_PACKAGE/compose.identity.yaml" \
  "$DEPLOY_PACKAGE/compose.shared-ingress.yaml"

printf '%s\n' '#!/bin/sh' 'exit 0' > "$DEPLOY_PACKAGE/scripts/vm-preflight.sh"
printf '%s\n' \
  '#!/bin/sh' \
  'set -eu' \
  'printf "%s:%s\n" "$RELEASE_ID" "$IDENTITY_SMOKE_ENABLED" >> "$FAKE_SMOKE_LOG"' \
  > "$DEPLOY_PACKAGE/scripts/smoke.sh"
printf '%s\n' '#!/bin/sh' 'exit 1' > "$DEPLOY_PACKAGE/scripts/rollback.sh"
chmod 0755 "$DEPLOY_PACKAGE/scripts/"*.sh

printf '%s\n' \
  '#!/bin/sh' \
  'set -eu' \
  'printf "%s\n" "$*" >> "$FAKE_DOCKER_LOG"' \
  'case "$*" in' \
  '  *"compose"*" ps --quiet "*) printf "%s\n" fake-container ;;' \
  '  "inspect "*) exit 0 ;;' \
  'esac' \
  > "$FAKE_BIN/docker"
printf '%s\n' \
  '#!/bin/sh' \
  'set -eu' \
  'shift 3' \
  'exec "$@"' \
  > "$FAKE_BIN/timeout"
chmod 0755 "$FAKE_BIN/docker" "$FAKE_BIN/timeout"

RELEASE_ENV="$TEST_ROOT/reused-identity-release.env"
printf '%s\n' \
  "RELEASE_ID=$RELEASE_ID" \
  'API_IMAGE=ghcr.io/example/shape-of-you-api' \
  'API_DIGEST=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' \
  'IDENTITY_IMAGE=ghcr.io/example/shape-of-you-identity' \
  'IDENTITY_DIGEST=sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' \
  'IDENTITY_SCHEMA_BACKWARD_COMPATIBLE=false' \
  'IDENTITY_OAUTH_CLIENTS_BACKWARD_COMPATIBLE=false' \
  'IDENTITY_UPDATE_REQUIRED=false' \
  'EDGE_IMAGE=ghcr.io/example/shape-of-you-edge' \
  'EDGE_DIGEST=sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc' \
  'CERTBOT_IMAGE=ghcr.io/example/shape-of-you-certbot' \
  'CERTBOT_DIGEST=sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd' \
  'ACME_EMAIL=operator@example.com' \
  'PUBLIC_IPV4=203.0.113.10' \
  'DEPLOYMENT_TOPOLOGY=shared-ingress' \
  'SCHEMA_BACKWARD_COMPATIBLE=false' \
  > "$RELEASE_ENV"

PATH="$FAKE_BIN:$PATH" \
DEPLOY_ROOT="$DEPLOY_ROOT" \
COMPOSE_FILE="$DEPLOY_PACKAGE/compose.yaml" \
IDENTITY_COMPOSE_FILE="$DEPLOY_PACKAGE/compose.identity.yaml" \
  sh "$DEPLOY_PACKAGE/scripts/deploy.sh" "$RELEASE_ENV" >/dev/null

grep -F -- 'pull api' "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- 'pull edge' "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- 'pull certbot' "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- 'run --name shape-of-you-staging-migrate-migration --rm migrate' \
  "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- 'up --detach --wait --wait-timeout 90 api' "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- 'up --detach --no-deps --wait --wait-timeout 90 --remove-orphans edge' \
  "$FAKE_DOCKER_LOG" >/dev/null
grep -F -- "$RELEASE_ID:true" "$FAKE_SMOKE_LOG" >/dev/null

for forbidden_operation in \
  'identity-migrate' \
  'identity-reconcile-oauth-clients' \
  'parseTotpKeyRing' \
  'pull identity' \
  'up --detach --wait --wait-timeout 90 api identity'; do
  if grep -F -- "$forbidden_operation" "$FAKE_DOCKER_LOG" >/dev/null; then
    printf '%s\n' "Unchanged Identity operation was executed: $forbidden_operation" >&2
    exit 1
  fi
done

printf '%s\n' 'Component-aware Identity delivery contract passed.'
