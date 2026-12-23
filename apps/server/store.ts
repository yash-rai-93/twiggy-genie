import { initialPersonalisation } from "../../packages/commerce/personalisation.ts";
import type { z } from "zod";
import type { createGroup } from "../../packages/contracts/groups.ts";
import {
  access,
  startGroup,
  snapshot,
  type Group,
} from "../../packages/commerce/groups.ts";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { initializeApp, getApps } from "firebase-admin/app";
import { FieldPath, getFirestore, Timestamp } from "firebase-admin/firestore";
import { type Account, createAccount } from "../../packages/commerce/index.ts";
import { type Profile, type Order } from "../../packages/contracts/index.ts";
import { ensure } from "../../packages/catalogue/index.ts";
import { Unavailable } from "../../packages/mcp-server/failure.ts";
const derive = promisify(scrypt);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
type Session = {
  mealKey?: string;
  uid: string;
  expires: Date;
  scope: "web" | "mcp" | "eval";
};
const env = process.env;
function ticket(uid: string, scope: Session["scope"]) {
  const token = randomBytes(32).toString("base64url");
  const session = {
    uid,
    scope,
    mealKey: randomBytes(32).toString("base64url"),
    expires: new Date(Date.now() + 86400000),
  };
  return { token, key: hash(token), session };
}
type OrderKey = Pick<Order, "placed_at" | "order_id">;

// Match Firestore's descending timestamp and implicit descending document ID.
function newestFirst(a: OrderKey, b: OrderKey) {
  if (a.placed_at !== b.placed_at) return b.placed_at - a.placed_at;
  if (a.order_id === b.order_id) return 0;
  return a.order_id > b.order_id ? -1 : 1;
}

function afterAnchor(orders: Order[], anchor: OrderKey) {
  let low = 0;
  let high = orders.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (newestFirst(orders[mid], anchor) < 0) low = mid + 1;
    else high = mid;
  }
  ensure(
    orders[low] && newestFirst(orders[low], anchor) === 0,
    "Invalid order cursor",
  );
  return low + 1;
}

