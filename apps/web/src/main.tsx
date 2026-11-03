import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, type Me } from "./api";
import { ApksPage } from "./pages/Apks";
import { ApprovalsPage } from "./pages/Approvals";
import { DevicePage } from "./pages/Device";
import { DevicesPage } from "./pages/Devices";
import { EventsPage } from "./pages/Events";
import { IncidentPage, IncidentsPage } from "./pages/Incidents";
import { AccountsPage } from "./pages/Accounts";
import { SimsPage } from "./pages/Sims";
import { ChiefPage } from "./pages/Chief";
import { SettingsPage } from "./pages/Settings";
import { EmergencyBanner, EmergencyButton, useSwitches } from "./Emergency";
import "./tokens.css";
import "./app.css";

/** Маршрут из hash: #/devices, #/devices/<id>, #/approvals, #/apks, #/events. */
function useRoute() {
  const [hash, setHash] = useState(location.hash || "#/devices");
  useEffect(() => {
    const on = () => setHash(location.hash || "#/devices");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash.slice(2).split("/");
}

function Login({ onDone }: { onDone: (u: Me) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ user: Me }>("/v1/auth/login", { body: { username, password, totp } });
      onDone(r.user);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 423 ? "Слишком много ошибок. Вход заблокирован на 15 минут." : "Неверный логин, пароль или код.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <form className="card login-card" onSubmit={submit}>
        <h1>Phone Farm OS</h1>
        <label>Логин<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required /></label>
        <label>Пароль<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <label>Код из Google Authenticator
          <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))} required />
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Проверяю…" : "Войти"}</button>
      </form>
    </main>
  );
}

const NAV = [
  ["chief", "Шеф"],
  ["devices", "Устройства"],
  ["incidents", "Инциденты"],
  ["accounts", "Аккаунты"],
  ["sims", "SIM"],
  ["approvals", "Подтверждения"],
  ["apks", "APK"],
  ["events", "Журнал"],
  ["settings", "Настройки"],
] as const;

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const route = useRoute();
  const [pending, setPending] = useState(0);
  const [incidents, setIncidents] = useState(0);
  const { switches, setSwitches } = useSwitches();
  useEffect(() => {
    const load = () => {
      api("/v1/actions?status=awaiting_approval").then((r) => setPending(r.actions.length)).catch(() => {});
      api("/v1/incidents?status=open").then((r) => setIncidents(r.incidents.length)).catch(() => {});
    };
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  const head = (route[0] ?? "").split("?")[0]!;
  const page = route[0] === "devices" && route[1] ? <DevicePage id={route[1]} me={me} />
    : route[0] === "incidents" && route[1] ? <IncidentPage id={route[1]} />
    : route[0] === "incidents" ? <IncidentsPage />
    : head === "accounts" ? <AccountsPage me={me} />
    : route[0] === "sims" ? <SimsPage me={me} />
    : route[0] === "chief" ? <ChiefPage />
    : route[0] === "settings" ? <SettingsPage me={me} />
    : route[0] === "approvals" ? <ApprovalsPage me={me} />
    : route[0] === "apks" ? <ApksPage />
    : route[0] === "events" ? <EventsPage />
    : <DevicesPage />;
  return (
    <div className="shell">
      <nav className="side" aria-label="Разделы">
        <div className="brand">Phone Farm OS</div>
        {NAV.map(([key, label]) => (
          <a key={key} href={`#/${key}`} className={head === key ? "active" : ""}>
            {label}
            {key === "approvals" && pending > 0 && <span className="badge">{pending}</span>}
            {key === "incidents" && incidents > 0 && <span className="badge error">{incidents}</span>}
          </a>
        ))}
        <EmergencyButton switches={switches} onChange={setSwitches} />
        <div className="side-foot">
          <span className="muted">{me.username} · {me.role === "owner" ? "Owner" : "Operator"}</span>
          <button className="link" onClick={async () => { await api("/v1/auth/logout", { body: {} }).catch(() => {}); onLogout(); }}>Выйти</button>
        </div>
      </nav>
      <main className="content"><EmergencyBanner switches={switches} me={me} onChange={setSwitches} />{page}</main>
    </div>
  );
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => { api<{ user: Me }>("/v1/me").then((r) => setMe(r.user)).catch(() => setMe(null)); }, []);
  if (me === undefined) return <main className="login"><p className="muted">Подключаюсь к API…</p></main>;
  if (me === null) return <Login onDone={setMe} />;
  return <Shell me={me} onLogout={() => setMe(null)} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
