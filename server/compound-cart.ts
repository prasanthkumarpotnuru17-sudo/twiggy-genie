import {
  check,
  conflicts,
  dietOk,
  dishes,
  food,
  kitchen,
  restaurants,
} from "./catalogue.ts";
import { rankDishesFuzzy, spellCorrectText } from "./fuzzy.ts";
import { numeric, countToken } from "./understanding.ts";
import type { Shop } from "./commerce.ts";
import type { McpSession } from "./mcp.ts";
import type { Dish, Line } from "./model.ts";

type ActionClause = {
  verb: "add" | "remove";
  qty: number;
  rawDish: string;
};

const leadingQtyRe = new RegExp(`^(${countToken})\\s+(?:of\\s+)?(?:the\\s+)?(.+)$`, "i");
const trailingQtyRe = new RegExp(`^(.+?)\\s+(${countToken})$`, "i");

function parseQtyAndDish(raw: string): { qty: number; dish: string } {
  let clean = raw
    .trim()
    .replace(/^(?:please |the |my )/i, "")
    .replace(/\s+(?:from|to|in|into)\s+(?:my |the )?(?:cart|basket)$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();
  const lead = leadingQtyRe.exec(clean);
  if (lead) {
    const q = numeric(lead[1].toLowerCase());
    if (Number.isInteger(q) && q >= 1 && q <= 99)
      return { qty: q, dish: lead[2].trim() };
  }
  const trail = trailingQtyRe.exec(clean);
  if (trail) {
    const q = numeric(trail[2].toLowerCase());
    if (Number.isInteger(q) && q >= 1 && q <= 99)
      return { qty: q, dish: trail[1].trim() };
  }
  return { qty: 1, dish: clean };
}

export function parseCompoundCart(q: string): ActionClause[] | null {
  const norm = q
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^(?:(?:hi|hello|hey|ok|okay|please|pls|genie|bro|hey genie)[,!\s]+)+/i, "")
    .replace(/\bform\b/g, "from")
    .replace(/[.!?]+$/, "")
    .trim();
  // Require at least two verb clauses ("remove ... and add ..." or "add ... and remove ...")
  const parts = norm.split(/\s*(?:,\s*(?:and\s+)?|\s+and\s+)\s*/i);
  if (parts.length < 2) return null;
  const clauses: ActionClause[] = [];
  for (const p of parts) {
    const m = p.match(/^(?:please\s+)?(add|remove|delete|drop)\s+(.+)$/i);
    if (!m) return null;
    const verb: "add" | "remove" = m[1].toLowerCase() === "add" ? "add" : "remove";
    const { qty, dish } = parseQtyAndDish(m[2]);
    if (!dish) return null;
    clauses.push({ verb, qty, rawDish: dish });
  }
  return clauses.length >= 2 ? clauses : null;
}

// Strict token-level check prevents "chicken fried rice" from matching "hyderabadi chicken biryani"
function matchesAllMeaningfulTokens(query: string, dishName: string): boolean {
  const corrected = spellCorrectText(query).corrected.toLowerCase();
  const nameLower = dishName.toLowerCase();
  const tokens = corrected
    .split(/[^a-z0-9]+/)
    .filter(
      (t) =>
        t.length >= 3 &&
        !["the", "and", "for", "with", "from", "cart", "combo", "regular", "large", "special", "check"].includes(t),
    );
  if (!tokens.length) return false;
  return tokens.every((t) => {
    if (nameLower.includes(t)) return true;
    // Allow close typo per token (e.g. "biryni" -> "biryani", "doza" -> "dosa")
    return rankDishesFuzzy(t, [{ id: "D0000", restaurant_id: "R001", name: dishName, veg_type: "veg", jain_friendly: false, spice_level: 1, allergens: [], price: 1, prep_minutes: 1, rating: 1 } as Dish], 1).length > 0;
  });
}

