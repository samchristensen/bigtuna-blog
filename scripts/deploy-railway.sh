#!/usr/bin/env bash
# Start a new Railway deployment of the service's configured image (ghcr.io/samchristensen/bigtuna:prod, pulled
# fresh) and wait until it is live. Railway keeps the old deployment serving until /healthz answers 200.
#
# Required env: RAILWAY_TOKEN (project token for the production environment), RAILWAY_ENVIRONMENT_ID,
#               RAILWAY_SERVICE_ID
set -euo pipefail
shopt -s inherit_errexit # keep -e inside $(...), so a failed API call stops the script

: "${RAILWAY_TOKEN:?}" "${RAILWAY_ENVIRONMENT_ID:?}" "${RAILWAY_SERVICE_ID:?}"

# gql <query> <variables-json>: prints .data, fails on HTTP or GraphQL errors.
gql() {
  local out
  out=$(jq -n --arg q "$1" --argjson v "$2" '{query: $q, variables: $v}' |
    curl -fsS https://backboard.railway.com/graphql/v2 \
      -H "Project-Access-Token: $RAILWAY_TOKEN" -H 'Content-Type: application/json' --data @-)
  [ -n "$out" ] || return 1
  if jq -e '.errors' >/dev/null <<<"$out"; then
    echo "Railway API error: $(jq -c '.errors' <<<"$out")" >&2
    return 1
  fi
  jq -c '.data' <<<"$out"
}

id=$(gql 'mutation($s:String!,$e:String!){ serviceInstanceDeployV2(serviceId:$s, environmentId:$e) }' \
  "$(jq -nc --arg s "$RAILWAY_SERVICE_ID" --arg e "$RAILWAY_ENVIRONMENT_ID" '{s: $s, e: $e}')" |
  jq -r .serviceInstanceDeployV2)
echo "Railway deployment $id started"

# 300 s health-check timeout on the service plus image pull and boot: give it 15 minutes.
for _ in $(seq 1 90); do
  sleep 10
  status=$(gql 'query($id:String!){ deployment(id:$id){ status } }' "$(jq -nc --arg id "$id" '{id: $id}')" |
    jq -r .deployment.status)
  echo "deployment $id: $status"
  case "$status" in
    SUCCESS) exit 0 ;;
    FAILED | CRASHED | REMOVED | SKIPPED) echo "::error::Railway deployment $id: $status" >&2; exit 1 ;;
  esac
done
echo "::error::Timed out waiting for Railway deployment $id" >&2
exit 1
