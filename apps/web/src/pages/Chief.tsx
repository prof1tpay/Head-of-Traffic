import { Fragment, useEffect, useRef, useState } from "react";
import { api, type Device } from "../api";
import { fmtMoney, useL } from "../i18n";
import type { Dict } from "../i18n/ru";
import { usePulse } from "../pulse";
import { Card, PageHead, useAgo } from "../ui/kit";

export interface Ref { token: string; kind: string; id: string; label: string }
export interface Proposal { raw: { type?: string; reason?: string }; decision: string; reason: string; actionId?: string }

/** Метки фактов в тексте ([D-…], [I-…], [E…]) → ссылки на объекты. Неизвестная метка остаётся видна как [?]. */
export function WithRefs({ text, refs }: { text: string; refs: Ref[] }) {
  const L = useL();
  const map = new Map(refs.map((r) => [r.token, r]));
  const parts = text.split(/(\[[A-Z]-?[0-9a-z-]+\]|\[\?\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\[([A-Z]-?[0-9a-z-]+)\]$/.exec(p);
        const r = m && map.get(m[1]!);
        if (!r) return p === "[?]" ? <span key={i} className="ref bad" title={L.chief.refMissing}>[?]</span> : <Fragment key={i}>{p}</Fragment>;
        const href = r.kind === "device" ? `#/devices/${r.id}` : r.kind === "incident" ? `#/incidents/${r.id}` : r.kind === "event" ? "#/events" : undefined;
        return href ? <a key={i} className="ref" href={href} title={L.chief.refOpen(r.label)}>↗ {r.label}</a> : <span key={i} className="ref" title={r.token}>{r.label}</span>;
      })}
    </>
  );
}

/** Причины отказа Gate — на языке интерфейса (сам Gate пишет их в журнал на английском, как есть). */
export function gateReason(L: Dict, r: string): string {
  let m = /^(\w+) is not allowed to perform (\w+)/.exec(r);
  if (m) return L.chief.gate.notAllowed(L.actors[m[1] as keyof Dict["actors"]] ?? m[1]!, m[2]!);
  if (r === "invalid action") return L.chief.gate.invalid;
  m = /^rate limit: (\w+) ≤ (\d+)\/h/.exec(r);
  if (m) return L.chief.gate.rate(m[1]!, m[2]!);
  if (/^unknown device/.test(r)) return L.chief.gate.unknownDevice;
  if (/is not connected/.test(r)) return L.chief.gate.notConnected;
  return r;
}

export function Proposals({ list }: { list: Proposal[] }) {
  const L = useL();
  if (!list?.length) return null;
  return (
    <ul className="proposals">
      {list.map((p, i) => (
        <li key={i} className={`state-line ${p.decision}`}>
          <strong>{p.raw.type ?? "?"}</strong> — {L.chief.decision[p.decision as keyof Dict["chief"]["decision"]] ?? p.decision}{p.decision === "deny" ? `: ${gateReason(L, p.reason)}` : ""}
          {p.raw.reason && <div className="muted small">{p.raw.reason}</div>}
        </li>
      ))}
    </ul>
  );
}

interface Msg { id: number; role: "user" | "assistant"; text: string; ts: string; refs: Ref[] | null; proposals: Proposal[] | null; unsupported: boolean | null; cost: number | null }
interface Status { available: boolean; reason?: string; spentUsd: number; budgetUsd: number; summary: { id: string; ts: string; text: string; ai: boolean; period: string } | null }
interface Note { id: string; text: string; device_id: string | null; device_name: string | null; created_at: string }

/** Чат с Шефом: одна и та же лента на странице «Шеф» и в выдвижной панели у сферы. */
export function ChiefChat({ compact = false, autoFocus = false }: { compact?: boolean; autoFocus?: boolean }) {
  const L = useL();
  const ago = useAgo();
  const { refresh } = usePulse();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void api<{ messages: Msg[] }>("/v1/chief/history").then((h) => setMessages(h.messages)).catch((e) => setMsg(e.message)); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length, pending]);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || pending) return;
    const q = text.trim();
    setText("");
    setPending(true);
    setMsg("");
    setMessages((m) => [...m, { id: Date.now(), role: "user", text: q, ts: new Date().toISOString(), refs: null, proposals: null, unsupported: null, cost: null }]);
    refresh();
    try {
      const a = await api<{ text: string; refs: Ref[]; proposals: Proposal[]; unsupported: boolean; unavailable?: string; costUsd: number }>("/v1/chief/chat", { body: { text: q } });
      setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: a.text, ts: new Date().toISOString(), refs: a.refs, proposals: a.proposals, unsupported: a.unsupported, cost: a.costUsd }]);
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setPending(false);
      refresh();
    }
  };
  return (
    <div className={`chat ${compact ? "compact" : ""}`}>
      <div className="chat-log" aria-live="polite">
        {messages.length === 0 && <p className="muted">{L.chief.emptyChat}</p>}
        {messages.map((m) => (
          <div key={m.id} className={`bubble ${m.role}`}>
            <div className="bubble-text">{m.role === "assistant" ? <WithRefs text={m.text} refs={m.refs ?? []} /> : m.text}</div>
            {m.role === "assistant" && <Proposals list={m.proposals ?? []} />}
            {m.role === "assistant" && m.unsupported && <p className="warn-text small">⚠ {L.chief.noRefs}</p>}
            <div className="muted small">{ago(m.ts)}{m.cost ? ` · ${fmtMoney(m.cost)}` : ""}</div>
          </div>
        ))}
        {pending && <div className="bubble assistant pending">{L.chief.thinking}</div>}
        <div ref={end} />
      </div>
      {msg && <p className="error-text small" role="alert">{msg}</p>}
      <form className="row chat-input" onSubmit={send}>
        <input ref={input} aria-label={L.chief.ask} value={text} onChange={(e) => setText(e.target.value)} placeholder={L.chief.askPh} maxLength={2000} disabled={pending} />
        <button className="primary" disabled={pending || !text.trim()}>{L.chief.send}</button>
      </form>
    </div>
  );
}

