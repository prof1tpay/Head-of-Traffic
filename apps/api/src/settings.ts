import type pg from "pg";
import { z } from "zod";
import type { User } from "./auth.js";
import { appendEvent } from "./events.js";

/** Настройки системы в Postgres. Секреты (ключи API, токен бота) здесь не хранятся — только в хранилище (M5). */

const Price = z.object({ in: z.number().min(0).max(1000), out: z.number().min(0).max(1000) });
export const Provider = z.object({
  name: z.string().regex(/^[a-z0-9_-]{2,32}$/),
  baseUrl: z.string().url().max(200),
  models: z.object({ fast: z.string().min(1).max(100), pro: z.string().min(1).max(100) }),
  /** Имена системных секретов (owner_id в хранилище) по порядку: основной ключ, резервный. */
  keys: z.array(z.string().regex(/^[a-z0-9_.:-]{2,64}$/)).min(1).max(3),
  /** USD за 1M токенов по моделям. */
  prices: z.record(Price),
});
export type Provider = z.infer<typeof Provider>;

export const LlmSettings = z.object({
  providers: z.array(Provider).min(1).max(3),
  monthlyBudgetUsd: z.number().min(0).max(10_000),
  maxInputTokens: z.number().int().min(1_000).max(200_000),
  maxOutputTokens: z.number().int().min(100).max(8_000),
  timeoutMs: z.number().int().min(5_000).max(180_000),
});
export type LlmSettings = z.infer<typeof LlmSettings>;

export const ChiefSettings = z.object({
  /** Время утренней сводки по часам хоста, HH:MM. */
  summaryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  weeklyReport: z.boolean(),
  /** Номер дня недели для недельного отчёта: 1 = понедельник. */
  weeklyDay: z.number().int().min(1).max(7),
  /** Шеф сам разбирает новые инциденты (Blueprint D: правило → инцидент → Шеф → предложение → Gate). */
  autoTriage: z.boolean().default(true),
  /** Минимальная важность инцидента для автоматического разбора. */
  triageMinSeverity: z.enum(["low", "medium", "high"]).default("medium"),
  /** Не больше стольких автоматических разборов в час — защита бюджета. */
  triageMaxPerHour: z.number().int().min(0).max(60).default(6),
});
export type ChiefSettings = z.infer<typeof ChiefSettings>;

/**
 * По умолчанию (Hypothesis, правится в настройках): DeepSeek V4 через OpenAI-совместимый API.
 * Цены — осторожные (Flash — верхняя граница из Blueprint, Pro — прайс), чтобы бюджет останавливал раньше, а не позже.
 */
export const DEFAULTS = {
  llm: {
    providers: [
      {
        name: "deepseek", baseUrl: "https://api.deepseek.com", models: { fast: "deepseek-v4-flash", pro: "deepseek-v4-pro" },
        keys: ["llm:deepseek", "llm:deepseek:backup"],
        prices: { "deepseek-v4-flash": { in: 0.3, out: 1.2 }, "deepseek-v4-pro": { in: 1.74, out: 3.48 } },
      },
    ],
    monthlyBudgetUsd: 30,
    maxInputTokens: 24_000,
    maxOutputTokens: 1_500,
    timeoutMs: 60_000,
  } satisfies LlmSettings,
  chief: { summaryTime: "09:00", weeklyReport: true, weeklyDay: 1, autoTriage: true, triageMinSeverity: "medium", triageMaxPerHour: 6 } satisfies ChiefSettings,
};

type Key = keyof typeof DEFAULTS;
interface Types { llm: LlmSettings; chief: ChiefSettings }
const SCHEMA = { llm: LlmSettings, chief: ChiefSettings } as const;

export async function getSetting<K extends Key>(db: pg.Pool | pg.PoolClient, key: K): Promise<Types[K]> {
  const { rows } = await db.query(`SELECT value FROM setting WHERE key=$1`, [key]);
  if (!rows[0]) return DEFAULTS[key] as Types[K];
  const parsed = SCHEMA[key].safeParse(rows[0].value);
  return (parsed.success ? parsed.data : DEFAULTS[key]) as Types[K];
}

export async function putSetting<K extends Key>(db: pg.Pool, key: K, value: unknown, u: User) {
  const parsed = SCHEMA[key].safeParse(value);
  if (!parsed.success) return { ok: false as const, reason: parsed.error.issues[0]?.message ?? "bad settings" };
  await db.query(
    `INSERT INTO setting(key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [key, JSON.stringify(parsed.data), `${u.role}:${u.id}`],
  );
  await appendEvent(db, { actor: `${u.role}:${u.id}`, type: "settings.changed", payload: { key }, audit: true });
  return { ok: true as const };
}

/** Простое значение (курсор Telegram и т.п.) без схемы. */
export async function getRaw(db: pg.Pool, key: string) {
  return (await db.query(`SELECT value FROM setting WHERE key=$1`, [key])).rows[0]?.value ?? null;
}
export async function putRaw(db: pg.Pool, key: string, value: unknown) {
  await db.query(`INSERT INTO setting(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [key, JSON.stringify(value)]);
}
