import { useEffect, useState } from "react";
import { ago, api, type Me } from "../api";

interface Key { name: string; set: boolean; updatedAt: string | null }
interface Provider { name: string; baseUrl: string; models: { fast: string; pro: string }; keys: string[]; prices: Record<string, { in: number; out: number }> }
interface Llm { providers: Provider[]; monthlyBudgetUsd: number; maxInputTokens: number; maxOutputTokens: number; timeoutMs: number }
interface ChiefS { summaryTime: string; weeklyReport: boolean; weeklyDay: number }
interface Chat { chat_id: string; title: string; username: string; alerts: Record<string, boolean>; linked_at: string }

const KEY_LABEL: Record<string, string> = {
  "llm:deepseek": "DeepSeek — основной ключ", "llm:deepseek:backup": "DeepSeek — резервный ключ", "llm:fallback": "Второй провайдер — ключ", "telegram:bot": "Токен Telegram-бота",
};
const ALERT_LABEL: Record<string, string> = {
  incident_high: "Инциденты: высокие", incident_medium: "Инциденты: средние", incident_low: "Инциденты: низкие", approvals: "Подтверждения",
  summary: "Сводки", budget: "Бюджет Шефа", emergency: "Аварийная остановка", runbooks: "Автоматика помогла",
};

function KeyRow({ k, onSaved }: { k: Key; onSaved: () => void }) {
  const [v, setV] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <form className="row key-row" onSubmit={async (e) => { e.preventDefault(); try { await api("/v1/secrets", { body: { ownerType: "system", ownerId: k.name, kind: "api_key", value: v } }); setV(""); setMsg("Сохранено"); onSaved(); } catch (err) { setMsg((err as Error).message); } }}>
      <span className="key-name">{KEY_LABEL[k.name] ?? k.name}<br /><span className={`small ${k.set ? "ok-text" : "muted"}`}>{k.set ? `задан, обновлён ${ago(k.updatedAt)}` : "не задан"}</span></span>
      <input type="password" autoComplete="new-password" aria-label={KEY_LABEL[k.name]} value={v} onChange={(e) => setV(e.target.value)} placeholder={k.set ? "заменить" : "вставить ключ"} />
      <button disabled={!v}>Сохранить</button>
      {msg && <span className="small">{msg}</span>}
    </form>
  );
}

