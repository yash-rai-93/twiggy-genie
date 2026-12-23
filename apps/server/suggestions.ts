import { WeatherError } from "./weather.ts";
import type { z } from "zod";
import { ensure, items, offerFor } from "../../packages/catalogue/index.ts";
import { search, view, type Account } from "../../packages/commerce/index.ts";
import {
  combinedLines,
  snapshot,
  type Group,
} from "../../packages/commerce/groups.ts";
import type { Profile } from "../../packages/contracts/index.ts";
import {
  observation,
  type suggestionRequest,
  type Suggestions,
} from "../../packages/contracts/groups.ts";

type City = Profile["city"];
type Weather = Suggestions["weather"];
export type WeatherSource = (
  city: City,
  signal: AbortSignal,
) => Promise<unknown>;

type Reading = {
  weather: Weather;
  status:
    | "fresh"
    | "disabled"
    | "timeout"
    | "network"
    | "out-of-date"
    | WeatherError["reason"];
};
const normalInterval = 15 * 60_000;
const transientInterval = 5 * 60_000;

// Coalesce requests per city, including failures. Never expose a raw provider error.
export function weatherReader(source?: WeatherSource) {
  const cache = new Map<City, { until: number; value: Promise<Reading> }>();
  async function load(city: City): Promise<Reading> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 2500);
    try {
      const timeout = new Promise<null>((resolve) =>
        abort.signal.addEventListener("abort", () => resolve(null), {
          once: true,
        }),
      );
      const result = await Promise.race([timeout, source!(city, abort.signal)]);
      if (abort.signal.aborted) return { weather: null, status: "timeout" };
      const parsed = observation.safeParse(result);
      return parsed.success
        ? { weather: parsed.data, status: "fresh" }
        : { weather: null, status: "invalid" };
    } catch (error) {
      const status = abort.signal.aborted
        ? "timeout"
        : error instanceof WeatherError
          ? error.reason
          : error instanceof SyntaxError
            ? "invalid"
            : "network";
      return { weather: null, status };
    } finally {
      clearTimeout(timer);
    }
  }
  return async (city: City): Promise<Reading> => {
    if (!source) return { weather: null, status: "disabled" };
    const now = Date.now();
    let entry = cache.get(city);
    if (!entry || entry.until <= now) {
      entry = { until: now + normalInterval, value: load(city) };
      cache.set(city, entry);
    }
    const reading = await entry.value;
    if (reading.status === "timeout" || reading.status === "network") {
      // A cache hit must never postpone the next attempt.
      entry.until = Math.min(entry.until, now + transientInterval);
    }
    if (reading.weather) {
      const age = Date.now() - reading.weather.observed_at;
      if (age < 0 || age >= 1800000)
        return { weather: null, status: "out-of-date" };
    }
    return reading;
  };
}

export function candidates(
  account: Account,
  input: z.infer<typeof suggestionRequest>,
  table?: { group: Group; uid: string; host: Profile },
) {
  const { filters, quantity } = input;
  const { city, budget } = account.profile;
  const personal = view(account);
  let restaurant = personal.items[0]?.restaurant_id;
  let remaining = budget - personal.total;
  let lines = account.lines;
  if (table) {
    const { group, uid, host } = table;
    ensure(group.phase === "open", "Table closed for edits");
    ensure(
      city === group.city && host.city === city && host.budget >= group.budget,
      "Review table settings",
    );
    const state = snapshot(group, uid);
    const member = state.members.find((m) => m.member_id === state.me)!;
    remaining = Math.min(state.remaining, budget - member.subtotal);
    restaurant = group.restaurant_id;
    lines = combinedLines(group);
  }
  const offers = search(account, {
    ...filters,
    limit: items.length,
  }).dishes.filter(
    (d) =>
      (!restaurant || d.restaurant_id === restaurant) &&
      d.price * quantity <= remaining &&
      (lines[d.id] ?? 0) + quantity <= 100 &&
      (!table || offerFor(d.id, table.host).eligible),
  );
  return { city, remaining, offers };
}
