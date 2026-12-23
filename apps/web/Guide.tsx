import { Scorecard } from "./Diagnostics";
import React, { useState } from "react";
import * as m from "motion/react-m";
import { ArrowRight } from "lucide-react";
import evidence from "./evidence.json";
const layers = [
  [
    "Menu",
    "Find a match",
    "Genie may send your food request to OpenAI GPT-5.4 or Google Gemini to identify constraints. Keep personal details out of chat. Local rules take over if extraction is unavailable. Search checks the catalogue in your city against diet, listed allergens, price and delivery time. Check ingredients with the restaurant for cross-contact risks.",
    "search_restaurants",
    "get_menu",
  ],
  [
    "Cart",
    "Change the meal",
    "The agent calls the commerce service through MCP. Each change updates the cart version. A price or quantity change makes the earlier checkout preview unusable.",
    "add_to_cart",
    "view_cart",
  ],
  [
    "Approval",
    "You decide",
    "Review the exact items, total and address. Only an explicit yes can approve that preview. Orders above ₹2,000 require a second check. Track your simulated order or cancel before preparation.",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
  ],
];
function Tiffin() {
  const [active, select] = useState(0);
  const [name, title, body, ...tools] = layers[active];
  return (
    <div className="assembly">
      <div>
        <svg
          className="tiffin"
          viewBox="0 0 400 348"
          role="img"
          aria-label={"Three tiers of a tiffin. Selected layer is " + name}
        >
          {layers.map(([layer], i) => (
            <m.g
              key={layer}
              initial={false}
              animate={{ y: 226 - i * 73 - (i >= active ? 32 : 0) }}
              transition={{ duration: 0.34, ease: [0.22, 0.78, 0.25, 1] }}
              stroke="currentColor"
              strokeWidth="2"
              fill={active === i ? "var(--gold)" : "var(--paper)"}
            >
              <path d="M88 0v52a112 46 0 0 0 224 0V0" />
              <path d="M88 40a112 46 0 0 0 224 0" fill="none" />
              <path d="M84 -6V7a116 45 0 0 0 232 0V-6" />
              <ellipse cx="200" cy="-6" rx="116" ry="45" />
              <ellipse
                cx="200"
                cy="-6"
                rx="106"
                ry="39"
                fill="none"
                strokeWidth="1"
              />
              <path
                d="M170 -6Q200 -6 200 -24Q200 -6 230 -6Q200 -6 200 12Q200 -6 170 -6"
                fill="var(--chilli)"
                stroke="none"
              />
              <text
                x="200"
                y="74"
                textAnchor="middle"
                fill="currentColor"
                stroke="none"
                fontSize="15"
                fontWeight="700"
              >
                {layer}
              </text>
            </m.g>
          ))}
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              x="80"
              y={227 - i * 73 - (i >= active ? 32 : 0)}
              width="240"
              height="74"
              fill="transparent"
              onClick={() => select(i)}
              style={{ cursor: "pointer" }}
            />
          ))}
        </svg>
        <div className="switch">
          {layers.map(([label], i) => (
            <button
              key={label}
              onClick={() => select(i)}
              aria-pressed={active === i}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite">
        <h2>{title}</h2>
        <p>{body}</p>
        <strong>Available MCP tools</strong>
        <div className="endpoints">
          {tools.map((tool) => (
            <code key={tool}>{tool}</code>
          ))}
        </div>
      </div>
    </div>
  );
}
const metrics = [
  ["passed", "Tasks passed", " / 40", 40],
  ["purchases", "Simulated orders", " / 40", 40],
  ["p95", "Chat p95", " ms", 3000],
] as const;
function Results() {
  const [index, set] = useState(0);
  const [metric, label, unit, max] = metrics[index];
  return (
    <>
      <h1>How Genie performed</h1>
      <Scorecard />
      <h2>Historical comparison</h2>
      <p>
        The hosted retest passed {evidence[0].passed} of 40 cases, up from{" "}
        {evidence[1].passed}. We recorded all three runs on 22 December 2026.
        The retest used build <code>e4ad9ec</code> before voice and group
        ordering.
      </p>
      <p>
        <a href="#/replay">Explore all 40 recorded cases →</a> ·{" "}
        <a href="#/playground">Try the MCP tools</a>
      </p>
      <div className="results">
        <div className="switch">
          {metrics.map(([, label], i) => (
            <button
              key={label}
              aria-pressed={index === i}
              onClick={() => set(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <div aria-live="polite" aria-label={label}>
          {evidence.map((item) => (
            <div key={item.label} className="measure">
              <div className="row">
                <strong>{item.label}</strong>
                <b>
                  {item[metric].toLocaleString("en-IN")}
                  {unit}
                </b>
              </div>
              <div className="track">
                <m.div
                  initial={false}
                  animate={{ scaleX: item[metric] / max }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>
          ))}
          <p>
            {
              [
                "A pass requires the expected action and all measured constraints. All three runs fell short of our target of 38 out of 40.",
                "A completed checkout counts once. Some requests call for clarification or suggestions instead.",
                "95% of cases took at most the time shown across their chat turns. Network and storage differ between environments.",
              ][index]
            }
          </p>
        </div>
      </div>
      <section className="analysis">
        <h2>Where it missed</h2>
        <div>
          <p>
            Four requests had no matching inventory. The retest offered three
            alternatives and declined one request. All four still count as
            misses.
          </p>
          <p>
            Gemini 3.5 Flash Lite handled 34 cases. Five used local quantity
            checks. Case 1 passed using a rules fallback, so the expected-model
            check failed. The full model cost is unknown.
          </p>
          {evidence.map((item) => (
            <details key={item.label}>
              <summary>
                {item.label} missed {item.failed.length} cases
              </summary>
              <p>
                Case IDs {item.failed.join(", ")}. Recorded {item.errors}{" "}
                execution errors and {item.violations} measured constraint
                violations.
              </p>
            </details>
          ))}
          <p>
            These 40 cases cover only 13 distinct request texts. They can’t
            establish safety for every meal.
          </p>
          <a href="https://github.com/yash-rai-93/twiggy-genie/blob/main/EVALUATION.md">
            Read the evaluation method
          </a>
        </div>
      </section>
    </>
  );
}
export default function Guide({ page }: { page: "how" | "results" }) {
  return (
    <div className="wrap guide">
      {page === "results" ? (
        <Results />
      ) : (
        <>
          <h1>Inside an order</h1>
          <p>
            Open each layer of the tiffin to see how Genie turns a conversation
            into a meal you approve.
          </p>
          <Tiffin />
          <section className="analysis">
            <h2>What stays in your hands?</h2>
            <div>
              <p>
                Genie can search, suggest and edit. The commerce service checks
                the final action. You can inspect the tool calls inside each
                reply.
              </p>
              <p>
                Use a guest session for a quick trial. Sign in to revisit
                preferences and recent orders. Your guest cart stays separate.
              </p>
              <a href="#/results">Explore the test results</a>
            </div>
          </section>
        </>
      )}
      <a className="launch" href="#/order">
        Start an order <ArrowRight size={18} />
      </a>
    </div>
  );
}
