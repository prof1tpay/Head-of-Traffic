import { useEffect, useState } from "react";
import { api } from "../api";

interface Ev { id: number; ts: string; actor: string; actor_name: string; type: string; payload: Record<string, unknown> }

/** Лента — только реальные записи журнала. Полный Agent Activity Center — волна 2. */
export function EventsPage() {
  const [events, setEvents] = useState<Ev[]>([]);
  const [type, setType] = useState("");
  useEffect(() => {
    const load = () => api<{ events: Ev[] }>(`/v1/events?limit=200${type ? `&type=${encodeURIComponent(type)}` : ""}`).then((r) => setEvents(r.events)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [type]);
  return (
    <>
      <header className="page-head">
        <h1>Журнал</h1>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Тип событий">
          <option value="">все</option><option value="device.">устройства</option><option value="gate.">Gate</option>
          <option value="runbook.">runbook-и</option><option value="incident.">инциденты</option><option value="action.">исполнение</option><option value="emergency.">аварийная остановка</option><option value="screen.">экраны</option><option value="auth.">вход</option><option value="host.">хосты</option>
        </select>
      </header>
      <table className="table">
        <thead><tr><th>Время</th><th>Событие</th><th>Кто</th><th>Детали</th></tr></thead>
        <tbody>{events.map((e) => (
          <tr key={e.id}><td className="small mono">{new Date(e.ts).toLocaleString("ru-RU")}</td><td>{e.type}</td><td className="small">{e.actor_name}</td><td className="small mono ellipsis">{JSON.stringify(e.payload)}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
