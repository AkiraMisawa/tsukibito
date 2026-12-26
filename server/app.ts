import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { ChatEvent } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";
import { AttachmentError, toAttachment } from "./attachments.ts";

const HEARTBEAT_MS = 15_000;
const MAX_BODY_BYTES = 40 * 1024 * 1024;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const chatSchema = z.strictObject({
  model: z.string().min(1),
  /** 専門家と直接話すときの、その専門家のid */
  expert: z.string().min(1).optional(),
});
const answerSchema = z.strictObject({ decision: z.enum(["once", "session", "deny"]) });
const messageSchema = z
  .strictObject({
    text: z.string().trim(),
    model: z.string().min(1),
    files: z.array(z.strictObject({ name: z.string().min(1), data: z.base64() })).default([]),
  })
  .refine(({ text, files }) => text || files.length > 0);

export function createApp(agent: Agent, webRoot: string): Hono {
  const app = new Hono();

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        // 返答に埋め込まれた外部画像のURLから、会話の内容が漏れるのを防ぐ。
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

  // ほかのWebサイトが、ブラウザ経由でこのサーバーを操作するのを防ぐ。
  app.use(async (c, next) => {
    const url = new URL(c.req.url);
    const origin = c.req.header("origin");
    if (!LOCAL_HOSTS.has(url.hostname) || (origin && origin !== url.origin)) {
      return c.json({ error: "このアドレスからは使えません" }, 403);
    }
    return next();
  });

  app.use(
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json({ error: "添付が多すぎます。合わせて30MBまでです" }, 413),
    }),
  );

  app.onError((error, c) => {
    if (error instanceof AttachmentError) return c.json({ error: error.message }, 400);
    console.error(error);
    return c.json({ error: error.message }, 500);
  });

  app.get("/api/models", async (c) => c.json(await agent.models()));

  app.get("/api/experts", (c) => c.json(agent.experts.list()));

  app.get("/api/chats", async (c) => c.json(await agent.chats(c.req.query("q"))));

  app.post("/api/chats", async (c) => {
    const body = chatSchema.safeParse(await readJson(c));
    if (!body.success) return badRequest(c);
    const { model, expert } = body.data;
    const chat = await agent.create(model, expert ? { expert, done: false } : undefined);
    return c.json({ id: chat.id }, 201);
  });

  app.delete("/api/chats/:id", async (c) => {
    await agent.delete(c.req.param("id"));
    return c.body(null, 204);
  });

  app.get("/api/chats/:id/events", async (c) => {
    const chat = await agent.open(c.req.param("id"));
    if (!chat) return notFound(c);

    return streamSSE(c, async (stream) => {
      const write = (event: ChatEvent) => void stream.writeSSE({ data: JSON.stringify(event) });
      const unsubscribe = chat.subscribe(write);
      const heartbeat = setInterval(() => void stream.write(": ping\n\n"), HEARTBEAT_MS);
      await new Promise<void>((resolve) => stream.onAbort(resolve));
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post("/api/chats/:id/messages", async (c) => {
    const body = messageSchema.safeParse(await readJson(c));
    if (!body.success) return badRequest(c);
    const chat = await agent.open(c.req.param("id"));
    if (!chat) return notFound(c);
    const attachments = body.data.files.map(toAttachment);
    agent.reopenRequest(chat.id);
    await chat.send(body.data.text, body.data.model, attachments);
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/finish", (c) => {
    agent.finishRequest(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/api/chats/:id/approvals/:approvalId", async (c) => {
    const body = answerSchema.safeParse(await readJson(c));
    if (!body.success) return badRequest(c);
    const chat = await agent.open(c.req.param("id"));
    if (!chat) return notFound(c);
    if (!chat.answer(c.req.param("approvalId"), body.data.decision)) {
      return c.json({ error: "この確認はもう終わっています" }, 409);
    }
    return c.body(null, 202);
  });

  app.post("/api/chats/:id/stop", async (c) => {
    const chat = await agent.open(c.req.param("id"));
    if (!chat) return notFound(c);
    await chat.stop();
    return c.body(null, 202);
  });

  app.use(serveStatic({ root: webRoot }));

  return app;
}

function readJson(c: Context): Promise<unknown> {
  return c.req.json().catch(() => null);
}

function badRequest(c: Context) {
  return c.json({ error: "送られた内容の形式が正しくありません" }, 400);
}

function notFound(c: Context) {
  return c.json({ error: "会話が見つかりません" }, 404);
}
