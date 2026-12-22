import type { z } from "zod";
import { ensure, items, offerFor } from "../../packages/catalogue/index.ts";
import { search, view, type Account } from "../../packages/commerce/index.ts";
import { snapshot, type Group } from "../../packages/commerce/groups.ts";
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

// There are six supported cities. Coalesce misses and briefly cache failed reads.
export function weatherReader(source?: WeatherSource) {
  const cache = new Map<City, { until: number; value: Promise<Weather> }>();
  async function load(city: City): Promise<Weather> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 1000);
    try {
      const timeout = new Promise<null>((resolve) =>
        abort.signal.addEventListener("abort", () => resolve(null), {
          once: true,
        }),
      );
      const result = await Promise.race([timeout, source!(city, abort.signal)]);
      const parsed = observation.safeParse(result);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return async (city: City): Promise<Weather> => {
    if (!source) return null;
    const now = Date.now();
    let entry = cache.get(city);
    if (!entry || entry.until <= now) {
      entry = { until: now + 900000, value: load(city) };
      cache.set(city, entry);
    }
    const data = await entry.value;
    const age = data ? Date.now() - data.observed_at : Infinity;
    if (age < 0 || age > 1800000) {
      entry.until = Math.min(entry.until, now + 60000);
      return null;
    }
    return data;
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
    lines = group.members.find((m) => m.uid === uid)!.lines;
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
