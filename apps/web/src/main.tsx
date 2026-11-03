import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./tokens.css";

type Health = "loading" | "ok" | "down";

function App() {
  const [health, setHealth] = useState<Health>("loading");
  useEffect(() => {
    const check = () =>
      fetch("/api/health").then((r) => setHealth(r.ok ? "ok" : "down")).catch(() => setHealth("down"));
    check();
    const t = setInterval(check, 10_000);
    return () => clearInterval(t);
  }, []);
  const label = { loading: "проверяю…", ok: "API на связи", down: "нет связи с API" }[health];
  const color = { loading: "var(--muted)", ok: "var(--ok)", down: "var(--error)" }[health];
  return (
    <main style={{ padding: 24, maxWidth: 720, margin: "0 auto" }}>
      <h1 style={{ marginTop: 0 }}>Phone Farm OS</h1>
      <p style={{ color: "var(--muted)" }}>Каркас M0. Реестр устройств появится в M2.</p>
      <p><span style={{ color }}>●</span> {label}</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
