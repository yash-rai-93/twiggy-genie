import { expect, test } from "vitest";
import {
  createAccount,
  execute,
  type Account,
} from "../../packages/commerce/index.ts";
import {
  fixture,
  profile,
  type Preview,
} from "../../packages/contracts/index.ts";

function prepare() {
  const a = createAccount(profile.parse({ ...fixture, budget: 2000 }));
  a.lines = { D0001: 2, D0003: 1 };
  execute(a, "preview_order", {});
  // Emulate storage and retrieval independent of the catalogue objects.
  a.pending = JSON.parse(JSON.stringify(a.pending));
  return a;
}

const changes: Record<string, (a: Account, p: Preview) => void> = {
  "same-priced replacement": (a) => {
    a.lines = { D0003: 3 };
  },
  "swapped quantities": (a) => {
    a.lines = { D0001: 1, D0003: 2 };
  },
  "offsetting price changes": (_, p) => {
    p.items[0].price++;
    p.items[1].price -= 2;
  },
  "changed allergens": (_, p) => {
    p.items[0].allergens.push("egg");
  },
  "changed item ID": (_, p) => {
    p.items[0].id = "D0004";
  },
  "changed address": (a) => {
    a.profile.address = "Another address";
  },
  "changed ETA": (_, p) => {
    p.eta_minutes++;
  },
  "stale version with unchanged cart": (a) => {
    a.version++;
  },
};
test.each(Object.entries(changes))(
  "reject %s at identical total",
  (_, change) => {
    const a = prepare(),
      p = a.pending!;
    change(a, p);
    expect(() =>
      execute(a, "place_order", { confirmation_id: p.confirmation_id }),
    ).toThrow(/preview/i);
    expect(a.orders).toHaveLength(0);
    expect(a.pending?.confirmation_id).toBe(p.confirmation_id);
  },
);
test("storage key order does not invalidate a matching preview", () => {
  const a = prepare();
  a.lines = { D0003: 1, D0001: 2 };
  execute(a, "place_order", { confirmation_id: a.pending!.confirmation_id });
  expect(a.orders[0].total).toBe(1029);
});
