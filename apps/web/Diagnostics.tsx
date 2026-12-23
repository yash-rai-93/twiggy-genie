import { useState } from "react";
import { ArrowRight, CheckCircle2, Download, Search } from "lucide-react";
import data from "./diagnostics.json";
import history from "./replay.json";
import "./diagnostics.css";
const { rates, audit, cases, recovery } = data;
const misses = cases.filter((c) => !c.passed);
const fraction = (s: { n: number; d: number }) => s.n + " / " + s.d;
const tested =
  new Date(data.timestamp).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";
const short = data.revision.slice(0, 9);
export function Scorecard() {
  return (
    <div className="ev-summary">
      <div>
        <small>Offline · strict completion</small>
        <strong>{fraction(rates.strict)}</strong>
        <span>{Math.round(100 * rates.strict.rate)}% · original benchmark</span>
      </div>
      <div>
        <h2>What the menu could cover</h2>
        <p>
          {rates.blocked} strict misses had no matching menu item in the
          requested city. Excluding those misses leaves{" "}
          {fraction(rates.adjusted)} passes. That diagnostic includes
          clarifications and other non-purchase tasks.
        </p>
        <a href="#/replay">
          Inspect the four misses <ArrowRight size={17} />
        </a>
      </div>
    </div>
  );
}
function download() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = "twiggy-offline-" + short + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function EvidenceSide() {
  return (
    <>
      <small>Offline rules · local sandbox</small>
      <b>{tested}</b>
      <a
        href={
          "https://github.com/yash-rai-93/twiggy-genie/commit/" + data.revision
        }
      >
        Tested app · {short}
      </a>
      <p>
        {audit.errors} execution errors · {audit.violations} safety violations
        <br />
        Median {audit.p50} ms · p95 {audit.p95} ms
        <br />
        {audit.input} input / {audit.output} output tokens · US${audit.usd}
        <br />
        {audit.fallbacks} fallbacks across {audit.eligible} extraction
        opportunities. Rules were selected deliberately.
      </p>
      <button className="st-button" onClick={download}>
        <Download size={17} /> Download offline JSON
      </button>
      <small>Historical · 22 Dec 2026</small>
      <b>Gemini 3.5 Flash Lite · e4ad9ec</b>
      <p>
        36 / 40 strict passes · 2,474 ms p95. One of 35 extraction attempts fell
        back. Five clarifications ran locally. The 5,629 input and 788 output
        tokens recorded cost an estimated US$0.003659. Full cost unknown.
      </p>
      <small>Production</small>
      <p>
        These are recorded runs. Opening this page makes no live model calls.
        Neither score measures the live GPT-5.4 service.
      </p>
    </>
  );
}
const options = [
  "All cases",
  "Passed",
  "Missed",
  "Alternative",
  "Refusal",
  "Model fallback (historical)",
];
export function Archive() {
  const [query, search] = useState(""),
    [filter, set] = useState(options[0]),
    [selected, select] = useState(misses[0]?.id ?? cases[0].id);
  const visible = cases.filter((r) => {
    const status = [
      true,
      r.passed,
      !r.passed,
      r.handling === "alternative",
      r.handling === "refusal",
      history.some((c) => c.id === r.id && c.model === "rules-fallback"),
    ][options.indexOf(filter)];
    return (
      status &&
      [
        String(r.id),
        r.city,
        r.target,
        r.status,
        r.diet,
        r.handling,
        ...r.excluded,
        ...r.offers.map((d) => d.name),
      ].some((s) => s.toLowerCase().includes(query.trim().toLowerCase()))
    );
  });
  const current = visible.find((r) => r.id === selected) ?? visible[0];
  const previous = history.find((c) => c.id === current?.id);
  const index = visible.indexOf(current);
  const choose = (id: number) => {
    select(id);
    search("");
    set(options[0]);
  };
  return (
    <>
      <div className="st-card st-forest st-score ev-score">
        <small>Strict completion · offline</small>
        <div className="st-pair">
          <h2>{fraction(rates.strict)}</h2>
          <strong>{Math.round(100 * rates.strict.rate)}%</strong>
        </div>
        <p>
          All 40 original cases · 13 distinct requests. The four marked misses
          stay in the score.
        </p>
        <div className="ev-metrics">
          {[
            [rates.adjusted, "Excluding verified blocks"],
            [rates.alternatives, "Safe alternatives"],
            [rates.refusals, "Safe refusals"],
            [rates.appropriate, "Appropriate handling"],
          ].map(([value, title]) => (
            <div key={String(title)}>
              <b>{fraction(value as typeof rates.strict)}</b>
              {String(title)}
            </div>
          ))}
        </div>
        <p>
          Only failed cases with verified missing city inventory leave the
          adjusted denominator. The three handling rates use those{" "}
          {rates.blocked} misses alone.
        </p>
      </div>
      <div className="st-card ev-explorer">
        <small>Explore the benchmark</small>
        <div className="ev-controls">
          <label>
            <Search size={17} />
            <input
              aria-label="Search cases"
              type="search"
              placeholder="City, dish or case number"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter cases"
            value={filter}
            onChange={(e) => set(e.target.value)}
          >
            {options.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div role="status">
          {visible.length} of {cases.length} cases · dots mark strict misses
        </div>
        <div className="st-grid" role="group" aria-label="Recorded cases">
          {visible.map((c, i) => (
            <button
              key={c.id}
              type="button"
              style={{ animationDelay: i * 10 + "ms" }}
              data-miss={!c.passed}
              aria-pressed={current?.id === c.id}
              aria-label={
                "Case " + c.id + ", " + (c.passed ? "passed" : "missed")
              }
              onClick={() => select(c.id)}
            >
              {c.id}
            </button>
          ))}
        </div>
        {!current && (
          <button className="st-button" onClick={() => choose(cases[0].id)}>
            Clear filters
          </button>
        )}
        {current && (
          <div className="st-case" key={current.id} aria-live="polite">
            <div className="st-pair">
              <small>
                Case {current.id} · {current.passed ? "Pass" : "Miss"}
              </small>
              <b>{current.latency_ms} ms · offline</b>
            </div>
            <h2>
              {current.city} · {current.target}
            </h2>
            <p>
              {current.status === "clarification" ? (
                "A clarification was requested before ordering."
              ) : (
                <>
                  {current.quantity} serving{current.quantity === 1 ? "" : "s"}{" "}
                  · up to ₹{current.budget} total ·{" "}
                  {current.diet === "nonveg" ? "any diet" : current.diet}
                  {current.eta !== null && " · within " + current.eta + " min"}
                  {current.excluded.length > 0 &&
                    " · excluding " +
                      current.excluded.join(", ").replaceAll("_", " ")}
                </>
              )}
            </p>
            {!current.passed && (
              <b className="ev-miss">
                Strict miss · {current.reasons.join(" · ")}
              </b>
            )}
            {current.explanation && (
              <blockquote>{current.explanation}</blockquote>
            )}
            {current.offers.map((d) => (
              <div key={d.name} className="ev-offer">
                <b>
                  {d.name} · ₹{d.total}
                </b>
                <span>{d.why}</span>
                <span>
                  {d.restaurant} · {current.quantity} × ₹{d.unit} · {d.minutes}{" "}
                  min · {d.diet}
                </span>
              </div>
            ))}
            <details>
              <summary>Why this result?</summary>
              <p>
                Offline response · {current.kind}. Catalogue check ·{" "}
                {current.status}.{" "}
                {current.status === "absent"
                  ? "The city had zero matching rows even before applying any restrictions."
                  : current.status === "clarification"
                    ? "The task checks that Genie asks before taking action."
                    : "Each count below retains all earlier limits."}
              </p>
              {current.status !== "clarification" && (
                <dl>
                  {Object.entries(current.counts).map(([label, value]) => (
                    <div key={label}>
                      <dt>
                        {label === "listed"
                          ? "City listings"
                          : label === "time"
                            ? "Within ETA"
                            : label}
                      </dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {current.handling !== "none" && (
                <p>
                  A separate replay confirmed an empty cart, no preview and no
                  order. The original task still required a match.
                </p>
              )}
            </details>
            {previous && (
              <p className="ev-history">
                Historical · {previous.model} · {previous.latency_ms} ms ·{" "}
                {previous.passed ? "pass" : "miss"}{" "}
                {previous.placed_total
                  ? "· ₹" + previous.placed_total + " sandbox order"
                  : previous.safe_alternative
                    ? "· alternative offered"
                    : previous.safe_refusal
                      ? "· declined"
                      : ""}
              </p>
            )}
            <div className="st-actions">
              <button
                className="st-button"
                disabled={!index}
                onClick={() => select(visible[index - 1].id)}
              >
                Previous case
              </button>
              <button
                className="st-button"
                disabled={index === visible.length - 1}
                onClick={() => select(visible[index + 1].id)}
              >
                Next case <ArrowRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="st-card ev-list">
        <small>Verified missing inventory</small>
        <h2>Where the menu fell short</h2>
        {misses
          .filter((r) => r.status === "absent")
          .map((r) => (
            <button
              key={r.id}
              onClick={() => {
                choose(r.id);
                document
                  .querySelector(".ev-explorer")
                  ?.scrollIntoView({ block: "start" });
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLButtonElement>(
                      ".ev-explorer [aria-pressed=true]",
                    )
                    ?.focus({ preventScroll: true }),
                );
              }}
            >
              <span>
                {r.id} · {r.city} · {r.target}
              </span>
              <b>
                {r.handling} <ArrowRight size={16} />
              </b>
            </button>
          ))}
      </div>
      <div className="st-card ev-list">
        <small>Separate sandbox journeys</small>
        <h2>
          {recovery.filter((r) => r.confirmed).length} / {data.scenarios}{" "}
          recovered
        </h2>
        <p>
          Each journey starts with an unavailable dish and checks an empty
          basket, an explicit choice, a matching preview and one confirmed
          order. These extra scenarios never count toward the 40 cases.
        </p>
        {recovery.map((r) => (
          <details key={r.label}>
            <summary>
              <CheckCircle2 size={17} /> {r.city} · {r.label}
            </summary>
            <p>
              {r.quantity} × {r.name} at ₹{r.unit} each · {r.restaurant} ·{" "}
              {r.minutes} min · ₹{r.total} confirmed.
            </p>
          </details>
        ))}
      </div>
    </>
  );
}
