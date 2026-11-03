import { useEffect, useState } from "react";
import { ago, api, type Me, type Switch } from "./api";

/** Аварийная остановка по пунктам. Нажать может любой, снять — только Owner (проверка на сервере). */
export function useSwitches() {
  const [switches, setSwitches] = useState<Switch[]>([]);
  const load = () => api<{ switches: Switch[] }>("/v1/emergency").then((r) => setSwitches(r.switches)).catch(() => {});
  useEffect(() => { void load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  return { switches, setSwitches };
}

export function EmergencyBanner({ switches, me, onChange }: { switches: Switch[]; me: Me; onChange: (s: Switch[]) => void }) {
  const active = switches.filter((s) => s.active);
  if (!active.length) return null;
  const release = async (name: string) => {
    try { onChange((await api<{ switches: Switch[] }>("/v1/emergency", { body: { name, active: false, reason: "снято вручную" } })).switches); } catch (e) { alert((e as Error).message); }
  };
  return (
    <div className="emergency-banner" role="alert">
      <strong>Аварийная остановка:</strong>
      {active.map((s) => (
        <span key={s.name} className="em-item">
          {s.label} <span className="small">({ago(s.changed_at)}{s.reason ? `, «${s.reason}»` : ""})</span>
          {me.role === "owner" && <button onClick={() => release(s.name)}>Снять</button>}
        </span>
      ))}
      {me.role !== "owner" && <span className="small">снять может только Owner</span>}
    </div>
  );
}

export function EmergencyButton({ switches, onChange }: { switches: Switch[]; onChange: (s: Switch[]) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const stop = async (name: string) => {
    try {
      onChange((await api<{ switches: Switch[] }>("/v1/emergency", { body: { name, active: true, reason } })).switches);
      setOpen(false);
      setReason("");
    } catch (e) { alert((e as Error).message); }
  };
  return (
    <div className="emergency">
      <button className="stop" aria-expanded={open} onClick={() => setOpen(!open)}>Стоп</button>
      {open && (
        <div className="em-panel card">
          <p className="small muted">Остановить сразу. Снять может только Owner.</p>
          <input placeholder="Причина (необязательно)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          {switches.map((s) => (
            <button key={s.name} disabled={s.active} className={s.name === "all" ? "danger" : ""} onClick={() => stop(s.name)}>
              {s.active ? "✓ " : ""}Остановить: {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
