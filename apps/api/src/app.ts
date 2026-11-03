import { timingSafeEqual } from "node:crypto";
import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { DEVICE_STATES, DeviceNameSchema, GroupNameSchema, HeartbeatSchema, MANUAL_TARGETS, TagSchema } from "@pfo/shared";
import { checkTotp, createUser, login, logout, revokeAllSessions, userFromToken, type User } from "./auth.js";
import { appendEvent } from "./events.js";
import { decideAction, dispatchQueued, recordResult, submitAction } from "./gate.js";
import {
  createGroup, deleteGroup, enrollDevice, getDevice, listDevices, listGroups, listHosts, processHeartbeat,
  renameGroup, telemetrySeries, transitionDevice, updateDevice, type Result,
} from "./devices.js";

const Uuid = z.string().uuid();
const Enroll = z.object({
  name: DeviceNameSchema,
  groupIds: z.array(Uuid).min(1).max(50),
  tags: z.array(TagSchema).max(30).default([]),
});
const UpdateDevice = z.object({
  name: DeviceNameSchema.optional(),
  tags: z.array(TagSchema).max(30).optional(),
  groupIds: z.array(Uuid).max(50).optional(),
});
const Transition = z.object({ to: z.enum(MANUAL_TARGETS) });
const GroupBody = z.object({ name: GroupNameSchema });
const DeviceQuery = z.object({
  state: z.enum(DEVICE_STATES).optional(),
  tag: TagSchema.optional(),
  group: Uuid.optional(),
  retired: z.enum(["0", "1"]).default("0"),
});
const SeriesQuery = z.object({ hours: z.coerce.number().int().min(1).max(720).default(24) });
const EventsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  before: z.coerce.number().int().positive().optional(),
  type: z.string().regex(/^[a-z_.]{1,64}$/).optional(),
  device: z.string().max(64).optional(),
});
const Login = z.object({ username: z.string().max(64), password: z.string().max(256), totp: z.string().max(6) });
const Decide = z.object({ totp: z.string().max(6).optional() });
const NewUser = z.object({ username: z.string().regex(/^[a-z0-9_.-]{3,32}$/), password: z.string().min(12).max(256) });
const Result = z.object({ ok: z.boolean(), detail: z.string().max(5000).default("") });

const COOKIE = "pfo_session";

export interface AppOptions { db: pg.Pool; agentToken: string; masterKey: string; gatePrivateKey: string; secureCookie?: boolean }

declare module "fastify" { interface FastifyRequest { user?: User; hostId?: string } }

