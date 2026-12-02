#!/usr/bin/env bash
# Point the Railway service at an already-built image and wait for the deployment to go live.
# Railway never builds anything: CI builds and pushes the image, this switches the service to it.
#
# Required env: RAILWAY_TOKEN (project token), RAILWAY_PROJECT_ID, RAILWAY_ENVIRONMENT_ID,
#               RAILWAY_SERVICE_ID, IMAGE_REF (e.g. ghcr.io/samchristensen/bigtuna:<sha>)
set -euo pipefail
shopt -s inherit_errexit # keep -e inside $(...), so a failed API call stops the script

: "${RAILWAY_TOKEN:?}" "${RAILWAY_PROJECT_ID:?}" "${RAILWAY_ENVIRONMENT_ID:?}" "${RAILWAY_SERVICE_ID:?}" "${IMAGE_REF:?}"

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

ids=$(jq -nc --arg s "$RAILWAY_SERVICE_ID" --arg e "$RAILWAY_ENVIRONMENT_ID" --arg p "$RAILWAY_PROJECT_ID" \
  '{s: $s, e: $e, p: $p}')

latest() {
  gql 'query($p:String!,$s:String!,$e:String!){ deployments(first:1, input:{projectId:$p, serviceId:$s, environmentId:$e}){ edges{ node{ id status } } } }' \
    "$(jq -c '{p, s, e}' <<<"$ids")" | jq -c '.deployments.edges[0].node // {id: "", status: "NONE"}'
}

previous=$(latest | jq -r .id)

gql 'mutation($s:String!,$e:String!,$i:ServiceInstanceUpdateInput!){ serviceInstanceUpdate(serviceId:$s, environmentId:$e, input:$i) }' \
  "$(jq -c --arg image "$IMAGE_REF" '{s, e, i: {source: {image: $image}}}' <<<"$ids")" >/dev/null
gql 'mutation($s:String!,$e:String!){ serviceInstanceDeploy(serviceId:$s, environmentId:$e, latestCommit:true) }' \
  "$(jq -c '{s, e}' <<<"$ids")" >/dev/null
echo "Deploying $IMAGE_REF"

for _ in $(seq 1 60); do
  sleep 10
  row=$(latest)
  id=$(jq -r .id <<<"$row"); status=$(jq -r .status <<<"$row")
  echo "deployment $id: $status"
  [ "$id" = "$previous" ] && continue
  case "$status" in
    SUCCESS) exit 0 ;;
    FAILED | CRASHED | REMOVED) echo "::error::Deployment $status" >&2; exit 1 ;;
  esac
done
echo "::error::Timed out waiting for deployment" >&2
exit 1
