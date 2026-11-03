import { useEffect, useState } from "react";
import { ago, api, STATE_LABEL, STATE_TONE, type Device } from "../api";

export function StateBadge({ state }: { state: string }) {
  return <span className={`state ${STATE_TONE[state] ?? "muted"}`}>{STATE_LABEL[state] ?? state}</span>;
}

/** Значение телеметрии или честное «нет данных». */
export const val = (v: number | string | null | undefined, unit = "") => (v === null || v === undefined ? <span className="muted">нет данных</span> : `${v}${unit}`);

function Enroll({ device, groups, onDone }: { device: Device; groups: { id: string; name: string }[]; onDone: () => void }) {
  const [name, setName] = useState(device.model ?? "");
  const [groupIds, setGroupIds] = useState<string[]>(groups[0] ? [groups[0].id] : []);
  const [newGroup, setNewGroup] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      let ids = groupIds;
      if (newGroup.trim()) ids = [...ids, (await api<{ id: string }>("/v1/groups", { body: { name: newGroup.trim() } })).id];
      await api(`/v1/devices/${device.id}/enroll`, { body: { name, groupIds: ids, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) } });
      onDone();
    } catch (e) {
      setError((e as Error).message === "name already used" ? "Это имя уже занято" : (e as Error).message);
    }
  };
  return (
    <form className="enroll" onSubmit={submit}>
      <label>Имя<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={64} /></label>
      <fieldset>
        <legend>Группы</legend>
        {groups.map((g) => (
          <label key={g.id} className="check">
            <input type="checkbox" checked={groupIds.includes(g.id)} onChange={(e) => setGroupIds(e.target.checked ? [...groupIds, g.id] : groupIds.filter((x) => x !== g.id))} />
            {g.name}
          </label>
        ))}
        <input placeholder="новая группа" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} maxLength={64} />
      </fieldset>
      <label>Теги через запятую<input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tiktok, test" /></label>
      {error && <p className="error-text">{error}</p>}
      <button className="primary" disabled={!name || (!groupIds.length && !newGroup.trim())}>Добавить в реестр</button>
    </form>
  );
}

export function DevicesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const load = async () => {
    try {
      const [d, g] = await Promise.all([api<{ devices: Device[] }>("/v1/devices"), api<{ groups: { id: string; name: string }[] }>("/v1/groups")]);
      setDevices(d.devices);
      setGroups(g.groups);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => { void load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  if (error && !devices) return <p className="error-text">Нет связи с API: {error}</p>;
  if (!devices) return <p className="muted">Загружаю…</p>;
  const waiting = devices.filter((d) => d.state === "pending_enroll" || d.state === "unauthorized" || d.state === "discovered");
  const enrolled = devices.filter((d) => !waiting.includes(d));
  return (
    <>
      <header className="page-head"><h1>Устройства</h1>{error && <span className="error-text">нет связи с API — данные могут быть устаревшими</span>}</header>
      {waiting.length > 0 && (
        <section className="card">
          <h2>Новые телефоны</h2>
          {waiting.map((d) => (
            <div key={d.id} className="waiting">
              <div><strong>{d.model ?? d.serial}</strong> <span className="muted mono">{d.serial}</span> <StateBadge state={d.state} /></div>
              {d.state === "pending_enroll" ? <Enroll device={d} groups={groups} onDone={load} /> : <p className="muted">{d.stateReason || "подключите телефон и разрешите отладку по USB"}</p>}
            </div>
          ))}
        </section>
      )}
      {enrolled.length === 0 && waiting.length === 0 ? (
        <section className="card empty">
          <h2>Телефонов пока нет</h2>
          <p className="muted">Подключите телефон или запустите Android Emulator — он появится здесь сам в течение 15 секунд.</p>
        </section>
      ) : (
        <table className="table">
          <thead><tr><th>Имя</th><th>Состояние</th><th>Батарея</th><th>Темп.</th><th>Сеть</th><th>Группы</th><th>Связь</th></tr></thead>
          <tbody>
            {enrolled.map((d) => {
              const s = d.telemetry.snapshot;
              return (
                <tr key={d.id} onClick={() => (location.hash = `#/devices/${d.id}`)} className="clickable">
                  <td><a href={`#/devices/${d.id}`}>{d.name}</a><div className="muted small">{d.model} · Android {d.android ?? "?"}</div></td>
                  <td><StateBadge state={d.state} />{d.openIncidents > 0 && <span className="state error"> инцидентов: {d.openIncidents}</span>}{d.stateReason && <div className="muted small">{d.stateReason}</div>}</td>
                  <td>{val(s.batteryPct, "%")}{s.charging ? " ⚡" : ""}</td>
                  <td>{val(s.tempC === null ? null : s.tempC.toFixed(1), "°")}</td>
                  <td>{val(s.net)}</td>
                  <td>{d.groups.map((g) => g.name).join(", ")}</td>
                  <td className="muted small">{ago(d.lastSeen)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
