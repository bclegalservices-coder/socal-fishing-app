#!/usr/bin/env bash
# Channel Nav API — one-time setup on a fresh Ubuntu 24.04 server (Oracle Cloud, Ampere A1 / ARM).
# Run ON THE SERVER (safe to run again; it never touches your settings file once it exists):
#   curl -fsSL https://raw.githubusercontent.com/bclegalservices-coder/socal-fishing-app/main/tools/oracle/setup.sh | sudo bash
#
# What it does:
#   1. Updates Ubuntu and turns on automatic security updates.
#   2. Downloads the app's code to /opt/channelnav and installs the API's Python packages.
#   3. Creates the settings file /etc/channelnav/api.env (blank — you paste your Render values into it).
#   4. Installs the API as a service (starts on boot, restarts itself if it ever crashes).
#   5. Installs the auto-updater: every 2 minutes it checks GitHub; when ./ship.sh pushes API changes,
#      the server pulls them and restarts itself — same "push and it deploys" feel as Render.
#   6. Installs cloudflared (the Cloudflare Tunnel program) — you connect it with one command afterward.
set -euo pipefail

REPO="https://github.com/bclegalservices-coder/socal-fishing-app.git"
APP="/opt/channelnav"
ENVF="/etc/channelnav/api.env"
SVC_USER="channelnav"
RAW="https://raw.githubusercontent.com/bclegalservices-coder/socal-fishing-app/main/tools/oracle"

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Please run with sudo (see the command at the top of this file)."; exit 1; }
export DEBIAN_FRONTEND=noninteractive

say "1/6 Updating Ubuntu (a few minutes the first time)"
apt-get update -y
apt-get -o Dpkg::Options::=--force-confold upgrade -y
apt-get install -y git curl python3 python3-venv python3-pip unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades || true

say "2/6 Getting the code"
id "$SVC_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/var/lib/$SVC_USER" --shell /usr/sbin/nologin "$SVC_USER"
git config --system --add safe.directory "$APP" || true
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch --quiet origin main && git -C "$APP" reset --hard --quiet origin/main
else
  git clone --quiet "$REPO" "$APP"
fi
chown -R "$SVC_USER:$SVC_USER" "$APP"

say "3/6 Installing the API's Python packages"
sudo -u "$SVC_USER" python3 -m venv "$APP/.venv"
sudo -u "$SVC_USER" "$APP/.venv/bin/pip" install --quiet --upgrade pip
sudo -u "$SVC_USER" "$APP/.venv/bin/pip" install --quiet -r "$APP/api/requirements.txt"

say "4/6 Settings file"
mkdir -p /etc/channelnav
if [ ! -f "$ENVF" ]; then
  cp "$APP/tools/oracle/api.env.template" "$ENVF"
  echo "Created $ENVF (blank) — you'll paste your Render values into it next."
else
  echo "$ENVF already exists — left exactly as it is."
fi
chown root:"$SVC_USER" "$ENVF"; chmod 640 "$ENVF"

say "5/6 API service + auto-updater"
cat > /etc/systemd/system/channelnav-api.service <<UNIT
[Unit]
Description=Channel Nav API
After=network-online.target
Wants=network-online.target

[Service]
User=$SVC_USER
WorkingDirectory=$APP/api
EnvironmentFile=$ENVF
ExecStart=$APP/.venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=always
RestartSec=3
# Safety net: the box has 12 GB; never let the API take more than 6 GB of it.
MemoryMax=6G

[Install]
WantedBy=multi-user.target
UNIT
install -m 755 "$APP/tools/oracle/update.sh" /usr/local/bin/channelnav-update
cat > /etc/systemd/system/channelnav-update.service <<UNIT
[Unit]
Description=Channel Nav — pull new API code from GitHub

[Service]
Type=oneshot
ExecStart=/usr/local/bin/channelnav-update
UNIT
cat > /etc/systemd/system/channelnav-update.timer <<UNIT
[Unit]
Description=Channel Nav — check GitHub for API updates every 2 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --quiet channelnav-api.service
systemctl enable --now --quiet channelnav-update.timer
if grep -qE '^DATABASE_URL=.+' "$ENVF"; then
  systemctl restart channelnav-api.service
  echo "Settings found — API (re)started."
else
  echo "API installed but NOT started yet (settings file is still blank)."
fi

say "6/6 Cloudflare Tunnel program (cloudflared)"
if ! command -v cloudflared >/dev/null 2>&1; then
  ( mkdir -p --mode=0755 /usr/share/keyrings &&
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg &&
    echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list &&
    apt-get update -y && apt-get install -y cloudflared ) \
  || echo "Couldn't install cloudflared automatically — no problem, the Cloudflare dashboard shows the install command."
fi
command -v cloudflared >/dev/null 2>&1 && cloudflared --version || true

say "DONE. Next: paste your settings into $ENVF (sudo nano $ENVF), then: sudo systemctl restart channelnav-api"
