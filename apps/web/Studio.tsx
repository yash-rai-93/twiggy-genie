import { useEffect, type ReactNode } from "react";
import { ChevronLeft, ShoppingBag, MapPin, LockKeyhole } from "lucide-react";
import "./studio.css";
import { Takeaway } from "./Kitchen";
import type { Snapshot } from "./api";
export const dietName = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Any diet",
};
export function Tags({
  diet,
  excluded,
}: {
  diet: keyof typeof dietName;
  excluded: string[];
}) {
  return (
    <div className="st-tags">
      <span>{dietName[diet]}</span>
      {excluded.map((a) => (
        <span key={a}>Avoid {a.replace("_", " ")}</span>
      ))}
    </div>
  );
}
export function Studio({
  children,
  side,
  snapshot,
}: {
  children: ReactNode;
  side?: ReactNode;
  snapshot?: Snapshot;
}) {
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("studio")?.focus({ preventScroll: true });
  }, []);
  const cart = snapshot?.cart;
  return (
    <div className="studio">
      <header>
        <nav>
          <a className="brand" href="#/">
            <img width="40" height="40" src="/icon.svg" alt="" />
            Twiggy Genie
          </a>
          {snapshot && (
            <a className="st-location" href="#/profile">
              <MapPin size={16} />
              {snapshot.profile.city}
            </a>
          )}
          <a href="#/order" className="st-back">
            <ChevronLeft size={16} />
            Order
          </a>
          <a className="st-history" href="#/orders">
            My orders
          </a>
          <a href="#/cart" className="st-cart-link">
            <ShoppingBag size={21} aria-hidden="true" />
            <span className="sr-only">View cart</span>
            {cart?.total ? "₹" + cart.total : null}
          </a>
        </nav>
      </header>
      <main id="studio" tabIndex={-1}>
        <section>{children}</section>
        <div className="st-side st-card">
          {side ??
            (snapshot && cart && (
              <>
                <h2>
                  <ShoppingBag size={22} /> Your cart
                </h2>
                <div className="st-bag">
                  {!cart.items.length ? (
                    <>
                      <Takeaway />
                      <h3>Your cart is empty</h3>
                      <p>
                        Explore options freely. Only the items you choose will
                        appear here.
                      </p>
                    </>
                  ) : (
                    <>
                      {cart.items.map((i) => (
                        <div className="st-pair" key={i.id}>
                          <span>
                            {i.quantity} × {i.name}
                          </span>
                          <b>₹{i.price * i.quantity}</b>
                        </div>
                      ))}
                      <a href="#/cart" className="st-button">
                        View cart · ₹{cart.total}
                      </a>
                    </>
                  )}
                </div>
                <h3>Meal preferences</h3>
                <Tags
                  diet={snapshot.profile.diet}
                  excluded={snapshot.profile.allergens}
                />
                <a href="#/profile">
                  {snapshot.profile.city} · ₹{snapshot.profile.budget} limit
                </a>
                <small>
                  <LockKeyhole size={13} />
                  Sandbox only · No payments
                </small>
              </>
            ))}
        </div>
      </main>
    </div>
  );
}
