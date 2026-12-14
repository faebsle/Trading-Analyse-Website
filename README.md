# Trading Analyse Website

Persönliches Trading-Analyse-Tool: Krypto-Charts und Marktdaten aus kostenlosen Quellen.

**Stand: Phase 4** – On-Chain & DeFi (BTC-Gebühren, Mempool, Difficulty, Hashrate, Transaktionen, aktive Adressen, Stablecoins, DeFi-TVL). Dazu aus Phase 3 (Light): Scanner über alle Bitget-Futures (Squeeze-Kandidaten, Funding-Extreme, Umsatz vs. OI, Gewinner/Verlierer), Rückblick „Was passierte beim letzten Mal?“. Dazu aus Phase 2: Indikatoren (EMA 20/50, Bollinger, RSI, MACD), Signal-Ampel, Marktübersicht (Fear & Greed, Market Cap, Dominanz). Dazu aus Phase 1: Kerzenchart mit Volumen (Live-Daten von Bitget, USDT-Futures), Suche über alle Bitget-Futures-Paare, Zeiteinheiten, Watchlist, Funding-Rate, Open Interest, 24h-Volumen.

- `index.html` – Aufbau der Seite
- `style.css` – Aussehen
- `app.js` – Logik: Daten laden, Chart, Suche, Watchlist, Ampel, Marktübersicht
- `indicators.js` – Berechnung der Indikatoren
- `server/` – Phase 5: Scanner rund um die Uhr mit Telegram-Alarmen (läuft auf dem Hetzner-Server, siehe server/README.md)
- `onchain.js` – On-Chain- und DeFi-Daten (mempool.space, blockchain.com, DefiLlama)

Datenquellen: öffentliche Bitget-API, CoinGecko, alternative.me (alle ohne Schlüssel). Chart: TradingView Lightweight Charts.

> Dieses Repository ist öffentlich. Hier kommen keine Schlüssel oder Passwörter hinein.