export class Store {
  private users = new Map<string, Account>();
  private tokens = new Map<string, Session>();
  private logins = new Map<
    string,
    { uid: string; salt: string; key: Buffer }
  >();
  private db?: ReturnType<typeof getFirestore>;
  constructor() {
    if (env.K_SERVICE || env.NODE_ENV === "production")
      ensure(
        env.STORE === "firestore" &&
          (env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT),
        "Production requires a Firestore project",
      );
    if (env.STORE === "firestore" || env.FIRESTORE_EMULATOR_HOST) {
      if (!getApps().length)
        initializeApp({
          projectId:
            env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || "demo-twiggy",
        });
      this.db = getFirestore();
    }
    if (env.K_SERVICE || env.NODE_ENV === "production")
      ensure(
        this.db &&
          env.FIREBASE_WEB_API_KEY &&
          !env.FIRESTORE_EMULATOR_HOST &&
          !env.FIREBASE_AUTH_EMULATOR_HOST,
        "Production requires Firebase",
      );
  }
  async issue(uid: string, scope: Session["scope"]) {
    const { token, key, session } = ticket(uid, scope);
    if (this.db) await this.db.doc("tokens/" + key).create(session);
    else this.tokens.set(key, session);
    return { token };
  }
  async authenticate(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    const key = hash(token);
    if (this.db) {
      const s = (await this.db.doc("tokens/" + key).get()).data();
      if (
        s &&
        typeof s.uid === "string" &&
        s.uid &&
        !s.uid.includes("/") &&
        ["mcp", "web", "eval"].includes(s.scope) &&
        s.expires instanceof Timestamp &&
        s.expires.toMillis() > Date.now()
      )
        return {
          mealKey: typeof s.mealKey === "string" ? s.mealKey : undefined,
          uid: s.uid as string,
          scope: s.scope as Session["scope"],
        };
    } else {
      const s = this.tokens.get(key);
      if (s && s.expires.getTime() > Date.now()) return s;
    }
  }
  async revoke(token: string) {
    if (this.db) await this.db.doc("tokens/" + hash(token)).delete();
    else this.tokens.delete(hash(token));
  }
  async fresh(
    profile: Profile,
    scope: "eval" | "web",
    uid: string = randomUUID(),
  ) {
    const data = createAccount(profile);
    const { token, key, session } = ticket(uid, scope);
    if (this.db) {
      const batch = this.db.batch();
      batch.create(this.db.doc("users/" + uid), data);
      batch.create(this.db.doc("tokens/" + key), session);
      await batch.commit();
    } else {
      ensure(!this.users.has(uid), "Account already exists");
      this.users.set(uid, data);
      this.tokens.set(key, session);
    }
    return { token };
  }
  async login(email: string, password: string, signup: boolean, p: Profile) {
    let uid: string;
    if (this.db) {
      const emulator = env.FIREBASE_AUTH_EMULATOR_HOST;
      const prefix = emulator
        ? "http://" + emulator + "/identitytoolkit.googleapis.com"
        : "https://identitytoolkit.googleapis.com";
      const url =
        prefix +
        "/v1/accounts:" +
        (signup ? "signUp" : "signInWithPassword") +
        "?key=" +
        (env.FIREBASE_WEB_API_KEY || "demo");
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
        signal: AbortSignal.timeout(10000),
      });
      if (r.status === 429 || r.status >= 500) throw new Unavailable();
      ensure(r.ok, "Sign-in failed. Check email, password and account status.");
      uid = (await r.json()).localId;
      ensure(uid, "Authentication failed");
      const user = this.db.doc("users/" + uid);
      const { token, key, session } = ticket(uid, "web");
      const credential = this.db.doc("tokens/" + key);
      await this.db.runTransaction(
        async (tx) => {
          const existing = await tx.get(user);
          if (!existing.exists)
            tx.create(user, {
              ...createAccount(p),
              personalisation: initialPersonalisation(),
            });
          else if (!existing.get("personalisation"))
            tx.update(user, { personalisation: initialPersonalisation() });
          tx.create(credential, session);
        },
        { maxAttempts: 3 },
      );
      return { token };
    } else {
      const record = this.logins.get(email),
        salt = record?.salt ?? randomUUID();
      const key = (await derive(password, salt, 64)) as Buffer;
      if (signup) {
        ensure(!this.logins.has(email), "Account already exists");
        uid = randomUUID();
        this.logins.set(email, { uid, salt, key });
        this.users.set(uid, createAccount(p));
      } else {
        ensure(
          record && timingSafeEqual(record.key, key),
          "Invalid credentials",
        );
        uid = record.uid;
      }
      const user = this.users.get(uid);
      ensure(user, "Unknown account");
      user.personalisation ??= initialPersonalisation();
    }
    return this.issue(uid, "web");
  }
  private groups = new Map<string, Group>();

  async startTable(uid: string, input: z.infer<typeof createGroup>) {
    const id = randomUUID();
    if (!this.db) {
      const host = this.users.get(uid);
      ensure(host, "Unknown account");
      const group = startGroup(id, uid, host, input);
      this.groups.set(id, group);
      for (const [key, record] of this.groups)
        if (record.expires_at <= Date.now()) this.groups.delete(key);
      return snapshot(group, uid);
    }
    const db = this.db;
    return db.runTransaction(async (tx) => {
      const host = (await tx.get(db.doc("users/" + uid))).data() as
        Account | undefined;
      ensure(host, "Unknown account");
      const group = startGroup(id, uid, host, input);
      tx.create(db.doc("groups/" + id), {
        ...group,
        expires: new Date(group.expires_at),
      });
      return snapshot(group, uid);
    });
  }

  // Select accounts only after verifying membership. All reads precede writes.
  async table<T>(
    id: string,
    uid: string,
    scope: "snapshot" | "diner" | "all",
    operation: (
      group: Group,
      accounts: Map<string, Account>,
      order?: Order,
    ) => { value: T; placed?: Order },
    write = false,
    secret?: string,
  ): Promise<T> {
    const owners = (group: Group) =>
      scope === "snapshot"
        ? []
        : scope === "all"
          ? group.members.map((m) => m.uid)
          : [...new Set([uid, group.members[0].uid])];
    if (!this.db) {
      const group = structuredClone(access(this.groups.get(id), uid, secret));
      const accounts = new Map(
        owners(group).map((key) => [key, this.users.get(key)!]),
      );
      const host = this.users.get(group.members[0].uid)!;
      const order = group.order_id
        ? host.orders.find((o) => o.order_id === group.order_id)
        : undefined;
      const result = operation(group, accounts, order);
      if (write) {
        if (result.placed) {
          host.orders.unshift(result.placed);
          host.orders.sort(newestFirst);
        }
        this.groups.set(id, group);
      }
      return result.value;
    }
    const db = this.db;
    const ref = db.doc("groups/" + id);
    return db.runTransaction(
      async (tx) => {
        const group = access(
          (await tx.get(ref)).data() as Group | undefined,
          uid,
          secret,
        );
        const orders = db
          .collection("users")
          .doc(group.members[0].uid)
          .collection("orders");
        const accounts = new Map<string, Account>();
        const keys = owners(group);
        if (keys.length) {
          const docs = await tx.getAll(
            ...keys.map((key) => db.doc("users/" + key)),
          );
          for (const doc of docs) {
            ensure(doc.exists, "Table profile unavailable");
            accounts.set(doc.id, doc.data() as Account);
          }
        }
        const order = group.order_id
          ? ((await tx.get(orders.doc(group.order_id))).data() as Order)
          : undefined;
        const result = operation(group, accounts, order);
        if (write) {
          tx.set(ref, group);
          if (result.placed)
            tx.create(orders.doc(result.placed.order_id), result.placed);
        }
        return result.value;
      },
      write ? { maxAttempts: 5 } : { readOnly: true },
    );
  }

  async orderPage(uid: string, limit: number, anchor?: OrderKey) {
    // Fetch one extra row to distinguish an exact last page from a full page.
    if (!this.db) {
      const account = this.users.get(uid);
      ensure(account, "Unknown account");
      const start = anchor ? afterAnchor(account.orders, anchor) : 0;
      return structuredClone(account.orders.slice(start, start + limit + 1));
    }
    const orders = this.db.collection("users").doc(uid).collection("orders");
    let query = orders
      .orderBy("placed_at", "desc")
      .orderBy(FieldPath.documentId(), "desc");
    if (anchor) {
      // An owner-scoped lookup rejects foreign, removed and altered anchors.
      const doc = await orders.doc(anchor.order_id).get();
      ensure(
        doc.exists && doc.get("placed_at") === anchor.placed_at,
        "Invalid order cursor",
      );
      query = query.startAfter(doc);
    }
    const page = await query.limit(limit + 1).get();
    return page.docs.map((doc) => doc.data() as Order);
  }

  // The callback is synchronous and side-effect free outside the copied account.
  // Firestore can therefore retry it after concurrent modifications.
  async run<T>(
    uid: string,
    fn: (a: Account) => T,
    write = false,
    load: "none" | "recent" | { id: string } = "none",
  ): Promise<T> {
    if (!this.db) {
      const account = this.users.get(uid);
      ensure(account, "Unknown account");
      const selected =
        load === "recent"
          ? account.orders.slice(0, 10)
          : load === "none"
            ? []
            : account.orders.filter((o) => o.order_id === load.id);
      const a = structuredClone({ ...account, orders: selected });
      const result = fn(a);
      if (write) {
        // Keep unselected orders, including history outside the latest ten.
        const history = new Map(account.orders.map((o) => [o.order_id, o]));
        for (const order of a.orders) history.set(order.order_id, order);
        a.orders = [...history.values()].sort(newestFirst);
        this.users.set(uid, a);
      }
      return result;
    }
    const ref = this.db.doc("users/" + uid);
    const history = ref.collection("orders");
    return this.db.runTransaction(
      async (tx) => {
        const a = (await tx.get(ref)).data() as Account | undefined;
        ensure(a, "Unknown account");
        a.orders = [];
        if (load === "recent") {
          const latest = await tx.get(
            history.orderBy("placed_at", "desc").limit(10),
          );
          a.orders = latest.docs.map((d) => d.data() as Order);
        } else if (typeof load === "object" && /^[\da-f-]{36}$/.test(load.id)) {
          const order = await tx.get(history.doc(load.id));
          if (order.exists) a.orders.push(order.data() as Order);
        }
        const before = new Map(a.orders.map((o) => [o.order_id, o.status]));
        const result = fn(a);
        if (write) {
          const { orders, ...state } = a;
          tx.set(ref, state);
          for (const o of orders) {
            const doc = history.doc(o.order_id);
            if (!before.has(o.order_id)) tx.create(doc, o);
            else if (before.get(o.order_id) !== o.status)
              tx.update(doc, { status: o.status });
          }
        }
        return result;
      },
      write ? { maxAttempts: 3 } : { readOnly: true },
    );
  }
}
