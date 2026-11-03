import { useEffect, useState } from "react";
import { ago, api, SECRET_KIND_LABEL, type Me, type SecretMeta } from "../api";

const SHOW_SECONDS = 30;

/** Один секрет: «Показать» по свежему коду TOTP, значение видно 30 с и скрывается само. */
function SecretRow({ s, me, onChanged }: { s: SecretMeta; me: Me; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState("");
  const [value, setValue] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (value === null) return;
    const t = setInterval(() => setLeft((n) => { if (n <= 1) { setValue(null); return 0; } return n - 1; }), 1000);
    return () => clearInterval(t);
  }, [value]);

  const reveal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ value: string }>(`/v1/secrets/${s.id}/reveal`, { body: { totp: code } });
      setValue(r.value);
      setLeft(SHOW_SECONDS);
      setAsking(false);
      setCode("");
      setMsg("");
      onChanged();
    } catch (err) {
      setMsg((err as Error).message);
      setCode("");
    }
  };
  const remove = async () => {
    if (!confirm(`Удалить «${SECRET_KIND_LABEL[s.kind]}${s.label ? ` · ${s.label}` : ""}»? Восстановить будет нельзя.`)) return;
    try { await api(`/v1/secrets/${s.id}/delete`, { body: {} }); onChanged(); } catch (err) { setMsg((err as Error).message); }
  };
  return (
    <li className="secret">
      <div className="secret-head">
        <strong>{SECRET_KIND_LABEL[s.kind] ?? s.kind}</strong>{s.label && <span className="muted"> · {s.label}</span>}
        <span className="muted small">обновлён {ago(s.updatedAt)} · показан {s.revealCount} раз{s.lastRevealedAt ? `, последний ${ago(s.lastRevealedAt)}` : ""}</span>
      </div>
      {value !== null ? (
        <div className="secret-value">
          <code className="mono">{value}</code>
          <button onClick={() => navigator.clipboard?.writeText(value)}>Копировать</button>
          <button onClick={() => setValue(null)}>Скрыть ({left} с)</button>
        </div>
      ) : asking ? (
        <form className="row" onSubmit={reveal}>
          <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="код TOTP" aria-label="Код TOTP для показа"
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <button className="primary" disabled={code.length !== 6}>Показать</button>
          <button type="button" onClick={() => { setAsking(false); setMsg(""); }}>Отмена</button>
        </form>
      ) : (
        <div className="row">
          <span className="mono muted">••••••••</span>
          <button onClick={() => setAsking(true)}>Показать</button>
          {me.role === "owner" && <button className="link" onClick={remove}>удалить</button>}
        </div>
      )}
      {msg && <p className="error-text small">{msg}</p>}
    </li>
  );
}

/** Секреты аккаунта или SIM. Значение только записывается; увидеть — по коду TOTP, каждый показ в журнале. */
export function SecretsPanel({ ownerType, ownerId, secrets, me, kinds, onChanged }: {
  ownerType: "account" | "sim"; ownerId: string; secrets: SecretMeta[]; me: Me; kinds: string[]; onChanged: () => void;
}) {
  const [kind, setKind] = useState(kinds[0]!);
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ replaced: boolean }>("/v1/secrets", { body: { ownerType, ownerId, kind, label, value } });
      setValue("");
      setLabel("");
      setMsg(r.replaced ? "Заменено" : "Сохранено");
      onChanged();
    } catch (err) {
      setMsg((err as Error).message);
    }
  };
  return (
    <div className="secrets">
      <h3>Хранилище</h3>
      {secrets.length === 0 ? <p className="muted small">Пока ничего.</p> : <ul className="secret-list">{secrets.map((s) => <SecretRow key={s.id} s={s} me={me} onChanged={onChanged} />)}</ul>}
      <form className="row" onSubmit={save} autoComplete="off">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Вид секрета">
          {kinds.map((k) => <option key={k} value={k}>{SECRET_KIND_LABEL[k]}</option>)}
        </select>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="подпись (необяз.)" maxLength={64} aria-label="Подпись секрета" />
        <input type="password" autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} placeholder="значение" aria-label="Значение секрета" maxLength={4096} />
        <button disabled={!value}>Сохранить</button>
      </form>
      <p className="muted small">Значение шифруется сразу и больше не показывается без кода TOTP. Сохранение с той же подписью заменяет старое.</p>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
