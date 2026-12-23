import React, { useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  Copy,
  Link2,
  Lock,
  Minus,
  Plus,
  UsersRound,
  Share2,
} from "lucide-react";
import { z } from "zod";
import { api, request, events, type Snapshot } from "./api.ts";
import {
  groupSnapshot,
  joinGroup,
  type GroupSnapshot,
  type GroupAction,
  type Suggestions,
} from "../../packages/contracts/groups.ts";
import type { Profile } from "../../packages/contracts/index.ts";
import { loadSuggestions, WeatherCredit } from "./Picks.tsx";
import { menuFor } from "./picks.ts";
import "./table.css";

const sessionKey = "twiggy-table";
const invitation = z.object({
  invite: joinGroup.shape.invite,
  expires_at: z.int(),
  group: groupSnapshot,
});
const route = (id: string) => "groups/" + z.uuid().parse(id);
type Change = GroupAction extends infer A
  ? A extends GroupAction
    ? Omit<A, "expected_version">
    : never
  : never;
const message = (e: unknown) =>
  e instanceof z.ZodError
    ? "Unable to verify the table. Refresh before continuing."
    : e instanceof Error
      ? e.message
      : "Connection interrupted. Refresh the table.";

function Tiffin({ people, locked }: { people: number; locked: boolean }) {
  return (
    <svg className="tableTiffin" viewBox="65 0 270 330" aria-hidden="true">
      {Array.from({ length: Math.min(people, 3) }, (_, i) => (
        <g key={i} transform={"translate(0 " + (222 - i * 75) + ")"}>
          <g
            className="tableTier"
            fill={["#ee633e", "var(--gold)", "var(--paper)"][i]}
            stroke="var(--ink)"
            strokeWidth="4"
          >
            <path d="M88 0v52a112 46 0 0 0 224 0V0" />
            <path d="M88 40a112 46 0 0 0 224 0" fill="none" />
            <path d="M84 -6V7a116 45 0 0 0 232 0V-6" />
            <ellipse cx="200" cy="-6" rx="116" ry="45" />
            <ellipse
              cx="200"
              cy="-6"
              rx="106"
              ry="39"
              fill="none"
              strokeWidth="1"
            />
            <path
              d="M170 -6Q200 -6 200 -24Q200 -6 230 -6Q200 -6 200 12Q200 -6 170 -6"
              fill="var(--chilli)"
              stroke="none"
            />
          </g>
        </g>
      ))}
      {locked && (
        <g
          transform={
            "translate(0 " + (211 - (Math.min(3, people) - 1) * 75) + ")"
          }
        >
          <g className="tableTier" stroke="var(--ink)" strokeWidth="4">
            <ellipse cx="200" cy="0" rx="116" ry="45" fill="var(--gold)" />
            <ellipse cx="200" cy="-10" rx="19" ry="10" fill="var(--chilli)" />
          </g>
        </g>
      )}
    </svg>
  );
}

