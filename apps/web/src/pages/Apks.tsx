import { useEffect, useState } from "react";
import { ago, api, uploadApk, type Apk } from "../api";

export function ApksPage() {
  const [apks, setApks] = useState<Apk[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api<{ apks: Apk[] }>("/v1/apks").then((r) => setApks(r.apks)).catch((e) => setMsg(e.message));
  useEffect(() => { void load(); }, []);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setMsg("Загружаю и проверяю…");
    try {
      const r = await uploadApk(f);
      setMsg(`Загружено: ${r.package} ${r.versionName ?? ""}, подпись ${r.signature}`);
      await load();
    } catch (e) {
      setMsg(`Не принято: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <header className="page-head"><h1>APK</h1></header>
      <section className="card">
        <p className="muted small">Файл проверяется: ZIP, манифест, наличие подписи. Устанавливается только после подтверждения, на телефон уходит ровно этот файл (сверка SHA-256).</p>
        <label className="upload"><input type="file" accept=".apk,application/vnd.android.package-archive" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} /></label>
        {msg && <p className="small">{msg}</p>}
      </section>
      <table className="table">
        <thead><tr><th>Пакет</th><th>Версия</th><th>Подпись</th><th>Размер</th><th>SHA-256</th><th>Загружен</th></tr></thead>
        <tbody>{apks.map((a) => (
          <tr key={a.sha256}><td>{a.package}<div className="muted small">{a.file_name}</div></td><td>{a.version_name ?? "—"} ({a.version_code ?? "?"})</td><td>{a.signature}</td><td>{(a.size / 1048576).toFixed(1)} МБ</td><td className="mono small">{a.sha256.slice(0, 16)}…</td><td className="muted small">{ago(a.created_at)}</td></tr>
        ))}</tbody>
      </table>
    </>
  );
}
