#!/bin/sh
set -eu

REPOSITORY_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../../../.." && pwd)
COMPOSE="$REPOSITORY_ROOT/deploy/staging/compose.yaml"
IDENTITY_COMPOSE="$REPOSITORY_ROOT/deploy/staging/compose.identity.yaml"
SHARED_COMPOSE="$REPOSITORY_ROOT/deploy/staging/compose.shared-ingress.yaml"
STANDALONE_COMPOSE="$REPOSITORY_ROOT/deploy/staging/compose.standalone.yaml"
COMPOSE_TEST_OVERRIDE="$REPOSITORY_ROOT/deploy/staging/scripts/tests/compose-no-runtime-env.yaml"
IDENTITY_TEST_OVERRIDE="$REPOSITORY_ROOT/deploy/staging/scripts/tests/compose-identity-no-runtime-env.yaml"
RELEASE_ENV="$REPOSITORY_ROOT/deploy/staging/release.env.example"
PUBLISH_WORKFLOW="$REPOSITORY_ROOT/.github/workflows/publish-staging.yml"
PROMOTE_WORKFLOW="$REPOSITORY_ROOT/.github/workflows/promote-staging.yml"
DEPLOY_WORKFLOW="$REPOSITORY_ROOT/.github/workflows/deploy-staging.yml"
DEPLOY="$REPOSITORY_ROOT/deploy/staging/scripts/deploy.sh"
ROLLBACK="$REPOSITORY_ROOT/deploy/staging/scripts/rollback.sh"
CONTROLLER="$REPOSITORY_ROOT/deploy/staging/scripts/deployment-controller.sh"
SMOKE="$REPOSITORY_ROOT/deploy/staging/scripts/smoke.sh"
NGINX="$REPOSITORY_ROOT/deploy/staging/nginx/nginx.conf.template"
RENDER_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/shape-of-you-identity-render.XXXXXX")

cleanup() {
  rm -rf "$RENDER_ROOT"
}

trap cleanup EXIT HUP INT TERM

assert_contains() {
  file=$1
  text=$2
  grep -F -- "$text" "$file" >/dev/null
}

assert_not_contains() {
  file=$1
  text=$2
  if grep -F -- "$text" "$file" >/dev/null; then
    printf '%s\n' "Unexpected text in $file: $text" >&2
    exit 1
  fi
}

assert_contains "$IDENTITY_COMPOSE" 'identity.staging.shape-of-you.ru'
assert_contains "$IDENTITY_COMPOSE" '/etc/shape-of-you/staging/identity.env'
assert_contains "$IDENTITY_COMPOSE" 'IDENTITY_TRUSTED_EDGE: edge'
assert_contains "$IDENTITY_COMPOSE" 'identity_database_access'
assert_contains "$IDENTITY_COMPOSE" 'identity-migrate:'
assert_contains "$IDENTITY_COMPOSE" 'init: true'
assert_contains "$IDENTITY_COMPOSE" 'identity-reconcile-oauth-clients:'
assert_contains "$IDENTITY_COMPOSE" 'reconcile-predefined-oauth-clients.js'
assert_not_contains "$IDENTITY_COMPOSE" 'ports:'
assert_contains "$PUBLISH_WORKFLOW" 'file: apps/identity/Dockerfile'
assert_contains "$PUBLISH_WORKFLOW" 'shape-of-you-identity:sha-${{ github.sha }}'
assert_contains "$PUBLISH_WORKFLOW" 'Attest Identity image'
assert_contains "$PUBLISH_WORKFLOW" 'IDENTITY_DIGEST: ${{ needs.publish-identity.outputs.digest }}'
assert_contains "$PROMOTE_WORKFLOW" 'deploy_identity: ${{ needs.resolve-candidate.outputs.deploy_identity == '\''true'\'' }}'
assert_contains "$PUBLISH_WORKFLOW" "if: needs.identity-changes.outputs.deploy_identity == 'true'"
assert_contains "$PUBLISH_WORKFLOW" "needs.identity-changes.outputs.deploy_identity == 'false' && needs.publish-identity.result == 'skipped'"
assert_contains "$PROMOTE_WORKFLOW" 'identity_oauth_clients_backward_compatible: false'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_DATABASE_URL'
assert_contains "$DEPLOY_WORKFLOW" 'verify-api-publication-candidate.sh'
assert_contains "$DEPLOY_WORKFLOW" 'API_IDENTITY_KID_DENY_CAPABILITY_VERSION: ${{ steps.api_publication.outputs.api_identity_kid_deny_capability_version }}'
assert_contains "$CONTROLLER" 'API_SOURCE_RUN_ID=$API_SOURCE_RUN_ID'
assert_contains "$CONTROLLER" 'API_IDENTITY_KID_DENY_CAPABILITY_VERSION=$API_IDENTITY_KID_DENY_CAPABILITY_VERSION'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_TOTP_ACTIVE_KEY_ID'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_TOTP_ENCRYPTION_KEYS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_SIGNING_KEYS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_DENIED_KIDS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OAUTH_COOKIE_KEYS'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_CHATGPT_REDIRECT_URI'
assert_contains "$DEPLOY_WORKFLOW" 'https://chatgpt.com/connector_platform_oauth_redirect'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_WEB_REDIRECT_URI'
assert_contains "$DEPLOY_WORKFLOW" 'STAGING_API_BROWSER_SESSION_KEYS'
assert_not_contains "$PROMOTE_WORKFLOW" 'secrets: inherit'
# Compare the actual staging bindings at both ends of the reusable job. A
# reference in the deploy step alone will silently resolve to an empty value.
sed -n 's/^          [A-Z0-9_]*: ${{ secrets\.\([A-Z0-9_]*\) }}$/\1/p' \
  "$DEPLOY_WORKFLOW" | LC_ALL=C sort -u > "$RENDER_ROOT/consumed"
