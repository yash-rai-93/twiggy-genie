import { Store } from "./store.ts";
import { productionModel } from "./live-model.ts";
import { weatherFromEnv } from "./weather.ts";
import { genie } from "../../packages/agent/index.ts";
import { createApp } from "./app.ts";
import { manageServer } from "./lifecycle.ts";
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("Invalid PORT");
const store = new Store();
const model = productionModel();
const app = createApp(
  store,
  model?.agent ?? genie,
  undefined,
  weatherFromEnv(),
  model?.status,
);
const server = app.listen(port, "0.0.0.0", () =>
  console.log("Twiggy ready on port", port),
);
const shutdown = manageServer(server, () => app.locals.redis?.close());
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
