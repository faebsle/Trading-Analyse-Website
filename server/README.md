# Server (Phase 5): Scanner rund um die Uhr + Telegram-Alarme

Läuft auf dem Hetzner-Server, prüft jede Minute alle Bitget-USDT-Futures und schickt Alarme an deinen Telegram-Bot.

## Installieren / Aktualisieren
Auf dem Server als `root` einfügen:

```
bash <(curl -fsSL https://raw.githubusercontent.com/faebsle/Trading-Analyse-Website/main/server/install.sh)
```

Beim ersten Mal fragt das Skript nach dem Telegram-Token. Danach im Bot `/start` schicken.
Derselbe Befehl aktualisiert später auf die neueste Version.

## Alarme
| Alarm | Wann |
| --- | --- |
| 🔥 Squeeze-Kandidat | Funding negativ, Kurs +2 % und Open Interest +3 % in 1 Stunde |
| 📈 Open Interest springt | OI ändert sich um 8 % in 1 Stunde |
| ⚡ Starke Kursbewegung | Kurs ändert sich um 5 % in 1 Stunde |
| 🌡️ Funding überhitzt | Funding ≥ 0,08 % |
| ⏰ Preis-Alarm | selbst gesetzt mit `/alarm BTC 100000` |

Nur Coins mit mindestens 10 Mio. $ Volumen. Derselbe Alarm kommt pro Coin höchstens alle 4 Stunden.
Alle Schwellen lassen sich in `/opt/trading-analyse/server/.env` ändern (danach `systemctl restart trading-analyse`).

## Bot-Befehle
`/status` · `/scan` · `/coin BTC` · `/alarm BTC 100000` · `/alarme` · `/loeschen 3` · `/pause` · `/weiter`

## Nützliche Befehle auf dem Server
- Status: `systemctl status trading-analyse`
- Protokoll: `journalctl -u trading-analyse -f`
- Neu starten: `systemctl restart trading-analyse`

## Sicherheit
- Der Telegram-Token steht nur in `server/.env` auf dem Server, nie im (öffentlichen) Repository.
- Nur der Chat, der zuerst `/start` schickt, kann den Bot benutzen.
- Der Dienst läuft als eigener Benutzer ohne Login, mit Speicher- und CPU-Grenze, damit andere Programme auf dem Server nicht gestört werden.
- Die Schnittstelle (`/api/...`) lauscht nur lokal; nach außen kommt sie erst mit HTTPS (Caddy) beim Claude-Connector.
