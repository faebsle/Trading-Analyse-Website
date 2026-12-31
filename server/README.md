# Server (Phase 5): Scanner rund um die Uhr + Trade-Ideen per Telegram

Läuft auf dem Hetzner-Server, prüft jede Minute alle Bitget-USDT-Futures und schickt geprüfte Trade-Ideen an deinen Telegram-Bot.

## Installieren / Aktualisieren
Auf dem Server als `root` einfügen:

```
bash <(curl -fsSL https://raw.githubusercontent.com/faebsle/Trading-Analyse-Website/main/server/install.sh)
```

Beim ersten Mal fragt das Skript nach dem Telegram-Token. Danach im Bot `/start` schicken.
Derselbe Befehl aktualisiert später auf die neueste Version.

## Trade-Ideen
Der Bot meldet sich nur, wenn ein Coin alle Prüfungen besteht. Jede Nachricht enthält Einstieg, Stop, Ziel und was dafür und dagegen spricht.

| Prüfung | Standard |
| --- | --- |
| Groß genug | mind. 15 Mio. $ Volumen und 5 Mio. $ Open Interest, keine Aktien/Rohstoffe |
| Bewegung mit neuem Geld | Kurs ±2 % und Open Interest +3 % in 1 Stunde |
| Nicht zu spät | höchstens 35 % Bewegung in 24h, nicht überhitzt, nicht weit weg von der EMA 20 |
| Mit dem Trend | Kurs auf der richtigen Seite der EMA 50 (1h) |
| Vernünftiger Stop | höchstens 8 % entfernt (2 × durchschnittliche Stundenschwankung) |
| Mehr dafür als dagegen | mind. 2 Punkte dafür |

Einstieg ist der Bruch des Hochs/Tiefs der letzten 3 Stunden, Ziel das Doppelte des Risikos. Höchstens 6 Ideen in 24 Stunden, pro Coin eine alle 12 Stunden.
Der Bot verfolgt jede Idee weiter und meldet Einstieg und Ergebnis. `/bilanz` zeigt, ob die Regeln etwas taugen (Kurse im Minutentakt, ohne Gebühren).

`/scan` und der Claude-Connector zeigen weiterhin alle Auffälligkeiten mit den lockeren Schwellen.
Alle Werte lassen sich in `/opt/trading-analyse/server/.env` ändern (Namen siehe `.env.example`, danach `systemctl restart trading-analyse`).

## Claude-Connector (Phase 6)
`install.sh` richtet ihn gleich mit ein und zeigt am Ende Adresse und Schlüssel. In Claude: **Einstellungen → Connectors → Custom Connector hinzufügen**, Adresse eintragen, als Anmeldung **API key** wählen (Senden als `Authorization: Bearer`) und den Schlüssel einfügen.

| Werkzeug | Liefert |
| --- | --- |
| `coin_analyse` | Kurs, Funding, Open Interest, Indikatoren, Rückblick |
| `kerzen` | rohe Kerzen, 15m bis 1W |
| `scanner_liste` | alle Coins nach Filter |
| `scanner_treffer` | aktuelle Auffälligkeiten |
| `marktueberblick` | Fear & Greed, Market Cap, Dominanz |
| `onchain_daten` | Bitcoin-Netz, Stablecoins, DeFi |

- Adresse und Schlüssel nochmal anzeigen: `bash /opt/trading-analyse/server/connector.sh --zeigen`
- Neuen Schlüssel erzeugen: `bash /opt/trading-analyse/server/connector.sh --neu`

## Bot-Befehle
`/coin BTC` · `/bilanz` · `/scan` · `/status` · `/alarm BTC 100000` · `/alarme` · `/loeschen 3` · `/pause` · `/weiter`

## Nützliche Befehle auf dem Server
- Status: `systemctl status trading-analyse`
- Protokoll: `journalctl -u trading-analyse -f`
- Neu starten: `systemctl restart trading-analyse`

## Sicherheit
- Der Telegram-Token steht nur in `server/.env` auf dem Server, nie im (öffentlichen) Repository.
- Nur der Chat, der zuerst `/start` schickt, kann den Bot benutzen.
- Der Dienst läuft als eigener Benutzer ohne Login, mit Speicher- und CPU-Grenze, damit andere Programme auf dem Server nicht gestört werden.
- Nach außen ist nur `/mcp` erreichbar, per HTTPS und nur mit Schlüssel. Die Schnittstelle (`/api/...`) lauscht nur lokal.
- Der Connector kann nur Marktdaten lesen: nicht handeln, keine Alarme ändern, keine Einstellungen sehen.
