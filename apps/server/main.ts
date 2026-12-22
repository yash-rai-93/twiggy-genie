import { genie } from "../../packages/agent/index.ts";
import { createApp } from "./app.ts";
const port = Number(process.env.PORT || 3000);
createApp(undefined, genie).listen(port, "0.0.0.0", () =>
  console.log("Twiggy ready on port", port),
);
