import { useEffect, useRef, useState } from "react";
import { ACCOUNT_STATUS_LABEL, ACCOUNT_STATUS_TONE, ACTION_LABEL, ago, api, PLATFORM_LABEL, type Account, type ActionRow, type Apk, type Device, type IncidentRow, type Me, type Sim } from "../api";
import { IncidentList } from "./Incidents";
import { ScreenClient, type ScreenState } from "../screen";
import { StateBadge, val } from "./Devices";

const KEYS: [string, number][] = [["Назад", 4], ["Домой", 3], ["Приложения", 187], ["Enter", 66], ["⌫", 67], ["Громк −", 25], ["Громк +", 24], ["Питание", 26]];
const STATE_TEXT: Record<ScreenState, string> = { connecting: "подключаюсь…", starting: "запускаю трансляцию на телефоне…", live: "в эфире", stopped: "трансляция остановлена", error: "ошибка" };

function percentile(xs: number[], p: number) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}

function Screen({ device }: { device: Device }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const client = useRef<ScreenClient | null>(null);
  const [state, setState] = useState<{ s: ScreenState; reason?: string }>({ s: "connecting" });
  const [lat, setLat] = useState<number[]>([]);
  const [last, setLast] = useState<string>("");
  const [text, setText] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!canvas.current || !ScreenClient.supported()) return;
    const c = new ScreenClient(device.id, canvas.current, {
      onState: (s, reason) => setState({ s, reason }),
      onInputDone: (r) => {
        setLast(r.ok ? `${r.detail} · ${Math.round(r.clientMs)} мс (${r.via})` : `не выполнено: ${r.detail}`);
        if (r.ok && r.clientMs >= 0) setLat((xs) => [...xs.slice(-49), r.clientMs]);
      },
      onInputDenied: (reason) => setLast(`Gate отклонил: ${reason}`),
    });
    client.current = c;
    c.connect();
    return () => c.close();
  }, [device.id, attempt]);

  if (!ScreenClient.supported()) {
    // WebCodecs есть только в безопасном контексте: http://127.0.0.1 / localhost или HTTPS. По http://<IP в сети> его нет.
    return <div className="screen-box"><div className="screen-overlay"><p>Экран недоступен: откройте интерфейс по адресу http://127.0.0.1:7301 (или через HTTPS) в Chrome или Safari 16.4+.</p></div></div>;
  }
  const p50 = percentile(lat, 50);
  const p95 = percentile(lat, 95);
  return (
    <div className="screen-col">
      <div className={`screen-box ${state.s}`}>
        <canvas ref={canvas} className="screen" width={540} height={960} aria-label={`Экран ${device.name}`} />
        {state.s !== "live" && (
          <div className="screen-overlay">
            <p>{STATE_TEXT[state.s]}{state.reason ? `: ${state.reason}` : ""}</p>
            {(state.s === "error" || state.s === "stopped") && <button onClick={() => setAttempt((n) => n + 1)}>Переподключить</button>}
          </div>
        )}
      </div>
      <div className="keys">{KEYS.map(([label, code]) => <button key={code} onClick={() => client.current?.send({ kind: "key", keycode: code })}>{label}</button>)}</div>
      <form className="text-input" onSubmit={(e) => { e.preventDefault(); if (text) { client.current?.send({ kind: "text", text }); setText(""); } }}>
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Текст на телефон" placeholder="Текст на телефон" title="Текст не сохраняется в журнале" maxLength={1000} autoComplete="off" />
        <button>Ввести</button>
      </form>
      <p className="small muted">
        Ввод: {p50 === null ? "ещё не замерено" : `медиана ${Math.round(p50)} мс, 95% ≤ ${Math.round(p95!)} мс за ${lat.length} действий (цель ≤ 300 мс)`}
        {last && <><br />Последнее: {last}</>}
      </p>
    </div>
  );
}

