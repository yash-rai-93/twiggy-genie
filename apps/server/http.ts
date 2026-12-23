import { PersonalisationError } from "../../packages/commerce/personalisation.ts";
import { MealError } from "../../packages/commerce/meals.ts";
import { PlaygroundLimit } from "./playground.ts";
import { GroupError } from "../../packages/commerce/groups.ts";
import { randomUUID } from "node:crypto";
import type { RequestHandler, ErrorRequestHandler } from "express";
import { z } from "zod";
import { CommerceError } from "../../packages/catalogue/index.ts";

import { dependencyFailure } from "../../packages/mcp-server/failure.ts";

function failure(err: unknown): [number, string] {
  // Match known parser errors only. Never reflect body-parser input or SDK details.
  const { type } = (err ?? {}) as {
    type?: string;
  };
  switch (type) {
    case "entity.too.large":
      return [413, "Request exceeds 24 KiB."];
    case "encoding.unsupported":
    case "charset.unsupported":
      return [415, "Use uncompressed UTF-8 JSON."];
    case "entity.parse.failed":
    case "request.aborted":
    case "request.size.invalid":
      return [400, "Invalid JSON request."];
  }
  if (err instanceof PlaygroundLimit)
    return [429, "Too many requests. Wait a minute and try again."];
  if (
    err instanceof GroupError ||
    err instanceof MealError ||
    err instanceof PersonalisationError
  )
    return [err.status, err.message];
  if (err instanceof CommerceError) return [400, err.message];
  if (err instanceof z.ZodError)
    return [400, "Invalid input. Check supported values and required fields."];
  const kind = dependencyFailure(err);
  if (kind === "timeout")
    return [
      504,
      "Request timed out. Check your account and cart before retrying.",
    ];
  if (kind === "unavailable")
    return [
      503,
      "Service unavailable. Check your account and cart before retrying.",
    ];
  return [
    500,
    "Temporarily unavailable. Check your account and cart before retrying.",
  ];
}

export const observe: RequestHandler = (req, res, next) => {
  const start = performance.now(),
    id = randomUUID();
  res.set({ "Cache-Control": "no-store", "X-Request-ID": id });
  if (process.env.K_SERVICE) {
    res.once("close", () =>
      console.info(
        JSON.stringify({
          event: "http-request",
          request_id: id,
          // Express route templates only. Never use the path, origin or query.
          route: req.route?.path ?? "unmatched",
          method: req.method,
          status: res.writableFinished ? res.statusCode : 499,
          stream_error: res.locals.streamError,
          duration_ms: Math.round(performance.now() - start),
        }),
      ),
    );
  }
  next();
};

export const requireJson: RequestHandler = (req, res, next) => {
  if (
    ["POST", "PUT", "PATCH"].includes(req.method) &&
    (req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"]) > 0) &&
    !req.is("application/json")
  ) {
    res.status(415).json({ error: "Use application/json." });
    return;
  }
  next();
};

export const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  const [status, error] = failure(err);
  if (res.headersSent) {
    if (
      !res.writableEnded &&
      !res.destroyed &&
      !res.locals.streamError &&
      String(res.getHeader("content-type"))
        .split(";")[0]
        .trim()
        .toLowerCase() === "text/event-stream"
    ) {
      res.locals.streamError = status;
      res.write("event: failure\ndata: " + JSON.stringify(error) + "\n\n");
    }
    res.end();
    return;
  }
  res.status(status).json({ error });
};

export function streamFailure(res: import("express").Response, err: unknown) {
  const [status, message] = failure(err);
  res.locals.streamError = status;
  return message;
}
