import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  CommerceError,
  ensure,
  items,
  lookup,
  offerFor,
} from "../catalogue/index.ts";
import type { Cart, Offer } from "../contracts/index.ts";
import {
  mealResponse,
  type MealRequest,
  type MealResponse,
  type MealOption,
  type MealCommit,
  type MealLimits,
} from "../contracts/meals.ts";
import { type Account, invalidate, validate, view } from "./index.ts";
import { combine, conflict } from "./limits.ts";

export class MealError extends CommerceError {
  constructor(
    public status: 404 | 409,
    message: string,
  ) {
    super(message);
  }
}
function stale(): never {
  throw new MealError(409, "Meal or cart changed. Request a fresh quote.");
}
function key(secret?: string) {
  if (!secret)
    throw new MealError(409, "Refresh your session before planning a meal.");
  return secret;
}
type Reason = MealResponse["reason_codes"][number];
type Basket = {
  picks: Offer[];
  total: number;
  eta: number;
  stars: number;
  variants: number;
};
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const base = (s: string) => s.replace(/ \([^)]+\)$/, "");
function compare(objective: MealRequest["objective"], a: Basket, b: Basket) {
  const price = a.total - b.total,
    time = a.eta - b.eta,
    stars = b.stars - a.stars;
  const primary =
    objective === "fastest"
      ? time
      : objective === "rating"
        ? stars
        : objective === "cheapest"
          ? price
          : price + 5 * time + (10 * stars) / a.picks.length;
  return primary || price || time || a.variants - b.variants || stars;
}
function changesFor(b: Basket, limits: MealLimits) {
  const changes: MealOption["changes"] = [];
  for (const field of ["max_total_inr", "max_eta_minutes"] as const) {
    const from = limits[field],
      to = field === "max_total_inr" ? b.total : b.eta;
    if (from !== undefined && from < to) changes.push({ field, from, to });
  }
  return changes;
}

// Keep one best prefix per cost, ETA and remaining portion capacity. Different
// assignments with these same resources have exactly the same feasible suffixes.
function baskets(
  a: Account,
  cart: Cart,
  request: MealRequest,
  choices: Offer[][],
  failures: Set<Reason>,
) {
  let prefixes: Basket[] = [
    {
      picks: [],
      total: cart.total,
      eta: cart.eta_minutes,
      stars: 0,
      variants: 0,
    },
  ];
  const capacity = [...new Set(choices.flat().map((d) => d.id))].filter(
    (id) =>
      choices.reduce(
        (n, row, i) =>
          n + (row.some((d) => d.id === id) ? request.lines[i].quantity : 0),
        a.lines[id] ?? 0,
      ) > 100,
  );
  for (const [i, row] of choices.entries()) {
    const next = new Map<string, Basket>();
    const quantity = request.lines[i].quantity;
    for (const prefix of prefixes) {
      const count = (id: string) =>
        prefix.picks.reduce(
          (n, d, j) => n + (d.id === id ? request.lines[j].quantity : 0),
          a.lines[id] ?? 0,
        );
      for (const d of row) {
        if (count(d.id) + quantity > 100) {
          failures.add("quantity");
          continue;
        }
        const total = prefix.total + d.price * quantity,
          eta = Math.max(prefix.eta, d.eta_minutes);
        if (total > a.profile.budget) {
          failures.add("saved_budget");
          continue;
        }
        if (
          total > (a.mealLimits?.max_total_inr ?? Infinity) ||
          eta > (a.mealLimits?.max_eta_minutes ?? Infinity)
        ) {
          failures.add("cart_limits");
          continue;
        }
        const b = {
          picks: [...prefix.picks, d],
          total,
          eta,
          stars: prefix.stars + d.rating,
          variants: prefix.variants + Number(/ \((?!Regular\))/.test(d.name)),
        };
        const state = [
          total,
          eta,
          ...capacity.map((id) => count(id) + (id === d.id ? quantity : 0)),
        ].join(",");
        const current = next.get(state);
        if (!current || compare(request.objective, b, current) < 0)
          next.set(state, b);
        ensure(
          next.size <= 4096,
          "Too many variant combinations. Choose specific dish IDs.",
        );
      }
    }
    prefixes = [...next.values()];
  }
  return prefixes;
}