function OwnerSettings() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [llm, setLlm] = useState<Llm | null>(null);
  const [chief, setChief] = useState<ChiefS | null>(null);
  const [msg, setMsg] = useState("");
  const load = async () => { const s = await api<{ keys: Key[]; llm: Llm; chief: ChiefS }>("/v1/settings"); setKeys(s.keys); setLlm(s.llm); setChief(s.chief); };
  useEffect(() => { void load().catch((e) => setMsg(e.message)); }, []);
  if (!llm || !chief) return <p className="muted">{msg || "Загружаю…"}</p>;
  const p = llm.providers[0]!;
  const setP = (patch: Partial<Provider>) => setLlm({ ...llm, providers: [{ ...p, ...patch }, ...llm.providers.slice(1)] });
  const price = (model: string) => p.prices[model] ?? { in: 0, out: 0 };
  const setPrice = (model: string, k: "in" | "out", v: number) => setP({ prices: { ...p.prices, [model]: { ...price(model), [k]: v } } });
  const save = async (key: "llm" | "chief", body: unknown) => { try { await api(`/v1/settings/${key}`, { body }); setMsg("Сохранено"); } catch (e) { setMsg((e as Error).message); } };
  return (
    <>
      <section className="card">
        <h2>Ключи</h2>
        <p className="muted small">Хранятся зашифрованными в хранилище и больше не показываются. Шефу и в логи не попадают.</p>
        {keys.map((k) => <KeyRow key={k.name} k={k} onSaved={load} />)}
      </section>
      <section className="card">
        <h2>Шеф: модели и бюджет</h2>
        <div className="account-form">
          <label>Бюджет в месяц, $<input type="number" min={0} step="1" value={llm.monthlyBudgetUsd} onChange={(e) => setLlm({ ...llm, monthlyBudgetUsd: Number(e.target.value) })} /></label>
          <label>API (OpenAI-совместимый)<input value={p.baseUrl} onChange={(e) => setP({ baseUrl: e.target.value })} /></label>
          <label>Модель: чат и сводки<input value={p.models.fast} onChange={(e) => setP({ models: { ...p.models, fast: e.target.value } })} /></label>
          <label>Модель: разбор инцидентов<input value={p.models.pro} onChange={(e) => setP({ models: { ...p.models, pro: e.target.value } })} /></label>
          {[p.models.fast, p.models.pro].map((m) => (
            <div key={m} className="wide row">
              <span className="small mono">{m}, $ за 1M токенов:</span>
              <label>вход<input type="number" min={0} step="0.01" value={price(m).in} onChange={(e) => setPrice(m, "in", Number(e.target.value))} /></label>
              <label>выход<input type="number" min={0} step="0.01" value={price(m).out} onChange={(e) => setPrice(m, "out", Number(e.target.value))} /></label>
            </div>
          ))}
          <p className="wide muted small">Цены — проверьте на странице DeepSeek. По умолчанию стоят с запасом: бюджет остановит Шефа раньше, а не позже. Алерт на 80%, стоп на 100%; резервный ключ считается в тот же бюджет.</p>
          <div className="wide"><button className="primary" onClick={() => save("llm", llm)}>Сохранить</button></div>
        </div>
      </section>
      <section className="card">
        <h2>Сводки</h2>
        <div className="account-form">
          <label>Утренняя сводка в (время Mac)<input type="time" value={chief.summaryTime} onChange={(e) => setChief({ ...chief, summaryTime: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={chief.weeklyReport} onChange={(e) => setChief({ ...chief, weeklyReport: e.target.checked })} /> Недельный отчёт</label>
          <label>День недельного отчёта<select value={chief.weeklyDay} onChange={(e) => setChief({ ...chief, weeklyDay: Number(e.target.value) })}>{["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"].map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
          <div className="wide"><button className="primary" onClick={() => save("chief", chief)}>Сохранить</button></div>
        </div>
      </section>
      {msg && <p className="small">{msg}</p>}
    </>
  );
}

function TelegramSettings() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [running, setRunning] = useState(false);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const load = async () => { const r = await api<{ chats: Chat[]; running: boolean }>("/v1/telegram/chats"); setChats(r.chats); setRunning(r.running); };
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  const toggle = async (c: Chat, k: string) => { await api(`/v1/telegram/chats/${c.chat_id}/alerts`, { body: { [k]: !c.alerts[k] } }); await load(); };
  return (
    <section className="card">
      <h2>Telegram</h2>
      <p className="small">{running ? <span className="ok-text">Бот работает.</span> : <span className="muted">Бот не запущен — Owner задаёт токен в «Ключах».</span>}</p>
      <button onClick={async () => setCode(await api("/v1/telegram/link-code", { body: {} }))}>Привязать чат</button>
      {code && <p className="link-code">Отправьте боту: <code className="mono">/link {code.code}</code> <span className="muted small">(код действует до {new Date(code.expiresAt).toLocaleTimeString("ru-RU")}, одноразовый)</span></p>}
      {chats.map((c) => (
        <div key={c.chat_id} className="tg-chat">
          <p><strong>{c.title || c.chat_id}</strong> <span className="muted small">· {c.username} · привязан {ago(c.linked_at)}</span> <button className="link" onClick={async () => { if (confirm("Отвязать чат?")) { await api(`/v1/telegram/chats/${c.chat_id}/delete`, { body: {} }); await load(); } }}>отвязать</button></p>
          <div className="toggles">{Object.keys(ALERT_LABEL).map((k) => <label key={k} className="check"><input type="checkbox" checked={!!c.alerts[k]} onChange={() => toggle(c, k)} />{ALERT_LABEL[k]}</label>)}</div>
        </div>
      ))}
      <p className="muted small">Бот отвечает только привязанным чатам. Подтверждение — кнопкой; сброс к заводским и удаление данных из Telegram недоступны (только в интерфейсе с кодом TOTP). /stop — аварийная остановка, /resume — снять (только Owner).</p>
    </section>
  );
}

export function SettingsPage({ me }: { me: Me }) {
  return (
    <>
      <header className="page-head"><h1>Настройки</h1></header>
      {me.role === "owner" ? <OwnerSettings /> : <p className="muted small">Ключи, бюджет и модели меняет Owner.</p>}
      <TelegramSettings />
    </>
  );
}
