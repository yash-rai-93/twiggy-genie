import React, { useState, useRef, useEffect, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  History,
  Leaf,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  SlidersHorizontal,
  X,
  UserRound,
  Plug,
  ShieldCheck,
  Flame,
  LoaderCircle,
  RefreshCcw,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ChevronUp,
  LockKeyhole,
} from "lucide-react";
import {
  allergens,
  cities,
  diets,
  type Profile,
  type Offer,
  type Order,
  type Reply,
  type Trace,
} from "../../packages/contracts/index.ts";
import { api, events, remember, token, type Snapshot } from "./api.ts";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/bricolage-grotesque";
import "./style.css";
type Mode = "profile" | "account" | "orders" | "mcp" | "cart" | null;
type Line = {
  message: string;
  partial?: string;
  traces: Trace[];
  reply?: Reply;
  error?: string;
};
const dietLabels = {
  veg: "Vegetarian",
  jain: "Jain",
  nonveg: "Non-vegetarian",
  eggetarian: "Eggetarian",
};
const cards = [
  [
    "paneer",
    "Something spicy",
    "Find spicy vegetarian meals under ₹350",
    "Spicy picks",
  ],
  [
    "south",
    "Quick bites",
    "Show South Indian meals in 30 minutes",
    "Under 30 min",
  ],
  ["street", "Street favourites", "Show street food under ₹250", "Under ₹250"],
];
const imageFor = (d: Offer) =>
  d.cuisine === "South Indian"
    ? "south"
    : d.cuisine === "Desserts"
      ? "dessert"
      : d.cuisine === "Street Food"
        ? "street"
        : d.cuisine === "Healthy"
          ? "healthy"
          : d.name.includes("Paneer")
            ? "paneer"
            : ["Biryani", "Chinese"].includes(d.cuisine)
              ? "rice"
              : "curry";