type Terms = {
  version: number;
  expires: number;
  limits: MealLimits;
  additions: [string, number][];
  changes: MealOption["changes"];
  snapshot: string;
};
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("base64url");
function snapshot(a: Account, cart: Cart, additions: Offer[]) {
  return hash([
    a.profileVersion ?? 0,
    combine({}, a.mealLimits ?? {}),
    [...cart.items].sort((x, y) => x.id.localeCompare(y.id)),
    additions,
  ]);
}
const signature = (data: string, secret: string) =>
  createHmac("sha256", secret)
    .update("meal-v1." + data)
    .digest("base64url");
function sign(terms: Terms, secret: string) {
  const data = Buffer.from(JSON.stringify(terms)).toString("base64url");
  return data + "." + signature(data, secret);
}
function verify(ref: string, secret: string): Terms {
  const [data, mac, ...rest] = ref.split(".");
  const expected = Buffer.from(signature(data, secret));
  if (
    !mac ||
    rest.length ||
    Buffer.byteLength(mac) !== expected.length ||
    !timingSafeEqual(Buffer.from(mac), expected)
  )
    throw new MealError(404, "Unknown quote.");
  return JSON.parse(Buffer.from(data, "base64url").toString());
}

export function quoteMeal(
  a: Account,
  request: MealRequest,
  secret?: string,
  now = Date.now(),
): MealResponse {
  const session = key(secret);
  if (a.version !== request.expected_version) stale();
  const cart = view(a),
    limits = combine(a.mealLimits, request.limits);
  const failed = new Set<Reason>(),
    unmatched_lines: string[] = [];
  const empty = () => ({
    version: a.version,
    options: [],
    unmatched_lines,
    reason_codes: [...failed],
  });
  const restricted = (d: Offer): Reason | undefined => {
    const venue = lookup(d.restaurant_id);
    if (venue.city !== a.profile.city) return "city";
    if (!venue.is_open) return "closed";
    return (
      conflict(d, {
        diet: a.profile.diet,
        excluded_allergens: a.profile.allergens,
      }) ?? conflict(d, limits)
    );
  };
  for (const d of cart.items) {
    const problem = restricted(d);
    if (problem) failed.add(problem);
  }
  if (failed.size) return empty();
  const rows = request.lines.map((line) => {
    const q = normalize(line.query);
    const matches = items.filter(
      (d) =>
        (!line.dish_id || d.id === line.dish_id) &&
        (normalize(d.name) === q || base(normalize(d.name)) === q),
    );
    const blocked = new Set<Reason>();
    const available = matches
      .map((d) => offerFor(d.id, a.profile))
      .filter((d) => {
        const problem = restricted(d);
        if (problem) blocked.add(problem);
        return !problem;
      });
    if (!available.length) {
      unmatched_lines.push(line.query);
      if (!matches.length) failed.add("unmatched");
      else if (!blocked.has("allergens") && !blocked.has("diet"))
        failed.add(blocked.has("closed") ? "closed" : "city");
      else
        for (const reason of blocked)
          if (reason === "diet" || reason === "allergens") failed.add(reason);
    }
    return available;
  });
  if (unmatched_lines.length) return empty();
  let common = false;
  const candidates: Basket[] = [];
  for (const restaurant of new Set(rows[0].map((d) => d.restaurant_id))) {
    if (cart.items.some((d) => d.restaurant_id !== restaurant)) continue;
    const choices = rows.map((row) =>
      row.filter((d) => d.restaurant_id === restaurant),
    );
    if (choices.some((row) => !row.length)) continue;
    common = true;
    candidates.push(...baskets(a, cart, request, choices, failed));
  }
  if (!common) failed.add("restaurant");
  if (!candidates.length) return empty();
  const count = (b: Basket) => changesFor(b, request.limits).length;
  candidates.sort(
    (x, y) => count(x) - count(y) || compare(request.objective, x, y),
  );
  // Show different venues before filling spare slots with more variants
  // from the same venue. Never displace a strict option with a concession.
  const seen = new Set<string>();
  const ranked = candidates.map((b) => {
    const changes = count(b),
      id = changes + "-" + b.picks[0].restaurant_id;
    const repeated = Number(seen.has(id));
    seen.add(id);
    return { b, changes, repeated };
  });
  ranked.sort((x, y) => x.changes - y.changes || x.repeated - y.repeated);
  const selected = ranked.slice(0, 3).map((x) => x.b);
  const options = selected.map((b) => {
    const venue = lookup(b.picks[0].restaurant_id);
    const changes = changesFor(b, request.limits);
    const expires = now + 300000;
    const quote_ref = sign(
      {
        version: a.version,
        expires,
        limits: request.limits,
        changes,
        additions: b.picks.map((d, i) => [d.id, request.lines[i].quantity]),
        snapshot: snapshot(a, cart, b.picks),
      },
      session,
    );
    return {
      restaurant_id: venue.id,
      restaurant_name: venue.name,
      quote_ref,
      expires_at: expires,
      lines: b.picks.map((d, i) => ({
        ...d,
        quantity: request.lines[i].quantity,
        ...(request.lines[i].diner ? { diner: request.lines[i].diner } : {}),
      })),
      total_inr: b.total,
      eta_minutes: b.eta,
      rating: Math.round((100 * b.stars) / b.picks.length) / 100,
      checks: {
        budget: !changes.some((c) => c.field === "max_total_inr"),
        eta: !changes.some((c) => c.field === "max_eta_minutes"),
        diet: true,
        allergens: true,
      },
      changes,
    };
  });
  const reason_codes = options[0].changes.map((c) =>
    c.field === "max_total_inr" ? "budget" : "eta",
  );
  return mealResponse.parse({
    version: a.version,
    options,
    unmatched_lines,
    reason_codes,
  });
}

