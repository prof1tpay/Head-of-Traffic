import type pg from "pg";

export async function appendEvent(
  db: pg.Pool | pg.PoolClient,
  e: { actor: string; type: string; payload?: unknown; audit?: boolean },
): Promise<void> {
  await db.query(`INSERT INTO event(actor, type, payload, is_audit) VALUES ($1,$2,$3,$4)`, [
    e.actor, e.type, JSON.stringify(e.payload ?? {}), e.audit ?? false,
  ]);
}
