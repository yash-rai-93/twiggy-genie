import { personalisationPatch } from "../../packages/contracts/personalisation.ts";
import {
  readPersonalisation,
  replaceOrderingProfile,
  updatePersonalisation,
} from "../../packages/commerce/personalisation.ts";
import { mealRequest, mealCommit } from "../../packages/contracts/meals.ts";
import { quoteMeal, commitMeal } from "../../packages/commerce/meals.ts";
import { playground } from "./playground.ts";
import { groupRoutes } from "./groups.ts";
import type { WeatherSource } from "./suggestions.ts";
import express, { type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { redisFromEnv } from "../../packages/redis/index.ts";
import { Store } from "./store.ts";
import { observe, requireJson, errors, streamFailure } from "./http.ts";
import { ensure } from "../../packages/catalogue/index.ts";
import { current, view } from "../../packages/commerce/index.ts";
import {
  profile,
  type Call,
  type Trace,
  type Reply,
  type Order,
  type Profile,
} from "../../packages/contracts/index.ts";
import { connect, mcp } from "../../packages/mcp-server/index.ts";
import type { Taste } from "../../packages/recommendations/related.ts";
export type Turn = {
  offerList?: string | null;
  taste?: Taste;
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
const historyQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^(?:[1-9]|1[0-9]|20)$/)
    .default("10"),
  cursor: z
    .string()
    .regex(
      /^(?:0|[1-9]\d{0,14})\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
    .optional(),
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
export function createApp(
  store = new Store(),
  agent?: Agent,
  redis = redisFromEnv(),
  weather?: WeatherSource,
  modelStatus?: () => Promise<string>,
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
  const limiter = (scope: string, limit: number, account = false) =>
    rateLimit({
      windowMs: 60000,
      ...(redis ? { store: redis.limiter(scope) } : {}),
      ...(redis && scope === "network" ? { keyGenerator: networkKey } : {}),
      ...(account
        ? {
            keyGenerator: (_req: Request, res: Response) =>
              res.locals.uid as string,
          }
        : {}),
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests. Wait a minute and try again." },
    });
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.use(
    ["/api", "/mcp"],
    observe,
    limiter("network", 1200),
    (req, res, next) => {
      const origin = req.get("origin");
      if (
        origin &&
        origin !== process.env.PUBLIC_ORIGIN &&
        (!process.env.CODEX_PREVIEW_HOST ||
          origin !== "https://" + process.env.CODEX_PREVIEW_HOST) &&
        origin !== "https://" + req.get("host") &&
        (process.env.K_SERVICE || origin !== "http://" + req.get("host"))
      ) {
        res.status(403).json({ error: "Untrusted origin" });
        return;
      }
      next();
    },
  );
  app.use(
    ["/api", "/mcp"],
    requireJson,
    express.json({ limit: "24kb", inflate: false }),
  );
  app.get("/api/readiness", async (_req, res) => {
    const status = redis
      ? (await redis.probe())
        ? "ready"
        : "fallback"
      : "disabled";
    res.status(status === "fallback" ? 503 : 200).json({
      redis: status,
      ...(modelStatus ? { gpt54: await modelStatus() } : {}),
    });
  });
  app.post("/api/eval/token", limiter("eval", 100), async (req, res) => {
    res.json(await store.fresh(profile.parse(req.body), "eval"));
  });
  app.post("/api/auth/guest", limiter("guest", 30), async (req, res) => {
    res.json(
      await store.fresh(
        profile.parse(
          z.object({ profile: profile.optional() }).parse(req.body ?? {})
            .profile ?? defaults,
        ),
        "web",
      ),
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
    if (
      auth.scope === "mcp" &&
      req.baseUrl !== "/mcp" &&
      !(req.method === "POST" && req.path === "/auth/logout")
    ) {
      res.status(403).json({ error: "MCP access only" });
      return;
    }
    res.locals = { ...auth, token };
    next();
  });
  const groupsEnabled = groupRoutes(app, store, limiter, stream, weather);
  const webOnly: express.RequestHandler = (_req, res, next) => {
    if (res.locals.scope !== "web") {
      res.status(403).json({ error: "Web session required" });
      return;
    }
    next();
  };
  app.post(
    "/api/playground/run",
    webOnly,
    limiter("playground-account", 30, true),
    async (req, res) => {
      res.json(
        await playground(req.body, req.socket.localPort!, res.locals.token),
      );
    },
  );
  app.use(
    ["/api/meal-quotes", "/api/cart/meal", "/mcp/meals"],
    limiter("meal-account", 60, true),
  );
  app.post("/api/meal-quotes", webOnly, async (req, res) => {
    const request = mealRequest.parse(req.body);
    res.json(
      await store.run(res.locals.uid, (a) =>
        quoteMeal(a, request, res.locals.mealKey),
      ),
    );
  });
  app.post("/api/cart/meal", webOnly, async (req, res) => {
    const request = mealCommit.parse(req.body);
    res.json(
      await store.run(
        res.locals.uid,
        (a) => commitMeal(a, request, res.locals.mealKey),
        true,
      ),
    );
  });
  app.all("/mcp/meals", async (req, res) => {
    if (res.locals.scope === "eval") {
      res.status(403).json({ error: "Meal tools unavailable" });
      return;
    }
    await mcp(store, res.locals.uid, req, res, redis, true);
  });
  app.all("/mcp", async (req, res) => {
    await mcp(store, res.locals.uid, req, res, redis);
  });
  app.post("/api/auth/logout", async (_req, res) => {
    await store.revoke(res.locals.token);
    res.sendStatus(204);
  });
  app.post(
    "/api/token",
    limiter("issue-account", 10, true),
    async (_req, res) => {
      ensure(res.locals.scope === "web", "Sign in to issue an external token");
      res.json(await store.issue(res.locals.uid, "mcp"));
    },
  );
  app.get(
    "/api/orders",
    webOnly,
    limiter("history-account", 60, true),
    async (req, res) => {
      const query = historyQuery.parse(req.query);
      const limit = Number(query.limit);
      const cursor = query.cursor?.split(".");
      const rows = await store.orderPage(
        res.locals.uid,
        limit,
        cursor && { placed_at: Number(cursor[0]), order_id: cursor[1] },
      );
      const now = Date.now();
      const orders = rows.slice(0, limit).map((o) => current(o, now));
      const last = orders.at(-1);
      res.json({
        orders,
        next_cursor:
          rows.length > limit && last
            ? last.placed_at + "." + last.order_id
            : null,
      });
    },
  );
  app.get("/api/state", async (_req, res) => {
    res.json(
      await store.run(
        res.locals.uid,
        (a) => ({
          profile: a.profile,
          cart: view(a),
          ...(res.locals.scope === "web"
            ? {
                groups_enabled: groupsEnabled,
                ...(a.personalisation ? { registered: true } : {}),
                ...(a.mealLimits ? { meal_limits: a.mealLimits } : {}),
              }
            : {}),
          orders: a.orders.slice(0, 10).map((o) => current(o)),
        }),
        false,
        "recent",
      ),
    );
  });
  app
    .route("/api/personalisation")
    .all(webOnly, limiter("personalisation-account", 60, true))
    .get(async (_req, res) => {
      res.json(await store.run(res.locals.uid, readPersonalisation));
    })
    .patch(async (req, res) => {
      const patch = personalisationPatch.parse(req.body);
      res.json(
        await store.run(
          res.locals.uid,
          (a) => updatePersonalisation(a, patch),
          true,
        ),
      );
    });
  app.put("/api/profile", async (req, res) => {
    ensure(res.locals.scope === "web", "Evaluation profiles are fixed");
    const p = profile.parse(req.body);
    await store.run(res.locals.uid, (a) => replaceOrderingProfile(a, p), true);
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
      send("failure", streamFailure(res, e));
    } finally {
      await client.close();
      res.end();
    }
  });
  app.post(
    "/api/chat",
    limiter("chat", 100),
    limiter("chat-account", 60, true),
    async (req, res) => {
      ensure(agent, "Chat integration unavailable");
      const rulesOnly = redis?.degraded;
      const { message, confirmation_id, source, offer_list_id } = z
        .strictObject({
          source: z.enum(["typed", "voice"]).optional(),
          offer_list_id: z.uuid().optional(),
          message: z.string().trim().min(1).max(1000),
          confirmation_id: z.string().min(1).max(128).optional(),
        })
        .parse(req.body);
      ensure(
        source !== "voice" || !confirmation_id,
        "Use the visible checkout button to approve",
      );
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
            taste: a.personalisation
              ? {
                  version: a.personalisation.version,
                  spice: a.personalisation.spice,
                  favourite_cuisines: a.personalisation.favourite_cuisines,
                }
              : undefined,
            orders: a.orders.slice(0, 10).map((o) => current(o)),
            // A bare yes from a different browser view must not approve an unseen cart.
            previous: {
              ...a.conversation,
              confirmation:
                a.conversation?.confirmation === confirmation_id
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
          const guarded: Call = (name, args) => {
            ensure(
              name !== "place_order" && name !== "cancel_order",
              "Use the visible controls to confirm this action",
            );
            return call(name, args);
          };
          const result = await agent({
            ...info,
            offerList: offer_list_id ?? null,
            rulesOnly,
            message,
            call: source === "voice" ? guarded : call,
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
                request_id: res.getHeader("X-Request-ID"),
                outcome: response.kind,
                usage: response.usage ?? { model: "rules" },
              }),
            );
        } finally {
          await client.close();
        }
      } catch (e) {
        send("failure", streamFailure(res, e));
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
        if (response && !res.locals.streamError) send("reply", response);
        res.end();
      }
    },
  );
  app.use(
    express.static(fileURLToPath(new URL("../web/dist", import.meta.url))),
  );
  app.use(errors);
  return app;
}
