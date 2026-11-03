import { Fragment, useEffect, useState } from "react";
import {
  ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, api, PLATFORM_LABEL, SECRET_KIND_LABEL, type Account, type Device, type Me, type Sim,
} from "../api";
import { SecretsPanel } from "./Secrets";

const PLATFORMS = Object.keys(PLATFORM_LABEL);
const STATUSES = Object.keys(ACCOUNT_STATUS_LABEL);

interface Form { platform: string; handle: string; displayName: string; deviceId: string; simId: string; status: string; notes: string }
const EMPTY: Form = { platform: "tiktok", handle: "", displayName: "", deviceId: "", simId: "", status: "active", notes: "" };

function AccountForm({ initial, devices, sims, onSave, onCancel, submitLabel }: {
  initial: Form; devices: Device[]; sims: Sim[]; onSave: (f: Form) => Promise<void>; onCancel?: () => void; submitLabel: string;
}) {
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="account-form" onSubmit={async (e) => { e.preventDefault(); try { await onSave(f); setMsg(""); } catch (err) { setMsg((err as Error).message); } }}>
      <label>Платформа<select value={f.platform} onChange={set("platform")}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select></label>
      <label>Логин<input value={f.handle} onChange={set("handle")} required maxLength={128} autoComplete="off" /></label>
      <label>Имя (необяз.)<input value={f.displayName} onChange={set("displayName")} maxLength={128} /></label>
      <label>Телефон<select value={f.deviceId} onChange={set("deviceId")}><option value="">— не привязан —</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serial}</option>)}</select></label>
      <label>SIM<select value={f.simId} onChange={set("simId")}><option value="">—</option>{sims.map((s) => <option key={s.id} value={s.id}>{s.msisdn ?? s.iccid ?? s.id.slice(0, 8)} {s.operator}</option>)}</select></label>
      <label>Статус<select value={f.status} onChange={set("status")}>{STATUSES.map((s) => <option key={s} value={s}>{ACCOUNT_STATUS_LABEL[s]}</option>)}</select></label>
      <label className="wide">Заметки (без паролей — для них хранилище)<textarea value={f.notes} onChange={set("notes")} maxLength={2000} rows={2} /></label>
      <div className="row wide">
        <button className="primary">{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Отмена</button>}
        {msg && <span className="error-text small">{msg}</span>}
      </div>
    </form>
  );
}

const toBody = (f: Form) => ({ ...f, deviceId: f.deviceId || null, simId: f.simId || null });

export function AccountsPage({ me }: { me: Me }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [sims, setSims] = useState<Sim[]>([]);
  const [filter, setFilter] = useState({ platform: "", status: "", device: new URLSearchParams(location.hash.split("?")[1] ?? "").get("device") ?? "", q: "" });
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const load = async () => {
    const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
    const [a, d, s] = await Promise.all([
      api<{ accounts: Account[] }>(`/v1/accounts${qs ? `?${qs}` : ""}`), api<{ devices: Device[] }>("/v1/devices"), api<{ sims: Sim[] }>("/v1/sims"),
    ]);
    setAccounts(a.accounts); setDevices(d.devices); setSims(s.sims);
  };
  useEffect(() => { void load().catch(() => {}); }, [filter]);

  const create = async (f: Form) => { await api("/v1/accounts", { body: toBody(f) }); setAdding(false); await load(); };
  const update = async (id: string, f: Form) => { await api(`/v1/accounts/${id}`, { body: toBody(f) }); await load(); };
  const remove = async (a: Account) => {
    if (!confirm(`Удалить аккаунт ${a.handle} вместе с паролями? Восстановить будет нельзя.`)) return;
    try { await api(`/v1/accounts/${a.id}/delete`, { body: {} }); setOpen(null); await load(); } catch (e) { alert((e as Error).message); }
  };

  return (
    <>
      <header className="page-head">
        <h1>Аккаунты</h1>
        <button className="primary" onClick={() => setAdding(!adding)}>{adding ? "Закрыть" : "Новый аккаунт"}</button>
      </header>
      <p className="muted small">Учёт аккаунтов, которыми вы вправе управлять. Работа в аккаунтах — вручную через экран телефона.</p>
      {adding && <section className="card"><AccountForm initial={EMPTY} devices={devices} sims={sims} onSave={create} submitLabel="Добавить" /></section>}
      <div className="row filters">
        <select aria-label="Платформа" value={filter.platform} onChange={(e) => setFilter({ ...filter, platform: e.target.value })}><option value="">все платформы</option>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
        <select aria-label="Статус" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">все статусы</option>{STATUSES.map((s) => <option key={s} value={s}>{ACCOUNT_STATUS_LABEL[s]}</option>)}</select>
        <select aria-label="Телефон" value={filter.device} onChange={(e) => setFilter({ ...filter, device: e.target.value })}><option value="">все телефоны</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serial}</option>)}</select>
        <input aria-label="Поиск" placeholder="поиск по логину" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
      </div>
      {!accounts ? <p className="muted">Загружаю…</p> : accounts.length === 0 ? <section className="card empty"><p className="muted">Аккаунтов нет.</p></section> : (
        <table className="table">
          <thead><tr><th>Платформа</th><th>Логин</th><th>Телефон</th><th>SIM</th><th>Статус</th><th>Секреты</th></tr></thead>
          <tbody>
            {accounts.map((a) => (
              <Fragment key={a.id}>
                <tr key={a.id} className="clickable" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
                  <td>{PLATFORM_LABEL[a.platform] ?? a.platform}</td>
                  <td><strong>{a.handle}</strong>{a.display_name && <div className="muted small">{a.display_name}</div>}</td>
                  <td>{a.device_id ? <a href={`#/devices/${a.device_id}`} onClick={(e) => e.stopPropagation()}>{a.device_name}</a> : <span className="muted">—</span>}</td>
                  <td className="small">{a.sim_msisdn ?? "—"}</td>
                  <td><span className={`state ${ACCOUNT_STATUS_TONE[a.status]}`}>{ACCOUNT_STATUS_LABEL[a.status]}</span></td>
                  <td className="small">{a.secrets.length ? a.secrets.map((s) => SECRET_KIND_LABEL[s.kind] ?? s.kind).join(", ") : "—"}</td>
                </tr>
                {open === a.id && (
                  <tr key={`${a.id}-edit`}>
                    <td colSpan={6} className="expanded">
                      <AccountForm
                        initial={{ platform: a.platform, handle: a.handle, displayName: a.display_name, deviceId: a.device_id ?? "", simId: a.sim_id ?? "", status: a.status, notes: a.notes }}
                        devices={devices} sims={sims} onSave={(f) => update(a.id, f)} submitLabel="Сохранить" onCancel={() => setOpen(null)}
                      />
                      <SecretsPanel ownerType="account" ownerId={a.id} secrets={a.secrets} me={me} kinds={["password", "totp_seed", "backup_codes", "other"]} onChanged={load} />
                      {me.role === "owner" && <button className="danger" onClick={() => remove(a)}>Удалить аккаунт</button>}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
