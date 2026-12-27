import { check, kitchen, food, travel } from "./catalogue.ts";
import {
  Problem,
  allergen,
  cart,
  statuses,
  quantity,
  type Profile,
  type Cart,
  type Line,
  type Order,
  type Preview,
  type Filters,
} from "./model.ts";
import type { Database, Statement } from "./db.ts";
import { secret, digest } from "./auth.ts";

type ReceiptKey = { key: string; payload: string };
const hold = "Please confirm your allergens before choosing or ordering food.";
interface Confirmation {
  hash: string;
  revision: number;
  expires: number;
  second: boolean;
  snapshot: string;
}
export interface Conversation {
  filters?: Filters;
  last?: string;
  pending?: { id: string; again: boolean };
  suggestion?: string;
}
interface Row {
  id: string;
  email: string | null;
  version: number;
  profile: string;
  profile_version: number;
  session_allergens: string;
  safety_hold: number;
  cart: string;
  revision: number;
  confirmation: string | null;
  conversation: string | null;
}
interface History {
  id: string;
  created: number;
  snapshot: string;
  cancelled: number;
}
const stale = () =>
  new Problem("STALE", "Your cart changed. Please review it again.", 409);
export const stepMs = 30000;
export function simulate(row: History, now = Date.now()): Order {
  const stage = Math.max(
    0,
    Math.min(4, Math.floor((now - row.created) / stepMs)),
  );
  return {
    ...JSON.parse(row.snapshot),
    order_id: row.id,
    created_at: new Date(row.created).toISOString(),
    status: row.cancelled ? "CANCELLED" : statuses[stage],
  };
}
export class Shop {
  db: Database;
  id: string;
  undoScope?: string;
  expectedProfileVersion?: number;
  constructor(db: Database, id: string) {
    this.db = db;
    this.id = id;
  }
  async read() {
    const row = await this.db.first<Row>(
      "SELECT id,email,version,profile,profile_version,session_allergens,safety_hold,cart,revision,confirmation,conversation FROM users WHERE id=?",
      this.id,
    );
    if (!row) throw new Problem("UNAUTHORIZED", "Session expired.", 401);
    const savedProfile = JSON.parse(row.profile) as Profile;
    const sessionAllergens = allergen
      .array()
      .parse(JSON.parse(row.session_allergens));
    const profile = {
      ...savedProfile,
      allergens: [...new Set([...savedProfile.allergens, ...sessionAllergens])],
    };
    return {
      ...row,
      profile,
      savedProfile,
      sessionAllergens,
      profileVersion: row.profile_version,
      safetyHold: Boolean(row.safety_hold),
      lines: JSON.parse(row.cart) as Line[],
      challenge: JSON.parse(row.confirmation ?? "null") as Confirmation | null,
      context: JSON.parse(row.conversation ?? "{}") as Conversation,
    };
  }
  async discoveryProfile() {
    const u = await this.read();
    if (u.safetyHold) throw new Problem("SAFETY_HOLD", hold);
    return u.profile;
  }

  // Commit safety changes independently of model and conversation writes.
  // A concurrent disclosure must be merged, never replaced by a stale read.
  private async guard(values: string[], mode: "hold" | "resolve" | "disclose") {
    const parsed = allergen
      .array()
      .min(mode === "hold" ? 0 : 1)
      .parse(values);
    // A confirmation for an older question must not lift a newer hold.
    // On retry, still merge newly disclosed allergens conservatively.
    let confirmationVersion = this.expectedProfileVersion;
    for (;;) {
      const u = await this.read();
      confirmationVersion ??= u.profileVersion;
      const allergens = [...new Set([...u.sessionAllergens, ...parsed])];
      const paused =
        mode === "hold" ||
        (u.safetyHold &&
          (mode !== "resolve" || confirmationVersion !== u.profileVersion));
      if (
        await this.db.run(
          "UPDATE users SET session_allergens=?, safety_hold=?, profile_version=profile_version+1, version=version+1, confirmation=NULL, conversation=NULL WHERE id=? AND version=?",
          JSON.stringify(allergens),
          Number(paused),
          this.id,
          u.version,
        )
      )
        return;
    }
  }
  disclose(values: string[]) {
    return this.guard(values, "disclose");
  }
  holdSafety(values: string[] = []) {
    return this.guard(values, "hold");
  }
  resolveSafety(values: string[]) {
    return this.guard(values, "resolve");
  }

