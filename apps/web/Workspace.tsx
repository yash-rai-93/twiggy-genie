import {
  OrderingFields,
  dietLabels,
  MemberEditor,
  Invitation,
  Greeting,
  Initials,
  useMember,
} from "./Member.tsx";
import { Picks } from "./Picks.tsx";
import React, { useState, useRef, useEffect, useCallback } from "react";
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
  UsersRound,
  Plug,
  ShieldCheck,
  Flame,
  LoaderCircle,
  RefreshCcw,
  Mic,
  CircleStop,
  Volume2,
  VolumeX,
  ChevronUp,
  LockKeyhole,
} from "lucide-react";
import {
  type Profile,
  type Offer,
  type Order,
  type Reply,
  type Trace,
} from "../../packages/contracts/index.ts";
import {
  api,
  events,
  orderPage,
  remember,
  sessionGeneration,
  token,
  type Snapshot,
} from "./api.ts";
import { Kitchen, Street, Takeaway } from "./Kitchen.tsx";
import { Voice } from "./Voice.tsx";
import { speechSummary } from "./speech.ts";
import { useCartFlight } from "./cartFlight.ts";
import { mealRoute } from "./mealInput";
const Planner = React.lazy(() => import("./Planner"));
const Table = React.lazy(() => import("./Table.tsx"));
type Mode = "profile" | "account" | "orders" | "mcp" | "cart" | null;
type Line = {
  message: string;
  partial?: string;
  traces: Trace[];
  reply?: Reply;
  error?: string;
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
const category = (d: Offer) =>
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
function imageFor(d: Offer) {
  if (d.name.includes("Dosa")) return "/food/dosa.svg";
  if (d.name.startsWith("Vada Pav")) return "/food/vada-pav.svg";
  return "/food/" + category(d) + ".jpg";
}
function Mark() {
  return <img src="/icon.svg" className="bowl" alt="" width="38" height="38" />;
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
        <>
          <Street progress={step / (stages.length - 1)} />
          <div className="trackSteps" aria-hidden="true">
            {stages.map((stage, i) => (
              <span key={stage} className={i <= step ? "reached" : ""} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
type HistoryFailure =
  | { kind: "retry"; cursor?: string }
  | { kind: "restart" }
  | { kind: "unavailable" };

function OrderHistory({
  recent,
  findAgain,
}: {
  recent: Order[];
  findAgain: (dish: string) => void;
}) {
  const [session] = useState(token);
  const [page, setPage] = useState<Awaited<ReturnType<typeof orderPage>>>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<HistoryFailure>();
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(
    async (cursor?: string) => {
      if (pending.current || token() !== session) return;
      const request = new AbortController();
      pending.current = request;
      setLoading(true);
      setFailure(undefined);
      try {
        const result = await orderPage(request.signal, cursor);
        if (!request.signal.aborted && token() === session) {
          setPage((previous) => {
            if (!cursor || !previous) return result;
            const orders = new Map(previous.orders.map((o) => [o.order_id, o]));
            for (const row of result.orders) orders.set(row.order_id, row);
            return { orders: [...orders.values()], cursor: result.cursor };
          });
        }
      } catch (error) {
        if (!request.signal.aborted && token() === session) {
          const status = (error as { status?: number }).status;
          const unavailable = !cursor && status === 404;
          if (unavailable) setPage(undefined);
          setFailure(
            unavailable
              ? { kind: "unavailable" }
              : cursor && status === 400
                ? { kind: "restart" }
                : { kind: "retry", cursor },
          );
        }
      } finally {
        if (pending.current === request) {
          pending.current = null;
          setLoading(false);
        }
      }
    },
    [session],
  );
  useEffect(() => {
    void load();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [load]);

  if (!session || token() !== session)
    return <p role="alert">Session expired. Reload the page to start again.</p>;
  const rows = (page?.orders ?? recent).map((row) => {
    const live = recent.find((order) => order.order_id === row.order_id);
    return live &&
      (live.status === "CANCELLED" ||
        (stages.indexOf(live.status) > stages.indexOf(row.status) &&
          row.status !== "CANCELLED"))
      ? live
      : row;
  });
  return (
    <div className="form">
      {!page && rows.length > 0 && <small>Up to 10 recent orders</small>}
      {rows.length === 0 &&
        !loading &&
        (!failure || failure.kind === "unavailable") && (
          <p>No orders yet. Your completed checkouts will appear here.</p>
        )}
      {rows.map((o) => (
        <div className="order" key={o.order_id}>
          <div className="row">
            <b>{o.items[0].restaurant_name}</b>₹{o.total}
          </div>
          <small>
            {o.items.map((i) => i.quantity + " × " + i.name).join(", ")}
          </small>
          <Tracking order={o} />
          {o.status === "DELIVERED" && (
            <button onClick={() => findAgain(o.items[0].name)}>
              Find again
            </button>
          )}
        </div>
      ))}
      <p aria-live="polite" className={loading ? undefined : "sr-only"}>
        {loading
          ? "Loading orders…"
          : page
            ? `${rows.length} orders shown.`
            : ""}
      </p>
      {failure && failure.kind !== "unavailable" && (
        <p role="alert">
          {failure?.kind === "restart"
            ? "Order history changed. Refresh the list."
            : "Couldn’t load order history. Try again."}
        </p>
      )}
      {(page?.cursor || failure?.kind === "retry") &&
        failure?.kind !== "restart" && (
          <button
            className="primary"
            disabled={loading}
            onClick={() =>
              void load(
                failure?.kind === "retry"
                  ? failure.cursor
                  : (page?.cursor ?? undefined),
              )
            }
          >
            {failure?.kind === "retry" ? "Retry" : "Load more"}
          </button>
        )}
      {failure?.kind === "restart" && (
        <button className="primary" onClick={() => void load()}>
          Refresh orders
        </button>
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
      <OrderingFields profile={profile} set={set} />
      <small>
        Saving clears the cart and any pending confirmation. Allergen checks use
        the supplied menu information.
      </small>
      <button className="primary">Save preferences</button>
    </form>
  );
}
export default function Workspace({
  page,
  invite,
  visit,
}: {
  invite?: string;
  visit: number;
  page: NonNullable<Mode> | "order" | "group" | "plan" | "compare";
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(),
    [lines, setLines] = useState<Line[]>([]),
    [busy, setBusy] = useState(false),
    [input, setInput] = useState(""),
    [startupError, setStartupError] = useState(""),
    [error, setError] = useState(""),
    [external, setExternal] = useState(""),
    [signup, setSignup] = useState(false),
    [speak, setSpeak] = useState(false),
    [voice, setVoice] = useState(false),
    [lang, setLang] = useState("en-IN"),
    [playing, setPlaying] = useState(false);
  const prepareFlight = useCartFlight(snapshot);
  const [seed, setSeed] = useState("");
  const [startOrdering, setStartOrdering] = useState(false);
  const mode: Mode =
    page === "plan" ||
    page === "compare" ||
    page === "order" ||
    page === "group"
      ? null
      : page;
  const textarea = useRef<HTMLTextAreaElement>(null),
    historyPane = useRef<HTMLDivElement>(null),
    utterance = useRef<SpeechSynthesisUtterance | null>(null),
    aloud = useRef(false),
    modal = useRef<HTMLDialogElement>(null);
  const revision = useRef(0);
  const chat = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    const version = ++revision.current;
    const session = sessionGeneration();
    const data: Snapshot = await api("state");
    if (session === sessionGeneration() && version === revision.current) {
      setSnapshot(data);
      return data;
    }
  }, []);
  const resetChat = useCallback(() => {
    setLines([]);
    setInput("");
    setSeed("");
  }, []);
  const member = useMember(snapshot, refresh, resetChat);
  function warn(e: unknown) {
    setError(e instanceof Error ? e.message : String(e));
  }
  async function start() {
    setStartupError("");
    try {
      if (!token()) remember((await api("auth/guest", {})).token);
      await refresh();
    } catch (e) {
      setStartupError(
        e instanceof Error ? e.message : "Couldn’t connect to Genie.",
      );
    }
  }
  useEffect(() => {
    void start();
    return () => {
      chat.current?.abort();
      utterance.current = null;
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    setExternal("");
    setError("");
    if (!snapshot) return;
    if (mode) {
      setVoice(false);
      stopAudio();
      modal.current?.showModal();
    } else modal.current?.close();
  }, [mode, Boolean(snapshot), member.mustRefresh]);
  React.useLayoutEffect(() => {
    const pane = historyPane.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [lines, busy, snapshot?.cart.version]);
  useEffect(() => {
    if (!error) return;
    const timeout = setTimeout(() => setError(""), 6500);
    return () => clearTimeout(timeout);
  }, [error]);
  const inChat = lines.length > 0;
  React.useLayoutEffect(() => {
    if (inChat) {
      window.scrollTo(0, 0);
      if (matchMedia("(pointer:fine)").matches)
        textarea.current?.focus({ preventScroll: true });
    }
  }, [inChat]);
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
  function open(m: Mode, ordering = false) {
    if (m === "profile") {
      member.clear();
      setStartOrdering(ordering);
    }
    if (m) location.hash = "/" + m;
    else if (mode) location.replace("#/order");
    if (m === "orders" || m === "cart") refresh().catch(warn);
  }
  async function send(
    message: string,
    displayMessage = message,
    dictated = false,
  ) {
    if (!message.trim() || busy || !snapshot) return;
    stopAudio();
    const target = mealRoute(message);
    if (target) {
      setVoice(false);
      setSeed(message.trim());
      setInput("");
      location.hash = "/" + target;
      return;
    }
    open(null);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    chat.current = controller;
    const next: Line = { message: displayMessage.trim(), traces: [] };
    setLines((l) => [...l, next]);
    const update = () => setLines((l) => [...l.slice(0, -1), { ...next }]);
    try {
      await events(
        "chat",
        {
          message: message.trim(),
          offer_list_id: lines.at(-1)?.reply?.offer_list_id,
          source: dictated ? "voice" : undefined,
          confirmation_id:
            !dictated &&
            currentPreview &&
            currentPreview.expires_at > Date.now()
              ? currentPreview.confirmation_id
              : undefined,
        },
        (type, data) => {
          if (type === "trace") next.traces = [...next.traces, data];
          if (type === "text") next.partial = (next.partial ?? "") + data;
          if (type === "reply") {
            next.reply = data;
            if (aloud.current) playReply(data);
          }
          update();
        },
        controller.signal,
      );
      if (!next.reply)
        throw Error(
          "Connection interrupted. Check your cart and orders before trying again.",
        );
      await refresh();
    } catch (e) {
      if (controller.signal.aborted) return;
      next.error = (e as Error).message;
      update();
      await refresh().catch(warn);
    } finally {
      setBusy(false);
    }
  }
  function stopAudio() {
    utterance.current = null;
    window.speechSynthesis?.cancel();
    setPlaying(false);
  }
  function playReply(reply: Reply) {
    stopAudio();
    const unavailable = () => {
      setPlaying(false);
      setError("Audio unavailable. Read Genie’s reply below.");
    };
    try {
      const audio = new SpeechSynthesisUtterance(speechSummary(reply, lang));
      audio.lang = lang;
      utterance.current = audio;
      audio.onend = () => {
        if (utterance.current === audio) {
          utterance.current = null;
          setPlaying(false);
        }
      };
      audio.onerror = () => {
        if (utterance.current === audio) {
          utterance.current = null;
          unavailable();
        }
      };
      window.speechSynthesis.speak(audio);
      setPlaying(utterance.current === audio);
    } catch {
      utterance.current = null;
      unavailable();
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
    if (busy) return;
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      const { token: value } = await api(
        signup ? "auth/signup" : "auth/login",
        { ...fields, profile: snapshot?.profile },
      );
      remember(value);
      setSeed("");
      sessionStorage.setItem("email", String(fields.email));
      stopAudio();
      aloud.current = false;
      setSpeak(false);
      setLang("en-IN");
      setLines([]);
      setInput("");
      setStartOrdering(false);
      location.replace(signup ? "#/profile" : "#/order");
      setSnapshot(undefined);
      await start();
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  const profile = snapshot?.profile,
    cart = snapshot?.cart,
    count = cart?.items.reduce((n, d) => n + d.quantity, 0) ?? 0;
  const orders = snapshot?.orders ?? [];
  if (snapshot && !token())
    return (
      <main className="recovery">
        <div role="alert">
          Your session expired.{" "}
          <button onClick={() => location.reload()}>Refresh to continue</button>
        </div>
      </main>
    );
  // A browser Back action can leave the modal before its PATCH settles.
  if (member.writingOrder && page !== "profile" && page !== "group")
    return (
      <main className="recovery">
        <p role="status">Checking your settings and cart…</p>
      </main>
    );
  if (member.mustRefresh)
    return (
      <main className="recovery">
        <div role="alert">
          Settings need verification. Refresh your cart before ordering.{" "}
          <button disabled={!member.failed} onClick={member.retry}>
            {member.failed ? "Refresh cart" : "Refreshing…"}
          </button>
        </div>
      </main>
    );
  if (!snapshot)
    return (
      <main className="recovery">
        {startupError ? (
          <div role="alert">
            <h1>Genie couldn’t connect</h1>
            <p>{startupError}</p>
            <button onClick={start}>Try again</button>
          </div>
        ) : (
          <p role="status">Opening your menu…</p>
        )}
        <a href="#/">Back home</a>
      </main>
    );
  const groupsEnabled =
    snapshot.groups_enabled ??
    ["127.0.0.1", "localhost"].includes(location.hostname);
  if (page === "plan" || page === "compare") {
    const owner = sessionGeneration();
    return (
      <Planner
        key={page}
        compare={page === "compare"}
        snapshot={snapshot}
        initial={seed}
        refresh={async () => {
          if (owner === sessionGeneration()) await refresh();
        }}
        added={(cart) => {
          if (owner !== sessionGeneration()) return;
          // An older reply must not roll back a newer cart or order status.
          setSnapshot((current) =>
            current && current.cart.version < cart.version
              ? { ...current, cart }
              : current,
          );
          setLines([]);
          setSeed("");
          void refresh().catch((err) => {
            if (owner === sessionGeneration()) warn(err);
          });
        }}
      />
    );
  }
  if (page === "group")
    return (
      <Table
        key={visit}
        snapshot={snapshot}
        invite={invite}
        enabled={groupsEnabled}
        profileSaving={member.writingOrder}
        profileEditor={(save, done) =>
          snapshot.registered ? (
            <MemberEditor
              table
              member={member}
              snapshot={snapshot}
              done={done}
            />
          ) : (
            <ProfileForm
              initial={snapshot.profile}
              save={async (p) => {
                await save(p);
              }}
            />
          )
        }
        refresh={async () => {
          setLines([]);
          await refresh();
        }}
      />
    );
  const cartPanel = (
    <section className="cartpanel">
      <div className="panelTitle">
        <ShoppingBag size={21} />
        <h2>Your cart</h2>
        <span className="badge">{count}</span>
      </div>
      {!count ? (
        <div className="empty">
          <Takeaway />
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
          {snapshot.meal_limits && (
            <small>
              Meal limits ·{" "}
              {[
                snapshot.meal_limits.max_total_inr &&
                  "₹" + snapshot.meal_limits.max_total_inr,
                snapshot.meal_limits.max_eta_minutes &&
                  snapshot.meal_limits.max_eta_minutes + " min",
                snapshot.meal_limits.diet,
                ...(snapshot.meal_limits.excluded_allergens?.map(
                  (a) => "avoid " + a.replace("_", " "),
                ) ?? []),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
          {cart?.items.map((d) => (
            <div key={d.id} className="cartItem">
              <img src={imageFor(d)} alt="" />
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
                  <span className="quantity" key={d.quantity}>
                    {d.quantity}
                  </span>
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
        {groupsEnabled && (
          <button
            className="tableEntry"
            disabled={busy}
            onClick={() => (location.hash = "/group")}
          >
            <UsersRound size={18} />
            {sessionStorage.getItem("twiggy-table")
              ? "Return to group"
              : "Order together"}
          </button>
        )}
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
  const composer = (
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
          placeholder="Try “Dosa under ₹300”"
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
            onClick={() => open("profile", true)}
          >
            <SlidersHorizontal size={16} />
            Preferences
          </button>
          <span />
          <button
            type="button"
            title="Read replies aloud"
            aria-label="Read replies aloud"
            aria-pressed={speak}
            onClick={() => {
              if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
                setError("Speech playback isn’t available in this browser.");
                return;
              }
              aloud.current = !speak;
              setSpeak(!speak);
              stopAudio();
            }}
          >
            {speak ? <Volume2 size={19} /> : <VolumeX size={19} />}
          </button>
          <button
            type="button"
            title="Dictate message"
            aria-label="Dictate message"
            aria-haspopup="dialog"
            disabled={busy || !profile}
            onClick={() => {
              stopAudio();
              setVoice(true);
            }}
          >
            <Mic size={20} />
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
        Chat may use OpenAI or Google. Keep personal details out.
      </div>
    </div>
  );
  return (
    <>
      <header className="desk">
        <nav>
          <a href="#/" className="brand" aria-label="Twiggy Genie home">
            <Mark />
            <span>
              Twiggy <em>Genie</em>
            </span>
          </a>
          <button
            disabled={busy}
            className="location"
            onClick={() => open("profile", true)}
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
              {member.data?.display_name ? (
                <Initials name={member.data.display_name} />
              ) : (
                <UserRound size={19} />
              )}
            </button>
          </div>
        </nav>
      </header>
      <main className="desk">
        <section className="workspace">
          {!lines.length ? (
            <div className="welcome">
              {member.data &&
                member.data.onboarding !== "pending" &&
                (member.data.display_name || member.data.birthday) && (
                  <Greeting data={member.data} />
                )}
              <Invitation member={member} open={() => open("profile")} />
              <div className="craving">
                <div>
                  <h1>
                    What are you <br />
                    <em>
                      craving?
                      <svg viewBox="0 0 220 16" aria-hidden="true">
                        <path
                          d="M5 13Q105 -3 215 10"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="6"
                          strokeLinecap="round"
                        />
                      </svg>
                    </em>
                  </h1>
                  <p className="subtitle">
                    Ask in English or Hinglish. Mention your budget, delivery
                    time or foods to avoid.
                  </p>
                </div>
                <Kitchen writing={!!input.trim()} />
              </div>
              {composer}
              <div className="meal-links">
                <a href="#/plan" onClick={() => setSeed(input)}>
                  Plan a meal
                </a>
                <a href="#/compare" onClick={() => setSeed(input)}>
                  Compare
                </a>
                <a href="#/playground">MCP tools</a>
              </div>
              <Picks
                key={cart!.version}
                tastes={
                  member.data && {
                    favourite_cuisines: member.data.favourite_cuisines,
                    spice: member.data.spice,
                  }
                }
                city={snapshot.profile.city}
                busy={busy}
                imageFor={imageFor}
                add={(dish, button) => {
                  prepareFlight(dish.id, button);
                  void edit(
                    dish.id,
                    (cart?.items.find((i) => i.id === dish.id)?.quantity ?? 0) +
                      1,
                  );
                }}
              />
              {groupsEnabled && (
                <button
                  className="tableEntry"
                  disabled={busy}
                  onClick={() => (location.hash = "/group")}
                >
                  <UsersRound size={18} />
                  {sessionStorage.getItem("twiggy-table")
                    ? "Return to group"
                    : "Order together"}
                </button>
              )}
              <div className="ideas">
                <h2>Quick ideas</h2>
                <button
                  onClick={() =>
                    send("Show popular vegetarian dishes under ₹350")
                  }
                >
                  <Sparkles size={16} />
                  Veg under ₹350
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
                          <Flame
                            size={14}
                            fill="var(--chilli)"
                            color="var(--chilli)"
                          />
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
                <h1>
                  <Mark />
                  Genie
                </h1>
                <button
                  disabled={busy}
                  onClick={() => {
                    stopAudio();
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
                    <div
                      className="agentline"
                      data-thinking={latest && busy && !r}
                    >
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
                        {speak && latest && r && (
                          <div className="playback">
                            <button
                              onClick={() =>
                                playing ? stopAudio() : playReply(r)
                              }
                            >
                              {playing ? (
                                <>
                                  <CircleStop size={18} />
                                  Stop audio
                                </>
                              ) : (
                                <>
                                  <Volume2 size={18} />
                                  Replay reply
                                </>
                              )}
                            </button>
                          </div>
                        )}
                        {r?.offers?.map((d) => (
                          <div
                            className={
                              "offer" + (r.alternatives ? " related-offer" : "")
                            }
                            key={d.id}
                          >
                            <img src={imageFor(d)} alt="" />
                            <div>
                              <b>
                                {d.name} · ₹{d.price * (r.offer_quantity ?? 1)}
                              </b>
                              <small>
                                {r.offer_quantity && r.offer_quantity > 1
                                  ? `${r.offer_quantity} × ₹${d.price} · `
                                  : ""}
                                {d.restaurant_name} · {d.eta_minutes} min, ★{" "}
                                {d.rating}
                              </small>
                              <small>
                                {d.veg_type}
                                {d.jain_friendly ? " · Jain friendly" : ""},
                                Spice {d.spice_level}/5.{" "}
                                {d.allergens.length
                                  ? "Contains " +
                                    d.allergens.join(", ").replaceAll("_", " ")
                                  : "No allergens listed"}
                              </small>
                              {r.alternatives?.[d.id] && (
                                <small className="match-note">
                                  {r.alternatives[d.id]}
                                </small>
                              )}
                            </div>
                            <button
                              disabled={!latest || busy}
                              onClick={(event) => {
                                prepareFlight(d.id, event.currentTarget);
                                void send("Add " + d.id, "Add " + d.name);
                              }}
                              aria-label={"Add " + d.name}
                            >
                              <Plus size={19} />
                            </button>
                          </div>
                        ))}
                        {r?.alternatives && latest && (
                          <div
                            className="refine-row"
                            role="group"
                            aria-label="Refine alternatives"
                          >
                            {[
                              "Something cheaper",
                              "Try another cuisine",
                              "Keep it vegetarian",
                            ].map((label) => (
                              <button
                                key={label}
                                type="button"
                                disabled={busy}
                                onClick={() => void send(label)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        )}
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
                                  {d.veg_type}
                                  {d.jain_friendly ? " · Jain friendly" : ""},
                                  Spice {d.spice_level}/5.{" "}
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
                            {order.status === "PLACED" && (
                              <svg
                                className="stamp"
                                viewBox="0 0 64 64"
                                aria-hidden="true"
                                fill="none"
                                strokeWidth="4"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <circle
                                  cx="32"
                                  cy="32"
                                  r="22"
                                  fill="var(--mint)"
                                  stroke="var(--leaf)"
                                />
                                <path
                                  d="M21 32l8 8 15-16"
                                  stroke="var(--leaf)"
                                  strokeWidth="5"
                                />
                                <path
                                  d="M6 12l3 3m45 33 4 4M2 24l4 1m52 14 4 1M48 8l1-3M15 59l1-3"
                                  stroke="var(--napkin)"
                                />
                              </svg>
                            )}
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
          {lines.length > 0 && composer}
        </section>
        <aside aria-label="Order summary">
          {cartPanel}
          <section className="prefs">
            <div className="row">
              <h3>My preferences</h3>
              <button disabled={busy} onClick={() => open("profile", true)}>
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
      {voice && !mode && (
        <Voice
          lang={lang}
          changeLanguage={setLang}
          draft={input}
          close={() => {
            setVoice(false);
            textarea.current?.focus();
          }}
          submit={(message) => {
            setVoice(false);
            void send(message, message, true);
          }}
        />
      )}
      <dialog
        className={
          snapshot.registered && mode === "profile" ? "tg-profile" : undefined
        }
        ref={modal}
        aria-labelledby="sheet-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!member.saving) open(null);
        }}
        onClick={(e) => {
          if (!member.saving && e.target === modal.current) open(null);
        }}
      >
        <div className="sheet">
          <div className="row dialogHead">
            <h2 id="sheet-title">
              {mode &&
                {
                  profile: snapshot.registered
                    ? member.data?.onboarding === "pending"
                      ? "Make Genie yours"
                      : "Your profile"
                    : "My preferences",
                  account: "Your account",
                  orders: "My orders",
                  mcp: "Connect MCP",
                  cart: "Your cart",
                }[mode]}
            </h2>
            <button
              aria-label="Close"
              disabled={member.saving}
              onClick={() => open(null)}
            >
              <X size={20} />
            </button>
          </div>
          {mode === "profile" && snapshot.registered && (
            <MemberEditor
              startOrdering={startOrdering}
              member={member}
              snapshot={snapshot}
              done={() => {
                if (location.hash === "#/profile") open(null);
              }}
            />
          )}
          {mode === "profile" && !snapshot.registered && profile && (
            <ProfileForm
              initial={profile}
              save={async (p) => {
                if (busy) return;
                setBusy(true);
                try {
                  await api("profile", p, "PUT");
                  setLines([]);
                  await refresh();
                  open(null);
                } catch (e) {
                  warn(e);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {mode === "cart" && cartPanel}
          {mode === "orders" && (
            <OrderHistory
              key={token()}
              recent={orders}
              findAgain={(dish) => void send("Find " + dish.split(" (")[0])}
            />
          )}
          {mode === "mcp" && (
            <div className="form">
              <p>
                Connect a Streamable HTTP client using a personal bearer token.
                Anyone with this token can manage your simulated orders for 24
                hours.
              </p>
              <a href="#/playground">Try the read-only playground →</a>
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
            (snapshot.registered || sessionStorage.email ? (
              <div className="form">
                <p>{sessionStorage.email}</p>
                {snapshot.registered && (
                  <button
                    type="button"
                    className="tg-edit"
                    onClick={() => open("profile")}
                  >
                    <SlidersHorizontal size={17} />
                    Edit profile
                  </button>
                )}
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      await api("auth/logout", {});
                    } catch (e) {
                      warn(e);
                      return;
                    }
                    sessionStorage.removeItem("email");
                    remember("");
                    location.replace("#/order");
                    location.reload();
                  }}
                >
                  Log out
                </button>
              </div>
            ) : (
              <form className="form" onSubmit={authenticate}>
                <p>
                  You’re in a guest session. Sign in for saved preferences and
                  order history. Your guest cart stays separate.
                </p>
                <label>
                  Email
                  <input
                    autoComplete="email"
                    name="email"
                    type="email"
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    autoComplete={signup ? "new-password" : "current-password"}
                    name="password"
                    type="password"
                    minLength={8}
                    required
                  />
                </label>
                <button className="primary" disabled={busy}>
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
