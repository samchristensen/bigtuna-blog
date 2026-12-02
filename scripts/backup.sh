#!/bin/sh
# Nightly backup, run by the Railway cron service `backup` (image postgres:18-alpine, inside the
# private network). Keeps only the most recent backup of each store, in the `bigtuna-backups` bucket:
#   postgres/bigtuna.dump   pg_dump --format=custom of the production database
#   media/...               mirror of the `bigtuna-media` bucket (production keys; the dev/ prefix is skipped)
# Installed by scripts/setup-backup.sh, which copies this file into the service's start command; re-run
# it after editing this file. Restore steps: docs/operations.md.
#
# Env (Railway references, see setup-backup.sh): DATABASE_URL, SRC_ENDPOINT, SRC_REGION, SRC_BUCKET,
# SRC_ACCESS_KEY_ID, SRC_SECRET_ACCESS_KEY, DST_ENDPOINT, DST_REGION, DST_BUCKET, DST_ACCESS_KEY_ID,
# DST_SECRET_ACCESS_KEY.
set -eu

apk add --no-cache rclone >/dev/null

remote() { # remote NAME PREFIX: configures an rclone S3 remote from PREFIX_* variables
  # Railway buckets use virtual-hosted URLs; rclone's "Other" provider defaults to path style.
  eval "export RCLONE_CONFIG_$1_TYPE=s3 RCLONE_CONFIG_$1_PROVIDER=Other RCLONE_CONFIG_$1_ENV_AUTH=false RCLONE_CONFIG_$1_FORCE_PATH_STYLE=false \
    RCLONE_CONFIG_$1_ENDPOINT=\"\$$2_ENDPOINT\" RCLONE_CONFIG_$1_REGION=\"\$$2_REGION\" \
    RCLONE_CONFIG_$1_ACCESS_KEY_ID=\"\$$2_ACCESS_KEY_ID\" RCLONE_CONFIG_$1_SECRET_ACCESS_KEY=\"\$$2_SECRET_ACCESS_KEY\""
}
remote SRC SRC
remote DST DST

# Database: dump to a local file and check it before replacing the previous backup, so a failed dump
# never overwrites the last good one.
dump=/tmp/bigtuna.dump
pg_dump --format=custom --no-owner --no-acl --file="$dump" "$DATABASE_URL"
pg_restore --list "$dump" >/dev/null
rclone copyto --s3-no-check-bucket "$dump" "DST:$DST_BUCKET/postgres/bigtuna.dump"
echo "postgres: $(wc -c <"$dump") bytes"

# Media: a mirror, so the backup holds exactly what production holds now (deletions included).
rclone sync --s3-no-check-bucket --exclude 'dev/**' "SRC:$SRC_BUCKET" "DST:$DST_BUCKET/media"
echo "media: $(rclone size --json "DST:$DST_BUCKET/media")"
echo "backup finished $(date -u +%Y-%m-%dT%H:%M:%SZ)"
