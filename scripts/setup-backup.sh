#!/usr/bin/env bash
# Creates or updates the Railway cron service `backup` that runs scripts/backup.sh nightly. Idempotent:
# re-run it after editing scripts/backup.sh (the script is copied into the service's start command).
#
# Usage: scripts/setup-backup.sh [--run-now]
#   --run-now  deploy once without the schedule first (the job runs immediately), then set the schedule
# Auth: RAILWAY_API_TOKEN, or the token of the logged-in `railway` CLI. Never prints secret values.
set -euo pipefail
shopt -s inherit_errexit # keep -e inside $(...), so a failed API call stops the script
cd "$(dirname "$0")/.."

PROJECT=b6e8c70b-4f54-46d3-8874-e5be20031f08
ENVIRONMENT=8994412d-a49b-451b-a708-09e9782fcbcb
NAME=backup
IMAGE=postgres:18-alpine   # pg_dump must be >= the server's major version (Postgres service: postgres-ssl:18)
SCHEDULE="0 9 * * *"       # 09:00 UTC, 3-4 am in the US Central time zone
TOKEN=${RAILWAY_API_TOKEN:-$(jq -r .user.accessToken ~/.railway/config.json)}

gql() {
  local out
  out=$(jq -n --arg q "$1" --argjson v "$2" '{query: $q, variables: $v}' |
    curl -fsS https://backboard.railway.com/graphql/v2 -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data @-)
  [ -n "$out" ] || return 1
  if jq -e '.errors' >/dev/null <<<"$out"; then echo "Railway API error: $(jq -c '.errors' <<<"$out")" >&2; return 1; fi
  jq -c '.data' <<<"$out"
}

service=$(gql 'query($p:String!){ project(id:$p){ services { edges { node { id name } } } } }' "$(jq -nc --arg p "$PROJECT" '{p: $p}')" |
  jq -r --arg n "$NAME" '.project.services.edges[].node | select(.name == $n) | .id')
if [ -z "$service" ]; then
  service=$(gql 'mutation($i:ServiceCreateInput!){ serviceCreate(input:$i){ id } }' \
    "$(jq -nc --arg p "$PROJECT" --arg e "$ENVIRONMENT" --arg n "$NAME" --arg img "$IMAGE" '{i: {projectId: $p, environmentId: $e, name: $n, source: {image: $img}}}')" | jq -r .serviceCreate.id)
  echo "created service $NAME"
fi

# References only: no secret value passes through this script.
vars=$(jq -nc '{
  DATABASE_URL: "${{Postgres.DATABASE_URL}}",
  SRC_ENDPOINT: "${{web.S3_ENDPOINT}}", SRC_REGION: "${{web.S3_REGION}}", SRC_BUCKET: "${{web.S3_BUCKET}}",
  SRC_ACCESS_KEY_ID: "${{web.S3_ACCESS_KEY_ID}}", SRC_SECRET_ACCESS_KEY: "${{web.S3_SECRET_ACCESS_KEY}}",
  DST_ENDPOINT: "${{bigtuna-backups.ENDPOINT}}", DST_REGION: "${{bigtuna-backups.REGION}}", DST_BUCKET: "${{bigtuna-backups.BUCKET}}",
  DST_ACCESS_KEY_ID: "${{bigtuna-backups.ACCESS_KEY_ID}}", DST_SECRET_ACCESS_KEY: "${{bigtuna-backups.SECRET_ACCESS_KEY}}"
}')
gql 'mutation($i:VariableCollectionUpsertInput!){ variableCollectionUpsert(input:$i) }' \
  "$(jq -nc --arg p "$PROJECT" --arg e "$ENVIRONMENT" --arg s "$service" --argjson v "$vars" '{i: {projectId: $p, environmentId: $e, serviceId: $s, variables: $v, skipDeploys: true}}')" >/dev/null

# The script travels base64-encoded so no quoting can break it.
start="/bin/sh -c \"echo $(base64 <scripts/backup.sh | tr -d '\n') | base64 -d | sh\""
update() { # update CRON_SCHEDULE_OR_NULL
  gql 'mutation($s:String!,$e:String!,$i:ServiceInstanceUpdateInput!){ serviceInstanceUpdate(serviceId:$s, environmentId:$e, input:$i) }' \
    "$(jq -nc --arg s "$service" --arg e "$ENVIRONMENT" --arg img "$IMAGE" --arg cmd "$start" --argjson cron "$1" \
      '{s: $s, e: $e, i: {source: {image: $img}, startCommand: $cmd, cronSchedule: $cron, restartPolicyType: "NEVER"}}')" >/dev/null
}
deploy() { gql 'mutation($s:String!,$e:String!){ serviceInstanceDeploy(serviceId:$s, environmentId:$e, latestCommit:true) }' "$(jq -nc --arg s "$service" --arg e "$ENVIRONMENT" '{s: $s, e: $e}')" >/dev/null; }

if [ "${1:-}" = "--run-now" ]; then
  update null
  deploy
  echo "deployed $NAME without a schedule: it runs once now (watch: railway logs --service $NAME)"
  echo "re-run without --run-now afterwards to install the schedule"
else
  update "$(jq -nc --arg c "$SCHEDULE" '$c')"
  deploy
  echo "service $NAME runs on schedule '$SCHEDULE' (UTC)"
fi
