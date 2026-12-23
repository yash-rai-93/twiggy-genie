import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Link2,
  LockKeyhole,
  Play,
  Repeat2,
  Sparkles,
} from "lucide-react";
import {
  playgroundRequest,
  playgroundResponse,
  type PlaygroundRequest,
  type PlaygroundResponse,
} from "../../packages/contracts/playground.ts";
import { api, remember, request, token } from "./api";
import { Studio } from "./Studio";
import { Archive, EvidenceSide } from "./Diagnostics";
const names = {
  search: "search_restaurants",
  list: "tools/list",
  menu: "get_menu",
};
function Tools() {
  const [action, setAction] = useState<PlaygroundRequest["action"]>("search"),
    [dish, setDish] = useState("Pav Bhaji"),
    [price, setPrice] = useState("150"),
    [id, setId] = useState("R109");
  const [response, show] = useState<PlaygroundResponse>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  function clear() {
    show(undefined);
    warn("");
  }
  async function run(menuId?: string) {
    if (busy) return;
    clear();
    wait(true);
    const controller = (ctl.current = new AbortController());
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(9000),
    ]);
    try {
      const input = playgroundRequest.parse(
        menuId
          ? { action: "menu", args: { restaurant_id: menuId } }
          : {
              action,
              args:
                action === "search"
                  ? {
                      query: dish.trim(),
                      query_scope: "dish",
                      max_price: Number(price),
                      limit: 3,
                    }
                  : action === "menu"
                    ? { restaurant_id: id }
                    : {},
            },
      );
      if (!token()) {
        const guest = await api("auth/guest", {});
        if (controller.signal.aborted) return;
        if (!token()) remember(guest.token);
      }
      const output = playgroundResponse.parse(
        await (await request("playground/run", input, "POST", signal)).json(),
      );
      if (output.action !== input.action)
        throw Error("Unexpected tool result.");
      show(output);
    } catch (e) {
      if (!controller.signal.aborted)
        warn(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "Tool unavailable. Check the inputs or retry.",
        );
    } finally {
      wait(false);
    }
  }
  const rows =
    response?.action === "list"
      ? response.result.tools.length
      : response?.result.dishes.length;
  return (
    <>
      <form
        className="st-card st-edit"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
        onChange={clear}
      >
        <small className="st-pair">
          Read only <LockKeyhole size={16} />
        </small>
        <fieldset disabled={busy}>
          <select
            className="st-tool"
            aria-label="MCP operation"
            value={action}
            onChange={(e) => setAction(e.target.value as typeof action)}
          >
            {Object.entries(names).map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
          {action === "search" ? (
            <div className="st-pair">
              <label>
                Dish
                <input
                  value={dish}
                  maxLength={80}
                  required
                  pattern=".*\S.*"
                  onChange={(e) => setDish(e.target.value)}
                />
              </label>
              <label>
                Max ₹ each
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={price}
                  required
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
            </div>
          ) : action === "menu" ? (
            <label>
              Restaurant ID
              <input
                value={id}
                required
                pattern="R[0-9]{3}"
                maxLength={4}
                onChange={(e) => setId(e.target.value.toUpperCase())}
              />
            </label>
          ) : (
            <p>
              Explore the eight standard tools. Only discovery, search and menu
              lookup can run here.
            </p>
          )}
        </fieldset>
        <button className="st-button st-primary" disabled={busy}>
          <Play size={17} />
          {busy ? "Running…" : response ? "Run again" : "Run tool"}
        </button>
      </form>
      <div
        className={"st-route " + (busy ? "running" : response ? "arrived" : "")}
        aria-label="Request path"
      >
        <span>Client</span>
        <i />
        <span>MCP</span>
        <i />
        <span>Catalogue</span>
      </div>
      {error && (
        <div role="alert" className="st-note st-warn">
          {error}
          <a href="#/replay">Recorded results</a>
        </div>
      )}
      {response && (
        <>
          <div className="st-card st-forest st-results">
            <small className="st-pair" role="status">
              {rows} results　/　Live MCP · {response.elapsed_ms} ms{" "}
              <CheckCircle2 size={18} />
            </small>
            {response.action === "list"
              ? response.result.tools.map((t, i) => (
                  <div key={t.name} style={{ animationDelay: i * 55 + "ms" }}>
                    <strong>{t.name}</strong>
                    <p>{t.description}</p>
                  </div>
                ))
              : response.result.dishes.map((d, i) => (
                  <div
                    key={d.id}
                    style={{ animationDelay: Math.min(6, i) * 75 + "ms" }}
                  >
                    <div className="st-pair">
                      <strong>
                        {response.action === "search"
                          ? d.restaurant_name
                          : d.name}
                      </strong>
                      <b>₹{d.price}</b>
                    </div>
                    <p>
                      {response.action === "search"
                        ? d.name
                        : d.restaurant_name}{" "}
                      · {d.eta_minutes} min{" "}
                      {d.eligible ? "" : " · " + (d.reason || "Unavailable")}
                    </p>
                    {response.action === "search" && (
                      <button
                        onClick={() => {
                          setId(d.restaurant_id);
                          setAction("menu");
                          void run(d.restaurant_id);
                        }}
                      >
                        View menu · {d.restaurant_id} →
                      </button>
                    )}
                  </div>
                ))}
            {!rows && (
              <p>No matching dishes. Change the name or price and run again.</p>
            )}
          </div>
          <details>
            <summary>View structured JSON</summary>
            <pre>{JSON.stringify(response, null, 2)}</pre>
          </details>
        </>
      )}
    </>
  );
}
export default function Lab({ replay }: { replay: boolean }) {
  const other = replay ? "#/playground" : "#/replay";
  return (
    <Studio
      key={String(replay)}
      side={
        <>
          <h2>
            <Sparkles /> About this run
          </h2>
          {replay ? (
            <EvidenceSide />
          ) : (
            <>
              <small>Transport</small>
              <b>Streamable HTTP · /mcp</b>
              <small>Access</small>
              <b>Read only</b>
              <p>
                Uses your current session or starts a guest session on Run. No
                personal token needed. Cart and orders stay unchanged.
              </p>
            </>
          )}
          <a href={other} className="st-button">
            {replay ? "Explore MCP tools" : "View recorded results"}{" "}
            <ArrowRight size={16} />
          </a>
        </>
      }
    >
      <div className="st-heading">
        <div>
          <small>
            Playground　 /　 {replay ? "Recorded evidence" : "Read-only demo"}
          </small>
          <h1>{replay ? "Evaluation replay" : "Try the MCP tools"}</h1>
          <p>
            {replay
              ? "Independent menu audit · offline sandbox"
              : "Run a search without editing your cart. Uses a guest session if needed."}
          </p>
        </div>
        {replay ? <Repeat2 /> : <Link2 />}
      </div>
      <div className="st-tabs">
        <a href="#/playground" aria-current={!replay ? "page" : undefined}>
          MCP tools
        </a>
        <a href="#/replay" aria-current={replay ? "page" : undefined}>
          Recorded results
        </a>
      </div>
      {replay ? <Archive /> : <Tools />}
    </Studio>
  );
}
