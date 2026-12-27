import { z } from "zod";
import type { Shop } from "./commerce.ts";
import { connect, type Trace as McpTrace } from "./mcp.ts";
import { dishes, food, kitchen, conflicts } from "./catalogue.ts";
import { Problem } from "./model.ts";
import { understand } from "./understanding.ts";
import { cartSummary, changeLines, hypothetical } from "./cart-actions.ts";
import { discover } from "./discovery.ts";
import { respond, type ModelConfig } from "./language.ts";
import {
  formatAddress,
  isNegatedAction,
  parseAutoRule,
  pickSafeCandidate,
  placeCurrentCart,
  planWithOllama,
  type AutoPlan,
} from "./autopilot.ts";
import { rankDishesFuzzy, spellCorrectText } from "./fuzzy.ts";
import { getMLMetrics, predictIntentML } from "./ml-engine.ts";
import { restaurants, travel } from "./catalogue.ts";
import {
  getCitySafeDishes,
  parseCompoundCart,
  runCompoundCart,
} from "./compound-cart.ts";
import {
  getAgentModelConfig,
  runThinkingAgent,
  type SlotState,
} from "./think-agent.ts";
import { buildAuthoritativeContext } from "./context-builder.ts";
import {
  sharedOrchestrator,
  type AIOrchestrator,
  type ImageAttachment,
} from "./ai-orchestrator.ts";
import { getCurrentMealContext } from "./meal-time.ts";
import { checkRestaurantAvailability } from "./availability.ts";
export type { ModelConfig };
export const turnSchema = z.strictObject({
  text: z.string().trim().min(1).max(600),
  conversationId: z.uuid().optional(),
  viewId: z.uuid().optional(),
  revision: z.int().nonnegative().optional(),
  profileVersion: z.int().nonnegative().optional(),
  timeZone: z.string().min(2).max(64).optional(),
  image: z
    .strictObject({
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
      base64: z.string().min(16).max(3_200_000),
    })
    .optional(),
  // Legacy optional flags retained for backwards compatibility with automated eval harnesses;
  // customer UI no longer exposes provider/mode controls.
  autoOrder: z.boolean().optional(),
  thinkingMode: z.boolean().optional(),
});
type Meta = Omit<z.infer<typeof turnSchema>, "text"> & {
  signal?: AbortSignal;
  now?: Date;
  orchestrator?: AIOrchestrator;
  stream?: boolean;
  onChunk?: (chunk: string) => void;
  onTrace?: (event: { name: string; summary: string; status?: "success" | "failed"; ms?: number }) => void;
};
type Scope = {
  view?: {
    id: string;
    owner: string;
    conversationId: string;
    ids: string[];
    profileVersion: number;
    expires: number;
  };
  filters?: Record<string, unknown>;
  history?: { role: string; content: string }[];
  pending?: {
    action: string;
    revision: number;
    expires: number;
    confirmationId?: string;
  };
  slots?: SlotState;
  lastReadRevision?: number;
};
const caution =
  "Confirm ingredients with the restaurant. I can’t guarantee against cross-contact.";
const hold =
  "Orders and new items are paused. Which allergens should I protect against? Enter “Confirm allergies: ” followed by every allergen. If an ingredient is not listed on the menu, check directly with the restaurant.";
const listNames = (items: string[]) =>
  items.map((x) => x.replaceAll("_", " ")).join(", ");
