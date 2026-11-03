import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig, loadKeys } from "./config.js";
import { Vault } from "./vault.js";
import { startMaintenance } from "./maintenance.js";
import { migrate, MIGRATIONS_DIR } from "./migrate.js";

const cfg = loadConfig();
const keys = await loadKeys(cfg);
const vault = await Vault.create(keys.vaultKey);
const db = new pg.Pool({ connectionString: cfg.DATABASE_URL });
await migrate(db, MIGRATIONS_DIR);
const app = buildApp({
  db, agentToken: cfg.AGENT_TOKEN, masterKey: keys.masterKey, gatePrivateKey: keys.gatePrivateKey, vault, secureCookie: cfg.SECURE_COOKIE === "1",
  dataDir: cfg.DATA_DIR, allowedOrigins: cfg.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
  maxStreamsPerHost: cfg.MAX_STREAMS_PER_HOST, startTelegram: true, telegramApiRoot: cfg.TELEGRAM_API_ROOT,
});

const stopMaintenance = await startMaintenance(db, app.log, cfg.DATA_DIR, app.pfo.chief);

const shutdown = async () => {
  stopMaintenance();
  await app.close();
  await db.end();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ host: cfg.API_HOST, port: cfg.API_PORT });
