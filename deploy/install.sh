#!/usr/bin/env bash
# Installs the built site on the VPS shared with TarotMaster. Run by the deploy job as root (via sudo), from the folder
# holding this script, the Caddy route and site.tar.gz (the contents of dist/). Safe to run again and again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WEB_DIR=/var/www/investorsjourney
STAGING_DIR="$WEB_DIR.new"
CADDY_ROUTE=/etc/caddy/tarotmaster.d/investorsjourney.caddy

echo "== Site files (swapped in whole, so a visitor never sees half a deploy)"
rm -rf "$STAGING_DIR"
install -d -o root -g root -m 755 "$STAGING_DIR"
tar -xzf "$HERE/site.tar.gz" -C "$STAGING_DIR"
chmod -R a+rX "$STAGING_DIR"
rm -rf "$WEB_DIR.old"
[ -d "$WEB_DIR" ] && mv "$WEB_DIR" "$WEB_DIR.old"
mv "$STAGING_DIR" "$WEB_DIR"
rm -rf "$WEB_DIR.old"

if [ -f "$HERE/server.mjs" ]; then
  NODE_VERSION=v22.23.5                       # the version the server is built and tested with
  NODE_DIR=/opt/node
  SERVER_USER=investorsjourney
  SERVER_PORT=8091                            # also in server.env.example and investorsjourney.caddy
  HEALTH_TRIES=15
  case "$(uname -m)" in x86_64) NODE_ARCH=x64 ;; aarch64) NODE_ARCH=arm64 ;; *) echo "Unsupported CPU $(uname -m)" >&2; exit 1 ;; esac

  echo "== Tools: sqlite3 (backups), xz (Node archive)"
  command -v sqlite3 >/dev/null && command -v xz >/dev/null || { apt-get update -qq && apt-get install -y -qq sqlite3 xz-utils; }

  if [ "$("$NODE_DIR/bin/node" -v 2>/dev/null)" != "$NODE_VERSION" ]; then
    echo "== Node $NODE_VERSION (official build, checksum checked)"
    NODE_TMP=$(mktemp -d)
    NODE_FILE="node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
    curl -fsSL -o "$NODE_TMP/$NODE_FILE" "https://nodejs.org/dist/$NODE_VERSION/$NODE_FILE"
    curl -fsSL -o "$NODE_TMP/SHASUMS256.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
    (cd "$NODE_TMP" && grep " $NODE_FILE\$" SHASUMS256.txt | sha256sum -c -)
    rm -rf "$NODE_DIR.new" && mkdir -p "$NODE_DIR.new"
    tar -xJf "$NODE_TMP/$NODE_FILE" -C "$NODE_DIR.new" --strip-components=1
    rm -rf "$NODE_DIR" && mv "$NODE_DIR.new" "$NODE_DIR" && rm -rf "$NODE_TMP"
  fi

  echo "== Booking server: user, folders, settings (kept), program, service, daily backup"
  id -u "$SERVER_USER" >/dev/null 2>&1 || useradd --system --home /var/lib/investorsjourney --shell /usr/sbin/nologin "$SERVER_USER"
  install -d -o "$SERVER_USER" -g "$SERVER_USER" -m 750 /var/lib/investorsjourney
  install -d -o root -g root -m 750 /var/backups/investorsjourney
  install -d -o root -g "$SERVER_USER" -m 750 /etc/investorsjourney
  # The settings hold the Gmail app password: written once from the template, never overwritten by a deploy.
  [ -f /etc/investorsjourney/server.env ] || install -o root -g "$SERVER_USER" -m 640 "$HERE/server.env.example" /etc/investorsjourney/server.env
  # Secrets from the deploy job (GitHub secrets SMTP_PASS, ADMIN_PASSWORD), set in the settings, then the file is gone.
  if [ -f "$HERE/secrets.env" ]; then
    while IFS='=' read -r key value; do
      case "$key" in SMTP_PASS|ADMIN_PASSWORD) ;; *) continue ;; esac
      [ -n "$value" ] || continue
      escaped=$(printf '%s' "$value" | sed -e 's/[\\/&|]/\\&/g')
      if grep -q "^$key=" /etc/investorsjourney/server.env; then
        sed -i "s|^$key=.*|$key=$escaped|" /etc/investorsjourney/server.env
      else
        printf '%s=%s\n' "$key" "$value" >> /etc/investorsjourney/server.env
      fi
    done < "$HERE/secrets.env"
    shred -u "$HERE/secrets.env" 2>/dev/null || rm -f "$HERE/secrets.env"
    echo "Secrets set: $(grep -c '^\(SMTP_PASS\|ADMIN_PASSWORD\)=.' /etc/investorsjourney/server.env) of 2"
  fi
  install -d -o root -g root -m 755 /opt/investorsjourney
  install -o root -g root -m 644 "$HERE/server.mjs" /opt/investorsjourney/server.mjs
  for unit in investorsjourney-server.service investorsjourney-backup.service investorsjourney-backup.timer; do
    install -o root -g root -m 644 "$HERE/$unit" "/etc/systemd/system/$unit"
  done
  systemctl daemon-reload
  systemctl enable -q investorsjourney-server.service investorsjourney-backup.timer
  systemctl restart investorsjourney-server.service
  systemctl start investorsjourney-backup.timer

  echo "== Booking server health"
  for try in $(seq "$HEALTH_TRIES"); do
    curl -fs "http://127.0.0.1:$SERVER_PORT/api/health" && echo && break
    [ "$try" = "$HEALTH_TRIES" ] && { journalctl -u investorsjourney-server -n 30 --no-pager; echo "The booking server did not start." >&2; exit 1; }
    sleep 1
  done
fi

echo "== Caddy route /rose/ (TarotMaster's Caddyfile imports this folder)"
if [ ! -d "$(dirname "$CADDY_ROUTE")" ]; then
  echo "$(dirname "$CADDY_ROUTE") is missing: deploy TarotMaster with the shared-sites change first." >&2
  exit 1
fi
PREVIOUS_ROUTE="$CADDY_ROUTE.previous"
rm -f "$PREVIOUS_ROUTE"
[ -f "$CADDY_ROUTE" ] && cp "$CADDY_ROUTE" "$PREVIOUS_ROUTE"
install -o root -g root -m 644 "$HERE/investorsjourney.caddy" "$CADDY_ROUTE"
# Checked before reload: a broken route must never take tarotmaster.fr down, nor the site that already worked.
if ! caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null; then
  if [ -f "$PREVIOUS_ROUTE" ]; then mv "$PREVIOUS_ROUTE" "$CADDY_ROUTE"; else rm -f "$CADDY_ROUTE"; fi
  echo "Caddy rejected the new route: the previous one is back, tarotmaster.fr left as it was." >&2
  exit 1
fi
rm -f "$PREVIOUS_ROUTE"
systemctl reload caddy
echo "Site live at /rose/"
