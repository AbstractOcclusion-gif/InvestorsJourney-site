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

echo "== Caddy route /rose/ (TarotMaster's Caddyfile imports this folder)"
if [ ! -d "$(dirname "$CADDY_ROUTE")" ]; then
  echo "$(dirname "$CADDY_ROUTE") is missing: deploy TarotMaster with the shared-sites change first." >&2
  exit 1
fi
install -o root -g root -m 644 "$HERE/investorsjourney.caddy" "$CADDY_ROUTE"
# Checked before reload: a broken route must never take tarotmaster.fr down.
if ! caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null; then
  rm -f "$CADDY_ROUTE"
  echo "Caddy rejected the route: removed, tarotmaster.fr left as it was." >&2
  exit 1
fi
systemctl reload caddy
echo "Site live at /rose/"
