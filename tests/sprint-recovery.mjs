// Two processes, two fresh local emulators. Never point this at a cloud project.
import assert from "node:assert/strict";
import { Store } from "../apps/server/store.ts";
import { execute, view } from "../packages/commerce/index.ts";
import { profile, fixture } from "../packages/contracts/index.ts";
import { getFirestore } from "firebase-admin/firestore";

assert.match(
  process.env.FIRESTORE_EMULATOR_HOST ?? "",
  /^(127\.0\.0\.1|localhost):\d+$/,
);
assert.equal(process.env.GCLOUD_PROJECT, "demo-twiggy");
process.env.GOOGLE_CLOUD_PROJECT = "demo-twiggy";
const mode = process.argv[2];
assert(["seed", "verify"].includes(mode));
const store = new Store();
const uid = "recovery-fixture-v1";

try {
  if (mode === "seed") {
    const { token } = await store.fresh(profile.parse(fixture), "eval", uid);
    await store.revoke(token);
    await store.run(
      uid,
      (a) => {
        execute(a, "add_to_cart", { dish_id: "D0001" });
        execute(a, "preview_order", {});
        execute(a, "place_order", {
          confirmation_id: a.pending.confirmation_id,
        });
      },
      true,
    );
  }
  const result = await store.run(
    uid,
    (a) => ({ orders: a.orders, cart: view(a), pending: a.pending }),
    false,
    "recent",
  );
  assert.equal(result.orders.length, 1);
  assert.equal(result.orders[0].total, 343);
  assert.equal(result.orders[0].items[0].id, "D0001");
  assert.equal(result.cart.items.length, 0);
  assert.equal(result.pending, undefined);
  assert.equal(
    (await getFirestore().collection("tokens").limit(1).get()).empty,
    true,
  );
  console.log("Verified synthetic order, empty cart and no sessions", mode);
} finally {
  await getFirestore().terminate();
}
