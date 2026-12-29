#!/usr/bin/env bash
# Richtet den Claude-Connector ein: eigener Schlüssel + HTTPS über Caddy.
# Wird von install.sh aufgerufen, kann aber auch einzeln gestartet werden:
#   bash /opt/trading-analyse/server/connector.sh              einrichten / aktualisieren
#   bash /opt/trading-analyse/server/connector.sh --zeigen     Adresse und Schlüssel anzeigen
#   bash /opt/trading-analyse/server/connector.sh --neu        neuen Schlüssel erzeugen (alter wird ungültig)
# Eigene Domain statt sslip.io:  CONNECTOR_HOST=meine-domain.de bash .../connector.sh
set -euo pipefail

DIR="${TA_DIR:-/opt/trading-analyse}"
ENV_FILE="$DIR/server/.env"
CADDYFILE="/etc/caddy/Caddyfile"
SITE_FILE="/etc/caddy/trading-analyse.caddy"
IMPORT_LINE="import $SITE_FILE"

[ "$(id -u)" -eq 0 ] || { echo "Bitte als root ausführen."; exit 1; }
[ -f "$ENV_FILE" ] || { echo "Zuerst install.sh ausführen."; exit 1; }

get_env() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
set_env() {
  if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; fi
}
show() {
  echo
  echo "Adresse:    https://$(get_env CONNECTOR_HOST)/mcp"
  echo "Schlüssel:  $(get_env MCP_KEY)"
  echo
  echo "Der Schlüssel ist geheim: bitte keinen Screenshot davon machen und nicht in den Chat schicken."
}

if [ "${1:-}" = "--zeigen" ]; then show; exit 0; fi

echo "== Claude-Connector =="

# 1. Adresse: eigene Domain, sonst kostenlos über sslip.io (zeigt automatisch auf die Server-IP)
HOST="${CONNECTOR_HOST:-$(get_env CONNECTOR_HOST)}"
if [ -z "$HOST" ]; then
  IP=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)
  [ -n "$IP" ] || { echo "Konnte die Server-IP nicht ermitteln."; exit 1; }
  HOST="${IP//./-}.sslip.io"
fi
[[ "$HOST" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Ungültige Adresse: $HOST"; exit 1; }

# 2. Benutzt schon ein anderes Programm die Web-Ports? Dann nichts anfassen.
OTHER=$(ss -Hltnp '( sport = :80 or sport = :443 )' | grep -v '"caddy"' || true)
if [ -n "$OTHER" ]; then
  echo "❌ Port 80 oder 443 wird schon von einem anderen Programm benutzt:"
  echo "$OTHER"
  echo "Es wurde nichts verändert. Schick Claude diese Ausgabe, dann finden wir eine Lösung."
  exit 1
fi

# 3. Caddy installieren (kümmert sich selbst um das HTTPS-Zertifikat)
FRESH=0
if ! command -v caddy >/dev/null 2>&1; then
  echo "-> Installiere Caddy ..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https ca-certificates curl gnupg >/dev/null
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
  FRESH=1
fi

# 4. Nur /mcp nach außen geben, alles andere bleibt zu
PORT=$(get_env API_PORT)
cat > "$SITE_FILE" <<CADDY
$HOST {
	@mcp path /mcp /mcp/*
	handle @mcp {
		reverse_proxy 127.0.0.1:${PORT:-8787}
	}
	handle {
		respond 404
	}
}
CADDY
if [ "$FRESH" -eq 1 ]; then
  echo "$IMPORT_LINE" > "$CADDYFILE"      # frisch installiert: nur die Beispielseite wird ersetzt
elif ! grep -qxF "$IMPORT_LINE" "$CADDYFILE" 2>/dev/null; then
  [ -f "$CADDYFILE" ] && cp "$CADDYFILE" "$CADDYFILE.vor-trading-analyse"
  printf '\n%s\n' "$IMPORT_LINE" >> "$CADDYFILE"
fi
caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 || { echo "❌ Caddy-Einstellungen fehlerhaft:"; caddy validate --config "$CADDYFILE" --adapter caddyfile || true; exit 1; }

# 5. Schlüssel nur auf dem Server speichern
if [ "${1:-}" = "--neu" ] || [ -z "$(get_env MCP_KEY)" ]; then set_env MCP_KEY "$(openssl rand -hex 32)"; fi
set_env CONNECTOR_HOST "$HOST"

# 6. Firewall nur anpassen, falls eine aktiv ist
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi

systemctl restart trading-analyse
systemctl enable -q caddy
systemctl reload-or-restart caddy

# 7. Prüfen: ohne Schlüssel muss 401 kommen
echo "-> Warte auf das HTTPS-Zertifikat (kann eine Minute dauern) ..."
CODE=000
for _ in $(seq 1 30); do
  CODE=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$HOST/mcp" || true)
  [ "$CODE" = "401" ] && break
  sleep 3
done
if [ "$CODE" = "401" ]; then
  echo "✅ Connector läuft und ist geschützt."
  show
else
  echo "❌ Noch nicht erreichbar (Antwort: $CODE). Letzte Meldungen von Caddy:"
  journalctl -u caddy -n 12 --no-pager
  exit 1
fi