function TableMenu({
  group,
  busy,
  change,
}: {
  group: GroupSnapshot;
  busy: boolean;
  change: (c: Change) => void;
}) {
  // Keep the search input mounted, but never offer a dish from an older budget.
  const [menu, setMenu] = useState<{ version: number; data: Suggestions }>(),
    [error, fail] = useState(false),
    [query, filter] = useState("");
  const data = menu?.version === group.version ? menu.data : undefined;
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    fail(false);
    loadSuggestions(ctl.signal, group.id)
      .then((data) => {
        if (!ctl.signal.aborted) setMenu({ version: group.version, data });
      })
      .catch(() => {
        if (!ctl.signal.aborted) fail(true);
      });
    return () => ctl.abort();
  }, [group.id, group.version, attempt]);
  const mine = group.members.find((m) => m.member_id === group.me)!;
  const ranked = data && menuFor(data, Date.now());
  const best = ranked?.picks.map((p) => p.dish.id) ?? [];
  const offers = data?.offers
    .filter(
      (d) =>
        d.eligible &&
        d.restaurant_id === group.restaurant_id &&
        d.price <= group.remaining &&
        d.name.toLowerCase().includes(query.toLowerCase().trim()),
    )
    .sort(
      (a, b) =>
        (best.includes(a.id) ? best.indexOf(a.id) : 100) -
        (best.includes(b.id) ? best.indexOf(b.id) : 100),
    );
  return (
    <section className="tableCard tableMenuPanel">
      <h2>Add your dishes</h2>
      {ranked?.weather && <WeatherCredit />}
      <input
        type="search"
        value={query}
        onChange={(e) => filter(e.target.value)}
        placeholder="Search this restaurant"
        aria-label="Search this restaurant"
      />
      {error ? (
        <button
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Reload menu
        </button>
      ) : !offers ? (
        <p>Checking your menu…</p>
      ) : !offers.length ? (
        <p>No matches within the remaining budget and your preferences.</p>
      ) : (
        <div className="tableMenu">
          {offers.map((d) => (
            <div key={d.id} className="tableLine">
              <div>
                <b>
                  {d.name} · ₹{d.price}
                </b>
                <small>
                  {d.eta_minutes} min ·{" "}
                  {d.allergens.length
                    ? "Contains " + d.allergens.join(", ")
                    : "No listed allergens"}
                </small>
              </div>
              <button
                disabled={busy}
                aria-label={"Add " + d.name + " ₹" + d.price}
                onClick={() =>
                  change({
                    action: "set",
                    dish_id: d.id,
                    quantity:
                      1 +
                      (mine.items.find((item) => item.id === d.id)?.quantity ??
                        0),
                  })
                }
              >
                <Plus size={18} />
                Add
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
export default function Table({
  snapshot,
  invite,
  enabled,
  refresh,
  profileEditor,
  profileSaving,
}: {
  snapshot: Snapshot;
  invite?: string;
  enabled: boolean;
  refresh: () => Promise<void>;
  profileSaving: boolean;
  profileEditor: (
    save: (p: Profile) => Promise<void>,
    done: () => void,
  ) => React.ReactNode;
}) {
  const { profile, cart } = snapshot;
  const [id, setId] = useState(() =>
    invite !== undefined ? null : sessionStorage.getItem(sessionKey),
  );
  const [group, setGroup] = useState<GroupSnapshot>();
  const [error, setError] = useState(""),
    [offline, setOffline] = useState(false),
    [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{
      link: string;
      expires: number;
    }>(),
    [copied, setCopied] = useState(false);
  const [editor, editProfile] = useState(false),
    [currentTime, clock] = useState(Date.now),
    [lost, setLost] = useState(false);
  const [review, reviewed] = useState<string>();
  const inFlight = useRef(false),
    alive = useRef(true);
  const path = id && z.uuid().safeParse(id).success ? route(id) : undefined;
  function accept(state: GroupSnapshot) {
    if (!alive.current) return;
    if (id && state.id !== id) throw Error("Wrong table returned.");
    if (!state.members.some((m) => m.member_id === state.me))
      throw Error("Table membership missing.");
    setGroup((old) => (old && old.version > state.version ? old : state));
    setOffline(false);
  }
  function forget() {
    sessionStorage.removeItem(sessionKey);
    setId(null);
    setGroup(undefined);
    setShare(undefined);
    reviewed(undefined);
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!path || !enabled || lost) return;
    const endpoint = path;
    const controller = new AbortController(),
      signal = controller.signal;
    let failures = 0,
      timer = 0;
    async function connect() {
      if (signal.aborted) return;
      let finished = false;
      try {
        const state = groupSnapshot.parse(
          await (await request(endpoint, undefined, "GET", signal)).json(),
        );
        if (signal.aborted) return;
        accept(state);
        if (state.status === "DELIVERED" || state.status === "CANCELLED")
          return;
        await events(
          endpoint + "/events",
          undefined,
          (type, value) => {
            if (type !== "snapshot" || signal.aborted) return;
            const fresh = groupSnapshot.parse(value);
            accept(fresh);
            failures = 0;
            finished =
              fresh.status === "DELIVERED" || fresh.status === "CANCELLED";
          },
          signal,
        );
      } catch (e) {
        if (signal.aborted) return;
        if ([401, 403, 404].includes((e as { status?: number }).status ?? 0)) {
          forget();
          setLost(true);
          return;
        }
        setOffline(true);
        failures++;
      }
      if (!signal.aborted && !finished)
        timer = window.setTimeout(
          connect,
          Math.min(30000, 1500 * 2 ** Math.min(failures, 5)),
        );
    }
    void connect();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [path, enabled, lost]);
  useEffect(() => {
    if (!group) return;
    const next = Math.min(
      group.expires_at,
      group.preview && group.preview.expires_at > currentTime
        ? group.preview.expires_at
        : Infinity,
      share?.expires ?? Infinity,
    );
    const timer = window.setTimeout(
      () => {
        const now = Date.now();
        clock(now);
        if (share && share.expires <= now) setShare(undefined);
        if (group.expires_at <= now) {
          forget();
          setLost(true);
        }
      },
      Math.max(0, next - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [group, share, currentTime]);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (!alive.current) return;
      const status = (e as { status?: number }).status;
      if (status === 404 || status === 401) {
        if (path) forget();
        setLost(true);
        return;
      }
      setError(
        status === 409
          ? "Someone changed the table. Check the latest amounts before trying again."
          : message(e),
      );
      if (path) {
        reviewed(undefined);
        try {
          accept(groupSnapshot.parse(await (await request(path)).json()));
        } catch {
          setOffline(true);
        }
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function change(action: Change) {
    if (!group || !path || offline || group.expires_at <= Date.now()) return;
    if (
      action.action === "approve" &&
      (!group.preview ||
        review !== group.preview.confirmation_id ||
        group.preview.expires_at <= Date.now())
    )
      return;
    void run(async () => {
      const response = await request(path + "/actions", {
        ...action,
        expected_version: group.version,
      });
      if (!alive.current) return;
      if (response.status === 204) {
        forget();
        location.hash = "/order";
        return;
      }
      const next = groupSnapshot.parse(await response.json());
      accept(next);
      reviewed(
        action.action === "preview" || action.action === "approve"
          ? next.preview?.confirmation_id
          : undefined,
      );
      if (next.phase === "placed") await refresh();
    });
  }
  const me = group?.members.find((m) => m.member_id === group.me);
  const host = me?.host,
    open = group?.phase === "open",
    placed = group?.phase === "placed";
  const preview =
    group?.preview &&
    group.preview.confirmation_id === review &&
    group.preview.expires_at > currentTime
      ? group.preview
      : undefined;
  const halted = busy || offline;
  const previousMembers = useRef(0);
  useEffect(() => {
    if (!group) return;
    if (
      group.members.length !== previousMembers.current ||
      group.phase !== "open"
    )
      setShare(undefined);
    previousMembers.current = group.members.length;
  }, [group?.members.length, group?.phase]);
  const restaurant = group?.members.flatMap((m) => m.items)[0]?.restaurant_name;
  function generate() {
    if (!group || !path) return;
    void run(async () => {
      const data = invitation.parse(
        await (
          await request(path + "/invite", { expected_version: group.version })
        ).json(),
      );
      accept(data.group);
      setCopied(false);
      setShare({
        link: location.origin + location.pathname + "#join=" + data.invite,
        expires: data.expires_at,
      });
    });
  }
  return (
    <div className="groupDesk">
      <header>
        <nav>
          <a href="#/order">
            <ArrowLeft size={18} />
            Personal cart
          </a>
          <b>Twiggy Genie</b>
        </nav>
      </header>
      <main className={group ? "" : "tableSetup"}>
        <div className="tableFlow">
          <div className="tableCover">
            <div>
              <small>
                <UsersRound size={18} />
                {!group
                  ? "ORDER TOGETHER"
                  : open
                    ? "GROUP ORDER"
                    : placed
                      ? "ORDER PLACED"
                      : "LOCKED FOR REVIEW"}
              </small>
              <h1>
                {group
                  ? restaurant || "Shared table"
                  : invite !== undefined
                    ? "Join a table"
                    : "Start a table"}
              </h1>
              <p>
                {group
                  ? group.city + " · " + group.members.length + " of 8 diners"
                  : profile.city + " · One restaurant, one delivery"}
              </p>
            </div>
            <Tiffin
              people={group?.members.length ?? 1}
              locked={!!group && !open}
            />
          </div>
          {error && <p role="alert">{error}</p>}
          {!enabled || lost ? (
            <p className="tableCard" role="status">
              {lost
                ? "This invitation or table is no longer available. Ask the host for a fresh link."
                : "Group orders are unavailable here."}
            </p>
          ) : !group ? (
            id ? (
              <p role="status">
                {offline
                  ? "Reconnecting to your table…"
                  : "Opening your table…"}
              </p>
            ) : (
              <section className="tableCard">
                {editor ? (
                  <>
                    <button
                      disabled={profileSaving}
                      onClick={() => editProfile(false)}
                    >
                      Back to invitation
                    </button>
                    {profileEditor(
                      async (p) =>
                        run(async () => {
                          await api("profile", p, "PUT");
                          await refresh();
                          editProfile(false);
                        }),
                      () => editProfile(false),
                    )}
                  </>
                ) : (
                  <form
                    className="form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = new FormData(e.currentTarget);
                      void run(async () => {
                        const name = String(fields.get("name")).trim();
                        const join = invite !== undefined;
                        const items = cart.items
                          .map((d) => ({
                            dish_id: d.id,
                            quantity: Number(fields.get(d.id)),
                          }))
                          .filter((d) => d.quantity > 0);
                        const payload = join
                          ? joinGroup.parse({ invite, name })
                          : {
                              name,
                              restaurant_id: cart.items[0]?.restaurant_id,
                              budget: Number(fields.get("budget")),
                              copy: items.length
                                ? { items, expected_version: cart.version }
                                : undefined,
                            };
                        const next = groupSnapshot.parse(
                          await (
                            await request(
                              join ? "groups/join" : "groups",
                              payload,
                            )
                          ).json(),
                        );
                        if (!alive.current) return;
                        accept(next);
                        setId(next.id);
                        sessionStorage.setItem(sessionKey, next.id);
                      });
                    }}
                  >
                    <label>
                      Display name
                      <input
                        name="name"
                        autoComplete="off"
                        required
                        maxLength={32}
                        placeholder="Your name at the table"
                      />
                    </label>
                    {invite !== undefined ? (
                      <>
                        <p>
                          Friends see your name and portions. Your preferences
                          stay private.
                        </p>
                        <button type="button" onClick={() => editProfile(true)}>
                          Check preferences · {profile.city}
                        </button>
                      </>
                    ) : !cart.items.length ? (
                      <p>
                        Choose a dish in your personal cart to pick the
                        restaurant. <a href="#/order">Browse menu</a>
                      </p>
                    ) : (
                      <>
                        <h2>{cart.items[0].restaurant_name}</h2>
                        <label>
                          Table budget in rupees
                          <input
                            name="budget"
                            type="number"
                            required
                            min={1}
                            max={profile.budget}
                            defaultValue={profile.budget}
                          />
                        </label>
                        <p>
                          Copy portions from your cart. Set a quantity to zero
                          to skip a dish. Your personal cart stays separate.
                        </p>
                        {cart.items.map((d) => (
                          <label key={d.id}>
                            {d.name} · ₹{d.price} each
                            <input
                              type="number"
                              name={d.id}
                              min={0}
                              max={d.quantity}
                              defaultValue={d.quantity}
                              required
                            />
                          </label>
                        ))}
                      </>
                    )}
                    {(invite !== undefined || !!cart.items.length) && (
                      <button disabled={busy} className="primary">
                        {invite !== undefined
                          ? "Join as guest"
                          : "Create group order"}
                      </button>
                    )}
                  </form>
                )}
              </section>
            )
          ) : (
            <>
              <section className="tableCard">
                <div className="tableLine">
                  <h2>At the table</h2>
                  {open && host && group.members.length < 8 && (
                    <button disabled={halted} onClick={generate}>
                      <Link2 size={17} />
                      {share ? "Replace link" : "Invite friend"}
                    </button>
                  )}
                </div>
                {share && open && (
                  <div className="tableShare">
                    <small>
                      Single use · Expires at{" "}
                      {new Date(share.expires).toLocaleTimeString()} · A new
                      link replaces this one.
                    </small>
                    <input
                      aria-label="Invitation link"
                      readOnly
                      value={share.link}
                      onFocus={(e) => e.target.select()}
                    />
                    <button
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(share.link);
                          setCopied(true);
                        } catch {
                          setError(
                            "Select the invitation link and copy it manually.",
                          );
                        }
                      }}
                    >
                      <Copy size={16} />
                      {copied ? "Copied" : "Copy link"}
                    </button>
                    {typeof navigator.share === "function" && (
                      <button
                        onClick={() =>
                          navigator
                            .share({
                              url: share.link,
                              title: "Join my Twiggy table",
                            })
                            .catch(() => {})
                        }
                      >
                        <Share2 size={16} />
                        Share
                      </button>
                    )}
                  </div>
                )}
                {group.members.map((m) => (
                  <div className="tablePerson" key={m.member_id}>
                    <div className="tableLine">
                      <b>
                        <span className="tableAvatar">{m.name.charAt(0)}</span>
                        {m.name}
                        {m.member_id === group.me ? " (you)" : ""}
                        {m.host ? " · Host" : ""}
                      </b>
                      <strong>₹{m.subtotal}</strong>
                    </div>
                    {m.items.map((d) => (
                      <div className="tableLine" key={d.id}>
                        <span>
                          {d.quantity} × {d.name}
                        </span>
                        {open && m.member_id === group.me && (
                          <div className="tableStep">
                            <button
                              disabled={halted}
                              aria-label={"Decrease " + d.name}
                              onClick={() =>
                                change({
                                  action: "set",
                                  dish_id: d.id,
                                  quantity: d.quantity - 1,
                                })
                              }
                            >
                              <Minus size={16} />
                            </button>
                            <button
                              disabled={halted || d.quantity === 100}
                              aria-label={"Increase " + d.name}
                              onClick={() =>
                                change({
                                  action: "set",
                                  dish_id: d.id,
                                  quantity: d.quantity + 1,
                                })
                              }
                            >
                              <Plus size={16} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {!m.host && (
                      <div className="tableLine">
                        <small>{m.ready ? "✓ Ready" : "Choosing"}</small>
                        {host && open && (
                          <button
                            disabled={halted}
                            onClick={() => {
                              if (
                                confirm(
                                  "Remove " + m.name + " and their portions?",
                                )
                              )
                                change({
                                  action: "remove",
                                  member_id: m.member_id,
                                });
                            }}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </section>
              {open && (
                <TableMenu
                  key={group.id}
                  group={group}
                  busy={halted}
                  change={change}
                />
              )}
            </>
          )}
        </div>
        {group && (
          <aside className="tableCard tableReceipt">
            <h2>Table receipt</h2>
            <div aria-live="polite">
              <div className="tableLine">
                <b>Group total</b>
                <strong key={group.total} className="tableSum">
                  ₹{group.total}
                </strong>
              </div>
              <progress
                max={group.budget}
                value={group.total}
                aria-label="Table spend"
              />
              <p>
                ₹{group.remaining} left of ₹{group.budget}
              </p>
              {offline ? (
                <p>Reconnecting. Edits are paused.</p>
              ) : placed ? (
                <p>Order placed · {group.status?.replaceAll("_", " ")}</p>
              ) : null}
            </div>
            {placed ? (
              <button
                onClick={() => {
                  forget();
                  location.hash = "/order";
                }}
              >
                Done
              </button>
            ) : host ? (
              open ? (
                <>
                  <p>
                    {group.members.some((m) => !m.host && !m.ready)
                      ? "Waiting for friends to mark ready."
                      : "Lock to pause edits. You’ll review before ordering."}
                  </p>
                  <button
                    disabled={
                      halted ||
                      !group.total ||
                      group.members.some((m) => !m.host && !m.ready)
                    }
                    className="primary"
                    onClick={() => change({ action: "lock" })}
                  >
                    <Lock size={18} />
                    Lock table
                  </button>
                </>
              ) : (
                <>
                  {preview ? (
                    <div
                      key={preview.confirmation_id}
                      className="tableApproval"
                    >
                      <p>
                        Deliver to {preview.address} · {preview.eta_minutes} min
                      </p>
                      {preview.items.map((d) => (
                        <p key={d.id}>
                          {d.quantity} × {d.name} · ₹{d.quantity * d.price}
                          <small>
                            {d.allergens.join(", ") || "No listed allergens"}
                          </small>
                        </p>
                      ))}
                      <p>
                        {preview.requires_second_confirmation
                          ? "Two approvals required. This is the first."
                          : preview.total > 2000
                            ? "Final approval for this amount."
                            : "One simulated order."}
                      </p>
                      <button
                        className="primary"
                        disabled={halted}
                        onClick={() =>
                          change({
                            action: "approve",
                            confirmation_id: preview.confirmation_id,
                          })
                        }
                      >
                        {preview.requires_second_confirmation
                          ? "Continue"
                          : "Confirm"}{" "}
                        ₹{preview.total}
                      </button>
                    </div>
                  ) : (
                    <button
                      className="primary"
                      disabled={halted}
                      onClick={() => change({ action: "preview" })}
                    >
                      Review group order
                    </button>
                  )}
                  <button
                    disabled={halted}
                    onClick={() => change({ action: "reopen" })}
                  >
                    Reopen for edits
                  </button>
                </>
              )
            ) : open ? (
              <>
                <button
                  className="primary"
                  disabled={halted}
                  onClick={() => change({ action: "ready", ready: !me?.ready })}
                >
                  {me?.ready ? "Keep choosing" : "Mark ready"}
                </button>
                <button
                  disabled={halted}
                  onClick={() => {
                    if (confirm("Leave and remove your dishes?"))
                      change({ action: "leave" });
                  }}
                >
                  Leave table
                </button>
              </>
            ) : (
              <p>The host is reviewing the order.</p>
            )}
            <small>Only the host confirms. Simulated orders only.</small>
          </aside>
        )}
      </main>
    </div>
  );
}