export function ChiefStatusBadge({ status }: { status: { available: boolean; reason?: string } | null }) {
  const L = useL();
  if (!status) return null;
  return status.available ? <span className="state ok badge tone-ok"><span className="dot" aria-hidden="true" />{L.chief.online}</span>
    : <span className="state error badge tone-error"><span className="dot" aria-hidden="true" />{L.chief.unavailable(status.reason ?? "")}</span>;
}

export function Budget({ spent, budget }: { spent: number; budget: number }) {
  const L = useL();
  const pct = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
  return (
    <span className="budget" title={L.chief.budgetTitle}>
      <span className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={L.chief.budgetTitle}>
        <span style={{ width: `${pct}%` }} className={pct >= 80 ? "hot" : ""} />
      </span>
      {L.chief.budget(fmtMoney(spent), fmtMoney(budget))}
    </span>
  );
}

export function ChiefPage() {
  const L = useL();
  const ago = useAgo();
  const [status, setStatus] = useState<Status | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [note, setNote] = useState({ text: "", deviceId: "" });
  const [msg, setMsg] = useState("");

  useEffect(() => {
    void Promise.all([api<Status>("/v1/chief/status"), api<{ notes: Note[] }>("/v1/chief/notes"), api<{ devices: Device[] }>("/v1/devices")])
      .then(([s, n, d]) => { setStatus(s); setNotes(n.notes); setDevices(d.devices); }).catch((e) => setMsg(e.message));
    // Статус Шефа живой: аварийная остановка или исчерпанный бюджет видны без перезагрузки страницы.
    const t = setInterval(() => api<Status>("/v1/chief/status").then(setStatus).catch(() => {}), 5_000);
    return () => clearInterval(t);
  }, []);

  const summaryNow = async () => {
    setMsg(L.chief.preparing);
    try { await api("/v1/chief/summary", { body: { period: "day" } }); setStatus(await api<Status>("/v1/chief/status")); setMsg(""); } catch (err) { setMsg((err as Error).message); }
  };
  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/v1/chief/notes", { body: { text: note.text, deviceId: note.deviceId || null } });
    setNote({ text: "", deviceId: "" });
    setNotes((await api<{ notes: Note[] }>("/v1/chief/notes")).notes);
  };

  return (
    <>
      <PageHead title={L.chief.title} icon="chief">
        <ChiefStatusBadge status={status} />
        {status && <Budget spent={status.spentUsd} budget={status.budgetUsd} />}
      </PageHead>
      {msg && <p className="small">{msg}</p>}
      <div className="chief-grid">
        <section className="card chat-card"><ChiefChat /></section>
        <div className="side-col">
          <Card title={L.chief.summary}>
            {status?.summary ? (
              <>
                <p className="muted small">{status.summary.period === "week" ? L.chief.weekly : L.chief.summary} · {ago(status.summary.ts)}{status.summary.ai ? "" : ` · ${L.chief.onlyNumbers}`}</p>
                <pre className="summary">{status.summary.text}</pre>
              </>
            ) : <p className="muted small">{L.chief.noSummary}</p>}
            <button onClick={summaryNow}>{L.chief.summaryNow}</button>
          </Card>
          <Card title={L.chief.notes}>
            <p className="muted small">{L.chief.notesHint}</p>
            <ul className="history">{notes.map((n) => (
              <li key={n.id} className="small">{n.device_name ? <strong>{n.device_name}: </strong> : null}{n.text} <button className="link" onClick={async () => { await api(`/v1/chief/notes/${n.id}/delete`, { body: {} }); setNotes(notes.filter((x) => x.id !== n.id)); }}>{L.common.delete}</button></li>
            ))}</ul>
            <form className="row" onSubmit={addNote}>
              <select aria-label={L.chief.noteDevice} value={note.deviceId} onChange={(e) => setNote({ ...note, deviceId: e.target.value })}><option value="">{L.chief.wholeFarm}</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serial}</option>)}</select>
              <input aria-label={L.chief.noteText} value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} maxLength={1000} placeholder={L.chief.notePh} />
              <button disabled={!note.text.trim()}>{L.common.add}</button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}