function Actions({ device, me }: { device: Device; me: Me }) {
  const [pkg, setPkg] = useState("");
  const [apks, setApks] = useState<Apk[]>([]);
  const [apk, setApk] = useState("");
  const [msg, setMsg] = useState("");
  const [history, setHistory] = useState<ActionRow[]>([]);
  useEffect(() => { api<{ apks: Apk[] }>("/v1/apks").then((r) => { setApks(r.apks); if (r.apks[0]) setApk(r.apks[0].sha256); }).catch(() => {}); }, []);
  useEffect(() => {
    const load = () => api<{ actions: ActionRow[] }>("/v1/actions").then((r) => setHistory(r.actions.filter((a) => a.device_ids.includes(device.id) && a.type !== "input").slice(0, 10))).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [device.id]);

  const run = async (action: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    try {
      const r = await api("/v1/actions", { body: { action: { deviceId: device.id, ...action } } });
      setMsg(r.decision === "allow" ? "Отправлено на телефон" : r.decision === "needs_approval" ? "Ждёт подтверждения (раздел «Подтверждения»)" : `Gate отклонил: ${r.reason}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const transition = async (to: string) => {
    try { await api(`/v1/devices/${device.id}/transition`, { body: { to } }); setMsg("Готово"); } catch (e) { setMsg((e as Error).message); }
  };
  const pkgOk = /^[a-zA-Z0-9_.]+$/.test(pkg);
  return (
    <section className="card">
      <h2>Действия</h2>
      <div className="row">
        <button onClick={() => run({ type: "reconnect" })}>Переподключить</button>
        <button onClick={() => run({ type: "reboot" }, `Перезагрузить ${device.name}?`)}>Перезагрузить</button>
        {device.state === "incident" ? <button onClick={() => transition("resolve")}>Инцидент решён</button> : null}
        {device.state === "maintenance"
          ? <button onClick={() => transition("in_service")}>Вернуть в работу</button>
          : <button onClick={() => transition("maintenance")}>На обслуживание</button>}
      </div>
      <div className="row">
        <input value={pkg} onChange={(e) => setPkg(e.target.value.trim())} aria-label="Пакет приложения" placeholder="пакет, напр. com.zhiliaoapp.musically" className="mono" />
        <button disabled={!pkgOk} onClick={() => run({ type: "restart_app", packageName: pkg })}>Перезапустить</button>
        <button disabled={!pkgOk} onClick={() => run({ type: "open_play_store_page", packageName: pkg })}>Открыть в Play</button>
      </div>
      <div className="row">
        <select value={apk} onChange={(e) => setApk(e.target.value)} aria-label="APK">
          {apks.length === 0 && <option value="">нет загруженных APK</option>}
          {apks.map((a) => <option key={a.sha256} value={a.sha256}>{a.package} {a.version_name ?? ""} ({a.sha256.slice(0, 8)})</option>)}
        </select>
        <button disabled={!apk} onClick={() => run({ type: "install_apk", apkSha256: apk })}>Установить</button>
        <button disabled={!apk} onClick={() => run({ type: "update_apk", apkSha256: apk })}>Обновить</button>
      </div>
      {me.role === "owner" && <div className="row"><button className="danger" onClick={() => transition("retire").then(() => (location.hash = "#/devices"))}>Вывести из эксплуатации</button></div>}
      {msg && <p className="small">{msg}</p>}
      <h3>Последние действия</h3>
      {history.length === 0 ? <p className="muted small">пока нет</p> : (
        <ul className="history">
          {history.map((a) => <li key={a.id}><span>{ACTION_LABEL[a.type] ?? a.type}</span> <span className={`state ${a.status === "done" ? "ok" : a.status === "failed" || a.status === "denied" ? "error" : "muted"}`}>{a.status}</span> <span className="muted small">{ago(a.created_at)}{a.result?.detail ? ` · ${a.result.detail}` : ""}</span></li>)}
        </ul>
      )}
    </section>
  );
}

/** Приложения, которые должны работать: упало — runbook перезапускает, падает снова и снова — инцидент. */
function WatchedApps({ device, onSaved }: { device: Device; onSaved: () => void }) {
  const [pkg, setPkg] = useState("");
  const [msg, setMsg] = useState("");
  const missing = device.telemetry.snapshot.appsMissing;
  const save = async (list: string[]) => {
    try { await api(`/v1/devices/${device.id}`, { body: { watchedPackages: list } }); setMsg(""); onSaved(); } catch (e) { setMsg((e as Error).message === "bad request" ? "Неверное имя пакета (пример: com.zhiliaoapp.musically)" : (e as Error).message); }
  };
  return (
    <section className="card">
      <h2>Наблюдаемые приложения</h2>
      <p className="small muted">Если приложение из списка не запущено 2 замера подряд (~15–30 с), его перезапустит автоматика. Ход — в журнале.</p>
      {device.watchedPackages.length === 0 ? <p className="small muted">Список пуст.</p> : (
        <ul className="history">
          {device.watchedPackages.map((p) => (
            <li key={p} className="watched">
              <span className="mono">{p}</span>
              {missing === null ? <span className="muted small">нет данных</span>
                : missing.includes(p) ? <span className="state error">не запущено</span> : <span className="state ok">работает</span>}
              <button className="link" onClick={() => save(device.watchedPackages.filter((x) => x !== p))}>убрать</button>
            </li>
          ))}
        </ul>
      )}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (pkg) void save([...new Set([...device.watchedPackages, pkg])]).then(() => setPkg("")); }}>
        <input className="mono" aria-label="Пакет для наблюдения" value={pkg} onChange={(e) => setPkg(e.target.value.trim())} placeholder="com.zhiliaoapp.musically" />
        <button disabled={!pkg}>Добавить</button>
      </form>
      {msg && <p className="error-text small">{msg}</p>}
    </section>
  );
}

/** Аккаунты и SIM этого телефона (учёт; пароли — в разделе «Аккаунты» по коду TOTP). */
function DeviceAccounts({ id }: { id: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sims, setSims] = useState<Sim[]>([]);
  useEffect(() => {
    void Promise.all([api<{ accounts: Account[] }>(`/v1/accounts?device=${id}`), api<{ sims: Sim[] }>(`/v1/sims?device=${id}`)])
      .then(([a, s]) => { setAccounts(a.accounts); setSims(s.sims); }).catch(() => {});
  }, [id]);
  return (
    <section className="card">
      <h2>Аккаунты и SIM</h2>
      {sims.length > 0 && <p className="small">SIM: {sims.map((s) => `${s.msisdn ?? s.iccid ?? "?"}${s.slot ? ` (слот ${s.slot})` : ""}`).join(", ")}</p>}
      {accounts.length === 0 ? <p className="muted small">Аккаунтов на этом телефоне нет.</p> : (
        <ul className="history">
          {accounts.map((a) => <li key={a.id}>{PLATFORM_LABEL[a.platform]} · <strong>{a.handle}</strong> <span className={`state ${ACCOUNT_STATUS_TONE[a.status]}`}>{ACCOUNT_STATUS_LABEL[a.status]}</span></li>)}
        </ul>
      )}
      <p className="small"><a href={`#/accounts?device=${id}`}>Открыть в разделе «Аккаунты» →</a></p>
    </section>
  );
}

function DeviceIncidents({ id }: { id: string }) {
  const [rows, setRows] = useState<IncidentRow[]>([]);
  useEffect(() => {
    const load = () => api<{ incidents: IncidentRow[] }>(`/v1/incidents?status=open&device=${id}`).then((r) => setRows(r.incidents)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [id]);
  if (!rows.length) return null;
  return <section className="card incident-card"><h2>Открытые инциденты</h2><IncidentList rows={rows} /></section>;
}

export function DevicePage({ id, me }: { id: string; me: Me }) {
  const [d, setD] = useState<Device | null>(null);
  const [error, setError] = useState("");
  const load = () => api<{ device: Device }>(`/v1/devices/${id}`).then((r) => { setD(r.device); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [id]);
  if (!d) return <p className={error ? "error-text" : "muted"}>{error || "Загружаю…"}</p>;
  const s = d.telemetry.snapshot;
  const canView = d.adbState === "device" && ["online", "degraded", "maintenance", "incident"].includes(d.state);
  return (
    <>
      <header className="page-head">
        <a href="#/devices" className="muted">← Устройства</a>
        <h1>{d.name ?? d.serial}</h1>
        <StateBadge state={d.state} />
        <span className="muted small">{d.stateReason}</span>
      </header>
      <div className="device-grid">
        {canView ? <Screen device={d} /> : <div className="screen-col"><div className="screen-box error"><div className="screen-overlay"><p>Телефон не на связи — экрана нет.</p></div></div></div>}
        <div className="side-col">
          <DeviceIncidents id={d.id} />
          <section className="card">
            <h2>Телеметрия</h2>
            <dl className="kv">
              <dt>Батарея</dt><dd>{val(s.batteryPct, "%")}{s.charging ? " · заряжается" : ""}</dd>
              <dt>Температура</dt><dd>{val(s.tempC === null ? null : s.tempC.toFixed(1), " °C")}</dd>
              <dt>Сеть</dt><dd>{val(s.net)}</dd>
              <dt>Свободно памяти</dt><dd>{val(s.memFreeMb, " МБ")}</dd>
              <dt>Свободно на диске</dt><dd>{val(s.diskFreeMb === null ? null : (s.diskFreeMb / 1024).toFixed(1), " ГБ")}</dd>
              <dt>Модель</dt><dd>{d.model ?? "—"} · Android {d.android ?? "?"}</dd>
              <dt>Serial</dt><dd className="mono">{d.serial}</dd>
              <dt>Последняя связь</dt><dd>{ago(d.lastSeen)}</dd>
              <dt>Группы</dt><dd>{d.groups.map((g) => g.name).join(", ") || "—"}</dd>
              <dt>Теги</dt><dd>{d.tags.join(", ") || "—"}</dd>
            </dl>
          </section>
          <WatchedApps device={d} onSaved={load} />
          <DeviceAccounts id={d.id} />
          <Actions device={d} me={me} />
        </div>
      </div>
    </>
  );
}
