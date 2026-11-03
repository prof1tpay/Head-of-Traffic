/** Тонкая обёртка над API. Все запросы — через прокси /api (тот же origin, cookie сессии SameSite=Strict). */
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: init.body === undefined ? {} : { "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error ?? `HTTP ${r.status}`);
  return data as T;
}

export async function uploadApk(file: File) {
  const r = await fetch("/api/v1/apks", {
    method: "POST",
    headers: { "content-type": "application/octet-stream", "x-pfo-upload": "1", "x-file-name": encodeURIComponent(file.name).slice(0, 120) },
    body: file,
    credentials: "same-origin",
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data.error ?? `HTTP ${r.status}`);
  return data;
}

export interface Me { id: string; username: string; role: "owner" | "operator" }

export interface Device {
  id: string; serial: string; name: string | null; state: string; stateReason: string; stateChangedAt: string;
  adbState: string | null; lastSeen: string | null; model: string | null; android: string | null; tags: string[];
  groups: { id: string; name: string }[];
  watchedPackages: string[];
  openIncidents: number;
  telemetry: { snapshot: { batteryPct: number | null; charging: boolean | null; tempC: number | null; net: string | null; memFreeMb: number | null; diskFreeMb: number | null; appsMissing: string[] | null } };
}

export interface IncidentRow {
  id: string; device_id: string | null; device_name: string | null; host_id: string | null; rule: string; severity: "low" | "medium" | "high";
  status: "open" | "resolved"; title: string; occurrences: number; first_seen: string; last_seen: string;
  resolved_at: string | null; resolved_by: string | null; resolution: string | null;
}

export interface Switch { name: string; label: string; active: boolean; changed_by: string | null; changed_at: string; reason: string | null }

export const SEVERITY_LABEL: Record<string, string> = { high: "высокий", medium: "средний", low: "низкий" };
export const SEVERITY_TONE: Record<string, string> = { high: "error", medium: "warn", low: "muted" };
export const RUNBOOK_LABEL: Record<string, string> = { reconnect: "Переподключение", app_restart: "Перезапуск приложения", reboot: "Перезагрузка" };

export interface ActionRow {
  id: string; type: string; device_ids: string[]; params: any; actor: string; decision: string; reason: string;
  status: string; requires_totp: boolean; created_at: string; updated_at: string; result: { detail?: string; serverMs?: number } | null;
}

export interface Apk { sha256: string; package: string; version_code: number | null; version_name: string | null; size: number; signature: string; file_name: string; created_at: string }

export const STATE_LABEL: Record<string, string> = {
  discovered: "обнаружен", unauthorized: "ждёт разрешения USB", pending_enroll: "ожидает добавления", online: "online",
  degraded: "проблемы", offline: "offline", incident: "инцидент", maintenance: "обслуживание", retired: "выведен",
};
export const STATE_TONE: Record<string, string> = {
  online: "ok", degraded: "warn", offline: "error", incident: "error", maintenance: "muted", pending_enroll: "info",
  unauthorized: "warn", discovered: "muted", retired: "muted",
};

export const ACTION_LABEL: Record<string, string> = {
  reconnect: "Переподключить", restart_app: "Перезапуск приложения", reboot: "Перезагрузка", input: "Ввод",
  install_apk: "Установка APK", update_apk: "Обновление APK", open_play_store_page: "Страница Play", run_script: "Скрипт",
  screenshot: "Скриншот в досье", collect_logs: "Логи в досье", factory_reset: "Сброс к заводским", wipe_data: "Очистка данных приложения",
};

export const ago = (iso: string | null) => {
  if (!iso) return "—";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${s} с назад`;
  if (s < 3600) return `${Math.round(s / 60)} мин назад`;
  return `${Math.round(s / 3600)} ч назад`;
};

export interface SecretMeta { id: string; kind: string; label: string; updatedAt: string; lastRevealedAt: string | null; revealCount: number }
export interface Account {
  id: string; platform: string; handle: string; display_name: string; device_id: string | null; device_name: string | null;
  sim_id: string | null; sim_msisdn: string | null; status: string; notes: string; created_at: string; updated_at: string; secrets: SecretMeta[];
}
export interface Sim {
  id: string; msisdn: string | null; iccid: string | null; operator: string; device_id: string | null; device_name: string | null;
  slot: 1 | 2 | null; status: string; notes: string; accounts: number; secrets: SecretMeta[];
}

export const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", facebook: "Facebook", google: "Google", telegram: "Telegram", other: "Другое" };
export const ACCOUNT_STATUS_LABEL: Record<string, string> = { active: "активен", paused: "на паузе", restricted: "ограничен платформой", banned: "заблокирован", retired: "выведен" };
export const ACCOUNT_STATUS_TONE: Record<string, string> = { active: "ok", paused: "muted", restricted: "warn", banned: "error", retired: "muted" };
export const SIM_STATUS_LABEL: Record<string, string> = { active: "активна", inactive: "не активна", blocked: "заблокирована", retired: "выведена" };
export const SECRET_KIND_LABEL: Record<string, string> = { password: "Пароль", totp_seed: "Ключ 2FA", backup_codes: "Резервные коды", pin: "PIN", puk: "PUK", api_key: "Ключ API", other: "Другое" };
