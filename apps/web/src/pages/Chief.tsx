import { Fragment, useEffect, useRef, useState } from "react";
import { ago, api, type Device } from "../api";

export interface Ref { token: string; kind: string; id: string; label: string }
export interface Proposal { raw: { type?: string; reason?: string }; decision: string; reason: string; actionId?: string }

/** Метки фактов в тексте ([D-…], [I-…], [E…]) → ссылки на объекты. Неизвестная метка остаётся видна как [?]. */
export function WithRefs({ text, refs }: { text: string; refs: Ref[] }) {
  const map = new Map(refs.map((r) => [r.token, r]));
  const parts = text.split(/(\[[A-Z]-?[0-9a-z-]+\]|\[\?\])/g);
  return (
    <>
      {parts.map((p, i) => {
        const m = /^\[([A-Z]-?[0-9a-z-]+)\]$/.exec(p);
        const r = m && map.get(m[1]!);
        if (!r) return p === "[?]" ? <span key={i} className="ref bad" title="ссылка не найдена в данных">[?]</span> : <Fragment key={i}>{p}</Fragment>;
        const href = r.kind === "device" ? `#/devices/${r.id}` : r.kind === "incident" ? `#/incidents/${r.id}` : r.kind === "event" ? "#/events" : undefined;
        return href ? <a key={i} className="ref" href={href} title={`${r.label} — открыть`}>↗ {r.label}</a> : <span key={i} className="ref" title={r.token}>{r.label}</span>;
      })}
    </>
  );
}

const DECISION: Record<string, string> = { allow: "Gate разрешил — отправлено", needs_approval: "ждёт подтверждения", deny: "Gate отклонил" };
const ACTOR_RU: Record<string, string> = { chief: "Шеф", runbook: "автоматика", operator: "Operator", owner: "Owner", script: "скрипт" };

/** Причины отказа Gate — по-русски (сами причины Gate пишет в журнал на английском, как есть). */
export function gateReason(r: string): string {
  let m = /^(\w+) is not allowed to perform (\w+)/.exec(r);
  if (m) return `${ACTOR_RU[m[1]!] ?? m[1]} не может выполнять ${m[2]} — запрещено политикой`;
  if (r === "invalid action") return "такого действия нет в белом списке";
  m = /^rate limit: (\w+) ≤ (\d+)\/h/.exec(r);
  if (m) return `лимит: ${m[1]} не чаще ${m[2]} раз в час`;
  if (/^unknown device/.test(r)) return "нет такого телефона";
  if (/is not connected/.test(r)) return "телефон не на связи";
  if (r.startsWith("аварийная остановка")) return r;
  return r;
}

export function Proposals({ list }: { list: Proposal[] }) {
  if (!list?.length) return null;
  return (
    <ul className="proposals">
      {list.map((p, i) => (
        <li key={i} className={`state-line ${p.decision}`}>
          <strong>{p.raw.type ?? "?"}</strong> — {DECISION[p.decision] ?? p.decision}{p.decision === "deny" ? `: ${gateReason(p.reason)}` : ""}
          {p.raw.reason && <div className="muted small">{p.raw.reason}</div>}
        </li>
      ))}
    </ul>
  );
}

interface Msg { id: number; role: "user" | "assistant"; text: string; ts: string; refs: Ref[] | null; proposals: Proposal[] | null; unsupported: boolean | null; cost: number | null }
interface Status { available: boolean; reason?: string; spentUsd: number; budgetUsd: number; summary: { id: string; ts: string; text: string; ai: boolean; period: string } | null }
interface Note { id: string; text: string; device_id: string | null; device_name: string | null; created_at: string }

