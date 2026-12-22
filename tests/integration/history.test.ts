import { expect, test } from "vitest";
import { Store } from "../../apps/server/store.ts";
import { execute } from "../../packages/commerce/index.ts";
import { fixture, profile } from "../../packages/contracts/index.ts";

test("recent history and single-order reads stay scoped across writes", async () => {
  const store = new Store();
  const fresh = async () => {
    const { token } = await store.fresh(profile.parse(fixture), "web");
    return (await store.authenticate(token))!.uid;
  };
  const uid = await fresh(),
    other = await fresh();
  const start = Date.now();
  const ids: string[] = [];
  for (let i = 0; i < 11; i++) {
    ids.push(
      await store.run(
        uid,
        (a) => {
          expect(a.orders).toHaveLength(0);
          execute(a, "add_to_cart", { dish_id: "D0001" });
          const now = start + i;
          execute(a, "preview_order", {}, now);
          execute(
            a,
            "place_order",
            { confirmation_id: a.pending!.confirmation_id },
            now,
          );
          return a.orders[0].order_id;
        },
        true,
      ),
    );
  }
  const recent = () =>
    store.run(uid, (a) => a.orders.map((o) => o.order_id), false, "recent");
  expect(await recent()).toEqual(ids.slice(1).reverse());
  const lookup = (user: string, id: string, cancel = false) =>
    store.run(
      user,
      (a) => {
        expect(a.orders.length).toBeLessThanOrEqual(1);
        return execute(
          a,
          cancel ? "cancel_order" : "track_order",
          { order_id: id },
          start + 1000,
        );
      },
      cancel,
      { id },
    );
  for (const id of [ids[0], ids[10]]) {
    await expect(lookup(other, id)).rejects.toThrow("Order not found");
    expect(await lookup(uid, id)).toMatchObject({
      status: "PLACED",
      order_id: id,
    });
    await lookup(uid, id, true);
    expect(await lookup(uid, id)).toMatchObject({
      status: "CANCELLED",
      order_id: id,
    });
    expect(await recent()).toEqual(ids.slice(1).reverse());
  }
  expect(await lookup(uid, ids[1])).toMatchObject({ status: "PLACED" });
  await expect(lookup(uid, "../other")).rejects.toThrow("Order not found");
}, 30000);
