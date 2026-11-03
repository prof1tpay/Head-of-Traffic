import { z } from "zod";

/**
 * Белый список типов действий над устройством.
 * Произвольного shell здесь нет и не будет: чего нет в схеме, того Gate не пропустит.
 */
export const DeviceId = z.string().min(1).max(64);

const base = { deviceId: DeviceId };

export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("reconnect"), ...base }),
  z.object({ type: z.literal("restart_app"), ...base, packageName: z.string().regex(/^[a-zA-Z0-9_.]+$/).max(255) }),
  z.object({ type: z.literal("reboot"), ...base }),
  z.object({
    type: z.literal("input"),
    ...base,
    input: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("tap"), x: z.number().int().nonnegative(), y: z.number().int().nonnegative() }),
      z.object({
        kind: z.literal("swipe"),
        x1: z.number().int().nonnegative(), y1: z.number().int().nonnegative(),
        x2: z.number().int().nonnegative(), y2: z.number().int().nonnegative(),
        durationMs: z.number().int().min(1).max(10_000),
      }),
      z.object({ kind: z.literal("text"), text: z.string().max(1000) }),
      z.object({ kind: z.literal("key"), keycode: z.number().int().min(0).max(400) }),
    ]),
  }),
  z.object({ type: z.literal("install_apk"), ...base, apkSha256: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ type: z.literal("update_apk"), ...base, apkSha256: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ type: z.literal("open_play_store_page"), ...base, packageName: z.string().regex(/^[a-zA-Z0-9_.]+$/).max(255) }),
  z.object({ type: z.literal("run_script"), deviceIds: z.array(DeviceId).min(1).max(500), scriptId: z.string().min(1) }),
  z.object({ type: z.literal("screenshot"), ...base }),
  z.object({ type: z.literal("factory_reset"), ...base }),
  z.object({ type: z.literal("wipe_data"), ...base, packageName: z.string().regex(/^[a-zA-Z0-9_.]+$/).max(255) }),
]);

export type Action = z.infer<typeof ActionSchema>;
export type ActionType = Action["type"];

/** Кто инициирует действие. chief = агент Шеф, runbook = детерминированный код, script = Script Engine. */
export const ActorKind = z.enum(["owner", "operator", "chief", "runbook", "script"]);
export type ActorKind = z.infer<typeof ActorKind>;

export const ActorSchema = z.object({ kind: ActorKind, id: z.string().min(1) });
export type Actor = z.infer<typeof ActorSchema>;

/** Устройства, которых касается действие. */
export function targetsOf(action: Action): string[] {
  return action.type === "run_script" ? action.deviceIds : [action.deviceId];
}
