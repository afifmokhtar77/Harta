# Harta

A personal tracker for gold, silver, crypto and funds in Malaysia, valued at the price a dealer would actually pay you (buyback), with the source and time of every price shown.

## How it works

- **The app** (`index.html`, `style.css`, `app.js`) runs on GitHub Pages and can be added to your phone's home screen.
- **Your holdings stay on your phone** (browser storage). They are never in this repo. Use the Backup tab to export JSON or CSV.
- **Prices** are fetched once a day at 8:00 AM Malaysia time by a GitHub Action (`.github/workflows/fetch-prices.yml`) that runs `fetch-prices.js` and saves `prices.json`. If a source fails, the last good price is kept and marked stale.

## Price sources

| Price | Source |
|---|---|
| Gold 999 buyback and sell (values PG, GAP, BGD) | [publicgold.com.my](https://publicgold.com.my/) |
| Non-PG 999 buyback, silver 100g bar | [publicgold.com.my](https://publicgold.com.my/) |
| Maybank MIGA-i gold, MSIA silver | [Maybank gold and silver rates](https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page) |
| BTC, ETH, SOL, XRP (bid) | [Luno public API](https://api.luno.com/api/1/tickers) |
| Versa Cash (AHAM Enhanced Deposit Fund price) | [FIMM daily prices](https://www.fimm.com.my/report/dailyprice.php) |
| World spot gold (comparison only) | gold-api.com and open.er-api.com |

Bursa Gold Dinar, Wahed, cash and stocks have no public price feed; you type those values in the app.

## Run the price fetcher by hand

Actions tab → **Fetch prices** → **Run workflow**. Or locally with Node 20: `node fetch-prices.js`.

## Design

Built with the [Hallmark](https://github.com/Nutlope/hallmark) design skill (MIT licence, copied in `.claude/skills/hallmark/` with its licence).