export async function runCompoundCart(
  shop: Shop,
  u: Awaited<ReturnType<Shop["read"]>>,
  clauses: ActionClause[],
  mcpClient?: McpSession,
) {
  const lines: Line[] = structuredClone(u.lines);
  const actionsDone: string[] = [];
  const errors: string[] = [];

  // Process removals first so a single-restaurant cart can be freed before adding a new kitchen.
  const ordered = [
    ...clauses.filter((c) => c.verb === "remove"),
    ...clauses.filter((c) => c.verb === "add"),
  ];

  const cityOpenDishes = dishes.filter((d) => {
    const r = kitchen(d.restaurant_id);
    return (
      r.city === u.profile.city &&
      r.is_open &&
      dietOk(d, u.profile.diet) &&
      !conflicts(d, u.profile.allergens)
    );
  });

  for (const c of ordered) {
    if (c.verb === "remove") {
      if (!lines.length) {
        errors.push(`Your cart has no “${c.rawDish}” to remove.`);
        continue;
      }
      const ranked = rankDishesFuzzy(
        c.rawDish,
        lines.map((l) => food(l.dish_id)),
        3,
      );
      if (!ranked.length || ranked[0].score < 0.65) {
        errors.push(`Couldn’t find “${c.rawDish}” in your cart.`);
        continue;
      }
      const targetId = ranked[0].dish.id;
      const idx = lines.findIndex((l) => l.dish_id === targetId);
      if (idx === -1) continue;
      if (lines[idx].quantity <= c.qty) {
        actionsDone.push(`Removed ${lines[idx].quantity} × ${food(targetId).name}`);
        lines.splice(idx, 1);
      } else {
        lines[idx].quantity -= c.qty;
        actionsDone.push(`Removed ${c.qty} × ${food(targetId).name}`);
      }
    } else {
      // Fix common typo "check biryani" -> "chicken biryani"
      const fixedDish = c.rawDish
        .replace(/\bcheck\s+biryani\b/i, "chicken biryani")
        .replace(/\bchiken\b/i, "chicken");
      const cartRestId = lines.length ? food(lines[0].dish_id).restaurant_id : undefined;

      // Require key dish words (like "fried rice") to actually exist before fuzzy fallback
      const mustHaveFriedRice = /\bfried\s+rice\b/i.test(fixedDish);
      const strictPool = mustHaveFriedRice
        ? cityOpenDishes.filter((d) => /fried\s+rice/i.test(d.name))
        : cityOpenDishes;

      if (!strictPool.length) {
        errors.push(
          `No open restaurant in ${u.profile.city} currently serves “${fixedDish}” matching your diet and allergy settings.`,
        );
        continue;
      }

      const sameRest = cartRestId
        ? strictPool.filter((d) => d.restaurant_id === cartRestId)
        : [];
      const ranked = rankDishesFuzzy(
        fixedDish,
        sameRest.length ? sameRest : strictPool,
        5,
      );
      const best = ranked[0];
      if (!best || best.score < 0.65) {
        errors.push(`Couldn’t find “${fixedDish}” in ${u.profile.city}.`);
        continue;
      }
      const d = best.dish;
      // Check compatibility with remaining lines' restaurant
      if (cartRestId && d.restaurant_id !== cartRestId) {
        const curName = kitchen(cartRestId).name;
        const newName = kitchen(d.restaurant_id).name;
        const remText = lines
          .map((l) => `${l.quantity} × ${food(l.dish_id).name}`)
          .join(", ");
        errors.push(
          `${d.name} is at ${newName}, while your cart still has ${remText} from ${curName}. Orders are from one restaurant at a time — remove all items from ${curName} or say “replace cart with ${c.qty} ${d.name}”.`,
        );
        continue;
      }
      try {
        check(u.profile, kitchen(d.restaurant_id), d);
      } catch (e: any) {
        errors.push(e.message);
        continue;
      }
      const existing = lines.find((l) => l.dish_id === d.id);
      if (existing) existing.quantity += c.qty;
      else lines.push({ dish_id: d.id, quantity: c.qty });
      actionsDone.push(
        `Added ${c.qty} × ${d.name} (${kitchen(d.restaurant_id).name})`,
      );
    }
  }

  // Only commit when at least one action succeeded cleanly (all removals/adds validated)
  if (!actionsDone.length) {
    return {
      kind: "clarify",
      text: errors.join(" ") + " Your cart is unchanged.",
      cart: mcpClient ? await mcpClient.call("view_cart", {}) : await shop.view(),
    };
  }

  let cart;
  try {
    cart = mcpClient
      ? await mcpClient.call("update_cart", {
          items: lines,
          revision: u.revision,
        })
      : await shop.edit(() => lines, u.revision);
  } catch (e: any) {
    return {
      kind: "clarify",
      text: (e.message || "Unable to update cart.") + " Your cart is unchanged.",
      cart: mcpClient ? await mcpClient.call("view_cart", {}) : await shop.view(),
    };
  }

  const msg =
    actionsDone.join(" · ") +
    (errors.length ? "\nNote: " + errors.join(" ") : "") +
    `\nCart total ₹${cart.total}. Say “undo” to reverse.`;
  return {
    kind: "edit",
    text: msg,
    cart,
  };
}

export function getCitySafeDishes(u: Awaited<ReturnType<Shop["read"]>>) {
  return dishes
    .filter((d) => {
      const r = kitchen(d.restaurant_id);
      return (
        r.city === u.profile.city &&
        r.is_open &&
        dietOk(d, u.profile.diet) &&
        !conflicts(d, u.profile.allergens)
      );
    })
    .map((d) => ({
      dish: d,
      restaurant: restaurants.find((r) => r.id === d.restaurant_id)!,
    }));
}

export { matchesAllMeaningfulTokens };
