import type { Server } from "node:http";

export function manageServer(
  server: Server,
  cleanup: () => void,
  graceMs = 8000,
) {
  server.headersTimeout = 10000;
  server.requestTimeout = 30000;
  let deadline: NodeJS.Timeout | undefined;
  server.once("close", () => {
    clearTimeout(deadline);
    cleanup();
  });
  return () => {
    if (deadline) return;
    deadline = setTimeout(() => server.closeAllConnections(), graceMs).unref();
    server.close();
  };
}
