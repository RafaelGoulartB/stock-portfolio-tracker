import { useState } from "react";
import { newId, useContributionDraft } from "@/components/contribute/draft";

export function DraftFixture() {
  const [account, setAccount] = useState("owner");
  const { draft, store, temporary, isPending, setStatus } =
    useContributionDraft(account);
  const [answer, setAnswer] = useState("");
  const cash = draft?.cash;
  return (
    <main>
      <p data-testid="line">{cash?.id ?? "empty"}</p>
      <p data-testid="status">{cash?.status}</p>
      <p data-testid="answer">{answer}</p>
      {temporary && <p>Temporary</p>}
      <button
        type="button"
        onClick={() => setAccount(account === "owner" ? "other" : "owner")}
      >
        Switch account
      </button>
      <button
        type="button"
        onClick={() =>
          setAnswer(
            store({
              createdAt: "2026-12-22",
              displayCurrency: "BRL",
              orders: [],
              amount: "100",
              cash: { id: newId(), status: "pending", amount: "100" },
            })
              ? "started"
              : "changed",
          )
        }
      >
        Start
      </button>
      <button
        type="button"
        onClick={() => setAnswer(store(null) ? "closed" : "changed")}
      >
        Close
      </button>
      <button
        type="button"
        onClick={() => {
          if (!cash || !isPending(cash.id)) {
            setAnswer("blocked");
            return;
          }
          setStatus(cash.id, "recorded", { amount: "90", date: "2026-12-22" });
          setAnswer("confirmed");
        }}
      >
        Confirm
      </button>
    </main>
  );
}