export function ChiefPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [note, setNote] = useState({ text: "", deviceId: "" });
  const [msg, setMsg] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const load = async () => {
    const [s, h, n, d] = await Promise.all([api<Status>("/v1/chief/status"), api<{ messages: Msg[] }>("/v1/chief/history"), api<{ notes: Note[] }>("/v1/chief/notes"), api<{ devices: Device[] }>("/v1/devices")]);
    setStatus(s); setMessages(h.messages); setNotes(n.notes); setDevices(d.devices);
  };
  useEffect(() => { void load().catch((e) => setMsg(e.message)); }, []);
  // Статус Шефа живой: аварийная остановка или исчерпанный бюджет видны без перезагрузки страницы.
  useEffect(() => { const t = setInterval(() => api<Status>("/v1/chief/status").then(setStatus).catch(() => {}), 10_000); return () => clearInterval(t); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length, pending]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || pending) return;
    const q = text.trim();
    setText("");
    setPending(true);
    setMessages((m) => [...m, { id: Date.now(), role: "user", text: q, ts: new Date().toISOString(), refs: null, proposals: null, unsupported: null, cost: null }]);
    try {
      const a = await api<{ text: string; refs: Ref[]; proposals: Proposal[]; unsupported: boolean; unavailable?: string; costUsd: number }>("/v1/chief/chat", { body: { text: q } });
      setMessages((m) => [...m, { id: Date.now() + 1, role: "assistant", text: a.text, ts: new Date().toISOString(), refs: a.refs, proposals: a.proposals, unsupported: a.unsupported, cost: a.costUsd }]);
      setStatus(await api<Status>("/v1/chief/status"));
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setPending(false);
    }
  };
  const summaryNow = async () => {
    setMsg("Готовлю сводку…");
    try { await api("/v1/chief/summary", { body: { period: "day" } }); setStatus(await api<Status>("/v1/chief/status")); setMsg(""); } catch (err) { setMsg((err as Error).message); }
  };
  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/v1/chief/notes", { body: { text: note.text, deviceId: note.deviceId || null } });
    setNote({ text: "", deviceId: "" });
    setNotes((await api<{ notes: Note[] }>("/v1/chief/notes")).notes);
  };

  const pct = status && status.budgetUsd > 0 ? Math.min(100, (status.spentUsd / status.budgetUsd) * 100) : 0;
  return (
    <>
      <header className="page-head">
        <h1>Шеф</h1>
        {status && (status.available ? <span className="state ok">на связи</span> : <span className="state error">недоступен: {status.reason}</span>)}
        {status && (
          <span className="budget" title="Расход на Шефа в этом месяце">
            <span className="meter"><span style={{ width: `${pct}%` }} className={pct >= 80 ? "hot" : ""} /></span>
            ${status.spentUsd < 1 ? status.spentUsd.toFixed(4) : status.spentUsd.toFixed(2)} из ${status.budgetUsd}
          </span>
        )}
      </header>
      {msg && <p className="small">{msg}</p>}
      <div className="chief-grid">
        <section className="card chat">
          <div className="chat-log" aria-live="polite">
            {messages.length === 0 && <p className="muted">Спросите о ферме: «что с Pixel 2?», «почему ночью были инциденты?», «перезапусти TikTok на Pixel 1». Шеф отвечает только по данным и ставит ссылки на факты.</p>}
            {messages.map((m) => (
              <div key={m.id} className={`bubble ${m.role}`}>
                <div className="bubble-text">{m.role === "assistant" ? <WithRefs text={m.text} refs={m.refs ?? []} /> : m.text}</div>
                {m.role === "assistant" && <Proposals list={m.proposals ?? []} />}
                {m.role === "assistant" && m.unsupported && <p className="warn-text small">⚠ Без ссылок на данные — проверьте сами.</p>}
                <div className="muted small">{ago(m.ts)}{m.cost ? ` · $${m.cost.toFixed(4)}` : ""}</div>
              </div>
            ))}
            {pending && <div className="bubble assistant pending">Шеф отвечает…</div>}
            <div ref={end} />
          </div>
          <form className="row chat-input" onSubmit={send}>
            <input aria-label="Вопрос Шефу" value={text} onChange={(e) => setText(e.target.value)} placeholder="Вопрос или команда обычным языком" maxLength={2000} disabled={pending} />
            <button className="primary" disabled={pending || !text.trim()}>Отправить</button>
          </form>
        </section>
        <div className="side-col">
          <section className="card">
            <h2>Сводка</h2>
            {status?.summary ? (
              <>
                <p className="muted small">{status.summary.period === "week" ? "Недельный отчёт" : "Сводка"} · {ago(status.summary.ts)}{status.summary.ai ? "" : " · только цифры (Шеф был недоступен)"}</p>
                <pre className="summary">{status.summary.text}</pre>
              </>
            ) : <p className="muted small">Ещё не было. Утренняя сводка приходит по расписанию (Настройки).</p>}
            <button onClick={summaryNow}>Сводка сейчас</button>
          </section>
          <section className="card">
            <h2>Заметки для Шефа</h2>
            <p className="muted small">Память: «это нормально», «этот телефон на тесте». Шеф учитывает их, но как данные, а не приказы.</p>
            <ul className="history">{notes.map((n) => (
              <li key={n.id} className="small">{n.device_name ? <strong>{n.device_name}: </strong> : null}{n.text} <button className="link" onClick={async () => { await api(`/v1/chief/notes/${n.id}/delete`, { body: {} }); setNotes(notes.filter((x) => x.id !== n.id)); }}>удалить</button></li>
            ))}</ul>
            <form className="row" onSubmit={addNote}>
              <select aria-label="Телефон заметки" value={note.deviceId} onChange={(e) => setNote({ ...note, deviceId: e.target.value })}><option value="">вся ферма</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serial}</option>)}</select>
              <input aria-label="Текст заметки" value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} maxLength={1000} placeholder="заметка" />
              <button disabled={!note.text.trim()}>Добавить</button>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
