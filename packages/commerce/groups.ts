import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { z } from "zod";
import { ensure, lookup, offerFor } from "../catalogue/index.ts";
import type { Order, Preview, Profile } from "../contracts/index.ts";
import type {
  createGroup,
  GroupAction,
  GroupSnapshot,
} from "../contracts/groups.ts";
import {
  createAccount,
  current,
  execute,
  view,
  type Account,
} from "./index.ts";

type Member = {
  uid: string;
  member_id: string;
  name: string;
  ready: boolean;
  profileVersion: number;
  lines: Record<string, number>;
};
export type Group = {
  id: string;
  version: number;
  city: Profile["city"];
  restaurant_id: string;
  budget: number;
  expires_at: number;
  phase: GroupSnapshot["phase"];
  members: Member[]; // Host stays at index zero.
  invite?: { digest: string; expires_at: number };
  pending?: Preview;
  lastApproval?: { version: number; confirmation_id: string };
  order_id?: string;
};
export class GroupError extends Error {
  constructor(
    public status: 403 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}
function unavailable(): never {
  throw new GroupError(404, "Table or invitation unavailable");
}
function checkVersion(actual: number, expected: number) {
  if (actual !== expected)
    throw new GroupError(409, "Table changed. Refresh before continuing.");
}
const digest = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");
function member(uid: string, name: string, account: Account): Member {
  return {
    uid,
    member_id: randomUUID(),
    name,
    ready: false,
    profileVersion: account.profileVersion ?? 0,
    lines: {},
  };
}

export function startGroup(
  id: string,
  uid: string,
  owner: Account,
  input: z.infer<typeof createGroup>,
): Group {
  const restaurant = lookup(input.restaurant_id);
  ensure(
    restaurant.is_open && restaurant.city === owner.profile.city,
    "Choose an open restaurant in your city",
  );
  ensure(
    input.budget <= owner.profile.budget,
    "Table limit exceeds your budget",
  );
  const host = member(uid, input.name, owner);
  if (input.copy) {
    checkVersion(owner.version, input.copy.expected_version);
    for (const { dish_id, quantity } of input.copy.items) {
      ensure(
        !host.lines[dish_id] && owner.lines[dish_id] >= quantity,
        "Check personal cart quantities",
      );
      host.lines[dish_id] = quantity;
    }
  }
  const group: Group = {
    id,
    version: 1,
    phase: "open",
    city: restaurant.city,
    restaurant_id: restaurant.id,
    budget: input.budget,
    expires_at: Date.now() + 7200000,
    members: [host],
  };
  validateLines(group, host, owner.profile, owner.profile);
  checkTotal(group, owner.profile);
  return group;
}

export function access(
  group: Group | undefined,
  uid: string,
  secret?: string,
): Group {
  if (!group || group.expires_at <= Date.now()) unavailable();
  if (secret !== undefined) {
    if (
      group.phase !== "open" ||
      !group.invite ||
      group.invite.expires_at <= Date.now() ||
      group.invite.digest !== digest(secret)
    )
      unavailable();
  } else if (!group.members.some((m) => m.uid === uid)) unavailable();
  return group;
}

export function join(
  group: Group,
  uid: string,
  name: string,
  account: Account,
) {
  ensure(group.members.length < 8, "Table is full");
  ensure(!group.members.some((m) => m.uid === uid), "Already a member");
  ensure(account.profile.city === group.city, "Choose the table's city first");
  group.members.push(member(uid, name, account));
  delete group.invite;
  group.version++;
}
function hostOnly(g: Group, uid: string) {
  if (g.members[0].uid !== uid)
    throw new GroupError(403, "Host action required");
}
export function invite(g: Group, uid: string, expected: number) {
  hostOnly(g, uid);
  checkVersion(g.version, expected);
  ensure(g.phase === "open" && g.members.length < 8, "Table closed or full");
  const key = randomBytes(32).toString("base64url");
  const expires_at = Math.min(Date.now() + 900000, g.expires_at);
  g.invite = { digest: digest(key), expires_at };
  g.version++;
  return { invite: g.id + "." + key, expires_at, group: snapshot(g, uid) };
}

// Everyone sees the same city-based estimates. Only the host preview uses a delivery address.
function portions(g: Group, m: Member) {
  const account = createAccount({
    city: g.city,
    diet: "nonveg",
    allergens: [],
    budget: g.budget,
  });
  account.lines = m.lines;
  return view(account);
}
export function snapshot(g: Group, uid: string, order?: Order): GroupSnapshot {
  const me = g.members.find((m) => m.uid === uid);
  if (!me) unavailable();
  const members = g.members.map((m, i) => {
    const { items, total } = portions(g, m);
    return {
      member_id: m.member_id,
      name: m.name,
      host: i === 0,
      ready: m.ready,
      items,
      subtotal: total,
    };
  });
  const total = members.reduce((sum, m) => sum + m.subtotal, 0);
  return {
    id: g.id,
    version: g.version,
    expires_at: g.expires_at,
    phase: g.phase,
    city: g.city,
    restaurant_id: g.restaurant_id,
    budget: g.budget,
    total,
    remaining: g.budget - total,
    me: me.member_id,
    members,
    ...(me === g.members[0] && g.pending && g.pending.expires_at > Date.now()
      ? { preview: g.pending }
      : {}),
    ...(order ? { status: current(order).status } : {}),
  };
}
export function combinedLines(group: Group) {
  const lines: Record<string, number> = {};
  for (const member of group.members) {
    for (const [id, n] of Object.entries(member.lines)) {
      lines[id] = (lines[id] ?? 0) + n;
      ensure(lines[id] <= 100, "Maximum 100 portions per dish");
    }
  }
  return lines;
}
function validateLines(g: Group, m: Member, host: Profile, actor: Profile) {
  ensure(
    host.city === g.city && host.budget >= g.budget && actor.city === g.city,
    "Review table settings",
  );
  const { items, total } = portions(g, m);
  ensure(total <= actor.budget, "Diner budget exceeded");
  for (const d of items) {
    ensure(
      d.restaurant_id === g.restaurant_id &&
        offerFor(d.id, host).eligible &&
        offerFor(d.id, actor).eligible,
      "Dish unavailable for this table",
    );
  }
}
function checkTotal(g: Group, host: Profile) {
  const cart = createAccount({ ...host, budget: g.budget });
  cart.lines = combinedLines(g);
  ensure(view(cart).total <= g.budget, "Table budget exceeded");
  return cart;
}
function checkout(g: Group, accounts: Map<string, Account>) {
  const host = accounts.get(g.members[0].uid)!;
  const cart = checkTotal(g, host.profile);
  for (const m of g.members) {
    const account = accounts.get(m.uid)!;
    ensure(m === g.members[0] || m.ready, "Wait for every diner to be ready");
    if (m === g.members[0] && g.phase === "open")
      m.profileVersion = account.profileVersion ?? 0;
    ensure(
      m.profileVersion === (account.profileVersion ?? 0),
      "Profile changed. Review table and mark ready again.",
    );
    validateLines(g, m, host.profile, account.profile);
  }
  ensure(Object.keys(cart.lines).length, "Choose at least one dish");
  return cart;
}

export function act(
  g: Group,
  uid: string,
  action: GroupAction,
  accounts: Map<string, Account>,
  order?: Order,
) {
  const me = g.members.find((m) => m.uid === uid)!;
  const host = g.members[0];
  const actor = accounts.get(uid)!;
  const kind = action.action;
  if (
    kind === "approve" &&
    me === host &&
    g.lastApproval?.version === action.expected_version &&
    g.lastApproval.confirmation_id === action.confirmation_id
  )
    return { group: snapshot(g, uid, order) };
  checkVersion(g.version, action.expected_version);
  ensure(g.phase !== "placed", "Order already placed");
  if (!["set", "ready", "leave"].includes(kind)) hostOnly(g, uid);
  let placed: Order | undefined;
  delete g.lastApproval;
  if (kind === "reopen") {
    ensure(g.phase === "locked", "Lock the table first");
    g.phase = "open";
    delete g.pending;
    for (const m of g.members) m.ready = false;
  } else if (kind === "preview" || kind === "approve") {
    ensure(g.phase === "locked", "Lock the table first");
    const cart = checkout(g, accounts);
    cart.version = g.version + 1;
    if (kind === "preview") {
      execute(cart, "preview_order", {});
      g.pending = cart.pending!;
    } else if (action.action === "approve") {
      ensure(g.pending, "Request a fresh preview");
      cart.version = g.pending.version;
      cart.pending = g.pending;
      execute(cart, "place_order", { confirmation_id: action.confirmation_id });
      g.lastApproval = {
        version: g.version,
        confirmation_id: action.confirmation_id,
      };
      if (cart.pending) g.pending = cart.pending;
      else {
        placed = cart.orders[0];
        g.phase = "placed";
        g.order_id = placed.order_id;
        delete g.pending;
      }
    }
  } else {
    ensure(g.phase === "open", "Host must reopen the table first");
    if (kind === "leave" || kind === "remove") {
      const target =
        action.action === "remove"
          ? g.members.find((m) => m.member_id === action.member_id)
          : me;
      ensure(target && target !== host, "Choose another diner");
      g.members = g.members.filter((m) => m !== target);
      delete g.invite;
    } else if (kind === "lock") {
      checkout(g, accounts);
      g.phase = "locked";
      delete g.invite;
    } else {
      if (kind === "set") {
        if (action.quantity) me.lines[action.dish_id] = action.quantity;
        else {
          ensure(me.lines[action.dish_id], "Choose one of your portions");
          delete me.lines[action.dish_id];
        }
        me.ready = false;
      } else if (kind === "ready") me.ready = action.ready;
      if ((kind === "set" && action.quantity) || me.ready) {
        validateLines(g, me, accounts.get(host.uid)!.profile, actor.profile);
        checkTotal(g, accounts.get(host.uid)!.profile);
        me.profileVersion = actor.profileVersion ?? 0;
      }
    }
  }
  g.version++;
  return {
    group: kind === "leave" ? undefined : snapshot(g, uid, placed),
    placed,
  };
}
