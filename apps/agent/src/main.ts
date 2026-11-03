import os from "node:os";
import { buildHeartbeat } from "./beat.js";
import { adbExec, listDevices } from "./adb.js";
import { Collector } from "./telemetry.js";

const API = process.env.API_URL ?? `http://127.0.0.1:${process.env.API_PORT ?? 7300}`;
const TOKEN = process.env.AGENT_TOKEN;
const HOST_ID = process.env.HOST_ID ?? os.hostname();
const VERSION = "0.2.0";
const INTERVAL = Number(process.env.HEARTBEAT_MS ?? 15_000);

if (!TOKEN) {
  console.error("AGENT_TOKEN is not set");
  process.exit(1);
}

const collector = new Collector(adbExec());
let stopped = false;
let timer: NodeJS.Timeout | undefined;

async function beat() {
  const hb = await buildHeartbeat(
    { hostId: HOST_ID, hostName: os.hostname(), os: process.platform, agentVersion: VERSION },
    listDevices,
    collector,
  );
  try {
    const res = await fetch(`${API}/v1/agent/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(hb),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`heartbeat rejected: ${res.status}`);
    if (!hb.adbOk) console.warn("adb unavailable — reporting no device data");
  } catch (e) {
    console.error(`heartbeat failed: ${(e as Error).message}`); // API может перезапускаться — launchd поднимет, мы повторим
  }
}

// Следующий такт планируем после окончания текущего: медленный телефон не накапливает параллельные опросы.
async function loop() {
  const started = Date.now();
  await beat().catch((e) => console.error(`beat crashed: ${(e as Error).message}`));
  if (!stopped) timer = setTimeout(loop, Math.max(1_000, INTERVAL - (Date.now() - started)));
}

await loop();
const stop = () => { stopped = true; clearTimeout(timer); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
