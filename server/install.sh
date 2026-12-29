#!/usr/bin/env bash
# Installiert oder aktualisiert den Trading-Analyse-Server.
# Aufruf auf dem Server (als root):
#   bash <(curl -fsSL https://raw.githubusercontent.com/faebsle/Trading-Analyse-Website/main/server/install.sh)
set -euo pipefail

REPO="https://github.com/faebsle/Trading-Analyse-Website.git"
DIR="/opt/trading-analyse"
USER_NAME="tradinganalyse"

echo "== Trading Analyse – Installation =="
[ "$(id -u)" -eq 0 ] || { echo "Bitte als root ausführen."; exit 1; }

# 1. Node.js (mindestens Version 18)
need_node=1
if command -v node >/dev/null 2>&1; then
  v=$(node -p 'process.versions.node.split(".")[0]')
  [ "$v" -ge 18 ] && need_node=0
fi
if [ "$need_node" -eq 1 ]; then
  echo "-> Installiere Node.js 22 ..."
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg git >/dev/null
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
command -v git >/dev/null 2>&1 || apt-get install -y -qq git >/dev/null
echo "-> Node.js $(node -v)"

# 2. Eigener Benutzer ohne Login
id "$USER_NAME" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$USER_NAME"

# 3. Code holen bzw. aktualisieren
if [ -d "$DIR/.git" ]; then
  echo "-> Aktualisiere Code ..."
  git -C "$DIR" pull -q --ff-only
else
  echo "-> Lade Code von GitHub ..."
  git clone -q --depth 1 "$REPO" "$DIR"
fi
mkdir -p "$DIR/server/data"

# 4. Einstellungen (.env) – der Token wird nur hier auf dem Server gespeichert
ENV_FILE="$DIR/server/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo
  echo "Füge jetzt deinen Telegram-Token von @BotFather ein und drücke Enter."
  echo "(Die Eingabe wird aus Sicherheitsgründen nicht angezeigt.)"
  while true; do
    read -rsp "Telegram-Token: " TOKEN < /dev/tty
    echo
    TOKEN="${TOKEN//[[:space:]]/}"
    [[ "$TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] && break
    echo "Das sieht nicht wie ein Token aus (Beispiel: 123456789:AAF...). Bitte nochmal einfügen."
  done
  (umask 077; sed "s|^TELEGRAM_TOKEN=.*|TELEGRAM_TOKEN=${TOKEN}|" "$DIR/server/.env.example" > "$ENV_FILE")
fi
chown -R "$USER_NAME":"$USER_NAME" "$DIR/server/data"
chown root:"$USER_NAME" "$ENV_FILE"
chmod 640 "$ENV_FILE"

# 5. Als Dienst einrichten (startet automatisch, auch nach Neustart)
cp "$DIR/server/trading-analyse.service" /etc/systemd/system/trading-analyse.service
systemctl daemon-reload
systemctl enable -q trading-analyse
systemctl restart trading-analyse
sleep 3

echo
if systemctl is-active -q trading-analyse; then
  echo "✅ Läuft! Öffne jetzt deinen Bot in Telegram und schicke /start."
else
  echo "❌ Start fehlgeschlagen. Letzte Meldungen:"
fi
journalctl -u trading-analyse -n 8 --no-pager

# 6. Claude-Connector. Klappt das nicht, laufen Scanner und Alarme trotzdem weiter.
echo
bash "$DIR/server/connector.sh" || echo "Hinweis: Der Connector ist noch nicht fertig. Der Scanner ist davon nicht betroffen."