function foodFacts(
  q: string,
  u: Awaited<ReturnType<Shop["read"]>>,
  avoid: string[],
) {
  const menu = dishes.filter(
    (d) => kitchen(d.restaurant_id).city === u.profile.city,
  );
  const named = menu.filter((d) => q.includes(d.name.toLowerCase()));
  const targets = named.length ? named : u.lines.map((l) => food(l.dish_id));
  const seenFact = new Set<string>();
  const uniqueTargets = targets.filter((d) => {
    const key = d.name.toLowerCase() + "|" + d.allergens.slice().sort().join(",");
    if (seenFact.has(key)) return false;
    seenFact.add(key);
    return true;
  });
  return uniqueTargets
    .map((d) => {
      const hit = conflicts(d, [
        ...new Set([...u.profile.allergens, ...avoid]),
      ] as typeof u.profile.allergens);
      return (
        d.name +
        " lists " +
        (listNames(d.allergens) || "no declared allergens") +
        "." +
        (hit
          ? " Avoid this dish because of " + hit.replace("_", " ") + "."
          : avoid.length
            ? " The menu does not list " + listNames(avoid) + " for this dish."
            : "")
      );
    })
    .join("\n");
}
export async function chat(
  shop: Shop,
  text: string,
  model?: ModelConfig,
  meta: Meta = {},
) {
  type TraceEntry = {
    name: string;
    summary: string;
    status?: "success" | "failed";
    ms?: number;
    via?: "mcp" | "local";
    count?: number;
  };
  const trace: TraceEntry[] = [];
  const pushTrace = (entry: TraceEntry) => {
    const prev = trace.at(-1);
    if (
      entry.name === "get_menu" &&
      entry.via === "mcp" &&
      entry.status === "success" &&
      prev &&
      prev.name === "get_menu" &&
      prev.via === "mcp" &&
      prev.status === "success"
    ) {
      prev.count = (prev.count ?? 1) + 1;
      prev.ms = (prev.ms ?? 0) + (entry.ms ?? 0);
      prev.summary = `${prev.count} restaurant menus checked`;
      meta.onTrace?.(prev);
      return;
    }
    trace.push(entry);
    meta.onTrace?.(entry);
  };
  const mcpSession = await connect(shop, (ev: McpTrace) => {
    pushTrace({
      name: ev.name,
      summary: ev.summary,
      status: ev.status ?? "success",
      ms: ev.ms,
      via: "mcp",
    });
  });
  try {
  const q = text.toLowerCase().replace(/[’‘]/g, "'").trim();
  const orchestrator = meta.orchestrator ?? sharedOrchestrator;
  const mealNow = getCurrentMealContext(meta.now, meta.timeZone);
  const qSpell = spellCorrectText(q);
  if (qSpell.changed)
    pushTrace({ name: "fuzzy_spell_correct", summary: qSpell.corrected.slice(0, 60), status: "success", via: "local" });
  const ml = predictIntentML(qSpell.corrected);
  pushTrace({
    name: "ml_intent_ensemble",
    summary: `${ml.intent} (${Math.round(ml.confidence * 100)}% · ML:${ml.mlIntent} / DL:${ml.dlIntent})`,
    status: "success",
    via: "local",
  });
  console.info(
    JSON.stringify({
      event: "ml_intent",
      intent: ml.intent,
      confidence: ml.confidence,
      ml: ml.mlIntent,
      dl: ml.dlIntent,
      spellFixed: qSpell.changed,
      ms: ml.ms,
    }),
  );
  const plan = understand(q),
    p = plan.protection;
  const has = (what: (typeof plan.acts)[number]) => plan.acts.includes(what);
  const cid = meta.conversationId ?? "internal";
  shop.undoScope = cid;
  shop.expectedProfileVersion = meta.profileVersion;
  // Safety disclosures take effect before model inference, cart reads or pending confirmations.
  if (p.explicit) {
    if (p.uncertain) await shop.holdSafety(p.values);
    else if (p.confirmation) await shop.resolveSafety(p.values);
    else await shop.disclose(p.values);
    const updated = await shop.read(),
      cart = await mcpSession.call("view_cart", {});
    const info = foodFacts(q, updated, p.values);
    const protection = updated.sessionAllergens.length
      ? "I’m avoiding " +
        listNames(updated.sessionAllergens) +
        " in this session. You can save these restrictions in Profile."
      : "";
    return {
      kind: "safety",
      text: [
        protection,
        updated.safetyHold ? hold : info,
        cart.warnings?.join(" "),
        caution,
      ]
        .filter(Boolean)
        .join("\n"),
      cart,
      safetyChanged: true,
      profileVersion: updated.profileVersion,
      sessionAllergens: updated.sessionAllergens,
    };
  }
  const u = await shop.read();
  const state: any = u.context;
  const scopes: Record<string, Scope> = state.scopes ?? {};
  const ctx: Scope = scopes[cid] ?? {};
  const pending = ctx.pending;
  delete ctx.pending;
  const cart = await mcpSession.call("view_cart", {});
  const finish = async (r: any, latest = false) => {
    meta.signal?.throwIfAborted();
    const latestUser = latest ? await shop.read() : u;
    const targetState: any = latest ? latestUser.context : state;
    const targetScopes: Record<string, Scope> = targetState.scopes ?? {};
    if (r.kind === "search") {
      const view = {
        id: crypto.randomUUID(),
        owner: u.id,
        conversationId: cid,
        ids: r.options.map((d) => d.id),
        profileVersion: latestUser.profileVersion,
        expires: Date.now() + 10 * 60_000,
      };
      // Attach immutable recommendation reference metadata to every displayed option.
      r.options = r.options.map((d: any, idx: number) => ({
        ...d,
        position: idx + 1,
        dish_id: d.id,
        restaurant_id: d.restaurant_id,
        displayed_price: d.price,
        recommendation_message_id: view.id,
        available: d.available !== false,
      }));
      ctx.view = view;
      ctx.filters = r.filters;
      r.viewId = view.id;
    }
    ctx.lastReadRevision = latestUser.revision;
    if (r.kind !== "general") delete ctx.history;
    if (r.kind === "general" || r.kind === "orders" || r.kind === "capability")
      delete ctx.filters;
    // Bound per-owner context. Eviction causes clarification, never another scope's selection.
    delete targetScopes[cid];
    targetState.scopes = {
      ...Object.fromEntries(Object.entries(targetScopes).slice(-11)),
      [cid]: ctx,
    };
    await shop.saveContext(targetState, latestUser.version);
    return { ...r, trace, profileVersion: latestUser.profileVersion };
  };
  const say = (kind: string, message: string, extra = {}, latest = false) =>
    finish({ kind, text: message, ...extra }, latest);
  const needsClarification = (message: string) =>
    say("clarify", message + " Your cart is unchanged.");
  const stale = () => {
    throw new Problem(
      "STALE",
      "Your cart or preferences changed. Review the latest cart before trying again.",
      409,
    );
  };
  const fresh = () => {
    meta.signal?.throwIfAborted();
    if (
      (meta.revision != null && meta.revision !== u.revision) ||
      (meta.profileVersion != null && meta.profileVersion !== u.profileVersion)
    )
      stale();
  };
  const write = (r: any) => ({ ...r, trace, profileVersion: u.profileVersion });
  const view = ctx.view;
  const visible =
    view &&
    view.owner === u.id &&
    view.conversationId === cid &&
    view.profileVersion === u.profileVersion &&
    view.expires > Date.now() &&
    (!meta.conversationId || meta.viewId === view.id)
      ? view.ids
      : [];
  const confirmed = (action: string) =>
    pending?.action === action &&
    pending.revision === u.revision &&
    pending.expires > Date.now();
  const confirm = (action: string) => {
    ctx.pending = { action, revision: u.revision, expires: Date.now() + 90000 };
  };
  // Handle short replies to pending confirmation prompts ("confirm", "cofirm", "yes", "ok", "no")
  if (pending && pending.expires > Date.now() && pending.revision === u.revision) {
    const isYes =
      /^(?:confirm|cofirm|confrim|confrm|yes|yep|yeah|ok|okay|sure|proceed|go ahead|do it|confirm clear(?: cart)?|confirm undo|confirm order)[.! ]*$/i.test(
        q,
      );
    const isNo = /^(?:no|nope|cancel|never mind|keep(?: it| cart)?|stop)[.! ]*$/i.test(
      q,
    );
    if (isNo) {
      return say("clarify", "Cancelled. Your cart is unchanged.", { cart });
    }
    if (isYes) {
      if (pending.action === "clear cart") {
        const cleared = await mcpSession.call("update_cart", {
          items: [],
          revision: u.revision,
        });
        return say("edit", "Your cart is empty. Say “undo” to restore it.", { cart: cleared }, true);
      }
      if (pending.action === "undo") {
        const last = state.undo;
        if (!last || last.revision !== u.revision)
          return needsClarification("There is no current edit to undo.");
        const restored = await shop.edit(() => last.lines, u.revision, false);
        pushTrace({ name: "update_cart", summary: `undo -> ₹${restored.total}`, status: "success", via: "local" });
        return say("undo", "I restored the previous cart. Total ₹" + restored.total + ".", { cart: restored }, true);
      }
      if (pending.action === "high_value_order" && pending.confirmationId) {
        const result = await placeCurrentCart(shop, u, pending.confirmationId, () => {}, mcpSession);
        return say(result.kind, result.text, result, true);
      }
    } else if (!/^clear\b|^undo\b/.test(q)) {
      // Preserve pending confirmation across unrelated short typos
      ctx.pending = pending;
    }
  }
  if (
    (p.allergy ||
      (p.values.length &&
        (has("cart") || /^(?:is|are|does|do)\b.*\bfree\b/.test(q))) ||
      (p.safeQuestion &&
        (!p.negative ||
          has("cart") ||
          /safe|guarantee|cross.contact/.test(q)))) &&
    (/allerg|ingredient|contain|safe|guarantee|cross.contact/.test(q) ||
      p.values.length)
  ) {
    return say(
      "safety",
      [
        has("cart") ? cartSummary(cart, q) : "",
        foodFacts(q, u, p.values),
        caution,
        plan.calculation,
      ]
        .filter(Boolean)
        .join("\n"),
      { cart },
    );
  }
  if (has("math"))
    return say(
      "math",
      [has("cart") ? cartSummary(cart, q) : "", plan.calculation]
        .filter(Boolean)
        .join("\n"),
      has("cart") ? { cart } : {},
    );
  if (plan.date)
    return say(
      "clarify",
      "Is " +
        plan.date +
        " a delivery date? I can only handle immediate demo orders.",
    );
  if (has("hypothetical")) return say("hypothetical", hypothetical(cart, q));
  if (has("undo") || has("clear")) {
    fresh();
    const undo = has("undo");
    const action = undo ? "undo" : "clear cart";
    const explicit = q.startsWith("confirm ");
    if (explicit && !confirmed(action))
      return needsClarification("There is no current request to confirm.");
    if (undo) {
      const last = state.undo;
      if (
        !last ||
        last.revision !== u.revision ||
        (last.scope && last.scope !== cid)
      )
        return needsClarification(
          "There is no reversible edit from this chat.",
        );
      if (
        !explicit &&
        ctx.lastReadRevision === u.revision &&
        /that|only asked/.test(q)
      ) {
        confirm(action);
        const old =
          last.lines
            .map((l) => l.quantity + " × " + food(l.dish_id).name)
            .join(", ") || "an empty cart";
        return needsClarification(
          "Your previous question did not edit anything. Restore " +
            old +
            "? Say “confirm undo” to reverse the last cart change.",
        );
      }
      const restored = await shop.edit(() => last.lines, u.revision, false);
      return write({
        kind: "undo",
        cart: restored,
        text: "I restored the previous cart. Total ₹" + restored.total + ".",
      });
    }
    if (!cart.items.length)
      return say("cart", "Your cart is already empty.", { cart });
    if (!explicit) {
      confirm(action);
      return needsClarification(
        "Clear the entire ₹" +
          cart.total +
          " cart? Say “confirm clear cart” to proceed.",
      );
    }
    return write({
      kind: "edit",
      cart: await mcpSession.call("update_cart", {
        items: [],
        revision: u.revision,
      }),
      text: "Your cart is empty. Say “undo” to restore it.",
    });
  }
  if (
    has("orders") &&
    !(
      has("review") &&
      !/\b(?:cancel|track|where|history|status|show|list)\b/.test(q)
    ) &&
    !(
      has("cart") &&
      cart.items.length > 0 &&
      /\b(?:how long|when|eta|take|arrive|reach)\b/.test(q) &&
      !/\b(?:placed|previous|last|history|status|track|cancel)\b/.test(q)
    )
  ) {
    const { orders } = await mcpSession.call("list_orders", {});
    if (!orders.length) return say("orders", "No orders yet.");
    const cancel =
      /\bcancel\b/.test(q) && !/(?:do not|don't|never|not) .*cancel/.test(q);
    const active = orders.filter((o) =>
      ["PLACED", "ACCEPTED"].includes(o.status),
    );
    const ref = q.match(/\b[a-f\d]{8}(?:-[a-f\d-]{27})?\b/)?.[0];
    const matches = ref
      ? orders.filter((o) => o.order_id.startsWith(ref))
      : orders;
    const label = (o: (typeof orders)[number]) =>
      "Order " +
      o.order_id.slice(0, 8) +
      " · ₹" +
      o.total +
      " · " +
      o.status.replaceAll("_", " ");
    if (ref && matches.length !== 1)
      return say(
        "orders",
        "Please check the order number in Orders. I couldn’t match that reference.",
      );
    if (cancel && !ref && active.length > 1)
      return say(
        "orders",
        "Which order would you like to cancel? " +
          active.map(label).join(", ") +
          ". Choose it in Orders and confirm the cancellation.",
        { ordersOpen: true },
      );
    const o = ref
      ? matches[0]
      : cancel && active.length === 1
        ? active[0]
        : orders[0];
    const eligible = active.includes(o);
    if (meta.autoOrder && cancel && eligible) {
      const cancelled = await mcpSession.call("cancel_order", {
        order_id: o.order_id,
      });
      return say(
        "orders",
        "Done! Cancelled demo order " +
          cancelled.order_id.slice(0, 8) +
          " · ₹" +
          cancelled.total +
          ". Status: " +
          cancelled.status +
          ".",
        { ordersOpen: true, ordersChanged: true },
        true,
      );
    }
    return say(
      "orders",
      label(o) +
        ". " +
        (cancel
          ? eligible
            ? "Select this order in Orders, tap Cancel order and confirm. No cancellation has happened yet."
            : "This order can no longer be cancelled."
          : "Open Orders for the details."),
      { ordersOpen: cancel && eligible },
    );
  }
  const runAutoPlan = async (autoPlan: AutoPlan) => {
    fresh();
    if (autoPlan.action === "place_order") {
      const ackId =
        pending?.action === "high_value_order" &&
        pending.revision === u.revision &&
        pending.expires > Date.now()
          ? pending.confirmationId
          : undefined;
      const result = await placeCurrentCart(shop, u, ackId, (confirmationId) => {
        ctx.pending = {
          action: "high_value_order",
          revision: u.revision,
          expires: Date.now() + 5 * 60_000,
          confirmationId,
        };
      }, mcpSession);
      return say(result.kind, result.text, result, true);
    }
    if (u.safetyHold) return say("safety", hold, { cart });
    const avoid = p.negative ? p.values : [];
    const pick = await pickSafeCandidate(
      shop,
      u,
      text,
      autoPlan,
      visible,
      ctx.filters,
      avoid,
      mcpSession,
    );
    if (!pick)
      return say(
        "clarify",
        "I couldn’t find an available dish in " +
          u.profile.city +
          " matching your request, diet, allergies and ₹" +
          u.profile.budget +
          " budget. Try relaxing a filter or increasing your budget in Profile.",
        { cart },
      );
    const { dish: chosen, restaurant: restName } = pick;
    const replaceRestaurant = /\b(?:replace|switch|instead|swap)\b/i.test(q);
    if (
      cart.restaurant &&
      cart.restaurant.id !== chosen.restaurant_id &&
      !replaceRestaurant
    ) {
      return say(
        "swap",
        "Your cart currently has items from " +
          cart.restaurant.name +
          " (₹" +
          cart.total +
          "). Replace it with " +
          autoPlan.quantity +
          " × " +
          chosen.name +
          " from " +
          restName +
          "?",
        {
          cart,
          swap: {
            ...chosen,
            restaurant: restName,
            lines: [{ dish_id: chosen.id, quantity: autoPlan.quantity }],
          },
        },
      );
    }
    let updatedCart;
    if (
      cart.restaurant &&
      cart.restaurant.id !== chosen.restaurant_id &&
      replaceRestaurant
    ) {
      updatedCart = await mcpSession.call("update_cart", {
        items: [{ dish_id: chosen.id, quantity: autoPlan.quantity }],
        revision: u.revision,
      });
    } else {
      updatedCart = await mcpSession.call("add_to_cart", {
        dish_id: chosen.id,
        quantity: autoPlan.quantity,
        restaurant_id: chosen.restaurant_id,
        revision: u.revision,
      });
    }
    if (autoPlan.action === "add") {
      const cardLine = updatedCart.items.find((i) => i.id === chosen.id);
      const cardOption = {
        ...chosen,
        restaurant: restName,
        eta_minutes: cardLine?.eta_minutes ?? updatedCart.eta_minutes,
      };
      return say(
        "edit",
        "Added " +
          autoPlan.quantity +
          " × " +
          chosen.name +
          " from " +
          restName +
          " · Cart total ₹" +
          updatedCart.total +
          ". Say “place order” whenever you’re ready, or “undo” to reverse.",
        { cart: updatedCart, options: [cardOption] },
        true,
      );
    }
    const freshUser = await shop.read();
    const placed = await placeCurrentCart(
      shop,
      freshUser,
      undefined,
      (confirmationId) => {
        ctx.pending = {
          action: "high_value_order",
          revision: freshUser.revision,
          expires: Date.now() + 5 * 60_000,
          confirmationId,
        };
      },
      mcpSession,
    );
    if (placed.kind === "order") {
      return say(
        "order",
        "Picked " +
          autoPlan.quantity +
          " × " +
          chosen.name +
          " from " +
          restName +
          ".\n" +
          placed.text,
        placed,
        true,
      );
    }
    return say(placed.kind, placed.text, placed, true);
  };
  // Compound dish + confirm order (e.g. "add 3 chicken biryani and confirm my order", "3 chicken biryani and confirm my order")
  const dishAndConfirm =
    !isNegatedAction(q) &&
    qSpell.corrected.match(
      /^(?:(?:hi|hello|hey|please|pls)[,!\s]+)*(?:(?:add|order|get me|buy)\s+)?(.+?)\s+(?:and\s+)(?:confirm|place|submit|complete|check ?out)(?:\s+(?:my|the))?\s*order[.! ]*$/i,
    );
  if (dishAndConfirm) {
    const rawPart = dishAndConfirm[1].trim();
    const qtyM = rawPart.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(.+)$/i);
    const parsedQty = qtyM ? Number(qtyM[1]) || ["zero","one","two","three","four","five","six","seven","eight","nine","ten"].indexOf(qtyM[1].toLowerCase()) : 1;
    const qty = Number.isInteger(parsedQty) && parsedQty >= 1 && parsedQty <= 10 ? parsedQty : 1;
    const dishQuery = qtyM ? qtyM[2].trim() : rawPart;
    const pick = await pickSafeCandidate(
      shop,
      u,
      dishQuery,
      { action: "order", query: dishQuery, quantity: qty, max_price: null, max_eta: null },
      visible,
      ctx.filters,
      p.negative ? p.values : [],
      mcpSession,
    );
    if (!pick) {
      return say(
        "clarify",
        `I couldn’t find an available “${dishQuery}” in ${u.profile.city} matching your diet, allergies and ₹${u.profile.budget} budget.`,
        { cart },
      );
    }
    const { dish: chosen, restaurant: restName } = pick;
    const sameRest = !u.lines.length || food(u.lines[0].dish_id).restaurant_id === chosen.restaurant_id;
    const updatedCart = sameRest
      ? await mcpSession.call("add_to_cart", {
          dish_id: chosen.id,
          quantity: qty,
          restaurant_id: chosen.restaurant_id,
          revision: u.revision,
        })
      : await mcpSession.call("update_cart", {
          items: [{ dish_id: chosen.id, quantity: qty }],
          revision: u.revision,
        });
    if (meta.autoOrder) {
      const freshUser = await shop.read();
      const placed = await placeCurrentCart(shop, freshUser, undefined, (confirmationId) => {
        ctx.pending = {
          action: "high_value_order",
          revision: freshUser.revision,
          expires: Date.now() + 5 * 60_000,
          confirmationId,
        };
      }, mcpSession);
      return say(
        placed.kind,
        placed.kind === "order"
          ? `Added ${qty} × ${chosen.name} from ${restName}.\n` + placed.text
          : placed.text,
        placed,
        true,
      );
    }
    return say(
      "review",
      `Added ${qty} × ${chosen.name} from ${restName} (total ₹${updatedCart.total}). Review your cart and confirm the demo order.`,
      { cart: updatedCart, open: true },
      true,
    );
  }
  // Quantity correction ("i said 2", "i said 2 l", "i meant 2 large", "add 2" when 1 dish is in cart)
  const qtyFix = q.match(
    /^(?:no[, ]+)?(?:i said|i meant|make it|change to|set to|not \d+[, ]+)\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s+(?:l|large|reg|regular|spl|special|combo|more|only|please|pls))?[.! ]*$/i,
  );
  if (qtyFix && cart.items.length === 1) {
    const rawN = qtyFix[1].toLowerCase();
    const n = /^\d+$/.test(rawN)
      ? Number(rawN)
      : ["zero","one","two","three","four","five","six","seven","eight","nine","ten"].indexOf(rawN);
    if (Number.isInteger(n) && n >= 1 && n <= 99) {
      fresh();
      const item = cart.items[0];
      const updated = await mcpSession.call("update_cart", {
        items: [{ dish_id: item.id, quantity: n }],
        revision: u.revision,
      });
      return say(
        "edit",
        `Got it! Updated ${item.name} to ${n} · Cart total ₹${updated.total}. Say “place order” when ready, or “undo” to reverse.`,
        { cart: updated },
        true,
      );
    }
  }
  const bareAddNum = q.match(/^add\s+(\d+)\s*[.!]?$/i);
  if (bareAddNum && cart.items.length === 1) {
    const n = Number(bareAddNum[1]);
    if (n >= 1 && n <= 99) {
      fresh();
      const item = cart.items[0];
      const updated = await mcpSession.call("update_cart", {
        items: [{ dish_id: item.id, quantity: n }],
        revision: u.revision,
      });
      return say(
        "edit",
        `Updated ${item.name} to ${n} · Cart total ₹${updated.total}. Say “place order” when ready, or “undo” to reverse.`,
        { cart: updated },
        true,
      );
    }
  }
  if (has("review")) {
    if (meta.autoOrder) {
      return await runAutoPlan({
        action: "place_order",
        query: "",
        quantity: 1,
        max_price: null,
        max_eta: null,
      });
    }
    if (!cart.items.length)
      return say(
        "cart",
        "Your cart is empty. Choose a dish in Explore to start.",
        { cart },
      );
    if (cart.warnings?.length)
      return say("safety", cart.warnings.join(" "), { cart, open: true });
    return say(
      "review",
      "Review your cart and confirm the demo order using the checkout button.",
      { cart, open: true },
    );
  }
  if (u.safetyHold && !has("cart") && plan.edit?.verb !== "remove")
    return say("safety", hold, { cart });
  // Compound multi-action cart edits (e.g. "remove 1 mutton biryani and add 2 chicken fried rice")
  const compoundClauses = !isNegatedAction(q) ? parseCompoundCart(q) : null;
  if (compoundClauses) {
    fresh();
    const res = await runCompoundCart(shop, u, compoundClauses, mcpSession);
    return say(res.kind, res.text, res, true);
  }
  // Exact price stats Q&A ("what was the minimum amount of biryani price?", "cheapest biryani price?")
  const priceStatMatch = qSpell.corrected.match(
    /\b(?:minimum|min|lowest|cheapest|maximum|max|highest|average|avg)\b.*\b(biryani|dosa|idli|paneer|chicken|mutton|egg|prawn|salad|pizza|brownie|rasmalai|gulab jamun|noodles|fried rice|curry|tikka|masala)\b/i,
  );
  if (
    priceStatMatch &&
    /\b(?:price|amount|cost|rate|how much|what (?:is|was))\b/i.test(qSpell.corrected)
  ) {
    const topic = priceStatMatch[1].toLowerCase();
    const all = getCitySafeDishes(u).filter(({ dish: d }) =>
      d.name.toLowerCase().includes(topic),
    );
    pushTrace({ name: "search_restaurants", summary: `price stats for ${topic} (${all.length})`, status: "success", via: "local" });
    if (!all.length)
      return say("search", `I couldn’t find any safe ${topic} dishes available in ${u.profile.city}.`, { options: [] });
    all.sort((a, b) => a.dish.price - b.dish.price);
    const prices = all.map((x) => x.dish.price);
    const min = prices[0];
    const max = prices.at(-1)!;
    const avg = Math.round(prices.reduce((s, v) => s + v, 0) / prices.length);
    const cheapestAt = [...new Set(all.filter((x) => x.dish.price === min).map((x) => `${x.restaurant.name} (${x.dish.name})`))].slice(0, 4);
    const opts = all.slice(0, 6).map(({ dish: d, restaurant: r }) => ({
      ...d,
      restaurant: r.name,
      eta_minutes: d.prep_minutes + travel(u.profile, r),
    }));
    return say(
      "search",
      `In ${u.profile.city}, ${topic} prices range from ₹${min} to ₹${max} (average ₹${avg}) across ${all.length} options.\nCheapest (₹${min}): ${cheapestAt.join(" · ")}.`,
      { options: opts, filters: { topic: [topic] } },
    );
  }
  // Cross-restaurant comparison ("compare all the biryani from different restaurant")
  if (
    /\bcompare\b/i.test(qSpell.corrected) &&
    /\b(restaurant|different|all|biryani|dosa|idli|paneer|chicken|mutton|egg|prawn|salad|pizza|brownie|rasmalai|gulab jamun|curry|masala)\b/i.test(
      qSpell.corrected,
    )
  ) {
    const topicMatch = qSpell.corrected.match(
      /\b(biryani|dosa|idli|paneer|chicken|mutton|egg|prawn|salad|pizza|brownie|rasmalai|gulab jamun|noodles|fried rice|curry|tikka|masala)\b/i,
    );
    const topic =
      topicMatch?.[1]?.toLowerCase() ??
      ((ctx.filters as any)?.topic?.[0] as string | undefined) ??
      "biryani";
    const matching = getCitySafeDishes(u).filter(({ dish: d }) =>
      d.name.toLowerCase().includes(topic),
    );
    pushTrace({ name: "search_restaurants", summary: `compare ${topic} across restaurants`, status: "success", via: "local" });
    if (matching.length) {
      const byRest = new Map<string, { dish: (typeof matching)[number]["dish"]; restaurant: (typeof matching)[number]["restaurant"]; eta: number }>();
      for (const m of matching) {
        const eta = m.dish.prep_minutes + travel(u.profile, m.restaurant);
        const cur = byRest.get(m.restaurant.id);
        if (!cur || m.dish.price < cur.dish.price)
          byRest.set(m.restaurant.id, { ...m, eta });
      }
      const rows = [...byRest.values()].sort((a, b) => a.dish.price - b.dish.price);
      const fastest = [...rows].sort((a, b) => a.eta - b.eta)[0];
      const summary =
        `Here’s the cheapest ${topic} at each open restaurant in ${u.profile.city} (${rows.length} restaurants):\n` +
        rows
          .map(
            (r) =>
              `• ${r.restaurant.name} — ${r.dish.name} · ₹${r.dish.price} · ${r.eta} min · Spice ${r.dish.spice_level}/5 · ★${r.dish.rating}`,
          )
          .join("\n") +
        `\nLowest price: ₹${rows[0].dish.price} (${rows[0].restaurant.name}) · Fastest: ${fastest.eta} min (${fastest.restaurant.name}).`;
      const opts = rows.slice(0, 6).map((r) => ({
        ...r.dish,
        restaurant: r.restaurant.name,
        eta_minutes: r.eta,
      }));
      return say("search", summary, { options: opts, filters: { topic: [topic] } });
    }
  }
  // Follow-up: "from another restaurant" / "different restaurant" (NEVER places an order!)
  if (
    /\b(?:another|different|other)\s+(?:restaurant|kitchen|place|shop)\b/i.test(qSpell.corrected) &&
    !/\b(?:order|buy|place)\b/i.test(qSpell.corrected)
  ) {
    const prevRests = new Set<string>(
      (visible ?? []).map((id) => food(id).restaurant_id),
    );
    if (cart.restaurant?.id) prevRests.add(cart.restaurant.id);
    const topicMatch = qSpell.corrected.match(
      /\b(biryani|dosa|idli|paneer|chicken|mutton|egg|prawn|salad|pizza|brownie|rasmalai|gulab jamun|noodles|fried rice|curry|tikka|masala|dessert)\b/i,
    );
    const topic =
      topicMatch?.[1]?.toLowerCase() ??
      ((ctx.filters as any)?.topic?.[0] as string | undefined) ??
      "";
    const pool = getCitySafeDishes(u).filter(
      ({ dish: d, restaurant: r }) =>
        !prevRests.has(r.id) &&
        (!topic || d.name.toLowerCase().includes(topic)),
    );
    pushTrace({
      name: "search_restaurants",
      summary: `different restaurant (${topic || "any"}, ${pool.length} found)`,
      status: "success",
      via: "local",
    });
    if (!pool.length) {
      return say(
        "search",
        `I couldn’t find another open restaurant in ${u.profile.city}${topic ? " serving " + topic : ""} besides the ones already shown.`,
        { options: [] },
      );
    }
    pool.sort((a, b) => a.dish.price - b.dish.price);
    const opts = pool.slice(0, 6).map(({ dish: d, restaurant: r }) => ({
      ...d,
      restaurant: r.name,
      eta_minutes: d.prep_minutes + travel(u.profile, r),
    }));
    const restNames = [...new Set(opts.map((o) => o.restaurant))].join(", ");
    return say(
      "search",
      `Here are ${topic || "options"} from different restaurants in ${u.profile.city} (${restNames}), sorted lowest price first:`,
      { options: opts, filters: topic ? { topic: [topic] } : {} },
    );
  }
  // G2 Preference memory: "order my usual" / "my usual"
  if (/\b(?:my usual|usual order|same as last time|reorder last|order again)\b/.test(qSpell.corrected)) {
    const { orders } = await mcpSession.call("list_orders", {});
    const prev = orders.find((o) => o.items.length > 0);
    if (!prev)
      return say("clarify", "You don’t have a past order yet. Tell me what you’re craving and I’ll find something great!");
    const summary = prev.items.map((i) => i.quantity + " × " + i.name).join(", ");
    if (meta.autoOrder && !isNegatedAction(q) && /\border|reorder|same\b/.test(qSpell.corrected)) {
      await mcpSession.call("update_cart", {
        items: prev.items.map((i) => ({ dish_id: i.id, quantity: i.quantity })),
        revision: u.revision,
      });
      const freshUser = await shop.read();
      const placed = await placeCurrentCart(shop, freshUser, undefined, (confirmationId) => {
        ctx.pending = {
          action: "high_value_order",
          revision: freshUser.revision,
          expires: Date.now() + 5 * 60_000,
          confirmationId,
        };
      }, mcpSession);
      return say(placed.kind, `Your usual from ${prev.restaurant?.name ?? "before"} (${summary}):\n` + placed.text, placed, true);
    }
    return say("clarify", `Your usual from ${prev.restaurant?.name ?? "before"} is ${summary} (₹${prev.total}). Say “order my usual” to reorder it.`, { cart });
  }
  if (meta.autoOrder && !isNegatedAction(q)) {
    const autoPlan = parseAutoRule(q, visible.length > 0);
    if (
      autoPlan &&
      (autoPlan.action === "order" ||
        autoPlan.action === "place_order" ||
        autoPlan.action === "add")
    ) {
      return await runAutoPlan(autoPlan);
    }
  }
  if (has("edit") && plan.edit) {
    fresh();
    if (u.safetyHold && plan.edit.verb !== "remove")
      return say("safety", hold, { cart });
    const r = await changeLines(shop, u, plan.edit, visible, ctx.filters, mcpSession);
    return r.kind === "edit" ? write(r) : finish(r);
  }
  if (has("cart")) {
    return say("cart", cartSummary(cart, q), { cart });
  }
  if (
    /\b(?:what(?:'s| is| was)|show|tell me|check)\b.*\b(?:my|our)\s+(?:profile|diet|allerg(?:y|ies)|restrictions?|city|location|preferences?)\b|\bam i\s+(?:veg|vegetarian|jain|eggetarian|non-?veg)\b|\bwhat allergies (?:are saved|do i have)\b/.test(
      q,
    )
  ) {
    const savedAllergens = u.savedProfile.allergens.length
      ? listNames(u.savedProfile.allergens)
      : "none";
    const activeOnly = u.sessionAllergens.filter(
      (a) => !u.savedProfile.allergens.includes(a),
    );
    const remaining = u.profile.budget - cart.total;
    return say(
      "profile",
      [
        "Here’s your current profile:",
        "City & address: " + formatAddress(u.profile.address, u.profile.city),
        "Diet: " + u.profile.diet,
        "Saved allergies: " + savedAllergens,
        activeOnly.length
          ? "Active session protections: " + listNames(activeOnly)
          : "",
        "Budget: ₹" +
          u.profile.budget +
          " (₹" +
          cart.total +
          " in cart, ₹" +
          remaining +
          " left)",
      ]
        .filter(Boolean)
        .join("\n"),
      { cart },
    );
  }
  if (/^\s*(?:hi|hello|namaste|hey)[!. ]*$/.test(q))
    return say("hello", "Hello! What would you like to explore today?");
  if (/^(stop|pause|quiet|बस|ఆపు)[!. ]*$/.test(q))
    return say("stop", "Stopped. Your cart is unchanged.");
  if (
    /\b(reminders?|what can (?:you|u) do|what (?:tasks?|things?|work)|how can you help|capabilities|features|weather|forecast|live news)\b|^set (?:an? )?alarm|^help[!.? ]*$/.test(
      qSpell.corrected,
    ) ||
    (ml.intent === "capability" && ml.confidence >= 0.72)
  ) {
    if (/weather|forecast|alarm|live news|reminders?/.test(qSpell.corrected)) {
      if (/weather|forecast/.test(qSpell.corrected)) {
        const { getCityWeather } = await import("./weather.ts");
        const w =
          process.env.DISABLE_LIVE_WEATHER === "1"
            ? null
            : await getCityWeather(u.profile.city);
        return say(
          "capability",
          w
            ? `Current weather in ${u.profile.city}: ${w.label} (from Open-Meteo). I factor weather into food recommendations alongside time of day, your diet, allergies, and budget.`
            : "Live weather is temporarily unavailable right now, so I’m recommending based on time of day, your diet, allergies, and budget. I also don’t have live news or reminder access.",
        );
      }
      return say(
        "capability",
        "I can find dishes, compare prices, check budgets/allergies, factor live weather into picks, and manage demo orders. I don’t have live news or reminder access.",
      );
    }
    return say(
      "capability",
      "Here’s what I can do for you across " +
        restaurants.length +
        " demo restaurants & " +
        dishes.length +
        " dishes:\n" +
        "• Time-aware recommendations for " +
        mealNow.mealLabel.toLowerCase() +
        " (and any dish you ask for explicitly)\n" +
        "• Search & availability (even with typos like “burgger” or “biryni”)\n" +
        "• Check ingredients, allergens, Jain/veg diets & spice levels\n" +
        "• Add, remove, update, compare & undo items in your cart\n" +
        "• Track your remaining budget, delivery ETA & profile\n" +
        "• Analyze food photos and support voice or text ordering seamlessly\n" +
        "Try: “suggest something to eat”, “add 2 veg biryani”, “what is my remaining budget”, or “something spicy under ₹300”.",
    );
  }
  // Availability question ("you have burgger?", "do you have biryani?", "is dosa available?")
  const availMatch =
    qSpell.corrected.match(
      /^(?:do |can |did )?(?:you|u) (?:have|got|sell|serve)\s+(.+?)\??$/i,
    ) ??
    qSpell.corrected.match(
      /^(?:is|are|got any|any)\s+(.+?)\s+(?:available|here|on the menu|left)\??$/i,
    );
  if (availMatch) {
    const queryRaw = availMatch[1]
      .replace(/\b(?:here|available|please|pls|any)\b/g, "")
      .trim();
    const cityDishes = dishes.filter((d) => {
      const r = restaurants.find((x) => x.id === d.restaurant_id);
      return (
        r &&
        r.city === u.profile.city &&
        r.is_open &&
        !conflicts(d, u.profile.allergens) &&
        (u.profile.diet === "nonveg" ||
          (u.profile.diet === "eggetarian"
            ? d.veg_type !== "nonveg"
            : d.veg_type === "veg" &&
              (u.profile.diet !== "jain" || d.jain_friendly)))
      );
    });
    const hits = rankDishesFuzzy(queryRaw, cityDishes, 6);
    if (hits.length) {
      const opts = hits.map(({ dish: d }) => {
        const r = restaurants.find((x) => x.id === d.restaurant_id)!;
        return {
          ...d,
          restaurant: r.name,
          eta_minutes: d.prep_minutes + travel(u.profile, r),
        };
      });
      return say(
        "search",
        "Yes! We have " +
          opts.length +
          " matching option" +
          (opts.length === 1 ? "" : "s") +
          " in " +
          u.profile.city +
          " for “" +
          queryRaw +
          "”" +
          (qSpell.changed ? " (spell-corrected)" : "") +
          ". Say “add to cart” or “order first” to pick one.",
        { options: opts, filters: { query: queryRaw } },
      );
    }
    return say(
      "search",
      "I couldn’t find any matching “" +
        queryRaw +
        "” available in " +
        u.profile.city +
        " with your current diet and allergy settings. Try Explore to browse all dishes.",
      { options: [], filters: { query: queryRaw } },
    );
  }
  if (/frustrat|fed up|keep (?:repeating|showing)|not listening/.test(q))
    return say(
      "clarify",
      "Sorry, that was frustrating. Would you like a different cuisine or a fresh search with a new budget?",
    );
  if (plan.edit && !has("edit"))
    return needsClarification(
      "I did not apply a conditional or ambiguous edit. Which items should I change?",
    );
  // Independent multimodal food identification: identifies food EVEN when all restaurants are closed,
  // then separately reports exact/similar catalogue matches and current opening status.
  if (meta.image && !u.safetyHold) {
    const authCtx = await buildAuthoritativeContext({
      shop,
      text,
      history: ctx.history ?? [],
      timeZone: meta.timeZone,
      now: meta.now,
      explicitDish: false,
      limit: 6,
      extraAvoidAllergens: p.negative ? p.values : [],
    });
    const visionResp = await orchestrator.generate({
      task: "multimodal",
      system:
        "You are a food photo identifier. First, inspect the photo carefully and return STRICT JSON only: " +
        '{"isFood":boolean,"dishName":string,"confidence":"high"|"medium"|"low","uncertain":boolean,"multipleDishes":boolean,"summary":string}. ' +
        "If blurry, ambiguous, or non-food, say so honestly with uncertain:true or isFood:false. Never invent restaurant availability or prices.",
      messages: [
        {
          role: "user",
          content: text || "Identify what food is shown in this photo.",
        },
      ],
      image: meta.image as ImageAttachment,
      jsonMode: true,
      maxTokens: 180,
      temperature: 0.1,
      signal: meta.signal,
    });
    let identified: any = null;
    if (visionResp) {
      try {
        identified = JSON.parse(visionResp.text);
      } catch {}
    }
    if (!identified) {
      const out = await orchestrator.orchestrateResponse({
        ctx: authCtx,
        image: meta.image as ImageAttachment,
        signal: meta.signal,
        stream: meta.stream,
        onChunk: meta.onChunk,
        userKey: u.id,
      });
      return say("search", out.text, {
        options: authCtx.rawRecommended.slice(0, 6),
        filters: { meal_period: authCtx.mealContext.mealPeriod },
        mealPeriod: authCtx.mealContext,
      });
    }
    pushTrace({
      name: "multimodal_identify",
      summary: `${visionResp!.provider} (${identified.isFood ? identified.dishName : "non-food"})`,
      status: "success",
      via: "local",
    });
    if (!identified.isFood) {
      const msg =
        "That doesn’t look like a food dish I can match on the menu. " +
        (identified.summary || "Try uploading a clear photo of a meal or tell me what you’re craving!");
      meta.onChunk?.(msg);
      return say("search", msg, { options: [], mealPeriod: authCtx.mealContext });
    }
    // Search exact & similar catalogue matches strictly against user's city/diet/allergy/budget.
    const budgetM = q.match(/(?:under|below|less than|within|max)\s*₹?\s*(\d{2,5})/i);
    const maxBudget = budgetM ? Math.min(Number(budgetM[1]), u.profile.budget) : u.profile.budget;
    const safePool = dishes.filter((d) => {
      const r = restaurants.find((x) => x.id === d.restaurant_id);
      if (!r || r.city !== u.profile.city) return false;
      if (d.price > maxBudget) return false;
      if (conflicts(d, u.profile.allergens)) return false;
      if (
        u.profile.diet === "veg"
          ? d.veg_type !== "veg"
          : u.profile.diet === "jain"
            ? d.veg_type !== "veg" || !d.jain_friendly
            : u.profile.diet === "eggetarian"
              ? d.veg_type === "nonveg"
              : false
      )
        return false;
      return true;
    });
    const fuzzyMatches = rankDishesFuzzy(String(identified.dishName || ""), safePool, 6);
    const openCatalogueMatches = fuzzyMatches
      .filter(({ dish: d }) => {
        const r = restaurants.find((x) => x.id === d.restaurant_id);
        return Boolean(r && checkRestaurantAvailability(r, { now: meta.now, timeZone: meta.timeZone }).available);
      })
      .slice(0, 4)
      .map(({ dish: d }) => {
        const r = restaurants.find((x) => x.id === d.restaurant_id)!;
        return { ...d, restaurant: r.name, eta_minutes: d.prep_minutes + travel(u.profile, r), available: true };
      });
    const lines = [
      `This looks like ${identified.dishName}${identified.uncertain ? " (low confidence — photo appears slightly unclear)" : ""}${identified.multipleDishes ? " (multiple dishes detected)" : ""}.`,
    ];
    if (identified.summary) lines.push(identified.summary);
    if (!authCtx.rawRecommended.length) {
      lines.push(
        authCtx.fallbackNote ||
          `All restaurants in ${u.profile.city} are currently closed, so I can’t add similar items right now.`,
      );
      const replyText = lines.join("\n");
      meta.onChunk?.(replyText);
      return say("search", replyText, {
        options: [],
        identifiedFood: identified.dishName,
        mealPeriod: authCtx.mealContext,
      });
    }
    const showOpts = openCatalogueMatches.length
      ? openCatalogueMatches
      : authCtx.rawRecommended.slice(0, 4);
    lines.push(
      openCatalogueMatches.length
        ? `Available similar options right now${budgetM ? ` under ₹${maxBudget}` : ""}:`
        : `I couldn’t find an exact match open right now, so here are close alternatives in ${u.profile.city}:`,
    );
    const replyText = lines.join("\n");
    meta.onChunk?.(replyText);
    return say("search", replyText, {
      options: showOpts,
      identifiedFood: identified.dishName,
      filters: {
        meal_period: authCtx.mealContext.mealPeriod,
        ...(budgetM ? { max_price: maxBudget } : {}),
      },
      mealPeriod: authCtx.mealContext,
    });
  }
  // Time-aware generic recommendations ("suggest something to eat", "what should I eat", "surprise me", etc.)
  const explicitDishMatch = qSpell.corrected.match(
    /\b(biryani|dosa|idli|pongal|upma|uttapam|paratha|poha|samosa|pakora|sandwich|roll|wrap|momos|chaat|paneer|chicken|mutton|egg|prawn|fish|noodles|fried rice|thali|dal|curry|tikka|rasmalai|gulab jamun|brownie|cake|kheer|ice cream|tea|chai|coffee|lassi|juice|salad|soup|pizza|burger)\b/i,
  );
  const explicitDishMention = Boolean(explicitDishMatch);
  const genericRecommendRe =
    /\b(?:suggest|recommend|what should i eat|what can i eat|what to eat|good to eat|something to eat|surprise me|ideas? for (?:me|you)|i(?:'m| am) hungry|what(?:'s| is) good (?:now|right now|today)|picks? for (?:breakfast|lunch|dinner|snacks?|late[- ]night)|breakfast picks?|lunch picks?|dinner picks?|evening snacks?|mid-?morning snack|late[- ]night (?:bites?|food|meals?))\b/i;
  const writing =
    /^(?:please )?(?:write|translate|explain|tell me a|code|compose|draft|summarize|rewrite)\b|birthday/.test(
      q,
    ) && !/^explain.*spice/.test(q);
  if (
    !writing &&
    !u.safetyHold &&
    genericRecommendRe.test(qSpell.corrected) &&
    !explicitDishMention &&
    !/\b(?:rupees?|rs\.?|hundred|thousand|under|below|between)\b|₹/i.test(qSpell.corrected)
  ) {
    const budgetM = q.match(/(?:under|below|less than|within|max)\s*₹?\s*(\d{2,5})/i);
    const etaM = q.match(/(?:in|under|within)\s*(\d{1,3})\s*(?:min|mins|minutes)/i);
    const authCtx = await buildAuthoritativeContext({
      shop,
      text,
      history: ctx.history ?? [],
      timeZone: meta.timeZone,
      now: meta.now,
      explicitDish: false,
      maxPrice: budgetM ? Number(budgetM[1]) : undefined,
      maxEta: etaM ? Number(etaM[1]) : undefined,
      limit: 6,
      extraAvoidAllergens: p.negative ? p.values : [],
    });
    const out = await orchestrator.orchestrateResponse({
      ctx: authCtx,
      signal: meta.signal,
      stream: meta.stream,
      onChunk: meta.onChunk,
      userKey: u.id,
    });
    pushTrace({
      name: "recommend_menu",
      summary: `${authCtx.mealContext.mealPeriod} · ${authCtx.rawRecommended.length} eligible`,
      status: "success",
      via: "local",
    });
    ctx.history = [
      ...(ctx.history ?? []),
      { role: "user", content: text },
      { role: "assistant", content: out.text.slice(0, 500) },
    ].slice(-6);
    return say("search", out.text, {
      options: authCtx.rawRecommended.slice(0, 6),
      filters: { meal_period: authCtx.mealContext.mealPeriod },
      mealPeriod: authCtx.mealContext,
    });
  }
  if (!writing) {
    const found = await discover(
      shop,
      text,
      ctx.filters,
      p.negative ? p.values : [],
      { now: meta.now, timeZone: meta.timeZone },
      mcpSession,
    );
    if (found) {
      return finish(found);
    }
  }
  if (meta.autoOrder && !writing && !isNegatedAction(q) && !u.safetyHold) {
    if (meta.thinkingMode === true && getAgentModelConfig(model)) {
      const thought = await runThinkingAgent({
        shop,
        text,
        history: ctx.history ?? [],
        slots: ctx.slots ?? {},
        autoOrder: true,
        negated: false,
        hostedModel: model,
        signal: meta.signal,
      });
      if (thought) {
        ctx.slots = thought.slots;
        ctx.history = [
          ...(ctx.history ?? []),
          { role: "user", content: text },
          { role: "assistant", content: thought.text.slice(0, 500) },
        ].slice(-8);
        for (const t of thought.trace) {
          if (!trace.some((x) => x.name === t.name && x.summary === t.summary))
            pushTrace({ ...t, status: "success", via: "mcp" });
        }
        return say(
          thought.kind,
          thought.text,
          {
            cart: thought.cart,
            ...(thought.options ? { options: thought.options } : {}),
            ...(thought.order ? { order: thought.order } : {}),
            ...(thought.ordersOpen ? { ordersOpen: true } : {}),
            ...(thought.ordersChanged ? { ordersChanged: true } : {}),
            ...(thought.open ? { open: true } : {}),
          },
          true,
        );
      }
    }
    const aiPlan = await planWithOllama(
      text,
      u.profile.city,
      cart.items.length > 0,
      meta.signal,
    );
    if (aiPlan) {
      if (aiPlan.action === "cancel_order") {
        const { orders } = await mcpSession.call("list_orders", {});
        const active = orders.filter((o) =>
          ["PLACED", "ACCEPTED"].includes(o.status),
        );
        if (active.length === 1) {
          const cancelled = await mcpSession.call("cancel_order", {
            order_id: active[0].order_id,
          });
          return say(
            "orders",
            "Done! Cancelled demo order " +
              cancelled.order_id.slice(0, 8) +
              " · ₹" +
              cancelled.total +
              ". Status: " +
              cancelled.status +
              ".",
            { ordersOpen: true, ordersChanged: true },
            true,
          );
        }
        return say(
          "orders",
          active.length
            ? "You have multiple active orders. Please specify which order ID to cancel in Orders."
            : "You have no active orders to cancel.",
          { ordersOpen: active.length > 0 },
        );
      }
      return await runAutoPlan(aiPlan);
    }
  }
  if ((p.negative && p.values.length) || p.allergy)
    return say(
      "safety",
      "Please set your allergens in Profile or specify a dish to check. " +
        caution,
    );
  if (
    /\b(cart|order|checkout|payment|menu|dish|food|restaurant|delivery|price|add|remove|pay|send|book|cancel|buy)\b/.test(
      q,
    ) &&
    !writing
  )
    return needsClarification(
      "I can only act on a specific demo menu request. Which dish or action do you mean?",
    );
  const follow =
    /^(?:and|also|what about|which of|where is it|why|tell me more|how about)\b/.test(
      q,
    );
  const history = follow && !writing ? (ctx.history ?? []) : [];
  if (writing) {
    const result = await respond(text, model, history, true, meta.signal);
    pushTrace({ name: "language_assistant", summary: result.kind, status: "success", via: "local" });
    return finish(result);
  }
  if (!writing && /^(?:wait what|huh|what\??|hmm+|um+|eh\??)[!.? ]*$/i.test(q)) {
    return needsClarification(
      "Could you clarify what you’d like me to do with the menu or your cart?",
    );
  }
  const authCtx = await buildAuthoritativeContext({
    shop,
    text,
    history,
    timeZone: meta.timeZone,
    now: meta.now,
    query: explicitDishMatch ? explicitDishMatch[1].toLowerCase() : undefined,
    explicitDish: explicitDishMention,
    limit: 6,
    extraAvoidAllergens: p.negative ? p.values : [],
  });
  const orchestrated = await orchestrator.orchestrateResponse({
    ctx: authCtx,
    signal: meta.signal,
    stream: meta.stream,
    onChunk: meta.onChunk,
    userKey: u.id,
  });
  pushTrace({
    name: "genie_orchestrator",
    summary: orchestrated.deterministicFallback
      ? `deterministic (${authCtx.mealContext.mealPeriod})`
      : `${orchestrated.providersUsed.join("→") || "assistant"} (${orchestrated.latencyMs}ms)`,
    status: "success",
    via: "local",
  });
  ctx.history = [
    ...history,
    { role: "user", content: text },
    { role: "assistant", content: orchestrated.text.slice(0, 500) },
  ].slice(-6);
  return finish({
    kind: explicitDishMention ? "search" : "general",
    text: orchestrated.text,
    ...(explicitDishMention
      ? {
          options: authCtx.rawRecommended.slice(0, 6),
          filters: {
            query: explicitDishMatch![1].toLowerCase(),
            meal_period: authCtx.mealContext.mealPeriod,
          },
        }
      : {}),
    mealPeriod: authCtx.mealContext,
  });
  } finally {
    await mcpSession.close();
  }
}