sed -n '/^  deploy-staging:$/,$p' "$PROMOTE_WORKFLOW" |
  sed -n '/^    secrets:$/,/^    [^ ]/p' |
  sed -n 's/^      \([A-Z0-9_]*\): ${{ secrets\.\1 }}$/\1/p' |
  LC_ALL=C sort > "$RENDER_ROOT/forwarded"
sed -n '/^  workflow_call:$/,/^  [^ ]/p' "$DEPLOY_WORKFLOW" |
  sed -n '/^    secrets:$/,/^    [^ ]/p' > "$RENDER_ROOT/declarations"
sed -n 's/^      \([A-Z0-9_]*\):$/\1/p' "$RENDER_ROOT/declarations" |
  LC_ALL=C sort > "$RENDER_ROOT/declared"
test -s "$RENDER_ROOT/consumed"
diff -u "$RENDER_ROOT/consumed" "$RENDER_ROOT/forwarded"
diff -u "$RENDER_ROOT/consumed" "$RENDER_ROOT/declared"
while IFS= read -r name; do
  case "$name" in
    STAGING_INTERVALS_ICU_CLIENT_SECRET|STAGING_INTEGRATION_ENCRYPTION_KEY_RING) required=false ;;
    *) required=true ;;
  esac
  grep -A1 "^      $name:$" "$RENDER_ROOT/declarations" | grep -qx "        required: $required"
done < "$RENDER_ROOT/consumed"
assert_contains "$DEPLOY_WORKFLOW" 'Missing staging SSH key or known hosts'
assert_contains "$DEPLOY_WORKFLOW" 'Missing staging setting $field'
assert_contains "$DEPLOY_WORKFLOW" 'secrets.STAGING_BROWSER_AUTH_SERVICE_KEY'
assert_contains "$CONTROLLER" 'read_current_release_value BROWSER_AUTH_SERVICE_KEY'
assert_contains "$CONTROLLER" 'Browser credential rotation requires a full Identity deployment.'
assert_contains "$DEPLOY" 'verifyRecoveryMail'
for field in HOST PORT FROM USER PASSWORD; do
  assert_contains "$DEPLOY_WORKFLOW" "STAGING_IDENTITY_SMTP_$field"
  assert_contains "$CONTROLLER" "IDENTITY_SMTP_$field="
