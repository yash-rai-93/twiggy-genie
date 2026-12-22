import { genie } from "../../packages/agent/index.ts";
import { createApp } from "./app.ts";
const port = Number(process.env.PORT || 3000);
const app = createApp(undefined, genie);
const server = app.listen(port, "0.0.0.0", () =>
  console.log("Twiggy ready on port", port),
);
server.once("close", () => app.locals.redis?.close());
process.once("SIGTERM", () => {
  server.close();
  setTimeout(() => server.closeAllConnections(), 8000).unref();
});
