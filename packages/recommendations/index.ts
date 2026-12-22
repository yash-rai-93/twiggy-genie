import type { Offer, Order } from "../contracts/index.ts";
export function rank(
  dishes: Offer[],
  budget: number,
  orders: Order[],
  spice?: number,
  priority?: "price" | "eta",
) {
  const history = orders
    .filter((o) => o.status === "DELIVERED")
    .flatMap((o) => o.items);
  const favorite = new Set(history.map((d) => d.id));
  function score(d: Offer) {
    return (
      0.2 * Math.max(0, 1 - d.eta_minutes / 60) +
      0.2 * (1 - d.price / budget) +
      (0.15 * d.rating) / 5 +
      0.1 *
        (spice === undefined ? 1 : 1 - Math.abs(spice - d.spice_level) / 5) +
      0.05 * Number(favorite.has(d.id))
    );
  }
  const names = new Set<string>();
  return dishes
    .filter((d) => d.eligible && d.price <= budget)
    .sort((a, b) => {
      const first =
        priority === "price"
          ? a.price - b.price
          : priority === "eta"
            ? a.eta_minutes - b.eta_minutes
            : 0;
      return first || score(b) - score(a) || a.id.localeCompare(b.id);
    })
    .filter((d) => {
      const base = d.name.split(" (")[0];
      if (names.has(base)) return false;
      names.add(base);
      return true;
    });
}
