import { useEffect, useState } from "react";
import { ACTION_LABEL, ago, api, RUNBOOK_LABEL, SEVERITY_LABEL, SEVERITY_TONE, type IncidentRow } from "../api";
import { Proposals, WithRefs, type Proposal, type Ref } from "./Chief";

interface Advice { id: string; ts: string; text: string; refs: Ref[]; proposals: Proposal[]; unsupported: boolean; model: string; cost: number }

/** Разбор инцидента Шефом по запросу: гипотеза причины со ссылками и предложения (их решает Gate). */
function ChiefAnalysis({ id }: { id: string }) {
  const [list, setList] = useState<Advice[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => api<{ advice: Advice[] }>(`/v1/incidents/${id}/advice`).then((r) => setList(r.advice)).catch(() => {});
  useEffect(() => { void load(); }, [id]);
  const run = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await api<{ unavailable?: string; text: string }>(`/v1/incidents/${id}/analyze`, { body: {} });
      if (r.unavailable) setMsg(r.text);
      await load();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card">
      <h2>Разбор Шефа</h2>
      {list.map((a) => (
        <div key={a.id} className="analysis">
          <p className="bubble-text"><WithRefs text={a.text} refs={a.refs} /></p>
          <Proposals list={a.proposals} />
          {a.unsupported && <p className="warn-text small">⚠ Без ссылок на данные — проверьте сами.</p>}
          <p className="muted small">{ago(a.ts)} · {a.model} · ${a.cost.toFixed(4)}</p>
        </div>
      ))}
      <button onClick={run} disabled={busy}>{busy ? "Шеф разбирает…" : list.length ? "Разобрать ещё раз" : "Разобрать с Шефом"}</button>
      {msg && <p className="small">{msg}</p>}
    </section>
  );
}

const RUN_STATUS: Record<string, string> = { running: "идёт", succeeded: "помогло", escalated: "не помогло → инцидент", cancelled: "отменён" };
const ACTION_STATUS: Record<string, string> = { queued: "в очереди", sent: "отправлено", done: "выполнено", failed: "не выполнено", denied: "отклонено", awaiting_approval: "ждёт подтверждения", rejected: "отклонено человеком" };

export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={`state ${SEVERITY_TONE[severity] ?? "muted"}`}>{SEVERITY_LABEL[severity] ?? severity}</span>;
}

