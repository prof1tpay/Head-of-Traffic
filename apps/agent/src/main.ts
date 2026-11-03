import os from "node:os";
import { listDevices } from "./adb.js";

const API = process.env.API_URL ?? `http://127.0.0.1:${process.env.API_PORT ?? 7300}`;
const TOKEN = process.env.AGENT_TOKEN;
const HOST_ID = process.env.HOST_ID ?? os.hostname();
const VERSION = "0.0.1";
const INTERVAL = Number(process.env.HEARTBEAT_MS ?? 15_000);

if (!TOKEN) {
  console.error("AGENT_TOKEN is not set");
  process.exit(1);
}

async function beat() {
  const devices = await listDevices();
  try {
    const res = await fetch(`${API}/v1/agent/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ hostId: HOST_ID, hostName: os.hostname(), os: process.platform, agentVersion: VERSION, devices: devices ?? [] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`heartbeat rejected: ${res.status}`);
    if (devices === null) console.warn("adb unavailable — reporting no device data");
  } catch (e) {
    console.error(`heartbeat failed: ${(e as Error).message}`); // API может перезапускаться — launchd поднимет, мы повторим
  }
}

await beat();
const timer = setInterval(beat, INTERVAL);
const stop = () => { clearInterval(timer); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
