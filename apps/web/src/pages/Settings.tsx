import { useEffect, useState } from "react";
import { api, type Me } from "../api";
import { fmtTime, LANG_NAMES, useL, useLang, type Lang } from "../i18n";
import { useTheme, type ThemeMode } from "../theme";
import { Card, PageHead, useAgo } from "../ui/kit";

interface Key { name: string; set: boolean; updatedAt: string | null }
interface Provider { name: string; baseUrl: string; models: { fast: string; pro: string }; keys: string[]; prices: Record<string, { in: number; out: number }> }
interface Llm { providers: Provider[]; monthlyBudgetUsd: number; maxInputTokens: number; maxOutputTokens: number; timeoutMs: number }
interface ChiefS { summaryTime: string; weeklyReport: boolean; weeklyDay: number; autoTriage: boolean; triageMinSeverity: "low" | "medium" | "high"; triageMaxPerHour: number }
interface Chat { chat_id: string; title: string; username: string; alerts: Record<string, boolean>; linked_at: string }

function Appearance() {
  const L = useL();
  const { lang, setLang } = useLang();
  const { mode, setMode } = useTheme();
  return (
    <Card title={L.settings.appearance}>
      <div className="account-form">
        <fieldset className="seg-field">
          <legend>{L.settings.theme}</legend>
          <div className="seg">
            {(["system", "dark", "light"] as ThemeMode[]).map((m) => (
              <label key={m} className={mode === m ? "on" : ""}><input type="radio" name="theme" checked={mode === m} onChange={() => setMode(m)} />{L.shell.theme[m]}</label>
            ))}
          </div>
        </fieldset>
        <fieldset className="seg-field">
          <legend>{L.settings.lang}</legend>
          <div className="seg">
            {(Object.entries(LANG_NAMES) as [Lang, string][]).map(([v, label]) => (
              <label key={v} className={lang === v ? "on" : ""} lang={v}><input type="radio" name="lang" checked={lang === v} onChange={() => setLang(v)} />{label}</label>
            ))}
          </div>
        </fieldset>
      </div>
    </Card>
  );
}

function KeyRow({ k, onSaved }: { k: Key; onSaved: () => void }) {
  const L = useL();
  const S = L.settings;
  const ago = useAgo();
  const [v, setV] = useState("");
  const [msg, setMsg] = useState("");
  const label = S.keyLabels[k.name] ?? k.name;
  return (
    <form className="row key-row" onSubmit={async (e) => { e.preventDefault(); try { await api("/v1/secrets", { body: { ownerType: "system", ownerId: k.name, kind: "api_key", value: v } }); setV(""); setMsg(L.common.saved); onSaved(); } catch (err) { setMsg((err as Error).message); } }}>
      <span className="key-name">{label}<br /><span className={`small ${k.set ? "ok-text" : "muted"}`}>{k.set ? S.keySet(ago(k.updatedAt)) : S.keyNotSet}</span></span>
      <input type="password" autoComplete="new-password" aria-label={label} value={v} onChange={(e) => setV(e.target.value)} placeholder={k.set ? S.keyReplace : S.keyPaste} />
      <button disabled={!v}>{L.common.save}</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </form>
  );
}

