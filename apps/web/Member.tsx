import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Check,
  CakeSlice,
  ChevronRight,
  Heart,
  Leaf,
  Flame,
  SlidersHorizontal,
  Sun,
  Moon,
  X,
} from "lucide-react";
import {
  profile as profileSchema,
  allergens,
  cities,
  diets,
  type Profile,
} from "../../packages/contracts/index.ts";
import {
  cuisines,
  personalisation,
  personalisationPatch,
  type Personalisation,
  type PersonalisationPatch,
} from "../../packages/contracts/personalisation.ts";
import {
  request,
  sessionGeneration,
  watchSession,
  token,
  type Snapshot,
} from "./api.ts";
import "./member.css";

export const dietLabels = {
  veg: "Vegetarian",
  jain: "Jain",
  nonveg: "Non-vegetarian",
  eggetarian: "Eggetarian",
};

export function OrderingFields({
  profile,
  set,
}: {
  profile: Profile;
  set: (p: Profile) => void;
}) {
  return (
    <>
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
    </>
  );
}

// Keep private data in the current web session's component tree. Never
// attach it to the order snapshot, chat request or shared table.
export function useMember(
  snapshot: Snapshot | undefined,
  refresh: () => Promise<Snapshot | undefined>,
  resetChat: () => void,
) {
  const registered = !!snapshot?.registered;
  const owner = React.useSyncExternalStore(watchSession, sessionGeneration);
  const [stored, store] = useState<{ owner: number; data: Personalisation }>();
  const data = registered && stored?.owner === owner ? stored.data : undefined;
  const [notice, notify] = useState("");
  const [failed, fail] = useState(false);
  const [saving, setSaving] = useState<false | "personal" | "ordering">(false);
  const [mustRefresh, requireRefresh] = useState(false);
  const active = useRef<AbortController | null>(null);
  const pending = useRef<{
    patch: PersonalisationPatch;
    cartVersion: number;
    conflict: boolean;
  } | null>(null);
  const [revision, remount] = useState(0);
  const [restored, restore] = useState<PersonalisationPatch>();

  const load = useCallback(
    async (reconcile = false, recovering = false) => {
      if (!registered || !token() || owner !== sessionGeneration()) return;
      active.current?.abort();
      const ctl = (active.current = new AbortController());
      fail(false);
      try {
        const result = await request(
          "personalisation",
          undefined,
          "GET",
          AbortSignal.any([ctl.signal, AbortSignal.timeout(12000)]),
        );
        const next = personalisation.parse(await result.json());
        if (ctl.signal.aborted || owner !== sessionGeneration()) return;
        if (reconcile) {
          const state = await refresh();
          if (ctl.signal.aborted || owner !== sessionGeneration()) return;
          if (!state?.registered) throw Error("Refresh interrupted");
          const attempt = pending.current;
          if (attempt) {
            const cartChanged = state.cart.version !== attempt.cartVersion;
            if (cartChanged) resetChat();
            if (
              attempt.conflict ||
              cartChanged ||
              next.version !== attempt.patch.expected_version
            ) {
              // Discard stale confirmation even on cart-only changes.
              remount((n) => n + 1);
              restore(undefined);
              notify(
                attempt.conflict
                  ? "Your settings or cart changed elsewhere. Review the latest details and reapply your changes."
                  : "The response was interrupted. Review the latest settings and cart before continuing.",
              );
            } else {
              // Both versions still match. Keep the draft for a deliberate retry.
              if (recovering) restore(attempt.patch);
              notify(
                "Your changes were not saved. Review your draft and try again.",
              );
            }
            pending.current = null;
          }
        }
        if (!ctl.signal.aborted && owner === sessionGeneration()) {
          store({ owner, data: next });
          requireRefresh(false);
        }
      } catch {
        if (!ctl.signal.aborted && owner === sessionGeneration()) {
          fail(true);
          if (pending.current) requireRefresh(true);
        }
      }
    },
    [owner, registered, refresh, resetChat],
  );
  useEffect(() => {
    store(undefined);
    pending.current = null;
    restore(undefined);
    notify("");
    fail(false);
    setSaving(false);
    requireRefresh(false);
    void load();
    return () => active.current?.abort();
  }, [load]);
  async function save(patch: PersonalisationPatch, done: () => void) {
    if (!data || !snapshot || saving || owner !== sessionGeneration()) return;
    setSaving(patch.ordering ? "ordering" : "personal");
    restore(undefined);
    notify("");
    const ctl = (active.current = new AbortController());
    const current = () => !ctl.signal.aborted && owner === sessionGeneration();
    let saved = false;
    try {
      const res = await request(
        "personalisation",
        personalisationPatch.parse(patch),
        "PATCH",
        AbortSignal.any([ctl.signal, AbortSignal.timeout(15000)]),
      );
      const next = personalisation.parse(await res.json());
      if (!current()) return;
      saved = true;
      if (patch.ordering) {
        resetChat();
        if (!(await refresh())?.registered) throw Error("Refresh interrupted");
      }
      if (current()) {
        store({ owner, data: next });
        done();
      }
    } catch (error) {
      if (!current()) return;
      const conflict = (error as { status?: number }).status === 409;
      if (conflict || patch.ordering) {
        // A connection reset can follow a committed write. Never replay it.
        pending.current = {
          patch,
          cartVersion:
            patch.ordering?.expected_cart_version ?? snapshot.cart.version,
          conflict,
        };
        if (saved) {
          // We already attempted and failed to refresh after a known commit.
          fail(true);
          requireRefresh(true);
        } else await load(true);
      } else
        notify(
          "Couldn’t confirm your changes. Check your connection and try again.",
        );
    } finally {
      if (owner === sessionGeneration()) setSaving(false);
    }
  }
  return {
    data,
    mustRefresh,
    revision,
    restored,
    notice,
    failed,
    saving: !!saving,
    writingOrder: saving === "ordering",
    save,
    retry: () => {
      notify("");
      void load(true, mustRefresh);
    },
    clear: () => {
      notify("");
      restore(undefined);
    },
  };
}
type Member = ReturnType<typeof useMember>;

