import { CommerceError } from "../../packages/catalogue/index.ts";
import {
  playgroundRequest,
  playgroundResponse,
} from "../../packages/contracts/playground.ts";
import { connect } from "../../packages/mcp-server/index.ts";
import {
  Deadline,
  Unavailable,
  dependencyFailure,
} from "../../packages/mcp-server/failure.ts";

export class PlaygroundLimit extends Error {}

// The listener port and session come from Express. Never accept an endpoint,
// credentials, tool name or a raw JSON-RPC envelope from the request body.
export async function playground(body: unknown, port: number, token: string) {
  const { action, args } = playgroundRequest.parse(body);
  const start = performance.now();
  const signal = AbortSignal.timeout(3000);
  let session: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    session = await connect("http://127.0.0.1:" + port + "/mcp", token, signal);
    const { client, call } = session;
    const metadata = () => ({
      action,
      args,
      source: "mcp",
      elapsed_ms: Math.round(performance.now() - start),
    });
    switch (action) {
      case "list": {
        const { tools } = await client.listTools({}, { signal });
        const result = {
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            read_only: t.annotations?.readOnlyHint === true,
          })),
        };
        return playgroundResponse.parse({
          ...metadata(),
          tool: "tools/list",
          result,
        });
      }
      case "search": {
        const result = await call("search_restaurants", args);
        return playgroundResponse.parse({
          ...metadata(),
          tool: "search_restaurants",
          result,
        });
      }
      case "menu": {
        const result = await call("get_menu", args);
        return playgroundResponse.parse({
          ...metadata(),
          tool: "get_menu",
          result,
        });
      }
    }
  } catch (e) {
    if (e instanceof CommerceError) throw e;
    if (signal.aborted || dependencyFailure(e) === "timeout")
      throw new Deadline();
    // HTTP transport failures expose status separately from the SDK error code.
    if ((e as { status?: number })?.status === 429) throw new PlaygroundLimit();
    throw new Unavailable();
  } finally {
    await session?.client.close();
  }
}