function OwnerSettings() {
  const L = useL();
  const S = L.settings;
  const [keys, setKeys] = useState<Key[]>([]);
  const [llm, setLlm] = useState<Llm | null>(null);
  const [chief, setChief] = useState<ChiefS | null>(null);
  const [msg, setMsg] = useState("");
  const load = async () => { const s = await api<{ keys: Key[]; llm: Llm; chief: ChiefS }>("/v1/settings"); setKeys(s.keys); setLlm(s.llm); setChief(s.chief); };
  useEffect(() => { void load().catch((e) => setMsg(e.message)); }, []);
  if (!llm || !chief) return <p className="muted">{msg || L.common.loading}</p>;
  const p = llm.providers[0]!;
  const setP = (patch: Partial<Provider>) => setLlm({ ...llm, providers: [{ ...p, ...patch }, ...llm.providers.slice(1)] });
  const price = (model: string) => p.prices[model] ?? { in: 0, out: 0 };
  const setPrice = (model: string, k: "in" | "out", v: number) => setP({ prices: { ...p.prices, [model]: { ...price(model), [k]: v } } });
  const save = async (key: "llm" | "chief", body: unknown) => { try { await api(`/v1/settings/${key}`, { body }); setMsg(L.common.saved); } catch (e) { setMsg((e as Error).message); } };
  return (
    <>
      <Card title={S.keys}>
        <p className="muted small">{S.keysHint}</p>
        {keys.map((k) => <KeyRow key={k.name} k={k} onSaved={load} />)}
      </Card>
      <Card title={S.llm}>
        <div className="account-form">
          <label>{S.budget}<input type="number" min={0} step="1" value={llm.monthlyBudgetUsd} onChange={(e) => setLlm({ ...llm, monthlyBudgetUsd: Number(e.target.value) })} /></label>
          <label>{S.baseUrl}<input value={p.baseUrl} onChange={(e) => setP({ baseUrl: e.target.value })} /></label>
          <label>{S.modelFast}<input value={p.models.fast} onChange={(e) => setP({ models: { ...p.models, fast: e.target.value } })} /></label>
          <label>{S.modelPro}<input value={p.models.pro} onChange={(e) => setP({ models: { ...p.models, pro: e.target.value } })} /></label>
          {[...new Set([p.models.fast, p.models.pro])].map((m) => (
            <div key={m} className="wide row">
              <span className="small mono">{S.pricePer(m)}</span>
              <label>{S.priceIn}<input type="number" min={0} step="0.01" value={price(m).in} onChange={(e) => setPrice(m, "in", Number(e.target.value))} /></label>
              <label>{S.priceOut}<input type="number" min={0} step="0.01" value={price(m).out} onChange={(e) => setPrice(m, "out", Number(e.target.value))} /></label>
            </div>
          ))}
          <p className="wide muted small">{S.priceHint}</p>
          <div className="wide"><button className="primary" onClick={() => save("llm", llm)}>{L.common.save}</button></div>
        </div>
      </Card>
      <Card title={S.summaries}>
        <div className="account-form">
          <label>{S.summaryTime}<input type="time" value={chief.summaryTime} onChange={(e) => setChief({ ...chief, summaryTime: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={chief.weeklyReport} onChange={(e) => setChief({ ...chief, weeklyReport: e.target.checked })} /> {S.weekly}</label>
          <label>{S.weeklyDay}<select value={chief.weeklyDay} onChange={(e) => setChief({ ...chief, weeklyDay: Number(e.target.value) })}>{S.days.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></label>
          <label className="check wide"><input type="checkbox" checked={chief.autoTriage} onChange={(e) => setChief({ ...chief, autoTriage: e.target.checked })} /> {S.autoTriage}</label>
          <label>{S.triageMin}<select value={chief.triageMinSeverity} disabled={!chief.autoTriage} onChange={(e) => setChief({ ...chief, triageMinSeverity: e.target.value as ChiefS["triageMinSeverity"] })}>
            {(["low", "medium", "high"] as const).map((s) => <option key={s} value={s}>{L.severity[s]}</option>)}
          </select></label>
          <label>{S.triageMax}<input type="number" min={0} max={60} value={chief.triageMaxPerHour} disabled={!chief.autoTriage} onChange={(e) => setChief({ ...chief, triageMaxPerHour: Number(e.target.value) })} /></label>
          <p className="wide muted small">{S.triageHint}</p>
          <div className="wide"><button className="primary" onClick={() => save("chief", chief)}>{L.common.save}</button></div>
        </div>
      </Card>
      {msg && <p className="small" role="status">{msg}</p>}
    </>
  );
}

function TelegramSettings() {
  const L = useL();
  const S = L.settings;
  const { lang } = useLang();
  const ago = useAgo();
  const [chats, setChats] = useState<Chat[]>([]);
  const [running, setRunning] = useState(false);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const load = async () => { const r = await api<{ chats: Chat[]; running: boolean }>("/v1/telegram/chats"); setChats(r.chats); setRunning(r.running); };
  useEffect(() => { void load().catch(() => {}); const t = setInterval(() => load().catch(() => {}), 5000); return () => clearInterval(t); }, []);
  const toggle = async (c: Chat, k: string) => { await api(`/v1/telegram/chats/${c.chat_id}/alerts`, { body: { [k]: !c.alerts[k] } }); await load(); };
  return (
    <Card title={S.telegram}>
      <p className="small">{running ? <span className="ok-text">{S.botRunning}</span> : <span className="muted">{S.botStopped}</span>}</p>
      <button onClick={async () => setCode(await api("/v1/telegram/link-code", { body: {} }))}>{S.link}</button>
      {code && <p className="link-code">{S.sendBot} <code className="mono">/link {code.code}</code> <span className="muted small">{S.codeValid(fmtTime(lang, code.expiresAt))}</span></p>}
      {chats.map((c) => (
        <div key={c.chat_id} className="tg-chat">
          <p><strong>{c.title || c.chat_id}</strong> <span className="muted small">· {c.username} · {S.linked(ago(c.linked_at))}</span> <button className="link" onClick={async () => { if (confirm(S.unlinkConfirm)) { await api(`/v1/telegram/chats/${c.chat_id}/delete`, { body: {} }); await load(); } }}>{S.unlink}</button></p>
          <div className="toggles">{Object.keys(S.alerts).map((k) => <label key={k} className="check"><input type="checkbox" checked={!!c.alerts[k]} onChange={() => toggle(c, k)} />{S.alerts[k]}</label>)}</div>
        </div>
      ))}
      <p className="muted small">{S.tgHint}</p>
    </Card>
  );
}

export function SettingsPage({ me }: { me: Me }) {
  const L = useL();
  return (
    <>
      <PageHead title={L.settings.title} icon="settings" />
      <Appearance />
      {me.role === "owner" ? <OwnerSettings /> : <p className="muted small">{L.settings.ownerOnly}</p>}
      <TelegramSettings />
    </>
  );
}
