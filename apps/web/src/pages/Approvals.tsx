import { useEffect, useState } from "react";
import { ACTION_LABEL, ago, api, type ActionRow, type Apk, type Device, type Me } from "../api";

export function ApprovalsPage({ me }: { me: Me }) {
  const [rows, setRows] = useState<ActionRow[] | null>(null);
  const [devices, setDevices] = useState<Map<string, Device>>(new Map());
  const [apks, setApks] = useState<Map<string, Apk>>(new Map());
  const [totp, setTotp] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const load = async () => {
    const [a, d, k] = await Promise.all([
      api<{ actions: ActionRow[] }>("/v1/actions?status=awaiting_approval"),
      api<{ devices: Device[] }>("/v1/devices?retired=1"),
      api<{ apks: Apk[] }>("/v1/apks"),
    ]);
    setRows(a.actions);
    setDevices(new Map(d.devices.map((x) => [x.id, x])));
    setApks(new Map(k.apks.map((x) => [x.sha256, x])));
  };
  useEffect(() => { void load().catch((e) => setMsg(e.message)); const t = setInterval(() => load().catch(() => {}), 5000); return () => clearInterval(t); }, []);

  const decide = async (a: ActionRow, decision: "approve" | "reject") => {
    try {
      await api(`/v1/actions/${a.id}/${decision}`, { body: totp[a.id] ? { totp: totp[a.id] } : {} });
      setMsg(decision === "approve" ? "Подтверждено — отправлено на телефон" : "Отклонено");
      await load();
    } catch (e) {
      setMsg((e as Error).message === "totp required" ? "Нужен свежий код TOTP" : (e as Error).message);
    }
  };
  if (!rows) return <p className="muted">Загружаю…</p>;
  return (
    <>
      <header className="page-head"><h1>Подтверждения</h1></header>
      {msg && <p className="small">{msg}</p>}
      {rows.length === 0 ? <section className="card empty"><p className="muted">Нечего подтверждать.</p></section> : rows.map((a) => {
        const apk = a.params?.apkSha256 ? apks.get(a.params.apkSha256) : undefined;
        const canApprove = me.role === "owner" || !a.requires_totp;
        return (
          <section key={a.id} className="card approval">
            <h2>{ACTION_LABEL[a.type] ?? a.type}</h2>
            <p>Устройства: {a.device_ids.map((id) => devices.get(id)?.name ?? id).join(", ")}</p>
            {apk && <p>APK: <strong>{apk.package}</strong> {apk.version_name} (code {apk.version_code}) · подпись {apk.signature} · <span className="mono small">{apk.sha256}</span></p>}
            {a.params?.packageName && <p>Пакет: <span className="mono">{a.params.packageName}</span></p>}
            <p className="muted small">Запросил {a.actor} · {ago(a.created_at)} · {a.reason}</p>
            <div className="row">
              {a.requires_totp && <input inputMode="numeric" maxLength={6} placeholder="код TOTP" value={totp[a.id] ?? ""} onChange={(e) => setTotp({ ...totp, [a.id]: e.target.value.replace(/\D/g, "") })} />}
              <button className="primary" disabled={!canApprove} onClick={() => decide(a, "approve")}>Подтвердить</button>
              <button onClick={() => decide(a, "reject")}>Отклонить</button>
              {!canApprove && <span className="muted small">подтверждает только Owner с кодом TOTP</span>}
            </div>
          </section>
        );
      })}
    </>
  );
}