export function IncidentList({ rows }: { rows: IncidentRow[] }) {
  if (!rows.length) return <p className="muted small">Инцидентов нет.</p>;
  return (
    <ul className="incidents">
      {rows.map((i) => (
        <li key={i.id}>
          <a href={`#/incidents/${i.id}`}>{i.title}</a>
          <div className="small muted">
            <SeverityBadge severity={i.severity} /> {i.status === "open" ? "открыт" : `закрыт: ${i.resolution ?? ""}`}
            {" · "}{i.occurrences > 1 ? `повторялся ${i.occurrences} раз · ` : ""}последний раз {ago(i.last_seen)}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function IncidentsPage() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [rows, setRows] = useState<IncidentRow[] | null>(null);
  useEffect(() => {
    const load = () => api<{ incidents: IncidentRow[] }>(`/v1/incidents?status=${status}`).then((r) => setRows(r.incidents)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [status]);
  return (
    <>
      <header className="page-head">
        <h1>Инциденты</h1>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={status === "open"} className={status === "open" ? "on" : ""} onClick={() => setStatus("open")}>Открытые</button>
          <button role="tab" aria-selected={status === "resolved"} className={status === "resolved" ? "on" : ""} onClick={() => setStatus("resolved")}>Закрытые</button>
        </div>
      </header>
      <section className="card">{rows ? <IncidentList rows={rows} /> : <p className="muted">Загружаю…</p>}</section>
    </>
  );
}

interface Attempt { at: string; action: string; actionId: string; decision: string; reason: string }
interface Detail extends IncidentRow {
  dossier: {
    files?: { name: string; kind: string; size: number; at: string }[];
    logcatExcerpt?: string;
    telemetry?: Record<string, unknown> | null;
    runbook?: { runbook: string; reason: string; attempts: Attempt[] };
    denied?: { actor: { kind: string; id: string }; actorName?: string; reason: string };
    recentEvents?: { ts: string; type: string; actor: string; payload: Record<string, unknown> }[];
  };
  runs: { id: string; runbook: string; status: string; reason: string; attempts: Attempt[]; started_at: string }[];
  actions: { id: string; type: string; status: string; result: { detail?: string } | null }[];
}

export function IncidentPage({ id }: { id: string }) {
  const [inc, setInc] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api<{ incident: Detail }>(`/v1/incidents/${id}`).then((r) => setInc(r.incident)).catch((e) => setMsg(e.message));
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [id]);
  if (!inc) return <p className={msg ? "error-text" : "muted"}>{msg || "Загружаю…"}</p>;
  const byAction = new Map(inc.actions.map((a) => [a.id, a]));
  const shot = inc.dossier.files?.filter((f) => f.kind === "screenshot").at(-1);
  const resolve = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api(`/v1/incidents/${id}/resolve`, { body: { note } }); setNote(""); await load(); } catch (err) { setMsg((err as Error).message); }
  };
  return (
    <>
      <header className="page-head">
        <a href="#/incidents" className="muted">← Инциденты</a>
        <h1>{inc.title}</h1>
      </header>
      <section className="card">
        <dl className="kv">
          <dt>Важность</dt><dd><SeverityBadge severity={inc.severity} /></dd>
          <dt>Статус</dt><dd>{inc.status === "open" ? "открыт" : `закрыт ${ago(inc.resolved_at)} (${inc.resolved_by}): ${inc.resolution}`}</dd>
          <dt>Устройство</dt><dd>{inc.device_id ? <a href={`#/devices/${inc.device_id}`}>{inc.device_name ?? inc.device_id}</a> : inc.host_id ? `хост ${inc.host_id}` : "—"}</dd>
          <dt>Правило</dt><dd className="mono">{inc.rule}</dd>
          <dt>Впервые</dt><dd>{new Date(inc.first_seen).toLocaleString("ru-RU")}</dd>
          <dt>Повторы</dt><dd>{inc.occurrences} · последний {ago(inc.last_seen)}</dd>
        </dl>
        {inc.status === "open" && (
          <form className="row" onSubmit={resolve} style={{ marginTop: 12 }}>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Что сделали (обязательно)" required maxLength={500} />
            <button className="primary">Закрыть инцидент</button>
          </form>
        )}
        {msg && <p className="error-text small">{msg}</p>}
      </section>

      {inc.runs.length > 0 && (
        <section className="card">
          <h2>Автоматика по этому телефону</h2>
          <p className="small muted">Запуски runbook-ов за час до инцидента и до его закрытия.</p>
          {inc.runs.map((r) => (
            <div key={r.id} className="run">
              <p><strong>{RUNBOOK_LABEL[r.runbook] ?? r.runbook}</strong> · {RUN_STATUS[r.status] ?? r.status} · <span className="muted">{r.reason}</span></p>
              <ol className="attempts">
                {r.attempts.map((a, n) => {
                  const act = byAction.get(a.actionId);
                  return (
                    <li key={n}>
                      {new Date(a.at).toLocaleTimeString("ru-RU")} — {ACTION_LABEL[a.action] ?? a.action}: Gate {a.decision === "allow" ? "разрешил" : `отказал (${a.reason})`}
                      {act && <span className="muted"> · {ACTION_STATUS[act.status] ?? act.status}{act.result?.detail ? `: ${act.result.detail}` : ""}</span>}
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </section>
      )}

      <ChiefAnalysis id={id} />

      {inc.dossier.denied && (
        <section className="card"><h2>Отказ Gate</h2><p>Запросил {inc.dossier.denied.actorName ?? `${inc.dossier.denied.actor.kind}:${inc.dossier.denied.actor.id}`}. Причина: {inc.dossier.denied.reason}</p></section>
      )}

      {(shot || inc.dossier.logcatExcerpt) && (
        <section className="card dossier">
          <h2>Досье</h2>
          <div className="dossier-grid">
            {shot && <figure><img src={`/api/v1/incidents/${id}/files/${shot.name}`} alt="Скриншот телефона в момент инцидента" /><figcaption className="small muted">скриншот, {ago(shot.at)}</figcaption></figure>}
            {inc.dossier.logcatExcerpt && <div><h3>logcat (последнее)</h3><pre className="logcat">{inc.dossier.logcatExcerpt}</pre></div>}
          </div>
        </section>
      )}

      {inc.dossier.recentEvents && inc.dossier.recentEvents.length > 0 && (
        <section className="card">
          <h2>События до инцидента</h2>
          <ul className="history">{inc.dossier.recentEvents.map((e, n) => <li key={n} className="small"><span className="mono">{new Date(e.ts).toLocaleTimeString("ru-RU")}</span> {e.type} <span className="muted">{e.actor}</span></li>)}</ul>
        </section>
      )}
    </>
  );
}
