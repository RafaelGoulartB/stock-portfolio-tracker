import { API_TIME_ZONE } from "@/lib/format";

/** Today where the ledger lives, `YYYY-MM-DD`, whatever the browser's zone. */
export function ledgerToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: API_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
