import { z } from "zod";

const b64len = (n: number) => z.string().refine((s) => Buffer.from(s, "base64").length === n, `must be ${n} bytes base64`);

const Env = z.object({
  DATABASE_URL: z.string().url(),
  API_HOST: z.string().default("127.0.0.1"), // наружу не слушаем: удалённо — только через туннель
  API_PORT: z.coerce.number().int().default(7300),
  AGENT_TOKEN: z.string().min(32, "AGENT_TOKEN must be at least 32 chars; run scripts/init-secrets.sh"),
  MASTER_KEY: b64len(32),
  GATE_PRIVATE_KEY: z.string().min(40),
  SECURE_COOKIE: z.enum(["0", "1"]).default("0"),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration: ${msg}`);
  }
  return parsed.data;
}