done
assert_not_contains "$DEPLOY_WORKFLOW" 'STAGING_IDENTITY_OWNER_ACCOUNT_ID'
assert_not_contains "$DEPLOY_WORKFLOW" 'IDENTITY_ACCESS_ACTION'
assert_contains "$DEPLOY_WORKFLOW" 'DEPLOY_IDENTITY: ${{ inputs.deploy_identity }}'
assert_contains "$DEPLOY_WORKFLOW" 'EXPECTED_STAGING_BASE: ${{ inputs.expected_staging_base }}'
assert_contains "$DEPLOY_WORKFLOW" 'description: Deploy Identity (direct recovery dispatch must keep the default)'
assert_contains "$DEPLOY_WORKFLOW" 'if [ "$DEPLOY_IDENTITY" = true ]; then'
assert_contains "$DEPLOY_WORKFLOW" "printf 'IDENTITY_DIGEST=%s"
assert_contains "$DEPLOY_WORKFLOW" "printf 'IDENTITY_SCHEMA_BACKWARD_COMPATIBLE=%s"
assert_contains "$DEPLOY_WORKFLOW" "printf 'IDENTITY_OAUTH_CLIENTS_BACKWARD_COMPATIBLE=%s"
assert_contains "$DEPLOY" 'identity-migrate'
assert_contains "$DEPLOY" "run_migration 'API migration' migrate"
assert_contains "$DEPLOY" "run_migration 'Identity migration' identity-migrate"
assert_contains "$DEPLOY" 'timed out after 300 seconds'
assert_contains "$DEPLOY" 'Migration container $container_name is no longer present.'
assert_contains "$COMPOSE" 'init: true'
assert_contains "$DEPLOY" 'identity-reconcile-oauth-clients'
assert_contains "$DEPLOY" 'parseTotpKeyRing'
assert_contains "$DEPLOY" 'api identity'
assert_contains "$ROLLBACK" 'api identity edge'
assert_contains "$CONTROLLER" 'IDENTITY_DATABASE_URL'
assert_contains "$CONTROLLER" 'IDENTITY_TOTP_ACTIVE_KEY_ID'
assert_contains "$CONTROLLER" 'IDENTITY_TOTP_ENCRYPTION_KEYS'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_ACTIVE_SIGNING_KEY_ID'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_SIGNING_KEYS'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_PUBLICATION_DELAY_SECONDS'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_VERIFICATION_OVERLAP_SECONDS'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_DENIED_KIDS'
assert_not_contains "$CONTROLLER" 'API_IDENTITY_KID_DENY_CAPABLE=true'
assert_contains "$CONTROLLER" 'Normal deployment is blocked during Identity incident maintenance.'
assert_contains "$CONTROLLER" 'Incident rebaseline requires a full Identity deployment.'
assert_contains "$CONTROLLER" 'Normal deployment cannot remove or alter active API key denial.'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_COOKIE_KEYS'
assert_contains "$CONTROLLER" 'IDENTITY_SCHEMA_BACKWARD_COMPATIBLE'
assert_contains "$CONTROLLER" 'IDENTITY_OAUTH_CLIENTS_BACKWARD_COMPATIBLE'
assert_contains "$CONTROLLER" 'IDENTITY_UPDATE_REQUIRED=$DEPLOY_IDENTITY'
assert_contains "$CONTROLLER" 'read_current_release_value IDENTITY_DIGEST'
assert_contains "$CONTROLLER" '[ "$current_release_id" = "$EXPECTED_STAGING_BASE" ]'
assert_contains "$CONTROLLER" 'IDENTITY_CHATGPT_REDIRECT_URI'
assert_contains "$CONTROLLER" 'https://chatgpt.com/connector_platform_oauth_redirect'
assert_contains "$CONTROLLER" 'IDENTITY_WEB_REDIRECT_URI'
assert_contains "$CONTROLLER" 'API_BROWSER_SESSION_KEYS'
assert_not_contains "$CONTROLLER" 'IDENTITY_ACCESS_ACTION'
assert_not_contains "$CONTROLLER" 'OPERATION=identity-access'
assert_contains "$CONTROLLER" '/etc/shape-of-you/staging/identity.env'
assert_contains "$CONTROLLER" 'shape-of-you-identity'
assert_contains "$DEPLOY" 'rollback_schema_compatible'
assert_contains "$DEPLOY" 'rollback_denial_safe'
assert_contains "$ROLLBACK" 'Rollback is blocked while API key denial is active.'
assert_contains "$ROLLBACK" 'Rollback is blocked during Identity incident maintenance.'
assert_contains "$SMOKE" 'IDENTITY_SMOKE_ENABLED'
assert_contains "$SMOKE" '"$IDENTITY_URL/live"'
assert_contains "$SMOKE" '"$IDENTITY_URL/ready"'
assert_contains "$NGINX" 'proxy_pass http://identity_backend;'

docker compose \
  --project-name shape-of-you-identity-contract-test \
  --env-file "$RELEASE_ENV" \
  --file "$COMPOSE" \
  --file "$SHARED_COMPOSE" \
  --file "$IDENTITY_COMPOSE" \
  --file "$COMPOSE_TEST_OVERRIDE" \
  --file "$IDENTITY_TEST_OVERRIDE" \
  --profile operations \
  config > "$RENDER_ROOT/shared.yaml"

docker compose \
  --project-name shape-of-you-identity-contract-test \
  --env-file "$RELEASE_ENV" \
  --file "$COMPOSE" \
  --file "$STANDALONE_COMPOSE" \
  --file "$IDENTITY_COMPOSE" \
  --file "$COMPOSE_TEST_OVERRIDE" \
  --file "$IDENTITY_TEST_OVERRIDE" \
  --profile operations \
  config > "$RENDER_ROOT/standalone.yaml"

assert_contains "$RENDER_ROOT/shared.yaml" 'shape-of-you-identity@sha256:'
assert_contains "$RENDER_ROOT/shared.yaml" 'identity_database_access:'
assert_not_contains "$RENDER_ROOT/shared.yaml" 'published:'
assert_contains "$RENDER_ROOT/standalone.yaml" 'published: "80"'
assert_contains "$RENDER_ROOT/standalone.yaml" 'published: "443"'

printf '%s\n' 'Identity deployment contract test passed.'
