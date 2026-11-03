import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { startMaintenance } from "./maintenance.js";
import { migrate, MIGRATIONS_DIR } from "./migrate.js";

const cfg = loadConfig();
const db = new pg.Pool({ connectionString: cfg.DATABASE_URL });
await migrate(db, MIGRATIONS_DIR);
const app = buildApp({
  db, agentToken: cfg.AGENT_TOKEN, masterKey: cfg.MASTER_KEY, gatePrivateKey: cfg.GATE_PRIVATE_KEY, secureCookie: cfg.SECURE_COOKIE === "1",
  dataDir: cfg.DATA_DIR, allowedOrigins: cfg.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
  maxStreamsPerHost: cfg.MAX_STREAMS_PER_HOST,
});

const stopMaintenance = await startMaintenance(db, app.log, cfg.DATA_DIR);

const shutdown = async () => {
  stopMaintenance();
  await app.close();
  await db.end();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ host: cfg.API_HOST, port: cfg.API_PORT });
