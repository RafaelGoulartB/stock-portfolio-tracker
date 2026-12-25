# Cash balance

## Decision

Cash is an account-owned BRL balance, separate from transactions and fixed
income. It is represented virtually when no database row exists, so every
account always has exactly one cash allocation/position with a zero default.

Cash has no allocation target. It answers to an optional **reserve goal**,
stored next to the balance as either `reserve_amount` (BRL) or
`reserve_percent` (share of the whole portfolio, cash included), never both:

- unset is not zero: the app says nothing is set aside and asks;
- below the goal, part of each contribution refills it
  (`tasks/plan-contribution-score.md`);
- above it, the surplus is shown as available and never spent silently;
- a BRL goal without a USD/BRL rate is unknown in a USD display, not zero.

A contribution adds to the balance in the database (`allocation.addCash`)
instead of writing a total. With no cash ledger to compare with, the row keeps
the id of its latest addition, which makes a repeated request harmless. That id
is transport state: it is not part of the backup.

Until 2026-12 the target was the residual `100% - sum of targets`. That made
an unfinished plan look like a wish for cash and sent whole contributions
there. Allocation targets now divide the invested money only.

The cash amount is stored as `numeric(22, 8)`. Editing it in USD converts the
display amount back to BRL with the explicit USD/BRL rate. Live portfolio
totals and weights include cash; historical snapshots do not, because this
model stores the current balance rather than a cash ledger. Performance adds
the live balance to today's totals only (portfolio value, cost basis, the
open-result percent base and a `cash` category) so they match Positions;
its monthly values, returns and drawdown stay cash-free and say so.
Fixed-income balances follow the same rule for the same reason, except that
they join today's value only, never the cost basis or a calculated return,
matching how Positions treats them; their deposits are not monthly flows.

The live cash position uses a virtual quantity of one. Its average cost,
invested cost, market price, and market value all equal the current cash
balance (converted where applicable), so its open result and return are
explicitly zero. Cash participates in the live portfolio return base with
that zero contribution; it still has no market quote or historical return.

## Acceptance criteria

- Allocation always returns one non-removable cash row.
- An account that never set a reserve has none, and its cash is unchanged.
- A reserve is an amount or a percentage, never both, and can be removed.
- Cash value is editable from Allocation and survives reloads.
- Cash is included in live Positions with equal cost and market value, yielding
  zero open result while participating in the portfolio return base.
- Cash is excluded from quote-provider calls and historical snapshots.
- Backup/export/import/delete-all include the account-owned cash balance and
  its reserve goal.
- English and Brazilian Portuguese UI catalogs contain the new copy.
- Domain/API tests cover the reserve goal, value conversion, totals, account
  scoping contract, and backup compatibility.
