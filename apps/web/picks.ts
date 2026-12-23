import type { Suggestions } from "../../packages/contracts/groups.ts";
import type { Offer } from "../../packages/contracts/index.ts";

import type { Personalisation } from "../../packages/contracts/personalisation.ts";

const mealTags = {
  breakfast:
    /^(idli sambar|medu vada|rava upma|aloo paratha|(?:mysore )?masala dosa|sprouts chaat)$/i,
  lunch:
    /thali|biryani|bowl|rice|salad|rajma|chole bhature|paneer|dal makhani|grilled|curry/i,
  snack:
    /pav|puri|chaat|vada|roll|dabeli|chikki|custard|brownie|jamun|rasmalai|chilli paneer|manchurian/i,
  dinner:
    /thali|biryani|rogan josh|chicken|paneer|rice|dal makhani|noodles|curry|masala|fish|khichdi|paratha/i,
  "late night": /khichdi|roll|idli|noodles|dosa|rice|bowl/i,
};
export function mealAt(minutes: number) {
  if (minutes < 300 || minutes >= 1380) return "late night";
  if (minutes < 660) return "breakfast";
  if (minutes < 960) return "lunch";
  if (minutes < 1140) return "snack";
  return "dinner";
}
const forWeather = {
  rain: /^pav bhaji$|vada|khichdi|paratha|dosa|sambar|noodles|chilli paneer/i,
  heat: /fruit custard|salad|rasmalai|sprouts chaat/i,
};
export function baseName(d: Offer) {
  return d.name.split(" (")[0].toLowerCase();
}
export function menuFor(
  data: Suggestions,
  now: number,
  tastes?: Pick<Personalisation, "favourite_cuisines" | "spice">,
) {
  const meal = mealAt(data.local_minutes);
  const observation = data.weather;
  const age = observation ? now - observation.observed_at : Infinity;
  const weather = age >= 0 && age < 30 * 60000 ? observation?.condition : null;
  const seen = new Set<string>();
  const picks = data.offers
    .filter((d) => d.eligible && d.price <= data.remaining)
    .map((d) => {
      const name = baseName(d);
      const weatherFit =
        !!weather && weather !== "other" && forWeather[weather].test(name);
      const mealFit = mealTags[meal].test(name);
      // Keep explicit commands and search sorts outside this discovery-only ranking.
      const favourite = tastes?.favourite_cuisines.some((c) => c === d.cuisine);
      const heat =
        d.spice_level <= 2 ? "mild" : d.spice_level === 3 ? "medium" : "spicy";
      const matchesHeat = tastes?.spice === heat;
      const score =
        (favourite ? 3 : 0) +
        (matchesHeat ? 2 : 0) +
        Number(mealFit) * 2 +
        Number(weatherFit) * 3 +
        d.rating -
        Math.min(90, d.eta_minutes) / 90;
      const reason = weatherFit
        ? weather === "rain"
          ? "A warm pick for a rainy spell."
          : "A lighter pick for a hot day."
        : mealFit
          ? meal === "late night"
            ? "A late-night pick."
            : "A good fit for " +
              (meal === "snack" ? "an evening snack" : meal) +
              "."
          : "An alternative from an open restaurant.";
      const why = [
        favourite && d.cuisine + " is one of your favourites.",
        matchesHeat && "Matches your " + heat + " spice preference.",
        reason,
      ]
        .filter(Boolean)
        .join(" ");
      return { dish: d, score, reason: why };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.dish.price - b.dish.price ||
        a.dish.id.localeCompare(b.dish.id),
    )
    .filter(({ dish }) => {
      const name = baseName(dish);
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  return { picks, meal, weather, age };
}
