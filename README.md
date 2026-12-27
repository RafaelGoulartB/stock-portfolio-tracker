<h1 align="center">Portfolio Tracker</h1>

<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?style=flat&logo=node.js&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?style=flat&logo=react&logoColor=white" />
  <img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-4169e1?style=flat&logo=postgresql&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat&logo=typescript&logoColor=white" />
</p>

<p align="center">
  Track investments, understand portfolio performance, and plan new contributions in one browser-based dashboard.
</p>

Portfolio Tracker records investment transactions and turns them into positions, allocation views, performance summaries, and contribution suggestions. It supports Brazilian and US assets in one account, while keeping each asset's native currency and every calculation traceable to the transaction ledger.

## Explore a portfolio

- **Positions:** review market value, average cost, open results, and the mix of Brazilian and US assets.
- **Allocation** — Set targets by asset or resize a class proportionally. Test hypothetical losses in money and compare the effect on existing and planned weights before saving.
- **Quarterly reviews** — Filter holdings and watch-only assets, order upcoming reports by date, check the evidence against your thesis and keep a follow-up for next quarter.
- **Contribution planning** — Enter new money. The planner fills the lowest ratios to target within asset and class budgets. Unassigned weight belongs to cash, including liquid investments such as Tesouro Selic. Review pauses and compare an optional purchase cap. Reusing existing cash requires entering a maximum to use or a minimum to keep for this deposit. The cash target still applies. For new USD purchases funded in BRL, you can replace the estimated conversion cost with your broker’s all-in percentage. The app never places a trade.
- **Performance** — Choose an opening close after a batch import. Keep the original cost basis and measure subsequent returns and benchmarks from that date. Check which closes are estimated before comparing.
- **Overview** — Track the remaining monthly amount in the goal currency. Confirm broker costs and cash movements, then compare the estimate to the actual net deposits on a statement. Daily changes are optional.
- **Goals** — Compare a savings pause or a different contribution with the saved plan. Test withdrawals under the same loss at the beginning and end of retirement. These are illustrations in today's money with no guarantee of future results.

[How the planner works and what was tested](tasks/plan-contribution-score.md) · [Goal assumptions and limits](tasks/plan-goals.md)

### Allocation targets and quarterly reviews

<p align="center">
  <a href="assets/screenshots/allocation-table.png"><img src="assets/screenshots/allocation-table.png" width="100%" alt="Allocation table comparing target and current weights, how full each target is, market values, and quarterly grades" /></a>
</p>

### Portfolio overview and contribution planning

<table>
  <tr>
    <th width="50%">Portfolio overview</th>
    <th width="50%">Contribute</th>
  </tr>
  <tr>
    <td><a href="assets/screenshots/positions-overview.png"><img src="assets/screenshots/positions-overview.png" width="100%" alt="Portfolio positions with market value, invested cost, open result, and allocation grouped by Brazilian stocks, US stocks, and cash" /></a></td>
    <td><a href="assets/screenshots/contribution-plan.png"><img src="assets/screenshots/contribution-plan.png" width="100%" alt="Contribute page splitting R$ 10,000 across the four emptiest targets, with a summary and an asset waiting for confirmation" /></a></td>
  </tr>
</table>

## Record and review investments

- **Transaction ledger:** record buys and sells for stocks, ETFs, REITs, fixed income, crypto, and other supported assets. Holdings and realized results are derived from transaction history using moving average cost.
- **Broker notes:** import PDF notes from Inter DTVM (B3) and the Apex Clearing and DriveWealth confirmations of Inter's US account. Each note must reconcile with its own totals before its trades are recorded, costs are apportioned to its trades, and its trades can only be removed by deleting the note.
- **Asset research:** set allocation targets and quarterly grades, notes, fair values, and watch-next reminders. Watch-only assets can be tracked without recording a position.
- **Portfolio tools:** explore performance and daily results, review dividends, filter detailed positions, and discover assets through the allocation finder.
- **Multiple currencies:** keep each ticker in its native BRL or USD currency and consolidate the portfolio into the selected display currency with an explicit exchange rate.

## Your data

Account data is stored in PostgreSQL and isolated by authenticated user. Passwords are hashed with scrypt, session cookies contain a random token whose SHA-256 hash is stored by the API, and sessions expire after 30 days. Portfolio backups are account-scoped and never include passwords or sessions.

Money, prices, quantities, rates, percentages, and grades are stored as PostgreSQL `numeric(22, 8)`. Decimal values cross the API as strings; presentation formatting does not change stored values. Quote and FX providers can fail independently, so missing or stale market data remains distinct from a real zero price.

Checklist cash movements and statement corrections require migrations `0020` and `0021`. Use the normal ordered migrations before running this version against a development database. Backup v16 includes both kinds of record. [Backup compatibility and restore behavior](tasks/plan-data-backup.md).

## Market data

Yahoo Finance provides quotes and income data without configuration. Frankfurter is the default source for USD/BRL rates, with BCB PTAX and a manual rate also available. Each trade stores the BCB PTAX of its trade date, so cross-currency cost basis and realized results keep the FX of each purchase; trades without a published rate can be filled later from Transactions. Set `ALPHA_VANTAGE_API_KEY` in `.env` to enrich US dividend data; Yahoo remains the fallback provider.

## Run locally

Use Node.js 24, pnpm, and Docker with PostgreSQL 16. Development reads the local database connection from `.env.development.local`.

```bash
pnpm install
cp .env.example .env.development.local
docker compose up -d
pnpm dev
```

The development command applies pending migrations, then starts the API and web app with hot reload.

- Web app: http://localhost:5173
- API health: http://127.0.0.1:3001/health

## Development

The web app is a React 19 and Vite single-page application. The API uses Hono, tRPC, Drizzle, and PostgreSQL. Shared request and response schemas live in `packages/shared`; portfolio calculations live in `apps/api/src/domain`.

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @portifolio-tracker/web i18n:extract
pnpm --filter @portifolio-tracker/web i18n:compile
```

The interface supports English and Brazilian Portuguese. See [AGENTS.md](AGENTS.md) for domain invariants, localization rules, and contribution guidance.