function tokenOk(header: string | undefined, expected: string): boolean {
  if (!header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildApp(opts: AppOptions): FastifyInstance {
  const { db } = opts;
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info", redact: ["req.headers.authorization", "req.headers.cookie"] },
    bodyLimit: 1_000_000,
  });
  app.register(cookie);

  // CSRF: изменяющие запросы принимаем только как JSON — обычная HTML-форма с чужого сайта так не умеет. Плюс SameSite=Strict.
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      return reply.code(415).send({ error: "json only" });
    }
  });

  const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await userFromToken(db, req.cookies[COOKIE]);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    req.user = user;
  };
  const requireOwner = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (req.user?.role !== "owner") return reply.code(403).send({ error: "owner only" });
  };
  const requireAgent = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!tokenOk(req.headers.authorization, opts.agentToken)) return reply.code(401).send({ error: "unauthorized" });
  };

  app.get("/health", async () => {
    await db.query("SELECT 1");
    return { ok: true };
  });

  // ---- вход ----
  app.post("/v1/auth/login", async (req, reply) => {
    const b = Login.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    const r = await login(db, opts.masterKey, b.data.username, b.data.password, b.data.totp);
    if (!r.ok) return reply.code(r.reason === "locked" ? 423 : 401).send({ error: r.reason });
    reply.setCookie(COOKIE, r.token, { httpOnly: true, sameSite: "strict", secure: opts.secureCookie ?? false, path: "/", maxAge: 12 * 3600 });
    return { user: r.user };
  });
  app.post("/v1/auth/logout", { preHandler: requireUser }, async (req, reply) => {
    await logout(db, req.cookies[COOKIE]!);
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });
  app.get("/v1/me", { preHandler: requireUser }, async (req) => ({ user: req.user }));
  app.post("/v1/auth/revoke-all", { preHandler: requireOwner }, async (req) => {
    await revokeAllSessions(db, req.user!);
    return { ok: true };
  });

  // ---- пользователи: добавлять может только владелец ----
  app.post("/v1/users", { preHandler: requireOwner }, async (req, reply) => {
    const b = NewUser.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    try {
      const u = await createUser(db, opts.masterKey, { ...b.data, role: "operator" });
      await appendEvent(db, { actor: `owner:${req.user!.id}`, type: "user.added", payload: { id: u.id }, audit: true });
      return { id: u.id, otpauth: u.otpauth }; // показывается один раз — для QR в Google Authenticator
    } catch (e) {
      if ((e as { code?: string }).code === "23505") return reply.code(409).send({ error: "username taken" });
      throw e;
    }
  });

  // ---- действия: только через Gate ----
  app.post("/v1/actions", { preHandler: requireUser }, async (req) => {
    const u = req.user!;
    return submitAction(db, (req.body as { action?: unknown })?.action, { kind: u.role, id: u.id });
  });
  app.get("/v1/actions", { preHandler: requireUser }, async () => {
    const { rows } = await db.query(
      `SELECT id, type, device_ids, actor, decision, reason, status, requires_totp, created_at, updated_at, result
         FROM action ORDER BY created_at DESC LIMIT 200`,
    );
    return { actions: rows };
  });
  for (const decision of ["approved", "rejected"] as const) {
    const path = decision === "approved" ? "approve" : "reject";
    app.post(`/v1/actions/:id/${path}`, { preHandler: requireUser }, async (req, reply) => {
      const id = (req.params as { id: string }).id;
      if (!z.string().uuid().safeParse(id).success) return reply.code(400).send({ error: "bad id" });
      const b = Decide.safeParse(req.body ?? {});
      if (!b.success) return reply.code(400).send({ error: "bad request" });
      const u = req.user!;
      const totpOk = b.data.totp ? await checkTotp(db, opts.masterKey, u.id, b.data.totp) : false;
      const r = await decideAction(db, id, { kind: u.role, id: u.id, userId: u.id }, decision, totpOk);
      if (!r.ok) return reply.code(r.code).send({ error: r.reason });
      return { status: r.status };
    });
  }

  // ---- реестр устройств (M2) ----
  const send = (reply: FastifyReply, r: Result<object>) => {
    if (!r.ok) return reply.code(r.code).send({ error: r.reason });
    const { ok: _ok, ...rest } = r;
    return { ok: true, ...rest };
  };
  const idParam = (req: FastifyRequest) => {
    const id = (req.params as { id: string }).id;
    return Uuid.safeParse(id).success ? id : null;
  };

  app.get("/v1/hosts", { preHandler: requireUser }, async () => ({ hosts: await listHosts(db) }));

  app.get("/v1/devices", { preHandler: requireUser }, async (req, reply) => {
    const q = DeviceQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "bad request" });
    return { devices: await listDevices(db, { state: q.data.state, tag: q.data.tag, groupId: q.data.group, includeRetired: q.data.retired === "1" }) };
  });
  app.get("/v1/devices/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    if (!id) return reply.code(400).send({ error: "bad id" });
    const d = await getDevice(db, id);
    return d ? { device: d } : reply.code(404).send({ error: "not found" });
  });
  app.get("/v1/devices/:id/telemetry", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    const q = SeriesQuery.safeParse(req.query);
    if (!id || !q.success) return reply.code(400).send({ error: "bad request" });
    return telemetrySeries(db, id, q.data.hours);
  });
  app.post("/v1/devices/:id/enroll", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    const b = Enroll.safeParse(req.body);
    if (!id || !b.success) return reply.code(400).send({ error: "bad request" });
    return send(reply, await enrollDevice(db, id, { ...b.data, tags: [...new Set(b.data.tags)] }, req.user!));
  });
  app.post("/v1/devices/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    const b = UpdateDevice.safeParse(req.body);
    if (!id || !b.success) return reply.code(400).send({ error: "bad request" });
    const tags = b.data.tags ? [...new Set(b.data.tags)] : undefined;
    return send(reply, await updateDevice(db, id, { ...b.data, tags }, req.user!));
  });
  app.post("/v1/devices/:id/transition", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    const b = Transition.safeParse(req.body);
    if (!id || !b.success) return reply.code(400).send({ error: "bad request" });
    return send(reply, await transitionDevice(db, id, b.data.to, req.user!));
  });

  app.get("/v1/groups", { preHandler: requireUser }, async () => ({ groups: await listGroups(db) }));
  app.post("/v1/groups", { preHandler: requireUser }, async (req, reply) => {
    const b = GroupBody.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: "bad request" });
    return send(reply, await createGroup(db, b.data.name, req.user!));
  });
  app.post("/v1/groups/:id", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    const b = GroupBody.safeParse(req.body);
    if (!id || !b.success) return reply.code(400).send({ error: "bad request" });
    return send(reply, await renameGroup(db, id, b.data.name, req.user!));
  });
  app.post("/v1/groups/:id/delete", { preHandler: requireUser }, async (req, reply) => {
    const id = idParam(req);
    if (!id) return reply.code(400).send({ error: "bad id" });
    return send(reply, await deleteGroup(db, id, req.user!));
  });

  // Лента событий: источник для UI (M7) и Шефа (M6). Только реальные записи журнала.
  app.get("/v1/events", { preHandler: requireUser }, async (req, reply) => {
    const q = EventsQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "bad request" });
    const { rows } = await db.query(
      `SELECT id, ts, actor, type, payload FROM event
        WHERE ($1::bigint IS NULL OR id < $1) AND ($2::text IS NULL OR type LIKE $2 || '%')
          AND ($3::text IS NULL OR payload->>'id' = $3)
        ORDER BY id DESC LIMIT $4`,
      [q.data.before ?? null, q.data.type ?? null, q.data.device ?? null, q.data.limit],
    );
    return { events: rows.map((r) => ({ ...r, id: Number(r.id) })) };
  });

  // ---- агент ----
  app.post("/v1/agent/heartbeat", { preHandler: requireAgent }, async (req, reply) => {
    const body = HeartbeatSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad request" });
    return processHeartbeat(db, body.data);
  });
  app.get("/v1/agent/actions", { preHandler: requireAgent }, async () => ({ actions: await dispatchQueued(db, opts.gatePrivateKey) }));
  app.post("/v1/agent/actions/:id/result", { preHandler: requireAgent }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const b = Result.safeParse(req.body);
    if (!b.success || !z.string().uuid().safeParse(id).success) return reply.code(400).send({ error: "bad request" });
    const hostId = String(req.headers["x-host-id"] ?? "unknown").slice(0, 64);
    const ok = await recordResult(db, id, hostId, b.data.ok, b.data.detail);
    return ok ? { ok: true } : reply.code(409).send({ error: "not in sent state" });
  });

  return app;
}
