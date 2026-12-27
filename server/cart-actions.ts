import { z } from "zod";
import {
  check,
  conflicts,
  dietOk,
  dishes,
  food,
  kitchen,
} from "./catalogue.ts";
import { line, Problem, type Line, type Cart } from "./model.ts";
import { countToken, numeric } from "./understanding.ts";
import { rankDishesFuzzy } from "./fuzzy.ts";
function formatAddress(address: string, city: string) {
  return address.toLowerCase().includes(city.toLowerCase())
    ? address
    : address + ", " + city;
}
import type { Shop } from "./commerce.ts";
import type { McpSession } from "./mcp.ts";
import type { Profile } from "./model.ts";

const action = z.object({
  id: z.string(),
  qty: z.int().min(1).max(99).optional(),
});
const position = ["first", "second", "third", "fourth", "fifth", "sixth"];
const splitCount = new RegExp(
  "^(" + countToken + ")\\s+(?:of\\s+)?(?:the\\s+)?(.+)$",
);
const canon = (v: string) =>
  v.toLowerCase().trim().replace(/\s+/g, " ").replace(/s$/, "");
function resolve(
  raw: string,
  pool: string[],
  visible: string[],
  byName: boolean,
  profile?: Profile,
  cartRestaurantId?: string,
) {
  let name = raw
    .replace(/^the /, "")
    .replace(/\s+(?:from|to|in|into)\s+(?:my |the )?(?:cart|basket)$/, "")
    .trim();
  let qty;
  const m = splitCount.exec(name);
  if (m) {
    qty = numeric(m[1]);
    name = m[2];
  }
  const target = name.replace(/ one$/, "").trim();
  // Support "add to cart", "add it", "add this", "add that" when options are visible
  if (
    visible.length > 0 &&
    /^(?:it|this|that|to (?:my |the )?(?:cart|basket)|in (?:my |the )?(?:cart|basket))?$/.test(
      target,
    )
  ) {
    return action.safeParse({ id: visible[0], qty });
  }
  const ordinal = position.indexOf(target);
  const number = target.match(
    /^(?:(?:option|item|number|#)\s*)?(\d+)(?:st|nd|rd|th)?$/,
  );
  let id;
  if (ordinal !== -1 || number)
    id = visible[ordinal !== -1 ? ordinal : Number(number![1]) - 1];
  else if (byName) {
    const exactIds = pool.filter((id) => canon(food(id).name) === canon(name));
    if (exactIds.length === 1) {
      id = exactIds[0];
    } else {
      const safePool = exactIds.length
        ? exactIds
        : pool;
      const filterSafe = (ids: string[]) =>
        ids.filter((cid) => {
          const d = food(cid);
          const r = kitchen(d.restaurant_id);
          if (!r.is_open) return false;
          if (profile) {
            if (!dietOk(d, profile.diet)) return false;
            if (conflicts(d, profile.allergens)) return false;
            if (d.price > profile.budget) return false;
          }
          return true;
        });
      // Prefer currently visible matches, then same-restaurant matches, then safe open pool
      const visRanked = rankDishesFuzzy(
        name,
        visible.map((vid) => food(vid)),
        3,
      );
      if (visRanked.length && visRanked[0].score >= 0.68) {
        id = visRanked[0].dish.id;
      } else {
        const eligible = filterSafe(safePool);
        const sameRest = cartRestaurantId
          ? eligible.filter((eid) => food(eid).restaurant_id === cartRestaurantId)
          : [];
        const searchList = sameRest.length ? sameRest : eligible.length ? eligible : safePool;
        const ranked = rankDishesFuzzy(
          name,
          searchList.map((sid) => food(sid)),
          3,
        );
        if (ranked.length && ranked[0].score >= 0.68) id = ranked[0].dish.id;
      }
    }
  }
  return action.safeParse({ id, qty });
}
const clarify = (text: string) => ({
  kind: "clarify",
  text: text + " Nothing changed.",
});
export function cartSummary(c: Cart, q: string) {
  const wantsBudget = /budget|remaining|left|afford|spend|balance/.test(q);
  const wantsAddress = /address|deliver(?:y|ing)? to|where/.test(q);
  const wantsEta = /time|eta|when|how long|arrive|reach/.test(q);
  const wantsRestaurant = /restaurant|kitchen|from/.test(q);
  if (!c.items.length) {
    if (/telugu|[\u0c00-\u0c7f]/.test(q)) return "మీ కార్ట్ ఖాళీగా ఉంది.";
    const parts = ["Your cart is empty."];
    if (wantsBudget)
      parts.push(
        "Your saved budget is ₹" +
          c.budget +
          ", and you have spent ₹0, so the full ₹" +
          c.budget +
          " is still left to spend.",
      );
    if (wantsAddress)
      parts.push(
        "Delivery address is " + formatAddress(c.address, c.city) + ".",
      );
    return parts.join("\n");
  }
  const lines = c.items
    .map((i) => i.quantity + " × " + i.name + " at ₹" + i.price)
    .join("\n");
  let text = lines + "\nTotal ₹" + c.total;
  if (/telugu|[\u0c00-\u0c7f]/.test(q))
    text =
      "మీ కార్ట్‌లో ఉన్నవి\n" +
      c.items
        .map((i) => i.quantity + " × " + i.name + " ఒక్కొక్కటి ₹" + i.price)
        .join("\n") +
      "\nమొత్తం ₹" +
      c.total;
  if (/hindi|[\u0900-\u097f]/.test(q))
    text =
      "आपके कार्ट में\n" +
      c.items
        .map((i) => i.quantity + " × " + i.name + " प्रति आइटम ₹" + i.price)
        .join("\n") +
      "\nकुल ₹" +
      c.total;
  if (wantsRestaurant && c.restaurant)
    text += "\nOrdering from " + c.restaurant.name + ".";
  if (wantsEta)
    text += "\nEstimated delivery in " + c.eta_minutes + " minutes.";
  if (wantsAddress)
    text += "\nDelivery to " + formatAddress(c.address, c.city) + ".";
  if (wantsBudget) {
    const left = c.budget - c.total;
    if (left >= 0) {
      text +=
        "\n₹" +
        left +
        " left from ₹" +
        c.budget +
        ". You’ve spent ₹" +
        c.total +
        " so far.";
    } else {
      text +=
        "\n₹" +
        left +
        " left from ₹" +
        c.budget +
        ". You’re ₹" +
        Math.abs(left) +
        " over your saved budget.";
    }
    if (/another|one more|afford/.test(q) && c.items.length === 1) {
      const next = c.items[0];
      text +=
        " Another " +
        next.name +
        " at ₹" +
        next.price +
        (next.price <= left
          ? " fits (₹" + (left - next.price) + " would remain)."
          : " exceeds this budget by ₹" + (next.price - left) + ".");
    }
  }
  return text + (c.warnings?.length ? "\n" + c.warnings.join("\n") : "");
}
export function hypothetical(c: Cart, q: string) {
  const named = c.items.filter((d) => q.includes(d.name.toLowerCase()));
  const d =
    named.length === 1 ? named[0] : c.items.length === 1 ? c.items[0] : null;
  const token = q.match(new RegExp("\\b(" + countToken + ")\\b"))?.[1];
  const qty = token ? numeric(token) : 1;
  if (!d || !Number.isInteger(qty) || qty < 1 || qty > 99)
    return "Which dish and how many portions should I price? Your cart is unchanged.";
  const total = (/add|another|more/.test(q) ? c.total : 0) + d.price * qty;
  return (
    "That would cost ₹" +
    total +
    (total > c.budget ? ", over your ₹" + c.budget + " budget" : "") +
    ". Your cart is unchanged."
  );
}
export async function changeLines(
  shop: Shop,
  u: Awaited<ReturnType<Shop["read"]>>,
  edit: { verb: string; target: string },
  visible: string[],
  limits: any,
  mcpClient?: McpSession,
) {
  const { verb } = edit;
  let raw = edit.target
    .trim()
    .replace(/\bform\b/g, "from")
    .replace(/\s+(?:from|to|in|into)\s+(?:my |the )?(?:cart|basket)$/, "")
    .replace(/^(?:to|in|into)\s+(?:my |the )?(?:cart|basket)$/, "it")
    .replace(/ please$/, "");
  const adding = verb === "add";
  const cartIds = u.lines.map((l) => l.dish_id);
  const cartRestaurantId = cartIds.length
    ? food(cartIds[0]).restaurant_id
    : undefined;
  const names = adding
    ? dishes
        .filter((d) => kitchen(d.restaurant_id).city === u.profile.city)
        .map((d) => d.id)
    : cartIds;
  const all =
    adding &&
    /^(?:one |1 )?(?:of )?(?:each|all|every)(?: one| item| option| dish)?(?: of them)?$/.test(
      raw,
    );
  const noRef = clarify(
    "Which dish? Choose a visible option or give its full name.",
  );
  const whole = verb === "remove" && /^all (?:of )?/.test(raw);
  if (whole) raw = raw.replace(/^all (?:of )?/, "");
  let selected: z.infer<typeof action>[] = [];
  if (verb === "set") {
    const m = raw.match(/^(.+) to (\w+)$/);
    const list = m
      ? resolve(m[1], names, cartIds, true).data?.id
      : cartIds.length === 1
        ? cartIds[0]
        : undefined;
    const id = action.safeParse({ id: list, qty: numeric(m ? m[2] : raw) });
    if (!id.success)
      return clarify(
        "Please specify one cart item and a whole quantity from 1 to 99.",
      );
    selected = [id.data];
  } else if (all) selected = visible.map((id) => ({ id, qty: 1 }));
  else {
    for (const part of raw.split(/\s+and\s+|,\s*/)) {
      if (/^(?:zero\b|0\s|[-+]\d|\d+\.\d)/.test(part.trim()))
        return clarify("Use a positive whole quantity from 1 to 99.");
      // Guard against ambiguous single-word prefixes like "add 2 masala" (could be Masala Dosa or Masala Chai)
      const bareName = part
        .trim()
        .replace(/^(?:a|an|the|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+/i, "")
        .trim()
        .toLowerCase();
      if (
        adding &&
        bareName.length >= 3 &&
        !/^(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th|cheapest|one|that|this|it)$/i.test(bareName) &&
        bareName.split(/\s+/).length === 1
      ) {
        const distinctNames = new Set(
          names
            .filter((id) => food(id).name.toLowerCase().includes(bareName))
            .map((id) => food(id).name.replace(/\s*\([^)]+\)\s*$/, "").toLowerCase()),
        );
        if (distinctNames.size >= 2 && distinctNames.has(bareName) === false) {
          const sample = [...distinctNames].slice(0, 3).map((s) => s.replace(/\b\w/g, (c) => c.toUpperCase())).join(" or ");
          return clarify(`Multiple dishes match “${bareName}” (${sample}). Which one did you want?`);
        }
      }
      const parsed = resolve(
        part,
        names,
        adding ? visible : cartIds,
        true,
        adding ? u.profile : undefined,
        adding ? cartRestaurantId : undefined,
      );
      if (!parsed.success) {
        if (adding && !visible.length && u.sessionAllergens.length)
          return clarify(
            "Earlier choices are unavailable with your allergy restrictions (" +
              u.sessionAllergens.join(", ").replaceAll("_", " ") +
              "). Search again.",
          );
        if (/^(?:zero\b|0\s|[-+]\d|\d+\.\d)/.test(part))
          return clarify("Use a positive whole quantity from 1 to 99.");
        return noRef;
      }
      selected.push(parsed.data);
    }
  }
  if (
    !selected.length ||
    new Set(selected.map((d) => d.id)).size !== selected.length
  )
    return noRef;
  const changes: Line[] = adding ? [] : structuredClone(u.lines);
  const targets = selected.map((s) => food(s.id));
  for (const { id, qty } of selected) {
    const d = food(id);
    if (adding) {
      try {
        check(u.profile, kitchen(d.restaurant_id), d);
      } catch (e) {
        if (
          e instanceof Problem &&
          (e.code === "CLOSED" || e.code === "OUT_OF_STOCK")
        ) {
          return {
            kind: "clarify",
            text: e.message + " Your cart is unchanged.",
          };
        }
        throw e;
      }
      if (
        limits?.unsupported_diet ||
        conflicts(d, limits?.exclude_allergens ?? []) ||
        (limits?.diet && !dietOk(d, limits.diet)) ||
        (limits?.max_spice != null && d.spice_level > limits.max_spice) ||
        (limits?.min_spice != null && d.spice_level < limits.min_spice) ||
        (limits?.max_price != null && d.price > limits.max_price) ||
        limits?.exclude?.some((t) => d.name.toLowerCase().includes(t))
      ) {
        if (limits?.max_price != null && d.price > limits.max_price) {
          return clarify(
            `${d.name} costs ₹${d.price}, which exceeds your active ₹${limits.max_price} limit. Say “increase budget” or pick an option under ₹${limits.max_price}.`,
          );
        }
        return clarify(
          d.name + " conflicts with your latest search restrictions.",
        );
      }
      changes.push({ dish_id: id, quantity: qty ?? 1 });
    } else {
      const l = changes.find((l) => l.dish_id === id)!;
      if (verb === "set") l.quantity = qty!;
      else {
        if (whole && qty != null) return noRef;
        if (!whole && qty == null && l.quantity > 1)
          return clarify(
            "Remove how many " +
              d.name +
              " portions? Say a quantity or “remove all " +
              d.name +
              "”.",
          );
        const n = qty ?? l.quantity;
        if (n > l.quantity)
          return clarify(
            "Only " +
              l.quantity +
              " × " +
              d.name +
              " in your cart. Choose a smaller quantity.",
          );
        l.quantity -= n;
      }
    }
  }
  if (adding && new Set(targets.map((t) => t.restaurant_id)).size !== 1)
    return clarify("One restaurant per order. Which kitchen should I use?");
  if (
    adding &&
    cartIds.length &&
    food(cartIds[0]).restaurant_id !== targets[0].restaurant_id
  ) {
    const proposed = shop.quote(
      u.profile,
      z.array(line).parse(changes),
      u.revision,
    );
    return {
      kind: "switch",
      text: "These items come from another restaurant. Review the replacement before switching.",
      swap: {
        ...targets[0],
        name:
          proposed.items.length === 1 && proposed.items[0].quantity === 1
            ? targets[0].name
            : proposed.items.map((x) => x.quantity + " × " + x.name).join(", "),
        price: proposed.total,
        restaurant: proposed.restaurant!.name,
        lines: changes,
      },
    };
  }
  const nextLines = (() => {
    if (!adding) return changes.filter((l) => l.quantity);
    const merged = structuredClone(u.lines);
    for (const item of changes) {
      const row = merged.find((l) => l.dish_id === item.dish_id);
      if (!row) merged.push(item);
      else if (row.quantity + item.quantity > 99)
        throw new Problem(
          "QUANTITY",
          "Choose at most 99 portions of each dish.",
        );
      else row.quantity += item.quantity;
    }
    return merged;
  })();
  const cart = mcpClient
    ? await mcpClient.call("update_cart", {
        items: nextLines,
        revision: u.revision,
      })
    : await shop.edit(() => nextLines, u.revision);
  const detailLines = selected.map(({ id, qty }) => {
    const d = food(id);
    const n = qty ?? 1;
    return `Added ${n} × ${d.name} at ₹${d.price} each`;
  });
  return {
    kind: "edit",
    cart,
    text: adding
      ? `${detailLines.join("\n")}.\nCart subtotal: ₹${cart.total}. Say “place order” to review or “undo” to reverse.`
      : `${targets.map((d) => d.name).join(", ")} · Cart updated to ₹${cart.total}. Say “undo” to reverse.`,
  };
}
