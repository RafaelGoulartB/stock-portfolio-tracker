import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, sql } from "../db";
import {
  cashBalances,
  cashMovements,
  contributionAdjustments,
  users,
} from "../db/schema";
import { BACKUP_MEDIA_TYPE } from "../lib/data-backup";
import { createSession, SESSION_COOKIE } from "../lib/session";
import type { Context } from "../trpc/context";
import { dataRouter } from "../trpc/routers/data";
import { dataBackupRoutes } from "./data-backup";

describe.runIf(process.env.RUN_DB_INTEGRATION_TESTS === "true")(
  "cash movements and contribution adjustments in portable backups",
  () => {
    afterAll(async () => {
      await sql.end({ timeout: 5 });
    });
    it("restores operation IDs into another account without replaying cash or exporting authentication data", async () => {
      const ids = [randomUUID(), randomUUID()];
      const [owner, copy] = await db
        .insert(users)
        .values(
          ids.map((id) => ({
            id,
            email: `${id}@example.invalid`,
            passwordHash: "unused-hash",
          })),
        )
        .returning({ id: users.id, email: users.email });
      if (!owner || !copy) throw Error("Failed to create test accounts");
      try {
        const operationId = randomUUID();
        await db.insert(cashBalances).values([
          { userId: owner.id, amount: "314.15123456" },
          { userId: copy.id, amount: "999" },
        ]);
        await db.insert(cashMovements).values([
          {
            userId: owner.id,
            operationId,
            amountBrl: "-20",
            usdBrlRate: "5",
            appliedOn: "2026-06-25",
          },
          {
            userId: owner.id,
            operationId: randomUUID(),
            amountBrl: "55",
            appliedOn: "2026-06-25",
            reversedAt: new Date(),
          },
        ]);
        const revision = randomUUID();
        await db.insert(contributionAdjustments).values([
          {
            userId: owner.id,
            month: "2026-06",
            revision,
            currency: "USD",
            amount: "-123.45",
            usdBrlRate: "5.01234567",
            note: "Imported opening balance",
          },
          { userId: copy.id, month: "2026-05", currency: "BRL", amount: "30" },
        ]);
        const source = await createSession(owner.id);
        const destination = await createSession(copy.id);
        const exported = await dataBackupRoutes.request("/export", {
          headers: { cookie: `${SESSION_COOKIE}=${source.token}` },
        });
        expect(exported.status).toBe(200);
        const bytes = await exported.arrayBuffer();
        const text = gunzipSync(Buffer.from(bytes)).toString();
        expect(text).toContain(operationId);
        for (const privateValue of [
          owner.id,
          copy.id,
          source.token,
          "unused-hash",
        ])
          expect(text).not.toContain(privateValue);
        const imported = await dataBackupRoutes.request("/import", {
          method: "POST",
          body: bytes,
          headers: {
            cookie: `${SESSION_COOKIE}=${destination.token}`,
            "Content-Type": BACKUP_MEDIA_TYPE,
            "X-Backup-Confirmation": "REPLACE",
          },
        });
        expect(imported.status).toBe(200);
        const caller = dataRouter.createCaller({ user: copy } as Context);
        expect(await caller.summary()).toMatchObject({
          cashMovements: 2,
          contributionAdjustments: 1,
        });
        const adjustments = await db
          .select()
          .from(contributionAdjustments)
          .where(eq(contributionAdjustments.userId, copy.id));
        expect(adjustments).toMatchObject([
          {
            month: "2026-06",
            currency: "USD",
            amount: "-123.45000000",
            usdBrlRate: "5.01234567",
            note: "Imported opening balance",
            revision,
          },
        ]);
        const [balance] = await db
          .select()
          .from(cashBalances)
          .where(eq(cashBalances.userId, copy.id));
        expect(balance?.amount).toBe("314.15123456");
        const movements = await db
          .select()
          .from(cashMovements)
          .where(eq(cashMovements.userId, copy.id));
        expect(
          movements.find((m) => m.operationId === operationId),
        ).toMatchObject({
          amountBrl: "-20.00000000",
          appliedOn: "2026-06-25",
          reversedAt: null,
        });
        expect(movements.filter((m) => m.reversedAt !== null)).toHaveLength(1);
        await caller.deleteAll({ confirmation: "DELETE" });
        expect(await caller.summary()).toMatchObject({
          cashMovements: 0,
          contributionAdjustments: 0,
        });
        expect(
          await db
            .select()
            .from(contributionAdjustments)
            .where(eq(contributionAdjustments.userId, owner.id)),
        ).toHaveLength(1);
        expect(
          await db
            .select()
            .from(cashMovements)
            .where(eq(cashMovements.userId, owner.id)),
        ).toHaveLength(2);
      } finally {
        await db.delete(users).where(inArray(users.id, ids));
      }
    });
  },
);