const india = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hourCycle: "h23",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
});
export function Initials({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  const letters = new Intl.Segmenter("en-IN", { granularity: "grapheme" });
  const initials = (words.length > 1 ? [words[0], words.at(-1)!] : words)
    .map((word) => letters.segment(word).containing(0)?.segment)
    .join("")
    .toLocaleUpperCase("en-IN");
  return (
    <bdi aria-hidden="true" className="tg-initials">
      {initials}
    </bdi>
  );
}
export function Greeting({ data }: { data: Personalisation }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const parts = Object.fromEntries(
    india.formatToParts(now).map(({ type, value }) => [type, Number(value)]),
  );
  const birthday =
    data.birthday?.month === parts.month && data.birthday?.day === parts.day;
  const hour = parts.hour;
  const Icon = birthday ? CakeSlice : hour < 5 || hour >= 18 ? Moon : Sun;
  return (
    <p className="tg-greeting">
      <Icon size={18} aria-hidden />
      <span>
        {birthday
          ? "Happy birthday"
          : hour < 5
            ? "Up late"
            : hour < 12
              ? "Good morning"
              : hour < 17
                ? "Good afternoon"
                : "Good evening"}
        {data.display_name && (
          <>
            , <bdi>{data.display_name}</bdi>
          </>
        )}
        {!birthday && hour < 5 ? "?" : "!"}
      </span>
    </p>
  );
}
export function Invitation({
  member,
  open,
}: {
  member: Member;
  open: () => void;
}) {
  const { data, saving, notice, save } = member;
  if (!data || data.onboarding !== "pending") return null;
  return (
    <aside className="tg-invite" aria-label="Personalise Genie">
      <button type="button" disabled={saving} onClick={open}>
        <Heart size={18} aria-hidden />
        Personalise your picks
        <ChevronRight size={17} />
      </button>
      <button
        type="button"
        disabled={saving}
        aria-label="Dismiss invitation"
        onClick={() =>
          save(
            { expected_version: data.version, onboarding: "dismissed" },
            () => {},
          )
        }
      >
        <X size={18} />
      </button>
      {notice && <p role="alert">{notice}</p>}
    </aside>
  );
}

function sameSet(a: string[], b: string[]) {
  return [...new Set(a)].sort().join("|") === [...new Set(b)].sort().join("|");
}
function sameOrdering(a: Profile, b: Profile) {
  return (
    a.city === b.city &&
    a.address === b.address &&
    a.lat === b.lat &&
    a.lng === b.lng &&
    a.diet === b.diet &&
    a.budget === b.budget &&
    sameSet(a.allergens, b.allergens)
  );
}
const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString("en-IN", { month: "long" }),
);

