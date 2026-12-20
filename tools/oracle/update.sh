#!/usr/bin/env bash
# Runs every 2 minutes (channelnav-update.timer). Pulls new code from GitHub's main branch.
# Restarts the API only when something under api/ changed (app-only ships don't blip the server),
# and reinstalls Python packages only when api/requirements.txt changed.
set -euo pipefail
APP="/opt/channelnav"; SVC_USER="channelnav"
cd "$APP"
git fetch --quiet origin main
OLD="$(git rev-parse HEAD)"; NEW="$(git rev-parse origin/main)"
[ "$OLD" = "$NEW" ] && exit 0
API_CHANGED=0; REQ_CHANGED=0
git diff --quiet "$OLD" "$NEW" -- api || API_CHANGED=1
git diff --quiet "$OLD" "$NEW" -- api/requirements.txt || REQ_CHANGED=1
git reset --hard --quiet "$NEW"
chown -R "$SVC_USER:$SVC_USER" "$APP"
if [ "$REQ_CHANGED" = 1 ]; then
  sudo -u "$SVC_USER" "$APP/.venv/bin/pip" install --quiet -r "$APP/api/requirements.txt"
fi
if [ "$API_CHANGED" = 1 ]; then
  systemctl restart channelnav-api.service
  echo "channelnav-update: API updated ${OLD:0:7} -> ${NEW:0:7} and restarted"
else
  echo "channelnav-update: code ${OLD:0:7} -> ${NEW:0:7} (no API changes, no restart)"
fi
