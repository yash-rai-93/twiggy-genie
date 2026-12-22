import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { redisFromEnv } from "../../packages/redis/index.ts";
import { Store } from "./store.ts";
import { CommerceError, ensure } from "../../packages/catalogue/index.ts";
import { changeProfile, current, view } from "../../packages/commerce/index.ts";
import {
  profile,
  type Call,
  type Trace,
  type Reply,
  type Order,
  type Profile,
} from "../../packages/contracts/index.ts";
import { connect, mcp } from "../../packages/mcp-server/index.ts";
export type Turn = {
  message: string;
  rulesOnly?: boolean;
  profile: Profile;
  orders: Order[];
  previous: Record<string, unknown>;
  call: Call;
  emit: (event: Trace) => void;
};
export type Agent = (
  t: Turn,
) => Promise<{ reply: Reply; state: Record<string, unknown> }>;
const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((t) => t.toLowerCase()),
  password: z.string().min(8).max(128),
});
const defaults = { diet: "veg", city: "Bengaluru", allergens: [], budget: 500 };
function stream(res: Response) {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  return (name: string, data: unknown) =>
    res.write("event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n");
}
function safeMessage(err: unknown) {
  return err instanceof CommerceError
    ? err.message
    : err instanceof z.ZodError
      ? "Invalid input. Check supported values and required fields."
      : "Temporarily unavailable. Please try again.";
}
export function createApp(
  store = new Store(),
  agent?: Agent,
  redis = redisFromEnv(),
) {
  const app = express();
  app.locals.redis = redis;
  if (process.env.K_SERVICE) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "img-src": ["'self'", "data:", "https://images.unsplash.com"],
        },
      },
    }),
    express.json({ limit: "24kb" }),
  );
  const internalKey = "loopback:" + randomUUID();
  function networkKey(req: Request) {
    // Bound per-instance internal MCP traffic without pooling all replicas under 127.0.0.1.
    if (
      req.baseUrl === "/mcp" &&
      req.socket.remoteAddress === "127.0.0.1" &&
      req.get("host") === "127.0.0.1:" + req.socket.localPort &&
      !req.get("x-forwarded-for")
    )
      return internalKey;
    return ipKeyGenerator(req.ip ?? "unknown");
  }
  const limiter = (scope: string, limit: number) =>
    rateLimit({
      windowMs: 60000,
      ...(redis ? { store: redis.limiter(scope) } : {}),
      ...(redis && scope === "network" ? { keyGenerator: networkKey } : {}),
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests. Wait a minute and try again." },
    });
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.use(["/api", "/mcp"], limiter("network", 1200), (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    if (
      origin &&
      origin !== process.env.PUBLIC_ORIGIN &&
      origin !== "https://" + process.env.CODEX_PREVIEW_HOST &&
      origin !== "https://" + req.get("host") &&
      (process.env.K_SERVICE || origin !== "http://" + req.get("host"))
    ) {
      res.status(403).json({ error: "Untrusted origin" });
      return;
    }
    next();
  });
  app.post("/api/eval/token", limiter("eval", 100), async (req, res) => {
    res.json(await store.fresh(profile.parse(req.body), "eval"));
  });
  app.post("/api/auth/guest", limiter("guest", 30), async (req, res) => {
    res.json(
      await store.fresh(profile.parse(req.body?.profile ?? defaults), "web"),
    );
  });
  app.post(
    ["/api/auth/signup", "/api/auth/login"],
    limiter("login", 15),
    async (req, res) => {
      const { email, password } = credentials.parse(req.body);
      res.json(
        await store.login(
          email,
          password,
          req.path.endsWith("signup"),
          profile.parse(req.body.profile ?? defaults),
        ),
      );
    },
  );
  app.use(["/api", "/mcp"], async (req, res, next) => {
    const token =
      req.get("authorization")?.match(/^Bearer ([\w-]+)$/i)?.[1] ?? "";
    const auth = await store.authenticate(token);
    if (!auth) {
      res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ error: "Invalid or expired token" });
      return;
    }
    if (auth.scope === "mcp" && req.baseUrl !== "/mcp") {
      res.status(403).json({ error: "MCP access only" });
      return;
    }
    res.locals = { ...auth, token };
    next();
  });
  app.all("/mcp", async (req, res) => {
    await mcp(store, res.locals.uid, req, res, redis);
  });
  app.post("/api/auth/logout", async (_req, res) => {
    await store.revoke(res.locals.token);
    res.sendStatus(204);
  });
  app.post("/api/token", async (_req, res) => {
    ensure(res.locals.scope === "web", "Sign in to issue an external token");
    res.json(await store.issue(res.locals.uid, "mcp"));
  });
  app.get("/api/state", async (_req, res) => {
    res.json(
      await store.run(
        res.locals.uid,
        (a) => ({
          profile: a.profile,
          cart: view(a),
          orders: a.orders.slice(0, 10).map((o) => current(o)),
        }),
        false,
        "recent",
      ),
    );
  });
  app.put("/api/profile", async (req, res) => {
    ensure(res.locals.scope === "web", "Evaluation profiles are fixed");
    const p = profile.parse(req.body);
    await store.run(
      res.locals.uid,
      (a) => {
        ensure(
          !a.chatLock || a.chatLock.until < Date.now(),
          "Wait for the current message",
        );
        changeProfile(a, p);
      },
      true,
    );
    res.json(p);
  });
  const session = (req: Request, res: Response) =>
    connect(
      "http://127.0.0.1:" + req.socket.localPort + "/mcp",
      res.locals.token,
    );
  app.post("/api/cart", async (req, res) => {
    const { client, call } = await session(req, res);
    try {
      res.json(await call("add_to_cart", req.body));
    } finally {
      await client.close();
    }
  });
  app.get("/api/orders/:id/events", async (req, res) => {
    const { call, client } = await session(req, res);
    const send = stream(res);
    try {
      let last = "";
      while (!res.destroyed) {
        const order = await call("track_order", { order_id: req.params.id });
        if (last !== order.status) {
          send("status", order);
          last = order.status;
        }
        if (["DELIVERED", "CANCELLED"].includes(last)) break;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    } catch (e) {
      send("failure", safeMessage(e));
    } finally {
      await client.close();
      res.end();
    }
  });
  app.post("/api/chat", limiter("chat", 100), async (req, res) => {
    ensure(agent, "Chat integration unavailable");
    const rulesOnly = redis?.degraded;
    const message = z.string().trim().min(1).max(1000).parse(req.body.message);
    const { uid } = res.locals,
      id = randomUUID();
    const info = await store.run(
      uid,
      (a) => {
        ensure(
          !a.chatLock || a.chatLock.until < Date.now(),
          "A message is already processing",
        );
        a.chatLock = { id, until: Date.now() + 90000 };
        return {
          profile: a.profile,
          orders: a.orders.slice(0, 10).map((o) => current(o)),
          // A bare yes from a different browser view must not approve an unseen cart.
          previous: {
            ...a.conversation,
            confirmation:
              a.conversation?.confirmation === req.body.confirmation_id
                ? a.conversation?.confirmation
                : undefined,
          },
        };
      },
      true,
      "recent",
    );
    const send = stream(res);
    let state: Record<string, unknown> = {};
    let response: Reply | undefined;
    try {
      const { client, call } = await session(req, res);
      try {
        const result = await agent({
          ...info,
          rulesOnly,
          message,
          call,
          emit: (e) => send("trace", e),
        });
        state = result.state;
        response = result.reply;
        for (const part of response.text.match(/.{1,32}(?:\s|$)|\S+/g) ?? [])
          send("text", part);
        if (process.env.K_SERVICE)
          console.info(
            JSON.stringify({
              event: "genie-turn",
              outcome: response.kind,
              usage: response.usage ?? { model: "rules" },
            }),
          );
      } finally {
        await client.close();
      }
    } catch (e) {
      send("failure", safeMessage(e));
    } finally {
      await store.run(
        uid,
        (a) => {
          if (a.chatLock?.id === id) {
            if (
              a.pending &&
              a.pending.confirmation_id === a.conversation?.confirmation &&
              state.confirmation !== a.pending.confirmation_id
            ) {
              delete a.pending;
            }
            a.conversation = JSON.parse(JSON.stringify(state));
            delete a.chatLock;
          }
        },
        true,
      );
      if (response) send("reply", response);
      res.end();
    }
  });
  app.use(
    express.static(fileURLToPath(new URL("../web/dist", import.meta.url))),
  );
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    const bad =
      err instanceof CommerceError ||
      err instanceof z.ZodError ||
      err instanceof SyntaxError;
    if (!bad)
      console.error(
        "Request failed",
        err instanceof Error ? err.name : "unknown",
      );
    res.status(bad ? 400 : 500).json({ error: safeMessage(err) });
  });
  return app;
}
