// Stable, redacted categories for the HTTP and MCP boundaries.
export class Unavailable extends Error {}
export class Deadline extends Error {}
export function dependencyFailure(err: unknown) {
  const { code, name } = (err ?? {}) as { code?: unknown; name?: string };
  if (
    err instanceof Deadline ||
    code === 4 ||
    code === "REQUEST_TIMEOUT" ||
    name === "TimeoutError"
  )
    return "timeout";
  if (err instanceof Unavailable || code === 8 || code === 10 || code === 14)
    return "unavailable";
}
