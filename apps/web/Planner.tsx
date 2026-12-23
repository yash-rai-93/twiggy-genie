import { useState, useEffect, useRef } from "react";
import { ArrowRight, CheckCircle2, Plus, Info, X } from "lucide-react";
import {
  cart,
  allergens,
  diets,
  type Cart,
} from "../../packages/contracts/index.ts";
import {
  mealResponse,
  type MealOption,
  type MealRequest,
  type MealResponse,
} from "../../packages/contracts/meals.ts";
import { playgroundResponse } from "../../packages/contracts/playground.ts";
import { request, type Snapshot } from "./api";
import { parsePlan, type Guest } from "./mealInput";
import { Studio, Tags, dietName } from "./Studio";
import { Kitchen } from "./Kitchen";

const meal = "Two pav bhaji and one pani puri, budget ₹500";
const timed = "Two pav bhaji within ₹300 in 30 minutes";
const plain = (s: string) => s.split(" (")[0];
type Result = {
  input: MealRequest;
  data: MealResponse;
  alternative?: MealOption;
};
async function post(path: string, data: unknown, signal: AbortSignal) {
  return (await request(path, data, "POST", signal)).json();
}
async function lookup(input: MealRequest, signal: AbortSignal) {
  const data = mealResponse.parse(await post("meal-quotes", input, signal));
  if (data.version !== input.expected_version)
    throw Error("Cart changed. Please check your cart first.");
  return data;
}
// Never treat a search result as a purchasable quote. Requote the precise
// substitute against the original limits and version before displaying it.
async function faster(
  input: MealRequest,
  late: MealOption,
  signal: AbortSignal,
) {
  const limit = input.limits.max_eta_minutes,
    { query, quantity } = input.lines[0];
  if (!limit || input.lines.length !== 1 || late.eta_minutes <= limit) return;
  const menu = playgroundResponse.parse(
    await post(
      "playground/run",
      { action: "menu", args: { restaurant_id: late.restaurant_id } },
      signal,
    ),
  );
  if (menu.action !== "menu") return;
  const missed = late.lines[0];
  const dishes = menu.result.dishes
    .filter(
      (d) =>
        d.eligible &&
        d.eta_minutes <= limit &&
        !d.name.toLowerCase().includes(query.toLowerCase()) &&
        plain(d.name) !== plain(missed.name) &&
        !d.allergens.some((a) =>
          input.limits.excluded_allergens?.includes(a),
        ) &&
        d.price * quantity <= (input.limits.max_total_inr ?? Infinity),
    )
    .sort(
      (a, b) =>
        Math.abs(a.price - missed.price) - Math.abs(b.price - missed.price) ||
        Number(!a.name.endsWith("(Regular)")) -
          Number(!b.name.endsWith("(Regular)")) ||
        a.eta_minutes - b.eta_minutes ||
        b.rating - a.rating,
    );
  if (!dishes.length) return;
  const d = dishes[0];
  const response = await lookup(
    { ...input, lines: [{ query: plain(d.name), dish_id: d.id, quantity }] },
    signal,
  );
  return response.options.find(
    (o) => !o.changes.length && o.lines[0]?.id === d.id,
  );
}
function label(
  o: MealOption,
  options: MealOption[],
  objective: MealRequest["objective"],
) {
  const names = [];
  if (o === options[0])
    names.push(
      {
        balanced: "Best fit",
        fastest: "Fastest",
        cheapest: "Cheapest",
        rating: "Top rated",
      }[objective],
    );
  if (
    o ===
    options
      .slice()
      .sort(
        (a, b) => a.total_inr - b.total_inr || a.eta_minutes - b.eta_minutes,
      )[0]
  )
    names.push("Cheapest");
  if (
    o ===
    options
      .slice()
      .sort(
        (a, b) => a.eta_minutes - b.eta_minutes || a.total_inr - b.total_inr,
      )[0]
  )
    names.push("Fastest");
  return (
    [...new Set(names)].join(" · ") ||
    o.restaurant_name + " · " + o.lines[0].name
  );
}
function difference(o: MealOption) {
  return o.changes
    .map((c) => (c.field === "max_eta_minutes" ? c.to + " min" : "₹" + c.to))
    .join(" and ");
}
function Meters({
  options,
  limit,
  accepted,
}: {
  options: MealOption[];
  limit: number;
  accepted?: MealOption;
}) {
  const max = Math.max(limit, ...options.map((o) => o.eta_minutes)) * 1.15;
  const marker =
    accepted?.changes.find((c) => c.field === "max_eta_minutes")?.to ?? limit;
  return (
    <div className="st-card st-forest st-meter">
      <div className="st-pair">
        <small>Delivery estimates</small>
        <b>{marker} min limit</b>
      </div>
      {options.map((o) => (
        <div key={o.quote_ref}>
          <div className="st-pair">
            <strong>
              {plain(o.lines[0].name)}
              {o.lines.length > 1 ? " + " + (o.lines.length - 1) : ""}
            </strong>
            <b>{o.eta_minutes} min</b>
          </div>
          <div className="st-track">
            <span
              style={{
                width: (o.eta_minutes / max) * 100 + "%",
                background: o.eta_minutes > marker ? "var(--gold)" : "#acdfbd",
              }}
            />
            <i style={{ left: (marker / max) * 100 + "%" }} />
          </div>
        </div>
      ))}
      <p>
        {marker === limit
          ? "The marker shows your requested limit."
          : "You allowed " + marker + " minutes for this meal only."}
      </p>
    </div>
  );
}
export default function Planner({
  compare,
  snapshot,
  initial,
  added,
  refresh,
}: {
  compare: boolean;
  snapshot: Snapshot;
  initial: string;
  added: (cart: Cart) => void;
  refresh: () => Promise<void>;
}) {
  const { profile, cart: existing } = snapshot;
  const [message, setMessage] = useState(initial || (compare ? timed : meal)),
    [guests, setGuests] = useState<Guest[]>([]);
  const [result, setResult] = useState<Result>(),
    [selected, pick] = useState(0),
    [review, setReview] = useState(false);
  const [busy, setBusy] = useState(""),
    [error, warn] = useState(""),
    [expired, expire] = useState(false),
    [done, finish] = useState<Cart>();
  const ctl = useRef<AbortController | null>(null);
  const data = result?.data,
    input = result?.input;
  const options = [
    ...(data?.options ?? []),
    ...(result?.alternative ? [result.alternative] : []),
  ];
  const choice = options[selected];
  const changed = !!choice?.changes.length,
    substitute = !!choice && choice === result?.alternative;
  const budget = Math.min(
    input?.limits.max_total_inr ?? Infinity,
    profile.budget,
  );
  const time = input?.limits.max_eta_minutes;
  const count = choice?.lines.reduce((n, l) => n + l.quantity, 0);
  const negotiating =
    options.length > 0 &&
    options.every((o) => o.changes.length || o === result?.alternative);
  const focus = () =>
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.getElementById("st-title")?.focus({ preventScroll: true });
    });
  useEffect(() => {
    if (initial) void quote();
    return () => ctl.current?.abort();
  }, []);
  useEffect(() => {
    expire(false);
    if (!choice || done) return;
    const id = setTimeout(
      () => expire(true),
      Math.max(0, choice.expires_at - Date.now()),
    );
    return () => clearTimeout(id);
  }, [choice, done]);
  async function quote() {
    if (busy) return;
    warn("");
    setBusy("Checking menus");
    setResult(undefined);
    pick(0);
    setReview(false);
    const controller = (ctl.current = new AbortController());
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(12000),
    ]);
    try {
      const input = parsePlan(
        message,
        guests,
        profile,
        existing.version,
        snapshot.meal_limits,
      );
      if (
        !compare &&
        input.objective === "balanced" &&
        !/\bbest\b/i.test(message)
      )
        input.objective = "cheapest";
      const data = await lookup(input, signal);
      if (!compare && data.options.some((o) => !o.changes.length)) {
        data.options = data.options
          .filter((o) => !o.changes.length)
          .slice(0, 1);
      } else if (data.options.some((o) => !o.changes.length)) {
        const objectives = [
          ...new Set([
            input.objective,
            "balanced",
            "cheapest",
            "fastest",
          ] as const),
        ];
        const sets = await Promise.all(
          objectives.map((objective) =>
            objective === input.objective
              ? data
              : lookup({ ...input, objective }, signal),
          ),
        );
        const ranked = sets.flatMap((s) =>
          s.options.filter((o) => !o.changes.length).slice(0, 1),
        );
        const key = (o: MealOption) => o.lines.map((l) => l.id).join();
        const unique = [
          ...ranked,
          ...data.options.filter((o) => !o.changes.length),
        ].filter((o, i, all) => all.findIndex((v) => key(v) === key(o)) === i);
        data.options = unique.slice(0, 3);
      } else {
        // Prefer one concession. If both are required, keep the highest
        // ranked complete quote and name both changes before review.
        const single = data.options
          .filter((o) => o.changes.length === 1)
          .sort((x, y) => x.changes[0].to - y.changes[0].to)
          .filter(
            (o, i, all) =>
              all.findIndex(
                (v) => v.changes[0].field === o.changes[0].field,
              ) === i,
          );
        data.options = single.length ? single : data.options.slice(0, 1);
      }
      const late = data.options.find((o) =>
        o.changes.some((c) => c.field === "max_eta_minutes"),
      );
      const alternative =
        late && !data.options.some((o) => !o.changes.length)
          ? await faster(input, late, signal).catch(() => undefined)
          : undefined;
      if (!controller.signal.aborted) {
        setResult({ input, data, alternative });
        focus();
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if ((e as { status?: number }).status === 409)
        await refresh().catch(() => {});
      warn(e instanceof Error ? e.message : "Couldn’t check menus. Try again.");
    } finally {
      setBusy("");
    }
  }
  const receipt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!done || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bag = document.querySelector<HTMLElement>(".studio .st-cart-link");
    const stamp = receipt.current?.querySelector("svg");
    if (!bag || !stamp) return;
    const target = bag.getBoundingClientRect(),
      source = stamp.getBoundingClientRect();
    const dx = target.left + target.width / 2 - source.left - source.width / 2;
    const dy = target.top + target.height / 2 - source.top - source.height / 2;
    const slip = document.createElement("span");
    slip.className = "st-slip";
    slip.setAttribute("aria-hidden", "true");
    slip.textContent = "+" + count;
    Object.assign(slip.style, {
      top: source.top + "px",
      left: source.left + "px",
    });
    document.body.append(slip);
    const flight = slip.animate(
      [
        { transform: "scale(.45) rotate(-14deg)", opacity: 0 },
        {
          offset: 0.22,
          transform: "translate(0,-32px) scale(1.1)",
          opacity: 1,
        },
        {
          offset: 0.6,
          transform:
            "translate(" +
            dx * 0.52 +
            "px," +
            (dy * 0.7 - 48) +
            "px) rotate(12deg)",
          opacity: 1,
        },
        {
          transform: "translate(" + dx + "px," + dy + "px) scale(.45)",
          opacity: 0,
        },
      ],
      { duration: 770, easing: "cubic-bezier(.3,0,.3,1)", fill: "both" },
    );
    const land = bag.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.16) rotate(5deg)" },
        { transform: "scale(1)" },
      ],
      { delay: 580, duration: 310 },
    );
    flight.onfinish = () => slip.remove();
    return () => {
      flight.cancel();
      land.cancel();
      slip.remove();
    };
  }, [done, count]);
  async function commit() {
    if (!choice || !review || expired || busy || !input) return;
    if (Date.now() >= choice.expires_at) {
      expire(true);
      return;
    }
    setBusy("Updating cart");
    warn("");
    try {
      const fresh = cart.parse(
        await post(
          "cart/meal",
          {
            quote_ref: choice.quote_ref,
            accepted_changes: choice.changes,
            expected_version: input.expected_version,
            request_id: crypto.randomUUID(),
          },
          AbortSignal.timeout(12000),
        ),
      );
      added(fresh);
      finish(fresh);
      focus();
    } catch {
      setReview(false);
      setResult(undefined);
      try {
        await refresh();
        warn(
          "Couldn’t confirm the update. Check your current cart before requesting another quote.",
        );
      } catch {
        warn("Couldn’t read your current cart. Reload before trying again.");
      }
    } finally {
      setBusy("");
    }
  }
  function edit() {
    setResult(undefined);
    setReview(false);
    warn("");
    focus();
  }
  function update(i: number, patch: Partial<Guest>) {
    setGuests(guests.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  }
  const late = choice?.changes.find((c) => c.field === "max_eta_minutes");
  const title = done
    ? "In your cart."
    : review
      ? "Review your meal."
      : !result
        ? compare
          ? "Compare your options."
          : "Plan a meal."
        : !choice
          ? "No complete match."
          : choice.changes.length === 2
            ? "Two limits would change."
            : late && late.to - late.from === 1
              ? "One minute over."
              : negotiating
                ? "A small change?"
                : compare
                  ? "Your best matches."
                  : choice.lines.length === 2
                    ? "One stop for both."
                    : "One kitchen, one trip.";
  return (
    <Studio snapshot={snapshot}>
      <div className="st-heading">
        <div>
          <small>
            {compare ? "Compare" : "Plan a meal"}　 /　 {profile.city}
          </small>
          <h1 tabIndex={-1} id="st-title" key={title}>
            {title}
          </h1>
          <p>
            {done
              ? "Review your cart to continue to sandbox checkout."
              : review
                ? "Check the dishes and exclusions below. Include any restrictions from chat before adding."
                : !result
                  ? "Choose dishes from one restaurant. Your cart stays as it is until you add them."
                  : !choice
                    ? "No single restaurant matched the whole request."
                    : negotiating
                      ? "Your original limits still apply. Choose one option to review."
                      : "Fits your ₹" +
                        budget +
                        " budget" +
                        (time ? " and " + time + " min limit" : "") +
                        "."}
          </p>
        </div>
        <Kitchen writing={!!busy} />
      </div>
      {error && (
        <div className="st-note st-warn" role="alert">
          {error} <a href="#/cart">View cart</a>
        </div>
      )}
      {done ? (
        <div
          ref={receipt}
          className="st-card st-forest st-success"
          role="status"
        >
          <CheckCircle2 size={40} />
          <h2>
            {count} {count === 1 ? "portion" : "portions"} added
          </h2>
          <p>
            Cart total ₹{done.total} · {done.eta_minutes} min
          </p>
          <a className="st-button" href="#/cart">
            Review cart <ArrowRight />
          </a>
        </div>
      ) : !result ? (
        <form
          className="st-card st-edit"
          aria-busy={!!busy}
          onSubmit={(e) => {
            e.preventDefault();
            void quote();
          }}
        >
          <label>
            What would you like?
            <textarea
              disabled={!!busy}
              rows={3}
              maxLength={500}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          <p>
            Use menu names. Separate dishes with commas or “and”. Add a total
            budget, minutes or “avoid peanuts”.
          </p>
          <div className="st-chips">
            {[meal, timed, "Compare masala dosa within ₹350"].map((text, i) => (
              <button
                key={text}
                type="button"
                aria-pressed={text === message}
                disabled={!!busy}
                onClick={() => setMessage(text)}
              >
                {["Street food for two", "30 min challenge", "Dosa picks"][i]}
              </button>
            ))}
          </div>
          {guests.map((g, i) => (
            <fieldset disabled={!!busy} key={i}>
              <legend>Guest {i + 1}</legend>
              <div className="st-pair">
                <label>
                  Dish & quantity
                  <input
                    value={g.dish}
                    required
                    maxLength={80}
                    placeholder="1 pani puri"
                    onChange={(e) => update(i, { dish: e.target.value })}
                  />
                </label>
                <label>
                  Diet
                  <select
                    value={g.diet}
                    onChange={(e) =>
                      update(i, { diet: e.target.value as Guest["diet"] })
                    }
                  >
                    {diets.map((d) => (
                      <option key={d} value={d}>
                        {dietName[d]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  aria-label={"Remove guest " + (i + 1)}
                  onClick={() => setGuests(guests.filter((_, j) => i !== j))}
                >
                  <X />
                </button>
              </div>
              <div className="st-chips">
                Avoid{" "}
                {allergens.map((a) => (
                  <button
                    type="button"
                    key={a}
                    aria-pressed={g.excluded.includes(a)}
                    onClick={() =>
                      update(i, {
                        excluded: g.excluded.includes(a)
                          ? g.excluded.filter((v) => v !== a)
                          : [...g.excluded, a],
                      })
                    }
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          {guests.length < 7 && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                setGuests([
                  ...guests,
                  { dish: "", diet: profile.diet, excluded: [] },
                ])
              }
            >
              <Plus size={17} />
              Add a diner
            </button>
          )}
          <p>
            {guests.length
              ? "The strictest diet and every exclusion apply to the whole meal. "
              : ""}
            Saved preferences apply. Repeat any exclusions from chat here.
            Checks rely on menu labels.
          </p>
          {snapshot.meal_limits && (
            <p>
              Existing cart limits still apply.{" "}
              <a href="#/cart">Check cart →</a>
            </p>
          )}
          <Tags diet={profile.diet} excluded={profile.allergens} />
          <button className="st-button st-primary" disabled={!!busy}>
            {busy ? (
              <span role="status" className="st-wait">
                {busy}…
              </span>
            ) : (
              <>
                {compare ? "Compare meals" : "Find my meal"}{" "}
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>
      ) : !choice ? (
        <div className="st-card">
          <h2>{data?.unmatched_lines.join(", ") || "Try a different meal"}</h2>
          <p>
            {data?.reason_codes
              .map(
                (c) =>
                  ({
                    unmatched: "Dish name not found",
                    city: "Unavailable in this city",
                    closed: "Restaurant closed",
                    diet: "Diet conflict",
                    allergens: "Allergen conflict",
                    restaurant: "Dishes need different kitchens",
                    quantity: "Too many portions",
                    budget: "Over budget",
                    eta: "Too late",
                    saved_budget: "Over saved budget",
                    cart_limits: "Existing cart limits apply",
                  })[c],
              )
              .join(" · ")}
          </p>
          <p>
            Try exact menu names, like “masala dosa”, or reduce quantities.
            Saved limits still apply.
          </p>
          <button className="st-button" onClick={edit}>
            Edit request
          </button>
        </div>
      ) : (
        <>
          {time && negotiating && (
            <Meters
              options={options}
              limit={time}
              accepted={review ? choice : undefined}
            />
          )}
          {!review && !negotiating && options.length > 1 && (
            <div
              className="st-chips"
              aria-label="Meal comparisons"
              role="group"
            >
              {options.map((o, i) => (
                <button
                  key={i}
                  aria-pressed={selected === i}
                  onClick={() => pick(i)}
                >
                  {label(o, options, input!.objective)} · ₹{o.total_inr} ·{" "}
                  {o.eta_minutes} min
                </button>
              ))}
            </div>
          )}
          {!review && negotiating ? (
            options.map((o, i) => (
              <div className="st-card st-trade" key={i}>
                <small>
                  {o === result.alternative
                    ? "Faster substitute"
                    : "Keep the dish"}
                </small>
                <div className="st-pair">
                  <h2>
                    {o.lines.map((l) => l.quantity + " × " + l.name).join(", ")}
                  </h2>
                  <strong>₹{o.total_inr}</strong>
                </div>
                <p>
                  {o.restaurant_name} · {o.eta_minutes} min{" "}
                  {existing.total > 0
                    ? "· includes ₹" + existing.total + " in your cart"
                    : ""}
                </p>
                <p>
                  {o.changes
                    .map((c) =>
                      c.field === "max_eta_minutes"
                        ? "Allow " +
                          (c.to - c.from) +
                          " extra min for this meal?"
                        : "Raise this meal’s limit from ₹" +
                          c.from +
                          " to ₹" +
                          c.to +
                          "?",
                    )
                    .join(" ") ||
                    "This changes the dish and keeps your limits."}
                </p>
                {!expired && (
                  <button
                    className={"st-button " + (!i ? "st-primary" : "")}
                    onClick={() => {
                      pick(i);
                      setReview(true);
                      focus();
                    }}
                  >
                    {o.changes.length
                      ? "Allow " + difference(o)
                      : "Choose " + plain(o.lines[0].name)}
                    <ArrowRight size={17} />
                  </button>
                )}
              </div>
            ))
          ) : (
            <div className="st-card st-ticket" key={selected}>
              <div className="st-ticket-head">
                <div>
                  <small>
                    {profile.city}　·　{choice.eta_minutes} min　·　★{" "}
                    {choice.rating.toFixed(1)}
                  </small>
                  <h2>{choice.restaurant_name}</h2>
                </div>
                {choice.lines.some((l) =>
                  /pav bhaji|pani puri/i.test(l.name),
                ) && <img src="/food/street.jpg" alt="" />}
              </div>
              {choice.lines.map((l, i) => (
                <div
                  className="st-line"
                  key={i}
                  style={{ animationDelay: i * 85 + 90 + "ms" }}
                >
                  <b>{l.quantity}×</b>
                  <div>
                    <strong>{plain(l.name)}</strong>
                    <p>
                      {[
                        l.diner,
                        l.name.split(" (")[1]?.replace(")", ""),
                        "₹" + l.price + " each",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {review && (
                      <p>
                        {l.allergens.length
                          ? "Contains " +
                            l.allergens
                              .map((a) => a.replace("_", " "))
                              .join(", ")
                          : "No allergens listed"}
                      </p>
                    )}
                  </div>
                  <strong>₹{l.price * l.quantity}</strong>
                </div>
              ))}
              {existing.total > 0 && (
                <div className="st-pair">
                  Already in your cart <b>₹{existing.total}</b>
                </div>
              )}
              <div className="st-pair st-total">
                <b>{existing.total ? "New cart total" : "Meal total"}</b>
                <strong>₹{choice.total_inr}</strong>
              </div>
              <div className="st-track">
                <span
                  style={{
                    width:
                      Math.min(100, (choice.total_inr / budget) * 100) + "%",
                  }}
                />
              </div>
              <p>
                {choice.total_inr <= budget
                  ? "₹" + (budget - choice.total_inr) + " left of ₹" + budget
                  : "₹" +
                    (choice.total_inr - budget) +
                    " above the original budget"}
              </p>
              <Tags
                diet={input!.limits.diet!}
                excluded={input!.limits.excluded_allergens ?? []}
              />
            </div>
          )}
          {negotiating && !review && (
            <Tags
              diet={input!.limits.diet!}
              excluded={input!.limits.excluded_allergens ?? []}
            />
          )}
          {expired ? (
            <div role="alert" className="st-note st-warn">
              Quote expired. Check prices again.
              <button onClick={quote}>Refresh quote</button>
            </div>
          ) : (
            <div role="status" className="st-note" key={String(review)}>
              {review ? <CheckCircle2 /> : <Info />}
              {review
                ? changed
                  ? "Allowed " + difference(choice) + " for this meal only."
                  : substitute
                    ? "You chose a different dish."
                    : "Ready for your cart."
                : "Cart unchanged. " +
                  (negotiating
                    ? "Your saved restrictions still apply."
                    : count + " portions from one kitchen.")}
            </div>
          )}
          <div className="st-actions">
            <button
              className="st-button"
              disabled={!!busy}
              onClick={() => (review ? setReview(false) : edit())}
            >
              {review ? "Back" : "Edit"}
            </button>
            {!expired && (!negotiating || review) && (
              <button
                className="st-button st-primary"
                disabled={!!busy}
                onClick={() => {
                  if (review) void commit();
                  else {
                    setReview(true);
                    focus();
                  }
                }}
              >
                {busy ||
                  (review
                    ? "Add " +
                      count +
                      " to cart · ₹" +
                      (choice.total_inr - existing.total)
                    : "Review meal")}
                <ArrowRight size={18} />
              </button>
            )}
          </div>
        </>
      )}
    </Studio>
  );
}
