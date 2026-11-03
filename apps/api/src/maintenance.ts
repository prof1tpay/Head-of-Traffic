import type pg from "pg";
import { sweepSilentHosts } from "./devices.js";
import { expireActions } from "./gate.js";

interface Log { error(obj: unknown, msg?: string): void; info(obj: unknown, msg?: string): void }

/**
 * Фоновые задачи API. Всё идемпотентно: перезапуск или двойной вызов ничего не ломает.
 * - каждые 10 с: хосты, замолчавшие > 45 с → их устройства offline; устаревшие действия → failed;
 * - раз в час: партиции телеметрии на ближайшие дни;
 * - раз в 6 ч: ретенция журнала (30 дней / аудит 1 год) и телеметрии (30 дней сырых → часовые агрегаты).
 */
export async function startMaintenance(db: pg.Pool, log: Log) {
  const guard = (name: string, fn: () => Promise<unknown>) => async () => {
    try { await fn(); } catch (e) { log.error({ err: e }, `maintenance ${name} failed`); }
  };
  const partitions = guard("partitions", () => db.query(`SELECT telemetry_ensure_partitions()`));
  const sweep = guard("sweep", async () => { await sweepSilentHosts(db); await expireActions(db); });
  const retention = guard("retention", async () => {
    const ev = await db.query(`SELECT run_retention() AS n`);
    const tl = await db.query(`SELECT telemetry_retention() AS n`);
    log.info({ events: ev.rows[0].n, telemetryPartitions: tl.rows[0].n }, "retention done");
  });

  await partitions();
  await retention();
  const timers = [setInterval(sweep, 10_000), setInterval(partitions, 3_600_000), setInterval(retention, 6 * 3_600_000)];
  return () => timers.forEach(clearInterval);
}
