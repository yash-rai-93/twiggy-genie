import React, { lazy, Suspense, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { LazyMotion, domAnimation, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import {
  ArrowRight,
  Menu,
  X,
  Play,
  MapPin,
  Utensils,
  Store,
  ChevronRight,
  Check,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/bricolage-grotesque";
import "./style.css";
import "./poster.css";

const Workspace = lazy(() => import("./Workspace"));
const Lab = lazy(() => import("./Lab"));
const Guide = lazy(() => import("./Guide"));
const pages = {
  plan: "Plan a meal",
  compare: "Compare meals",
  playground: "MCP playground",
  replay: "Evaluation replay",
  home: "Find your next meal",
  how: "How it works",
  results: "Evaluation",
  order: "Order",
  profile: "Preferences",
  orders: "Orders",
  account: "Account",
  mcp: "Connect MCP",
  cart: "Cart",
  group: "Group order",
} as const;
function route(): keyof typeof pages | "missing" {
  const slug = location.hash.slice(2) || "home";
  return Object.hasOwn(pages, slug) ? (slug as keyof typeof pages) : "missing";
}
function Navigation({ page }: { page: string }) {
  const [expanded, set] = useState(false);
  useEffect(() => {
    if (expanded)
      document.querySelector<HTMLAnchorElement>("#links a")?.focus();
  }, [expanded]);
  return (
    <header
      className="mast"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) set(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          set(false);
          document.getElementById("toggle")?.focus();
        }
      }}
    >
      <nav aria-label="Main">
        <a href="#/" className="brand">
          <img width="42" height="42" src="/icon.svg" alt="" />
          Twiggy Genie
        </a>
        <div id="links" className={expanded ? "links visible" : "links"}>
          {(
            [
              ["home", "Home"],
              ["how", "How it works"],
              ["results", "Evaluation"],
            ] as const
          ).map(([id, label]) => (
            <a
              key={id}
              href={"#/" + (id === "home" ? "" : id)}
              onClick={() => set(false)}
              aria-current={page === id ? "page" : undefined}
            >
              {label}
            </a>
          ))}
        </div>
        <a href="#/order" className="launch">
          Open Genie <ArrowRight size={18} />
        </a>
        <button
          id="toggle"
          aria-expanded={expanded}
          aria-controls="links"
          aria-label="Navigation menu"
          onClick={() => set(!expanded)}
        >
          {expanded ? <X /> : <Menu />}
        </button>
      </nav>
    </header>
  );
}
const steps = [
  [
    "Ask in your own words",
    "“Kuch spicy veg under ₹300, peanuts nahi.”",
    "Genie checks your city, budget and the allergens listed on the menu.",
  ],
  [
    "Change your mind",
    "“Make it two.”",
    "If another portion breaks your budget, Genie leaves the cart alone. The old approval no longer works.",
  ],
  [
    "Review before ordering",
    "“Review cart.”",
    "Check the items, address and total. Confirm explicitly to place a simulated order. Totals over ₹2,000 need a second confirmation.",
  ],
];
function Landing() {
  const [step, set] = useState(0);
  return (
    <>
      <section className="hero wrap">
        <div>
          <h1>
            Your cravings,
            <br />
            <span>
              granted.
              <svg aria-hidden="true" viewBox="0 0 360 24">
                <path
                  d="M2 19Q119 -9 348 7Q363 10 351 14Q158 6 6 24Z"
                  fill="currentColor"
                />
              </svg>
            </span>
          </h1>
          <p>
            Ask for a meal in English or Hinglish. Genie checks the menu against
            your diet, budget and delivery time.
          </p>
          <div className="linksRow">
            <a className="launch" href="#/order">
              Start an order <ArrowRight size={21} />
            </a>
            <button
              onClick={() => {
                document.getElementById("walk")?.focus({ preventScroll: true });
                document.getElementById("walk")?.scrollIntoView({
                  behavior: matchMedia("(prefers-reduced-motion: reduce)")
                    .matches
                    ? "instant"
                    : "smooth",
                });
              }}
            >
              <Play size={17} fill="currentColor" /> See how it works
            </button>
          </div>
          <small>Simulated orders only. No real payments.</small>
        </div>
        <m.img
          initial={{ rotate: 3, scale: 0.96 }}
          animate={{ rotate: 0, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.2, 0.7, 0.2, 1] }}
          className="mascot"
          src="/genie.webp"
          alt="A smiling steam Genie rising from a bowl of biryani"
          width="960"
          height="960"
          fetchPriority="high"
        />
      </section>
      <div className="napkin" />
      <div className="pantry">
        <div className="wrap">
          <div>
            <Utensils />
            <b>3,000</b> dishes
          </div>
          <div>
            <Store />
            <b>120</b> restaurants
          </div>
          <div>
            <MapPin />
            <b>6</b> cities
          </div>
        </div>
      </div>
      <section id="walk" className="walk wrap" tabIndex={-1}>
        <div>
          <h2>One order, three decisions.</h2>
          <p>Try the steps in this example before starting your own chat.</p>
          {steps.map(([name], i) => (
            <button key={name} aria-pressed={i === step} onClick={() => set(i)}>
              <span>{i + 1}</span>
              {name}
              <ChevronRight size={18} />
            </button>
          ))}
        </div>
        <div className="ticket" aria-live="polite">
          <m.div key={step} initial={{ y: 8 }} animate={{ y: 0 }}>
            <small>Example {step + 1} of 3</small>
            <h3>{steps[step][1]}</h3>
            <p>{steps[step][2]}</p>
          </m.div>
          {step === 2 ? (
            <a href="#/order" className="launch">
              Open Genie <Check size={18} />
            </a>
          ) : (
            <button className="launch" onClick={() => set(step + 1)}>
              Next step <ArrowRight size={17} />
            </button>
          )}
        </div>
      </section>
    </>
  );
}
class Recovery extends React.Component<
  React.PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="recovery" role="alert">
        This view couldn’t load. Check Orders before repeating a request.{" "}
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
let visit = 0;
function readRoute() {
  const invite = location.hash.startsWith("#join=")
    ? location.hash.slice(6)
    : undefined;
  if (invite !== undefined) history.replaceState(null, "", "#/group");
  return { page: route(), invite, visit: ++visit };
}
function Router() {
  const [{ page, invite, visit }, set] = useState(readRoute);
  useEffect(() => {
    const move = () => set(readRoute());
    addEventListener("hashchange", move);
    return () => removeEventListener("hashchange", move);
  }, []);
  const isApp =
    page !== "home" &&
    page !== "results" &&
    page !== "how" &&
    page !== "missing";
  useEffect(() => {
    document.title =
      "Twiggy Genie | " +
      (page === "missing" ? "Page unavailable" : pages[page]);
    if (!isApp || page === "order") window.scrollTo(0, 0);
    if (!isApp)
      document.getElementById("public")?.focus({ preventScroll: true });
  }, [page, isApp]);
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <Recovery>
          <Suspense
            fallback={
              <p className="recovery" role="status">
                Loading Genie…
              </p>
            }
          >
            {page === "playground" || page === "replay" ? (
              <Lab replay={page === "replay"} />
            ) : isApp ? (
              <Workspace page={page} invite={invite} visit={visit} />
            ) : (
              <div className="public">
                <Navigation key={"nav-" + page} page={page} />
                <main id="public" tabIndex={-1} key={"page-" + page}>
                  {page === "home" ? (
                    <Landing />
                  ) : page === "missing" ? (
                    <section className="walk wrap">
                      <h1>Page unavailable</h1>
                      <a href="#/">Go home</a>
                    </section>
                  ) : (
                    <Guide page={page} />
                  )}
                </main>
                <footer>
                  <div className="wrap">
                    <strong>Twiggy Genie</strong>
                    <a href="#/how">How it works</a>
                    <a href="#/results">Evaluation</a>
                    <a href="#/mcp">Connect MCP</a>
                    <a href="#/playground">MCP playground</a>
                    <a href="https://github.com/yash-rai-93/twiggy-genie">
                      GitHub
                    </a>
                  </div>
                </footer>
              </div>
            )}
          </Suspense>
        </Recovery>
      </LazyMotion>
    </MotionConfig>
  );
}
createRoot(document.getElementById("root")!).render(<Router />);
