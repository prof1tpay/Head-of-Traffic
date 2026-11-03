import { Fragment, useEffect, useState } from "react";
import { api, SIM_STATUS_LABEL, type Device, type Me, type Sim } from "../api";
import { SecretsPanel } from "./Secrets";

interface Form { msisdn: string; iccid: string; operator: string; deviceId: string; slot: string; status: string; notes: string }
const EMPTY: Form = { msisdn: "", iccid: "", operator: "", deviceId: "", slot: "", status: "active", notes: "" };
const toBody = (f: Form) => ({ ...f, msisdn: f.msisdn || null, iccid: f.iccid || null, deviceId: f.deviceId || null, slot: f.slot ? Number(f.slot) : null });

function SimForm({ initial, devices, onSave, submitLabel }: { initial: Form; devices: Device[]; onSave: (f: Form) => Promise<void>; submitLabel: string }) {
  const [f, setF] = useState(initial);
  const [msg, setMsg] = useState("");
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="account-form" onSubmit={async (e) => { e.preventDefault(); try { await onSave(f); setMsg(""); } catch (err) { setMsg((err as Error).message); } }}>
      <label>Номер<input value={f.msisdn} onChange={set("msisdn")} placeholder="+79001234567" inputMode="tel" /></label>
      <label>ICCID (необяз.)<input value={f.iccid} onChange={set("iccid")} inputMode="numeric" /></label>
      <label>Оператор<input value={f.operator} onChange={set("operator")} maxLength={64} /></label>
      <label>Телефон<select value={f.deviceId} onChange={set("deviceId")}><option value="">— не вставлена —</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serial}</option>)}</select></label>
      <label>Слот<select value={f.slot} onChange={set("slot")}><option value="">—</option><option value="1">1</option><option value="2">2</option></select></label>
      <label>Статус<select value={f.status} onChange={set("status")}>{Object.entries(SIM_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="row wide"><button className="primary">{submitLabel}</button>{msg && <span className="error-text small">{msg}</span>}</div>
    </form>
  );
}

export function SimsPage({ me }: { me: Me }) {
  const [sims, setSims] = useState<Sim[] | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const load = async () => {
    const [s, d] = await Promise.all([api<{ sims: Sim[] }>("/v1/sims"), api<{ devices: Device[] }>("/v1/devices")]);
    setSims(s.sims); setDevices(d.devices);
  };
  useEffect(() => { void load().catch(() => {}); }, []);
  return (
    <>
      <header className="page-head"><h1>SIM</h1><button className="primary" onClick={() => setAdding(!adding)}>{adding ? "Закрыть" : "Новая SIM"}</button></header>
      {adding && <section className="card"><SimForm initial={EMPTY} devices={devices} submitLabel="Добавить" onSave={async (f) => { await api("/v1/sims", { body: toBody(f) }); setAdding(false); await load(); }} /></section>}
      {!sims ? <p className="muted">Загружаю…</p> : sims.length === 0 ? <section className="card empty"><p className="muted">SIM-карт нет.</p></section> : (
        <table className="table">
          <thead><tr><th>Номер</th><th>Оператор</th><th>Телефон</th><th>Статус</th><th>Аккаунтов</th></tr></thead>
          <tbody>
            {sims.map((s) => (
              <Fragment key={s.id}>
                <tr key={s.id} className="clickable" onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <td><strong>{s.msisdn ?? "—"}</strong>{s.iccid && <div className="muted small mono">{s.iccid}</div>}</td>
                  <td>{s.operator || "—"}</td>
                  <td>{s.device_id ? <a href={`#/devices/${s.device_id}`} onClick={(e) => e.stopPropagation()}>{s.device_name}</a> : "—"}{s.slot ? <span className="muted small"> · слот {s.slot}</span> : null}</td>
                  <td>{SIM_STATUS_LABEL[s.status]}</td>
                  <td>{s.accounts}</td>
                </tr>
                {open === s.id && (
                  <tr key={`${s.id}-edit`}><td colSpan={5} className="expanded">
                    <SimForm initial={{ msisdn: s.msisdn ?? "", iccid: s.iccid ?? "", operator: s.operator, deviceId: s.device_id ?? "", slot: s.slot ? String(s.slot) : "", status: s.status, notes: s.notes }}
                      devices={devices} submitLabel="Сохранить" onSave={async (f) => { await api(`/v1/sims/${s.id}`, { body: toBody(f) }); await load(); }} />
                    <SecretsPanel ownerType="sim" ownerId={s.id} secrets={s.secrets} me={me} kinds={["pin", "puk", "other"]} onChanged={load} />
                    {me.role === "owner" && <button className="danger" onClick={async () => { if (confirm("Удалить SIM вместе с PIN/PUK?")) { await api(`/v1/sims/${s.id}/delete`, { body: {} }); setOpen(null); await load(); } }}>Удалить SIM</button>}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