function Mark() {
  return (
    <svg viewBox="0 0 44 44" width="42" height="42" aria-hidden="true">
      <rect width="44" height="44" rx="14" fill="#fa592a" />
      <path
        d="M9 23h26a13 11 0 0 1-26 0M18 35h8"
        fill="white"
        stroke="white"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M20 5q0 10-9 10 9 0 9 8 0-8 9-8-9 0-9-10M31 6q0 5-4.5 5 4.5 0 4.5 5 0-5 4.5-5Q31 11 31 6"
        fill="white"
      />
    </svg>
  );
}
function Empty() {
  return (
    <svg viewBox="0 0 180 138" className="emptyArt" aria-hidden="true">
      <ellipse cx="91" cy="118" rx="60" ry="7" fill="#efe9e0" />
      <circle cx="90" cy="68" r="57" fill="#fff3e8" />
      <g
        stroke="#372f28"
        strokeWidth="2.3"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path fill="#f5b07d" d="M54 45l60-4 14 12 9 60-69 5-25-12z" />
        <path fill="#ffdbb8" d="M54 45l16 10 58-2-14-12z" />
        <path fill="#ffd1a3" d="M70 55l58-2 9 60-69 5z" />
        <path d="M54 45l4 54-15 7m15-7l10 19" fill="none" />
        <path d="M83 63c0-39 31-39 32-2M68 44c1-26 24-31 28-5" fill="none" />
        <path d="M92 86q8 10 17-1" fill="none" />
        <path
          d="M26 47v11m-6-5h12m113-25v14m-7-7h14"
          stroke="#fa592a"
          strokeWidth="3"
        />
        <circle cx="87" cy="81" r="1.4" />
        <circle cx="113" cy="80" r="1.4" />
      </g>
    </svg>
  );
}
function statusText(status: string) {
  return status.toLowerCase().replaceAll("_", " ");
}
const stages = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];
function Tracking({ order }: { order: Order }) {
  const step = stages.indexOf(order.status);
  return (
    <div className="tracking">
      <small>Order #{order.order_id.slice(0, 8).toUpperCase()}</small>
      <div role="status" className="trackStatus">
        <span className="capitalize">{statusText(order.status)}</span>
        {step >= 0 && (
          <small>
            Step {step + 1} of {stages.length}
          </small>
        )}
      </div>
      {step >= 0 && (
        <div className="trackSteps" aria-hidden="true">
          {stages.map((stage, i) => (
            <span key={stage} className={i <= step ? "reached" : ""} />
          ))}
        </div>
      )}
    </div>
  );
}
function ProfileForm({
  initial,
  save,
}: {
  initial: Profile;
  save: (p: Profile) => void;
}) {
  const [profile, set] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(profile);
      }}
      className="form"
    >
      <label>
        Delivery city
        <select
          value={profile.city}
          onChange={(e) =>
            set({
              ...profile,
              city: e.target.value as Profile["city"],
              address: undefined,
              lat: undefined,
              lng: undefined,
            })
          }
        >
          {cities.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Delivery address
        <input
          maxLength={160}
          value={profile.address ?? ""}
          placeholder="Optional · city centre by default"
          onChange={(e) =>
            set({ ...profile, address: e.target.value || undefined })
          }
        />
      </label>
      <details>
        <summary>Exact delivery coordinates for ETA</summary>
        <div className="flex gap-3">
          {(["lat", "lng"] as const).map((k) => (
            <label key={k}>
              {k === "lat" ? "Latitude" : "Longitude"}
              <input
                type="number"
                step="any"
                min={k === "lat" ? -90 : -180}
                max={k === "lat" ? 90 : 180}
                value={profile[k] ?? ""}
                onChange={(e) =>
                  set({
                    ...profile,
                    [k]: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <label>
        Diet
        <select
          value={profile.diet}
          onChange={(e) =>
            set({ ...profile, diet: e.target.value as Profile["diet"] })
          }
        >
          {diets.map((d) => (
            <option key={d} value={d}>
              {dietLabels[d]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Default budget (₹)
        <input
          type="number"
          required
          min={1}
          max={1000000}
          value={profile.budget || ""}
          onChange={(e) => set({ ...profile, budget: Number(e.target.value) })}
        />
      </label>
      <div>
        Allergens to avoid
        <div className="allergies">
          {allergens.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={profile.allergens.includes(a)}
              onClick={() =>
                set({
                  ...profile,
                  allergens: profile.allergens.includes(a)
                    ? profile.allergens.filter((t) => t !== a)
                    : [...profile.allergens, a],
                })
              }
            >
              {profile.allergens.includes(a) && <Check size={14} />}
              {a.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>
      <small>
        Saving clears the cart and any pending confirmation. Allergen checks use
        the supplied menu information.
      </small>
      <button className="primary">Save preferences</button>
    </form>
  );
}
function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>(),
    [lines, setLines] = useState<Line[]>([]),
    [busy, setBusy] = useState(false),
    [input, setInput] = useState(""),
    [mode, setMode] = useState<Mode>(null),
    [error, setError] = useState(""),
    [external, setExternal] = useState(""),
    [signup, setSignup] = useState(false),
    [speak, setSpeak] = useState(false),
    [hearing, setHearing] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null),
    historyPane = useRef<HTMLDivElement>(null),
    recognition = useRef<any>(null),
    modal = useRef<HTMLDialogElement>(null);
  const refresh = useCallback(async () => {
    setSnapshot(await api("state"));
  }, []);
  function warn(e: unknown) {
    setError(e instanceof Error ? e.message : String(e));
  }
  async function start() {
    if (!token()) remember((await api("auth/guest", {})).token);
    await refresh();
  }
  useEffect(() => {
    start().catch(warn);
  }, []);
  useEffect(() => {
    if (mode) modal.current?.showModal();
    else modal.current?.close();
  }, [mode]);
  React.useLayoutEffect(() => {
    const pane = historyPane.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [lines, busy, snapshot?.cart.version]);
  useEffect(() => {
    if (!error) return;
    const timeout = setTimeout(() => setError(""), 6500);
    return () => clearTimeout(timeout);
  }, [error]);
  const preview = lines.at(-1)?.reply?.preview;
  const [expired, setExpired] = useState("");
  useEffect(() => {
    if (!preview) return;
    const timeout = setTimeout(
      () => setExpired(preview.confirmation_id),
      Math.max(0, preview.expires_at - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [preview]);
  const currentPreview =
    preview &&
    preview.version === snapshot?.cart.version &&
    expired !== preview.confirmation_id
      ? preview
      : undefined;
  const active = snapshot?.orders.find(
    (o) => !["CANCELLED", "DELIVERED"].includes(o.status),
  )?.order_id;
  useEffect(() => {
    if (!active) return;
    const ctl = new AbortController();
    events(
      "orders/" + active + "/events",
      undefined,
      (_, data: Order) => {
        setSnapshot(
          (old) =>
            old && {
              ...old,
              orders: old.orders.map((o) => (o.order_id === active ? data : o)),
            },
        );
      },
      ctl.signal,
    ).catch((e) => {
      if (!ctl.signal.aborted) warn(e);
    });
    return () => ctl.abort();
  }, [active]);
  function open(m: Mode) {
    setMode(m);
    setError("");
    setExternal("");
    if (m === "orders" || m === "cart") refresh().catch(warn);
  }
  async function send(message: string, displayMessage = message) {
    if (!message.trim() || busy || !snapshot) return;
    setMode(null);
    setInput("");
    setBusy(true);
    const next: Line = { message: displayMessage.trim(), traces: [] };
    setLines((l) => [...l, next]);
    const update = () => setLines((l) => [...l.slice(0, -1), { ...next }]);
    try {
      await events(
        "chat",
        {
          message: message.trim(),
          confirmation_id:
            currentPreview && currentPreview.expires_at > Date.now()
              ? currentPreview.confirmation_id
              : undefined,
        },
        (type, data) => {
          if (type === "trace") next.traces = [...next.traces, data];
          if (type === "text") next.partial = (next.partial ?? "") + data;
          if (type === "reply") {
            next.reply = data;
            if (speak && window.speechSynthesis)
              window.speechSynthesis.speak(
                new SpeechSynthesisUtterance(data.text),
              );
          }
          update();
        },
      );
      if (!next.reply)
        throw Error(
          "Connection interrupted. Check your cart and orders before trying again.",
        );
      await refresh();
    } catch (e) {
      next.error = (e as Error).message;
      update();
      await refresh().catch(warn);
    } finally {
      setBusy(false);
    }
  }
  function mic() {
    const Speech =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!Speech) {
      setError(
        "Speech input is unavailable in this browser. Type your request below.",
      );
      return;
    }
    if (hearing) {
      recognition.current?.stop();
      return;
    }
    const rec = (recognition.current = new Speech());
    rec.lang = "en-IN";
    rec.onresult = (e: any) => {
      setInput(e.results[0][0].transcript);
      textarea.current?.focus();
    };
    rec.onend = () => setHearing(false);
    rec.onerror = () =>
      setError("Couldn’t hear you. Check your microphone or type instead.");
    try {
      rec.start();
      setHearing(true);
    } catch {
      setError("Dictation unavailable. Type your request instead.");
    }
  }
  async function edit(dish_id: string, quantity: number) {
    if (busy) return;
    setBusy(true);
    try {
      await api("cart", {
        dish_id,
        quantity,
        mode: "set",
        expected_version: snapshot?.cart.version,
      });
      await refresh();
    } catch (e) {
      warn(e);
      await refresh().catch(warn);
    } finally {
      setBusy(false);
    }
  }
  async function authenticate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      const { token: value } = await api(
        "auth/" + (signup ? "signup" : "login"),
        { ...fields, profile: snapshot?.profile },
      );
      remember(value);
      sessionStorage.setItem("email", String(fields.email));
      setLines([]);
      await refresh();
      open(null);
    } catch (e) {
      warn(e);
    }
  }
  const profile = snapshot?.profile,
    cart = snapshot?.cart,
    count = cart?.items.reduce((n, d) => n + d.quantity, 0) ?? 0;
  const orders = snapshot?.orders ?? [];
  const cartPanel = (
    <section className="cartpanel">
      <div className="panelTitle">
        <ShoppingBag size={21} />
        <h2>Your cart</h2>
        <span className="badge">{count}</span>
      </div>
      {!count ? (
        <div className="empty">
          <Empty />
          <h3>Your cart is empty</h3>
          <p>
            Ask Genie for a recommendation
            <br />
            or pick a meal to get started.
          </p>
        </div>
      ) : (
        <div className="cartItems">
          <strong>{cart?.items[0].restaurant_name}</strong>
          {cart?.items.map((d) => (
            <div key={d.id} className="cartItem">
              <img src={"/food/" + imageFor(d) + ".jpg"} alt="" />
              <div>
                <b>{d.name}</b>
                <div className="step">
                  <button
                    disabled={busy}
                    aria-label={"Decrease " + d.name}
                    onClick={() => edit(d.id, d.quantity - 1)}
                  >
                    <Minus size={13} />
                  </button>
                  {d.quantity}
                  <button
                    disabled={busy}
                    aria-label={"Increase " + d.name}
                    onClick={() => edit(d.id, d.quantity + 1)}
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </div>
              <b>₹{d.price * d.quantity}</b>
            </div>
          ))}
          <p className="row">
            <Clock3 size={16} />
            Estimated delivery <b>{cart?.eta_minutes} min</b>
          </p>
        </div>
      )}
      <div className="total">
        <div className="row">
          <strong>Total</strong>
          <strong aria-live="polite">₹{cart?.total ?? 0}</strong>
        </div>
        <button
          disabled={!count || busy}
          className="primary"
          onClick={() => send("Review cart")}
        >
          Review order <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
  return (
    <>
      <header>
        <nav>
          <button
            className="brand"
            aria-label="Twiggy Genie home"
            disabled={busy}
            onClick={() => {
              setLines([]);
              open(null);
            }}
          >
            <Mark />
            <span>
              Twiggy <em>Genie</em>
            </span>
          </button>
          <button
            disabled={busy}
            className="location"
            onClick={() => open("profile")}
          >
            <MapPin size={17} />
            {profile?.city ?? "Bengaluru"}
            <ChevronDown size={15} />
          </button>
          <div className="navRight">
            <button onClick={() => open("mcp")} aria-label="Connect MCP">
              <Plug size={18} />
              <span>Connect MCP</span>
            </button>
            <button onClick={() => open("orders")} aria-label="Orders">
              <History size={19} />
              <span>Orders</span>
            </button>
            <button
              disabled={busy}
              className="account"
              aria-label="Account"
              onClick={() => open("account")}
            >
              <UserRound size={19} />
            </button>
          </div>
        </nav>
      </header>
      <main>
        <section className="workspace">
          {!lines.length ? (
            <div className="welcome">
              <div className="eyebrow">
                <Sparkles size={17} fill="currentColor" />
                YOUR AI FOOD ASSISTANT
              </div>
              <h1>
                What are you <em>craving?</em>
              </h1>
              <p className="subtitle">
                Tell me what you like, your budget, or how soon you need it.
              </p>
              <div className="ideas">
                <h2>Try a quick idea</h2>
                <button
                  onClick={() =>
                    send("Show popular vegetarian dishes under ₹350")
                  }
                >
                  <Sparkles size={16} />
                  Surprise me
                </button>
              </div>
              <div className="cards">
                {cards.map(([photo, title, prompt, tag], i) => (
                  <button
                    key={photo}
                    disabled={busy}
                    onClick={() => send(prompt)}
                  >
                    <div className="photo">
                      <img src={"/food/" + photo + ".jpg"} alt="" />
                      <span>
                        {i === 0 ? (
                          <Flame size={14} fill="#fc6434" color="#fc6434" />
                        ) : i === 1 ? (
                          <Clock3 size={14} />
                        ) : null}
                        {tag}
                      </span>
                    </div>
                    <div className="cardtitle">
                      <h3>{title}</h3>
                      <ArrowUpRight size={18} />
                    </div>
                  </button>
                ))}
              </div>
              <div className="examples">
                {[
                  "A light Jain lunch",
                  "Peanut-free dinner",
                  "Kuch teekha under ₹300",
                ].map((s) => (
                  <button key={s} onClick={() => send(s)}>
                    {s}
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              ref={historyPane}
              className="conversation"
              role="region"
              aria-label="Conversation"
              tabIndex={0}
            >
              <div className="chathead">
                <span>
                  <Sparkles size={17} />
                  Genie
                </span>
                <button
                  disabled={busy}
                  onClick={() => {
                    setLines([]);
                    setInput("");
                  }}
                >
                  <RefreshCcw size={14} />
                  New view
                </button>
              </div>
              {lines.map((l, i) => {
                const r = l.reply,
                  p = r?.preview,
                  latest = i === lines.length - 1;
                const order =
                  orders.find((o) => o.order_id === r?.order?.order_id) ??
                  r?.order;
                return (
                  <article key={i}>
                    <div className="userline">{l.message}</div>
                    <div className="agentline">
                      <Mark />
                      <div>
                        {l.traces.length > 0 && (
                          <details>
                            <summary>
                              <Check size={14} />
                              {l.traces.length} tool{" "}
                              {l.traces.length === 1 ? "call" : "calls"}
                              <ChevronDown size={14} />
                            </summary>
                            {l.traces.map((tr, i) => (
                              <div className="trace" key={i}>
                                <code>{tr.tool}</code> {tr.summary}
                              </div>
                            ))}
                          </details>
                        )}
                        <p
                          aria-live="polite"
                          aria-atomic="true"
                          aria-busy={latest && busy}
                        >
                          {l.error ||
                            r?.text ||
                            l.partial ||
                            "Checking the menu…"}
                        </p>
                        {r?.offers?.map((d) => (
                          <div className="offer" key={d.id}>
                            <img src={"/food/" + imageFor(d) + ".jpg"} alt="" />
                            <div>
                              <b>
                                {d.name} · ₹{d.price}
                              </b>
                              <small>
                                {d.restaurant_name} · {d.eta_minutes} min · ★{" "}
                                {d.rating}
                              </small>
                              <small>
                                {d.veg_type} · Spice {d.spice_level}/5 ·{" "}
                                {d.allergens.length
                                  ? "Contains " +
                                    d.allergens.join(", ").replaceAll("_", " ")
                                  : "No allergens listed"}
                              </small>
                            </div>
                            <button
                              disabled={!latest || busy}
                              onClick={() =>
                                send("Add " + d.id, "Add " + d.name)
                              }
                              aria-label={"Add " + d.name}
                            >
                              <Plus size={19} />
                            </button>
                          </div>
                        ))}
                        {p && (
                          <div className="preview">
                            <h3>{p.items[0].restaurant_name}</h3>
                            {p.items.map((d) => (
                              <div key={d.id}>
                                <div className="row">
                                  <span>
                                    {d.quantity} × {d.name}
                                  </span>
                                  <b>₹{d.quantity * d.price}</b>
                                </div>
                                <small>
                                  {d.veg_type} · Spice {d.spice_level}/5 ·{" "}
                                  {d.allergens.length
                                    ? "Contains " +
                                      d.allergens
                                        .join(", ")
                                        .replaceAll("_", " ")
                                    : "No listed allergens"}
                                </small>
                              </div>
                            ))}
                            <div className="row">
                              <b>₹{p.total} total</b>
                              <b>{p.eta_minutes} min</b>
                            </div>
                            <small>
                              Deliver to {p.address} · Simulated order
                            </small>
                            {latest && !busy && !currentPreview && (
                              <div className="expired" role="status">
                                {expired === p.confirmation_id
                                  ? "Preview expired."
                                  : "Cart changed."}
                                {count > 0 && (
                                  <button onClick={() => send("Review cart")}>
                                    Review again <ArrowRight size={15} />
                                  </button>
                                )}
                              </div>
                            )}
                            {latest && currentPreview && (
                              <div className="actions">
                                <button
                                  className="primary"
                                  disabled={busy}
                                  onClick={() => send("Yes")}
                                >
                                  {p.requires_second_confirmation
                                    ? "Yes, continue"
                                    : "Yes, place order"}
                                </button>
                                <button
                                  onClick={() => send("No")}
                                  disabled={busy}
                                >
                                  No thanks
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {order && (
                          <div className="order">
                            <b>
                              ₹{order.total} · {order.items[0].restaurant_name}
                            </b>
                            <Tracking order={order} />
                            {["PLACED", "ACCEPTED"].includes(order.status) &&
                              orders[0]?.order_id === order.order_id && (
                                <button onClick={() => send("Cancel order")}>
                                  Cancel order
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <div className="composerArea">
            <button className="mobileCart" onClick={() => open("cart")}>
              <ShoppingBag size={17} />
              Your cart ({count})<span>₹{cart?.total ?? 0}</span>
              <ChevronUp size={15} />
            </button>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <textarea
                ref={textarea}
                aria-label="Message Genie"
                maxLength={1000}
                rows={2}
                placeholder="Ask Genie anything about food…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    send(input);
                  }
                }}
              />
              <div className="composerTools">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => open("profile")}
                >
                  <SlidersHorizontal size={16} />
                  Preferences
                </button>
                <span />
                <button
                  type="button"
                  aria-label="Read replies aloud"
                  aria-pressed={speak}
                  onClick={() => {
                    setSpeak(!speak);
                    window.speechSynthesis?.cancel();
                  }}
                >
                  {speak ? <Volume2 size={19} /> : <VolumeX size={19} />}
                </button>
                <button
                  type="button"
                  aria-label="Dictate message"
                  aria-pressed={hearing}
                  onClick={mic}
                >
                  {hearing ? <MicOff size={20} /> : <Mic size={20} />}
                </button>
                <button
                  type="submit"
                  className="send"
                  aria-label="Send message"
                  disabled={busy || !input.trim() || !profile}
                >
                  {busy ? (
                    <LoaderCircle className="animate-spin" size={20} />
                  ) : (
                    <ArrowUp size={22} />
                  )}
                </button>
              </div>
            </form>
            <div className="assurance">
              <ShieldCheck size={14} />
              Genie checks your preferences and asks before ordering.
            </div>
          </div>
        </section>
        <aside>
          {cartPanel}
          <section className="prefs">
            <div className="row">
              <h3>My preferences</h3>
              <button disabled={busy} onClick={() => open("profile")}>
                Edit
              </button>
            </div>
            <div className="tags">
              <span>
                <Leaf size={14} />
                {dietLabels[profile?.diet ?? "veg"]}
              </span>
              <span>₹{profile?.budget ?? 500} budget</span>
              {profile?.allergens.map((a) => (
                <span key={a}>No {a.replace("_", " ")}</span>
              ))}
            </div>
          </section>
          <div className="notice">
            <LockKeyhole size={14} />
            Simulated orders · No real payments
          </div>
        </aside>
      </main>
      <dialog
        ref={modal}
        aria-labelledby="sheet-title"
        onCancel={() => open(null)}
        onClick={(e) => {
          if (e.target === modal.current) open(null);
        }}
      >
        <div className="sheet">
          <div className="row dialogHead">
            <h2 id="sheet-title">
              {mode &&
                {
                  profile: "My preferences",
                  account: "Your account",
                  orders: "My orders",
                  mcp: "Connect MCP",
                  cart: "Your cart",
                }[mode]}
            </h2>
            <button aria-label="Close" onClick={() => open(null)}>
              <X size={20} />
            </button>
          </div>
          {mode === "profile" && profile && (
            <ProfileForm
              initial={profile}
              save={async (p) => {
                try {
                  await api("profile", p, "PUT");
                  setLines([]);
                  await refresh();
                  open(null);
                } catch (e) {
                  warn(e);
                }
              }}
            />
          )}
          {mode === "cart" && cartPanel}
          {mode === "orders" && (
            <div className="form">
              {orders.length === 0
                ? "No orders yet. Your completed checkouts will appear here."
                : orders.map((o) => (
                    <div className="order" key={o.order_id}>
                      <div className="row">
                        <b>{o.items[0].restaurant_name}</b>₹{o.total}
                      </div>
                      <small>
                        {o.items
                          .map((i) => i.quantity + " × " + i.name)
                          .join(", ")}
                      </small>
                      <Tracking order={o} />
                      {o.status === "DELIVERED" && (
                        <button
                          onClick={() =>
                            send("Find " + o.items[0].name.split(" (")[0])
                          }
                        >
                          Find again
                        </button>
                      )}
                    </div>
                  ))}
            </div>
          )}
          {mode === "mcp" && (
            <div className="form">
              <p>
                Connect a Streamable HTTP client using a personal bearer token.
                Anyone with this token can manage your simulated orders for 24
                hours.
              </p>
              <code>{location.origin}/mcp</code>
              {external ? (
                <>
                  <code>{external}</code>
                  <button
                    className="primary"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(external)
                        .then(() => setError("Token copied"))
                        .catch(warn)
                    }
                  >
                    Copy token
                  </button>
                </>
              ) : (
                <button
                  className="primary"
                  onClick={() =>
                    api("token", {})
                      .then((r) => setExternal(r.token))
                      .catch(warn)
                  }
                >
                  Create personal token
                </button>
              )}
            </div>
          )}
          {mode === "account" &&
            (sessionStorage.email ? (
              <div className="form">
                <p>{sessionStorage.email}</p>
                <button
                  className="primary"
                  onClick={async () => {
                    await api("auth/logout", {});
                    sessionStorage.removeItem("email");
                    remember("");
                    location.reload();
                  }}
                >
                  Log out
                </button>
              </div>
            ) : (
              <form className="form" onSubmit={authenticate}>
                <p>
                  You're in a guest session. Sign in for saved preferences and
                  order history. Your guest cart stays separate.
                </p>
                <label>
                  Email
                  <input name="email" type="email" required />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    minLength={8}
                    required
                  />
                </label>
                <button className="primary">
                  {signup ? "Create account" : "Sign in"}
                </button>
                <button type="button" onClick={() => setSignup(!signup)}>
                  {signup ? "Already registered? Sign in" : "Create an account"}
                </button>
              </form>
            ))}
          {error && <p role="alert">{error}</p>}
        </div>
      </dialog>
      {error && !mode && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