type EditorProps = {
  member: Member;
  snapshot: Snapshot;
  done: () => void;
  table?: boolean;
  startOrdering?: boolean;
};
export function MemberEditor(props: EditorProps) {
  const { data, failed, retry, notice } = props.member;
  if (failed)
    return (
      <div className="form">
        <p role="alert">{notice || "Couldn’t load your private settings."}</p>
        <button onClick={retry}>Refresh settings</button>
      </div>
    );
  if (!data) return <p role="status">Opening your preferences…</p>;
  return (
    <Editor
      key={data.version + "-" + props.member.revision}
      {...props}
      initial={data}
    />
  );
}

function Editor({
  member,
  snapshot,
  done,
  table,
  startOrdering,
  initial,
}: EditorProps & { initial: Personalisation }) {
  const { saving, notice, save } = member;
  const pending = initial.onboarding === "pending" && !table;
  const [ordering, setOrdering] = useState(!!table || !!startOrdering);
  const draft = member.restored;
  const birthday =
    draft?.birthday === undefined ? initial.birthday : draft.birthday;
  const [name, setName] = useState(
    (draft?.display_name === undefined
      ? initial.display_name
      : draft.display_name) ?? "",
  );
  const [month, setMonth] = useState(birthday?.month ?? 0);
  const [day, setDay] = useState(birthday?.day ?? 0);
  const [favourites, setFavourites] = useState(
    draft?.favourite_cuisines ?? initial.favourite_cuisines,
  );
  const [spice, setSpice] = useState(
    draft?.spice === undefined ? initial.spice : (draft.spice ?? undefined),
  );
  // Freeze the version of the cart and the full profile the user saw.
  const [{ cart, profile: original }] = useState(snapshot);
  const [profile, setProfile] = useState(draft?.ordering?.profile ?? original);
  const [review, confirm] = useState<PersonalisationPatch>();
  const [error, warn] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [ordering, review]);
  useEffect(() => {
    if (error || notice) alert.current?.focus();
  }, [error, notice]);
  const days = month ? new Date(2000, month, 0).getDate() : 31;
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (review) {
      void save(review, done);
      return;
    }
    warn("");
    const parsed = profileSchema.safeParse(profile);
    if (!parsed.success) {
      setOrdering(true);
      warn(
        "Check your city, budget and address. Enter both coordinates or leave both blank.",
      );
      return;
    }
    const patch: PersonalisationPatch = { expected_version: initial.version };
    if (!table) {
      if (pending) patch.onboarding = "completed";
      if ((name.trim() || undefined) !== initial.display_name)
        patch.display_name = name.trim() || null;
      if (
        month !== (initial.birthday?.month ?? 0) ||
        day !== (initial.birthday?.day ?? 0)
      )
        patch.birthday = month || day ? { month, day } : null;
      if (!sameSet(initial.favourite_cuisines, favourites))
        patch.favourite_cuisines = favourites;
      if (spice !== initial.spice) patch.spice = spice ?? null;
    }
    if (!sameOrdering(original, parsed.data))
      patch.ordering = {
        profile: parsed.data,
        expected_cart_version: cart.version,
        confirm_reset: true,
      };
    if (Object.keys(patch).length === 1) {
      done();
      return;
    }
    const checked = personalisationPatch.safeParse(patch);
    if (!checked.success) {
      setOrdering(false);
      warn(
        "Check your display name and enter a valid birthday with both month and day, or leave both blank.",
      );
      return;
    }
    if (patch.ordering) confirm(checked.data);
    else void save(checked.data, done);
  }
  return (
    <form
      className="form tg-member"
      autoComplete="off"
      onSubmit={submit}
      aria-busy={saving}
    >
      {review ? (
        <section className="tg-confirm">
          <h3 tabIndex={-1} ref={heading}>
            Reset your cart and chat?
          </h3>
          <p>
            Changing your ordering settings clears your personal cart
            {cart.items.length > 0 && <> (₹{cart.total})</>}, conversation and
            any pending approval. Your order history stays.
          </p>
          <p>
            <b>
              {profile.city} · {dietLabels[profile.diet]} · ₹{profile.budget}
            </b>
            <br />
            {profile.allergens.length
              ? "Avoid " + profile.allergens.join(", ").replaceAll("_", " ")
              : "No allergens selected"}
            .
          </p>
          <button
            type="button"
            disabled={saving}
            onClick={() => confirm(undefined)}
          >
            Back to editing
          </button>
        </section>
      ) : (
        <>
          {!table && (
            <div
              className="tg-switch"
              role="group"
              aria-label="Preference sections"
            >
              <button
                type="button"
                disabled={saving}
                aria-pressed={!ordering}
                onClick={() => setOrdering(false)}
              >
                <Heart size={16} />
                About you
              </button>
              <button
                type="button"
                disabled={saving}
                aria-pressed={ordering}
                onClick={() => setOrdering(true)}
              >
                <SlidersHorizontal size={16} />
                Ordering
              </button>
            </div>
          )}
          <fieldset
            key={String(ordering)}
            disabled={saving}
            className="form tg-fields"
          >
            <div className="tg-field-title">
              <h3 ref={heading} tabIndex={-1}>
                {ordering
                  ? "Where and what you eat"
                  : pending
                    ? "What do you love?"
                    : "Your tastes"}
              </h3>
              {pending && (
                <button
                  className="tg-skip"
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    save(
                      {
                        expected_version: initial.version,
                        onboarding: "dismissed",
                      },
                      done,
                    )
                  }
                >
                  Skip for now
                </button>
              )}
            </div>
            {ordering ? (
              <>
                <OrderingFields profile={profile} set={setProfile} />
                <small>
                  Allergen checks use the supplied menu. Changing ordering
                  settings requires a separate reset confirmation.
                </small>
              </>
            ) : (
              <>
                <p className="tg-privacy">
                  Everything here is optional. Only you see these details. Your
                  picks still respect your diet, allergies and budget.
                </p>
                <label>
                  Display name
                  <input
                    maxLength={50}
                    value={name}
                    placeholder="What should Genie call you?"
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <fieldset className="tg-date">
                  <legend>
                    Birthday <span>· No year needed</span>
                  </legend>
                  <select
                    aria-label="Birthday month"
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                  >
                    <option value={0}>Month</option>
                    {months.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Birthday day"
                    value={day}
                    onChange={(e) => setDay(Number(e.target.value))}
                  >
                    <option value={0}>Day</option>
                    {Array.from({ length: Math.max(days, day) }, (_, i) => (
                      <option key={i} disabled={i >= days} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!day && !month}
                    onClick={() => {
                      setMonth(0);
                      setDay(0);
                    }}
                  >
                    Clear
                  </button>
                </fieldset>
                <fieldset>
                  <legend>Favourite cuisines</legend>
                  <div className="tg-chips tg-cuisines">
                    {cuisines.map((c) => {
                      const selected = favourites.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setFavourites(
                              selected
                                ? favourites.filter((f) => f !== c)
                                : [...favourites, c],
                            )
                          }
                        >
                          {selected && <Check size={14} />}
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Spice preference</legend>
                  <div className="tg-chips tg-spice">
                    {([undefined, "mild", "medium", "spicy"] as const).map(
                      (v, i) => (
                        <button
                          type="button"
                          key={i}
                          aria-pressed={v === spice}
                          onClick={() => setSpice(v)}
                        >
                          {i === 0 ? <Leaf size={15} /> : <Flame size={15} />}
                          {["Any", "Mild", "Medium", "Spicy"][i]}
                        </button>
                      ),
                    )}
                  </div>
                </fieldset>
                {!pending && (
                  <button
                    className="tg-remove"
                    type="button"
                    onClick={() => {
                      setName("");
                      setMonth(0);
                      setDay(0);
                      setFavourites([]);
                      setSpice(undefined);
                    }}
                  >
                    Clear personal details
                  </button>
                )}
              </>
            )}
          </fieldset>
        </>
      )}
      {(error || notice) && (
        <p role="alert" ref={alert} tabIndex={-1}>
          {error || notice}
        </p>
      )}
      <div className="tg-actions">
        <button type="submit" className="primary" disabled={saving}>
          {saving
            ? "Saving…"
            : review
              ? "Reset and save"
              : pending
                ? "Save profile"
                : "Save preferences"}
        </button>
      </div>
    </form>
  );
}
