import type { Express, RequestHandler, Response } from "express";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { ensure } from "../../packages/catalogue/index.ts";
import { act, invite, join, snapshot } from "../../packages/commerce/groups.ts";
import {
  createGroup,
  groupAction,
  groupVersion,
  joinGroup,
  suggestionRequest,
} from "../../packages/contracts/groups.ts";
import type { Store } from "./store.ts";
import { streamFailure } from "./http.ts";
import {
  candidates,
  weatherReader,
  type WeatherSource,
} from "./suggestions.ts";

export function groupRoutes(
  app: Express,
  store: Store,
  limiter: (scope: string, limit: number, account?: boolean) => RequestHandler,
  stream: (res: Response) => (name: string, data: unknown) => boolean,
  source?: WeatherSource,
) {
  const weather = weatherReader(source);
  const enabled =
    process.env.GROUP_ORDERS_ENABLED === "true" ||
    (process.env.GROUP_ORDERS_ENABLED === undefined &&
      !process.env.K_SERVICE &&
      process.env.NODE_ENV !== "production");
  app.use(["/api/groups", "/api/suggestions"], (_req, res, next) => {
    if (res.locals.scope !== "web") {
      res.status(403).json({ error: "Web session required" });
      return;
    }
    next();
  });
  app.post(
    "/api/suggestions",
    limiter("suggestions-account", 30, true),
    async (req, res) => {
      const input = suggestionRequest.parse(req.body);
      const { uid } = res.locals;
      if (input.group_id && !enabled) {
        res.status(404).json({ error: "Tables unavailable" });
        return;
      }
      const pool = input.group_id
        ? await store.table(
            input.group_id,
            uid,
            "diner",
            (group, accounts) => ({
              value: candidates(accounts.get(uid)!, input, {
                group,
                uid,
                host: accounts.get(group.members[0].uid)!.profile,
              }),
            }),
          )
        : await store.run(uid, (a) => candidates(a, input));
      const reading = await weather(pool.city);
      res.set("X-Weather-Status", reading.status);
      res.json({
        ...pool,
        local_minutes: (Math.floor(Date.now() / 60000) + 330) % 1440,
        weather: reading.weather,
      });
    },
  );
  if (!enabled) return false;
  const id = z.uuid();
  app.use("/api/groups", limiter("groups-account", 60, true));
  app.post(
    "/api/groups",
    limiter("create-table", 5, true),
    async (req, res) => {
      res.json(
        await store.startTable(res.locals.uid, createGroup.parse(req.body)),
      );
    },
  );
  app.post(
    "/api/groups/join",
    limiter("join-network", 30),
    limiter("join-account", 10, true),
    async (req, res) => {
      const { uid } = res.locals;
      const input = joinGroup.parse(req.body);
      const [key, secret] = input.invite.split(".");
      res.json(
        await store.table(
          id.parse(key),
          uid,
          "diner",
          (g, accounts) => {
            join(g, uid, input.name, accounts.get(uid)!);
            return { value: snapshot(g, uid) };
          },
          true,
          secret,
        ),
      );
    },
  );
  app.post("/api/groups/:id/invite", async (req, res) => {
    const { uid } = res.locals;
    const input = groupVersion.parse(req.body);
    res.json(
      await store.table(
        id.parse(req.params.id),
        uid,
        "snapshot",
        (g) => ({
          value: invite(g, uid, input.expected_version),
        }),
        true,
      ),
    );
  });
  app.post("/api/groups/:id/actions", async (req, res) => {
    const { uid } = res.locals;
    const action = groupAction.parse(req.body);
    const all = ["lock", "preview", "approve"].includes(action.action);
    const group = await store.table(
      id.parse(req.params.id),
      uid,
      all ? "all" : "diner",
      (g, accounts, order) => {
        const { group, placed } = act(g, uid, action, accounts, order);
        return { value: group, placed };
      },
      true,
    );
    if (group) res.json(group);
    else res.sendStatus(204);
  });
  const read = (key: string, uid: string) =>
    store.table(key, uid, "snapshot", (g, _, order) => ({
      value: snapshot(g, uid, order),
    }));
  app.get("/api/groups/:id", async (req, res) => {
    res.json(await read(id.parse(req.params.id), res.locals.uid));
  });
  app.get(
    "/api/groups/:id/events",
    limiter("table-stream", 4, true),
    async (req, res) => {
      const key = id.parse(req.params.id);
      const { uid, token } = res.locals;
      let state = await read(key, uid);
      const send = stream(res);
      const abort = new AbortController();
      res.once("close", () => abort.abort());
      try {
        let last = "";
        for (let i = 0; i < 12 && !res.destroyed; i++) {
          if (i) {
            await delay(5000, undefined, { signal: abort.signal });
            const auth = await store.authenticate(token);
            ensure(
              auth?.scope === "web" && auth.uid === uid,
              "Session expired",
            );
            state = await read(key, uid);
          }
          const marker = [
            state.version,
            state.status,
            state.preview?.confirmation_id,
          ].join("/");
          if (marker !== last && !send("snapshot", state)) break;
          last = marker;
          if (state.status === "DELIVERED" || state.status === "CANCELLED")
            break;
        }
      } catch (error) {
        if (!res.destroyed) send("failure", streamFailure(res, error));
      } finally {
        res.end();
      }
    },
  );
  return true;
}
