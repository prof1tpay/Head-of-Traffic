import { randomUUID } from "node:crypto";
import { ActionSchema, canApprove, evaluate, signAction, targetsOf, type Action, type Actor, type SignedAction } from "@pfo/shared";
import type pg from "pg";
import { appendEvent } from "./events.js";

export interface SubmitResult { id: string; decision: "allow" | "needs_approval" | "deny"; reason: string; status: string }

const actorStr = (a: Actor) => `${a.kind}:${a.id}`;

/**
 * Единственный путь действия к устройству. Решение и запись — в одной транзакции под advisory lock
 * по каждому устройству, чтобы два параллельных запроса не обошли лимит частоты.
 */
export async function submitAction(db: pg.Pool, raw: unknown, actor: Actor): Promise<SubmitResult> {
  const parsed = ActionSchema.safeParse(raw);
  if (!parsed.success) {
    await appendEvent(db, { actor: actorStr(actor), type: "gate.invalid", payload: { raw }, audit: true });
    return { id: "", decision: "deny", reason: "invalid action", status: "denied" };
  }
  const action: Action = parsed.data;
  const devices = [...new Set(targetsOf(action))].sort();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const d of devices) await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [d]);
    const { rows } = await client.query<{ type: Action["type"]; device_id: string; at: Date }>(
      `SELECT a.type, d AS device_id, a.created_at AS at FROM action a, unnest(a.device_ids) d
        WHERE a.created_at > now() - interval '1 hour' AND a.type=$1 AND d = ANY($2)
          AND a.status NOT IN ('denied','rejected')`,
      [action.type, devices],
    );
    const history = rows.map((r) => ({ type: r.type, deviceId: r.device_id, at: r.at.getTime() }));
    const d = evaluate(action, actor, history, Date.now());
    const status = d.decision === "allow" ? "queued" : d.decision === "needs_approval" ? "awaiting_approval" : "denied";
    const id = randomUUID();
    await client.query(
      `INSERT INTO action(id, type, device_id, device_ids, params, actor, decision, reason, status, requires_totp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, action.type, devices.length === 1 ? devices[0] : null, devices, JSON.stringify(action), actorStr(actor),
       d.decision, d.reason, status, d.decision === "needs_approval" && d.requiresTotp],
    );
    await appendEvent(client, { actor: actorStr(actor), type: `gate.${d.decision}`, payload: { id, action, reason: d.reason }, audit: true });
    await client.query("COMMIT");
    return { id, decision: d.decision, reason: d.reason, status };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

export type ApproveResult = { ok: true; status: string } | { ok: false; code: 400 | 403 | 404 | 409; reason: string };

/** Решение человека по действию. totpOk проверяется снаружи (в роуте), здесь только факт. */
export async function decideAction(
  db: pg.Pool, id: string, approver: Actor & { userId: string }, decision: "approved" | "rejected", totpOk: boolean,
): Promise<ApproveResult> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`SELECT params, status, requires_totp, actor FROM action WHERE id=$1 FOR UPDATE`, [id]);
    const row = rows[0];
    if (!row) { await client.query("ROLLBACK"); return { ok: false, code: 404, reason: "not found" }; }
    if (row.status !== "awaiting_approval") { await client.query("ROLLBACK"); return { ok: false, code: 409, reason: `status is ${row.status}` }; }
    const action = ActionSchema.parse(row.params);
    if (decision === "approved") {
      if (!canApprove(action, approver)) { await client.query("ROLLBACK"); return { ok: false, code: 403, reason: "not allowed to approve" }; }
      if (row.requires_totp && !totpOk) { await client.query("ROLLBACK"); return { ok: false, code: 403, reason: "totp required" }; }
    }
    const status = decision === "approved" ? "queued" : "rejected";
    await client.query(`UPDATE action SET status=$2, updated_at=now() WHERE id=$1`, [id, status]);
    await client.query(`INSERT INTO approval(action_id, decided_by, decision) VALUES ($1,$2,$3)`, [id, approver.userId, decision]);
    await appendEvent(client, { actor: actorStr(approver), type: `gate.${decision}`, payload: { id }, audit: true });
    await client.query("COMMIT");
    return { ok: true, status };
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Агент забирает очередь. Конверт подписывается в момент выдачи (TTL 60 с), поэтому
 * долго лежавшее в очереди действие всё равно приходит свежим, а перехваченный конверт быстро протухает.
 */
export async function dispatchQueued(db: pg.Pool, gatePrivateKey: string, limit = 20): Promise<SignedAction[]> {
  const { rows } = await db.query(
    `UPDATE action SET status='sent', updated_at=now()
      WHERE id IN (SELECT id FROM action WHERE status='queued' ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING id, params`,
    [limit],
  );
  return rows.map((r) => signAction(ActionSchema.parse(r.params), gatePrivateKey, Date.now(), r.id));
}

export async function recordResult(db: pg.Pool, id: string, hostId: string, ok: boolean, detail: string) {
  const res = await db.query(
    `UPDATE action SET status=$2, result=$3, updated_at=now() WHERE id=$1 AND status='sent'`,
    [id, ok ? "done" : "failed", JSON.stringify({ detail: detail.slice(0, 2000) })],
  );
  if (res.rowCount) await appendEvent(db, { actor: `agent:${hostId}`, type: ok ? "action.done" : "action.failed", payload: { id, detail: detail.slice(0, 500) }, audit: true });
  return res.rowCount === 1;
}