export function commitMeal(
  a: Account,
  request: MealCommit,
  secret?: string,
  now = Date.now(),
) {
  const terms = verify(request.quote_ref, key(secret));
  const fingerprint = hash(request);
  if (a.lastMeal?.id === request.request_id) {
    if (
      a.lastMeal.fingerprint !== fingerprint ||
      a.lastMeal.version !== a.version
    )
      stale();
    return view(a);
  }
  if (
    terms.expires <= now ||
    terms.version !== a.version ||
    request.expected_version !== a.version ||
    !isDeepStrictEqual(request.accepted_changes, terms.changes) ||
    (a.chatLock && a.chatLock.until >= now)
  )
    stale();
  const lines = { ...a.lines },
    accepted = { ...terms.limits };
  for (const change of terms.changes) accepted[change.field] = change.to;
  const mealLimits = combine(a.mealLimits, accepted);
  let cart: Cart;
  try {
    const picks = terms.additions.map(([id, quantity]) => {
      lines[id] = (lines[id] ?? 0) + quantity;
      if (lines[id] > 100) stale();
      return offerFor(id, a.profile);
    });
    if (snapshot(a, view(a), picks) !== terms.snapshot) stale();
    cart = validate({ ...a, lines, mealLimits });
  } catch (e) {
    if (e instanceof CommerceError) stale();
    throw e;
  }
  a.lines = lines;
  a.mealLimits = mealLimits;
  delete a.conversation;
  invalidate(a);
  a.lastMeal = { id: request.request_id, fingerprint, version: a.version };
  return { ...cart, version: a.version };
}
