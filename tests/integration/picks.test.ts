import { test, expect } from "vitest";
import { cities, fixture } from "../../packages/contracts/index.ts";
import { items, offerFor } from "../../packages/catalogue/index.ts";
import { mealAt, menuFor, baseName } from "../../apps/web/picks.ts";
import type { Suggestions } from "../../packages/contracts/groups.ts";
const now = 2000000;
const pool = (city: (typeof cities)[number]): Suggestions => ({
  city,
  local_minutes: 1050,
  remaining: 300,
  weather: { condition: "rain", observed_at: now - 300000 },
  offers: items.map((d) =>
    offerFor(d.id, { ...fixture, allergens: ["peanut"], city }),
  ),
});
test.each([
  [299, "late night"],
  [300, "breakfast"],
  [659, "breakfast"],
  [660, "lunch"],
  [959, "lunch"],
  [960, "snack"],
  [1139, "snack"],
  [1140, "dinner"],
  [1379, "dinner"],
  [1380, "late night"],
] as const)("local minute %i maps to %s", (minutes, name) =>
  expect(mealAt(minutes)).toBe(name),
);
test.each(cities)("rank eligible distinct menu choices in %s", (city) => {
  const data = pool(city);
  const { picks } = menuFor(data, now);
  expect(picks.length).toBeGreaterThanOrEqual(3);
  expect(
    picks.every(
      (p) =>
        p.dish.eligible &&
        p.dish.price <= 300 &&
        !p.dish.allergens.includes("peanut"),
    ),
  ).toBe(true);
  expect(new Set(picks.map((p) => baseName(p.dish))).size).toBe(picks.length);
  expect(
    menuFor({ ...data, offers: data.offers.slice().reverse() }, now).picks,
  ).toEqual(picks);
});
test("rain, heat and breakfast fixtures select suitable distinct matches without relaxing filters", () => {
  const data = pool("Bengaluru");
  const offers = ["Pav Bhaji", "Idli Sambar", "Fruit Custard"].map((n) =>
    data.offers.find((d) => d.name === n && d.eligible && d.price <= 300)!,
  );
  const target = { ...data, offers };
  expect(menuFor(target, now).picks[0].dish.name).toBe("Pav Bhaji");
  expect(
    menuFor(
      { ...target, weather: { condition: "heat", observed_at: now } },
      now,
    ).picks[0].dish.name,
  ).toBe("Fruit Custard");
  expect(
    menuFor({ ...target, weather: null, local_minutes: 360 }, now).picks[0].dish
      .name,
  ).toBe("Idli Sambar");
  for (const time of [now - 300001, now + 1500000]) {
    const stale = menuFor(target, time);
    expect(stale.picks).toEqual(
      menuFor({ ...target, weather: null }, time).picks,
    );
    expect(stale.weather).toBeFalsy();
  }
  expect(menuFor({ ...data, remaining: 1 }, now).picks).toEqual([]);
});

test("private cuisine and heat bonuses only reorder eligible, affordable personal picks", () => {
  const menu = pool("Bengaluru");
  const eligible = menu.offers.find(
    (o) => o.eligible && o.price <= menu.remaining,
  )!;
  const plain = {
    ...eligible,
    name: "Classic",
    cuisine: "Healthy",
    spice_level: 1,
    rating: 5,
  };
  const favourite = {
    ...plain,
    name: "Favourite",
    cuisine: "Chinese",
    spice_level: 4,
    rating: 4,
  };
  const data = {
    ...menu,
    weather: null,
    offers: [
      plain,
      favourite,
      { ...favourite, name: "Restricted", eligible: false, rating: 5 },
      { ...favourite, name: "Over budget", price: 301, rating: 5 },
    ],
  };
  const defaults = menuFor(data, now).picks;
  expect(defaults.map((p) => p.dish.name)).toEqual(["Classic", "Favourite"]);
  for (const preference of [
    { favourite_cuisines: ["Chinese"] },
    { favourite_cuisines: [], spice: "spicy" },
  ] as const) {
    const ranked = menuFor(data, now, {
      ...preference,
      favourite_cuisines: [...preference.favourite_cuisines],
    }).picks;
    expect(ranked.map((p) => p.dish.name)).toEqual(["Favourite", "Classic"]);
    expect(ranked[0].reason).toMatch(/Chinese|spicy/);
  }
  expect(menuFor(data, now).picks).toEqual(defaults);
});