  async saveContext(state: Conversation, version: number) {
    if (
      !(await this.db.run(
        "UPDATE users SET conversation=?,version=version+1 WHERE id=? AND version=?",
        JSON.stringify(state),
        this.id,
        version,
      ))
    )
      throw stale();
  }
  async profile(p: Profile) {
    const u = await this.read();
    if (
      this.expectedProfileVersion != null &&
      this.expectedProfileVersion !== u.profileVersion
    )
      throw stale();
    // Saving a restriction already enforced by a disclosure must remain
    // possible while a customer removes a flagged line. New conflicts fail.
    this.quote(
      {
        ...p,
        allergens: p.allergens.filter((a) => !u.sessionAllergens.includes(a)),
      },
      u.lines,
      u.revision,
    );
    if (
      !(await this.db.run(
        "UPDATE users SET profile=?,profile_version=profile_version+1,revision=revision+1,version=version+1,confirmation=NULL,conversation=NULL WHERE id=? AND version=?",
        JSON.stringify(p),
        this.id,
        u.version,
      ))
    )
      throw stale();
    return p;
  }
  quote(p: Profile, lines: Line[], revision: number): Cart {
    return this.price(p, lines, revision);
  }

  // Only cart inspection and quantity reductions can display a conflicting
  // line. All positive changes, previews and submissions use strict pricing.
  private price(
    p: Profile,
    lines: Line[],
    revision: number,
    warnings?: string[],
  ): Cart {
    const r = lines.length
      ? kitchen(food(lines[0].dish_id).restaurant_id)
      : null;
    const t = r ? travel(p, r) : 0;
    let total = 0,
      eta = 0;
    const items = lines.map(({ dish_id, quantity: qty }) => {
      const d = food(dish_id);
      if (!r || d.restaurant_id !== r.id)
        throw new Problem(
          "MIXED",
          "One restaurant per order. Clear your cart to change restaurants.",
        );
      try {
        check(p, r, d);
      } catch (e) {
        const warnable =
          e instanceof Problem &&
          (e.code === "ALLERGEN" ||
            e.code === "CLOSED" ||
            e.code === "OUT_OF_STOCK");
        if (!warnings || !warnable) throw e;
        warnings.push(
          e.message +
            (e.code === "ALLERGEN"
              ? " Remove it before checkout."
              : " Remove it or wait until it reopens before checkout."),
        );
      }
      const subtotal = d.price * quantity.parse(qty);
      total += subtotal;
      eta = Math.max(eta, d.prep_minutes + t);
      return { ...d, quantity: qty, subtotal, eta_minutes: d.prep_minutes + t };
    });
    if (total > p.budget)
      throw new Problem(
        "BUDGET",
        "₹" +
          total +
          " exceeds your ₹" +
          p.budget +
          " budget. " +
          (total > 2000 ? "Orders above ₹2,000 need two approvals. " : "") +
          "Reduce the quantity or change your saved budget.",
      );
    return cart.parse({
      restaurant: r,
      ...(warnings?.length ? { warnings } : {}),
      items,
      total,
      eta_minutes: eta,
      revision,
      budget: p.budget,
      currency: "INR",
      city: p.city,
      address: p.address,
      high_value: total > 2000,
    });
  }
  async view() {
    const u = await this.read();
    const c = this.price(
      u.profile,
      u.lines,
      u.revision,
      u.safetyHold ? [hold] : [],
    );
    return { ...c, profileVersion: u.profileVersion };
  }
  async edit(
    change: (lines: Line[]) => Line[],
    expected?: number,
    remember = true,
    receipt?: ReceiptKey,
  ): Promise<Cart> {
    const u = await this.read();
    if (receipt) {
      const replay = await this.lookup(receipt);
      if (replay) return replay;
    }
    if (expected != null && expected !== u.revision) throw stale();
    if (
      this.expectedProfileVersion != null &&
      this.expectedProfileVersion !== u.profileVersion
    )
      throw stale();
    const lines = change(structuredClone(u.lines));
    if (new Set(lines.map((i) => i.dish_id)).size !== lines.length)
      throw new Problem("DUPLICATE", "Combine quantities for each dish.");
    const reduction = lines.every((line) =>
      u.lines.some(
        (before) =>
          before.dish_id === line.dish_id && before.quantity >= line.quantity,
      ),
    );
    if (u.safetyHold && !reduction) throw new Problem("SAFETY_HOLD", hold);
    const result = {
      ...this.price(
        u.profile,
        lines,
        u.revision + 1,
        reduction ? (u.safetyHold ? [hold] : []) : undefined,
      ),
      profileVersion: u.profileVersion,
    };
    const write: Statement = [
      "UPDATE users SET cart=?,confirmation=NULL,revision=revision+1,version=version+1,conversation=? WHERE id=? AND version=?",
      JSON.stringify(lines),
      JSON.stringify({
        ...u.context,
        undo: remember
          ? { revision: u.revision + 1, lines: u.lines, scope: this.undoScope }
          : undefined,
      }),
      this.id,
      u.version,
    ];
    if (receipt) {
      // Reserve only if our snapshot is current. The token must match this
      // transaction, so another request with the same key cannot apply twice.
      const attempt = crypto.randomUUID();
      write[0] +=
        " AND EXISTS (SELECT 1 FROM cart_receipts WHERE owner=? AND action='increment' AND request_id=? AND attempt=?)";
      write.push(this.id, receipt.key, attempt);
      const [, changed] = await this.db.batch([
        [
          "INSERT INTO cart_receipts(owner,action,request_id,payload,receipt,attempt) SELECT id,'increment',?,?,?,? FROM users WHERE id=? AND version=? ON CONFLICT(owner,action,request_id) DO NOTHING",
          receipt.key,
          receipt.payload,
          JSON.stringify(result),
          attempt,
          this.id,
          u.version,
        ],
        write,
      ]);
      if (!changed) {
        const replay = await this.lookup(receipt);
        if (replay) return replay;
        throw stale();
      }
    } else if (!(await this.db.run(...write))) throw stale();
    return result;
  }
  private async lookup(operation: ReceiptKey) {
    const previous = await this.db.first<{ payload: string; receipt: string }>(
      "SELECT payload,receipt FROM cart_receipts WHERE owner=? AND action='increment' AND request_id=?",
      this.id,
      operation.key,
    );
    if (!previous) return;
    if (previous.payload !== operation.payload)
      throw new Problem(
        "KEY_REUSED",
        "This operation key already belongs to a different cart change.",
        409,
      );
    return cart.parse(JSON.parse(previous.receipt));
  }
  add(id: string, qty: number, rid?: string, expected?: number, key?: string) {
    const operation = key
      ? { key, payload: JSON.stringify([id, qty, rid, expected]) }
      : undefined;
    return this.edit(
      (lines) => {
        if (rid && food(id).restaurant_id !== rid)
          throw new Problem(
            "MISMATCH",
            "Dish belongs to a different restaurant.",
          );
        quantity.parse(qty);
        const line = lines.find((l) => l.dish_id === id);
        if (line) line.quantity += qty;
        else lines.push({ dish_id: id, quantity: qty });
        return lines;
      },
      expected,
      true,
      operation,
    );
  }
  async preview(ack?: string, expected?: number): Promise<Preview> {
    const u = await this.read();
    if (u.safetyHold) throw new Problem("SAFETY_HOLD", hold);
    const c = {
      ...this.quote(u.profile, u.lines, u.revision),
      profileVersion: u.profileVersion,
    };
    if (!c.items.length) throw new Problem("EMPTY", "Your cart is empty.");
    if (expected != null && expected !== c.revision) throw stale();
    if (ack) {
      await this.validate(ack, c, u.challenge);
      if (!c.high_value || u.challenge?.second) throw stale();
    }
    const id = secret(),
      expires = Date.now() + 300000;
    const challenge: Confirmation = {
      hash: await digest(id),
      expires,
      revision: c.revision,
      snapshot: JSON.stringify(c),
      second: !!ack,
    };
    if (
      !(await this.db.run(
        "UPDATE users SET confirmation=?,version=version+1 WHERE id=? AND version=?",
        JSON.stringify(challenge),
        this.id,
        u.version,
      ))
    )
      throw stale();
    return {
      ...c,
      confirmation_id: id,
      expires_at: new Date(expires).toISOString(),
      requires_extra_confirmation: c.high_value && !ack,
    };
  }
  async validate(id: string, c: Cart, ch: Confirmation | null) {
    if (
      !ch ||
      ch.hash !== (await digest(id)) ||
      ch.revision !== c.revision ||
      ch.expires <= Date.now() ||
      JSON.stringify(c) !== ch.snapshot
    )
      throw new Problem(
        "CONFIRMATION",
        "Invalid or expired confirmation. Preview the cart again.",
        409,
      );
  }
  async place(id: string) {
    const u = await this.read();
    if (u.safetyHold) throw new Problem("SAFETY_HOLD", hold);
    const c = {
      ...this.quote(u.profile, u.lines, u.revision),
      profileVersion: u.profileVersion,
    };
    await this.validate(id, c, u.challenge);
    if (c.high_value && !u.challenge?.second)
      throw new Problem(
        "CONFIRM_AGAIN",
        "Ask again above ₹2,000. Call preview_order with acknowledge_high_value set to the first ID after approval.",
        409,
      );
    const row = {
      id: crypto.randomUUID(),
      created: Date.now(),
      snapshot: JSON.stringify(c),
      cancelled: 0,
    };
    // Compare and swap inside one batch. Only a winning insert can clear this cart.
    const [created] = await this.db.batch([
      [
        "INSERT INTO orders(id,owner,created,snapshot) SELECT ?,id,?,? FROM users WHERE id=? AND version=? AND json_extract(confirmation,'$.expires')>?",
        row.id,
        row.created,
        row.snapshot,
        this.id,
        u.version,
        row.created,
      ],
      [
        "UPDATE users SET cart='[]',revision=revision+1,version=version+1,confirmation=NULL,conversation=NULL WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND owner=?)",
        this.id,
        u.version,
        row.id,
        this.id,
      ],
    ]);
    if (!created) throw stale();
    return simulate(row);
  }
  async orders() {
    return (
      await this.db.all<History>(
        "SELECT id,created,snapshot,cancelled FROM orders WHERE owner=? ORDER BY created DESC LIMIT 50",
        this.id,
      )
    ).map((r) => simulate(r));
  }
  async track(id: string) {
    const row = await this.db.first<History>(
      "SELECT id,created,snapshot,cancelled FROM orders WHERE id=? AND owner=?",
      id,
      this.id,
    );
    if (!row) throw new Problem("NOT_FOUND", "Order not found.", 404);
    return simulate(row);
  }
  async cancel(id: string) {
    await this.track(id);
    if (
      !(await this.db.run(
        "UPDATE orders SET cancelled=1 WHERE id=? AND owner=? AND cancelled=0 AND created>?",
        id,
        this.id,
        Date.now() - stepMs * 2,
      ))
    )
      throw new Problem(
        "CANCEL",
        "Only placed or accepted orders can be cancelled.",
        409,
      );
    return this.track(id);
  }
}
