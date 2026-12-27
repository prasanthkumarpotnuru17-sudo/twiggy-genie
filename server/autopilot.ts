import { z } from "zod";
import type { Shop } from "./commerce.ts";
import { tools, type McpSession } from "./mcp.ts";
import { dishes, restaurants, food } from "./catalogue.ts";
import { discover } from "./discovery.ts";
import { numeric } from "./understanding.ts";
import { rankDishesFuzzy, spellCorrectText } from "./fuzzy.ts";

const planSchema = z.object({
  action: z.enum(["order", "add", "place_order", "cancel_order", "none"]),
  query: z.string().max(80).default(""),
  quantity: z.int().min(1).max(10).default(1),
  max_price: z.int().positive().max(100000).nullable().default(null),
  max_eta: z.int().positive().max(180).nullable().default(null),
});

export type AutoPlan = z.infer<typeof planSchema>;

const ollamaSchema = {
  type: "object",
  properties: {
    action: {
      type: "string",
      enum: ["order", "add", "place_order", "cancel_order", "none"],
    },
    query: { type: "string" },
    quantity: { type: "integer" },
    max_price: { type: ["integer", "null"] },
    max_eta: { type: ["integer", "null"] },
  },
  required: ["action", "query", "quantity", "max_price", "max_eta"],
};

const orderVerbRe =
  /\b(?:order|buy|purchase|grab|get me|send me|bring me|deliver|arrange|book|checkout|check out|place (?:the |my |an? )?order|confirm (?:the |my )?order|go ahead and order|eat|craving)\b/i;
const placeOnlyRe =
  /^(?:please )?(?:(?:go ahead and |just |now )?(?:place|confirm|submit|complete|finish)(?: (?:the|my))? order|check ?out(?: now)?|order (?:it|this|that|now|everything|my cart)|buy (?:it|now)|pay now|yes,? (?:confirm|place|order)(?: (?:it|the order|over ₹?2,?000))?)[!. ]*$/i;
const browseOnlyRe =
  /^(?:please )?(?:just |only )?(?:show|find|list|browse|search|compare|suggest|recommend|what|which|when|where|who|why|how long|is there|are there|do you have|tell me|explain|how much|what's|whats)\b/i;
const cancelRe =
  /\bcancel\b/i;
const negatedOrderRe =
  /\b(?:do not|don't|dont|never|stop|won't|avoid|without|no)\s+(?:\w+\s+){0,2}(?:order|place|checkout|check out|buy|add|cancel)\b|\b(?:just|only) (?:show|list|browse|look|check|view)\b/i;
const addSuggestionRe =
  /^(?:please )?(?:add|put|include|throw in|pick|choose)\s+(.+?)[.!]?$/i;

export function formatAddress(address: string, city: string) {
  return address.toLowerCase().includes(city.toLowerCase())
    ? address
    : address + ", " + city;
}

const styleSynonyms: [RegExp, string][] = [
  [/\b(?:spicy|hot|teekha|mirchi)\b/i, "spicy"],
  [/\b(?:sweet|dessert|meetha|mithai)\b/i, "dessert"],
  [/\b(?:healthy|light|diet|fresh|salad)\b/i, "salad"],
  [/\b(?:quick|fast|hurry|snack)\b/i, "dosa"],
  [/\b(?:comfort|heavy|filling|dinner|lunch|meal)\b/i, "biryani"],
  [/\b(?:surprise|anything|random|best|popular|chef)\b/i, ""],
  [/\b(?:biryani|biriyani|pulao)\b/i, "biryani"],
  [/\b(?:dosa|doza)\b/i, "dosa"],
  [/\b(?:idli)\b/i, "idli"],
  [/\b(?:pani ?puri|golgappa|puchka|chaat)\b/i, "pani puri"],
  [/\b(?:pizza|margherita)\b/i, "pizza"],
  [/\b(?:burger)\b/i, "burger"],
  [/\b(?:paneer)\b/i, "paneer"],
  [/\b(?:chicken)\b/i, "chicken"],
  [/\b(?:noodles?)\b/i, "noodles"],
  [/\b(?:fried rice)\b/i, "fried rice"],
  [/\b(?:rasmalai)\b/i, "rasmalai"],
  [/\b(?:gulab ?jamun)\b/i, "gulab jamun"],
  [/\b(?:brownie|chocolate)\b/i, "brownie"],
];

export function isNegatedAction(q: string) {
  return negatedOrderRe.test(q);
}

export function isPlaceOnly(q: string) {
  return placeOnlyRe.test(q.trim()) && !isNegatedAction(q);
}

export function parseAutoRule(rawQ: string, hasVisible: boolean): AutoPlan | null {
  const q = spellCorrectText(rawQ).corrected;
  if (isNegatedAction(rawQ) || isNegatedAction(q)) return null;
  if (isPlaceOnly(q))
    return { action: "place_order", query: "", quantity: 1, max_price: null, max_eta: null };
  if (cancelRe.test(q) && /\borders?\b/i.test(q))
    return { action: "cancel_order", query: "", quantity: 1, max_price: null, max_eta: null };
  if (browseOnlyRe.test(q) && !/\band\s+(?:order|place|checkout|buy|add)\b/i.test(q))
    return null;

  const priceMatch = q.match(/(?:under|below|within|max|up to|budget(?: of)?|₹|rs\.?)\s*₹?\s*(\d+)/i);
  const max_price = priceMatch ? Math.max(1, Number(priceMatch[1])) : null;
  const etaMatch = q.match(/(?:within|in|under)\s*(\d+)\s*(?:mins?|minutes?)\b/i);
  const max_eta = etaMatch ? Math.max(1, Number(etaMatch[1])) : null;

  const qtyWord = q.match(
    /\b(?:order|buy|get me|grab|send me|bring me|add|pick|need|want)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i,
  )?.[1];
  const parsedQty = qtyWord ? numeric(qtyWord.toLowerCase()) : 1;
  const quantity =
    Number.isInteger(parsedQty) && parsedQty >= 1 && parsedQty <= 10 ? parsedQty : 1;

  // Check if user wants to order an existing visible choice ("order first", "order the second one")
  if (hasVisible && /\b(?:order|buy|get|grab)\b.*\b(?:first|second|third|1st|2nd|3rd|this|that)\b/i.test(q)) {
    return { action: "order", query: "__visible__", quantity, max_price, max_eta };
  }

  const isBrowseModifier =
    /\b(?:from another|another restaurant|different restaurant|other restaurant|other kitchen|less budget|low budget|budget[- ]?friendly|cheaper|cheapest|compare|comparison|minimum|maximum|average|min price|max price|price of|i said|i meant)\b/i.test(
      q,
    );
  const wantsOrder =
    !isBrowseModifier &&
    (/\b(?:order|buy|purchase|grab|get me|send me|bring me|deliver|arrange|book)\b/i.test(q) ||
      /\band\s+(?:place|checkout|check out|order|buy)\b/i.test(q) ||
      /\b(?:surprise me)\b/i.test(q) ||
      (/\b(?:i need|i want)\b/i.test(q) &&
        /\b(?:\d+|one|two|three|four|five|biryani|dosa|idli|paneer|chicken|mutton|egg|prawn|salad|pizza|burger|rasmalai|gulab|brownie|noodles|rice|curry|masala|tikka|spicy|sweet|dessert|healthy|meal)\b/i.test(
          q,
        ) &&
        !/\b(?:help|cancel|budget|info|question|another restaurant|different restaurant)\b/i.test(
          q,
        )) ||
      (/\b(?:hungry|starving|craving)\b/i.test(q) &&
        /\b(?:food|meal|dinner|lunch|breakfast|snack|something|anything|order|eat)\b/i.test(
          q,
        )));

  if (wantsOrder) {
    // Prefer fuzzy/exact dish match from catalogue first
    const matchedDish = dishes.find((d) => q.toLowerCase().includes(d.name.toLowerCase()));
    if (matchedDish)
      return { action: "order", query: matchedDish.name, quantity, max_price, max_eta };
    const syn = styleSynonyms.find(([re]) => re.test(q));
    return {
      action: "order",
      query: syn ? syn[1] : q,
      quantity,
      max_price,
      max_eta,
    };
  }

  const addMatch = q.match(addSuggestionRe);
  if (addMatch) {
    const body = addMatch[1];
    // Leave direct exact/ordinal edits ("add first", "add 2 regular pani puri") to changeLines
    if (
      /^(?:\d+|one|two|three|four|five)?\s*(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|last|it|this|that)\b/i.test(body) ||
      dishes.some((d) => body.toLowerCase().includes(d.name.toLowerCase()))
    )
      return null;
    const hasSpecificModifier =
      /\b(?:large|regular|special|combo|chicken|mutton|egg|paneer|veg|hyderabadi|mysore|masala)\b/i.test(
        body,
      );
    const cleanedBody = body
      .replace(/^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+/i, "")
      .replace(/\s+(?:to|in|into)\s+(?:my |the )?(?:cart|basket)$/i, "")
      .trim();
    const syn = styleSynonyms.find(([re]) => re.test(body));
    if (
      hasSpecificModifier ||
      syn ||
      /\b(?:something|anything|meal|healthy|spicy|sweet|dessert|quick|fast)\b/i.test(body)
    )
      return {
        action: "add",
        query: hasSpecificModifier ? cleanedBody : syn ? syn[1] : "",
        quantity,
        max_price,
        max_eta,
      };
  }

  return null;
}

export async function planWithOllama(
  text: string,
  city: string,
  hasCartItems: boolean,
  signal?: AbortSignal,
): Promise<AutoPlan | null> {
  const model = process.env.OLLAMA_MODEL;
  if (!model) return null;
  if (isNegatedAction(text)) return null;
  const deadline = AbortSignal.timeout(15000);
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
  try {
    const menuSummary = [
      ...new Set(
        dishes
          .filter((d) =>
            restaurants.some((r) => r.id === d.restaurant_id && r.city === city),
          )
          .map((d) => d.name),
      ),
    ].join(", ");
    const res = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      signal: stop,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: ollamaSchema,
        options: { temperature: 0, num_predict: 120 },
        messages: [
          {
            role: "system",
            content:
              "You classify user food-assistant requests into JSON. Available dishes: " +
              menuSummary +
              ". Cart currently has items: " +
              (hasCartItems ? "yes" : "no") +
              ". Use action='order' when the user wants you to pick/order/buy/get food (even casually like 'I am hungry' or 'grab me comfort food'). Use action='add' when they only want an item added to cart. Use action='place_order' when they want to checkout/confirm the existing cart. Use action='cancel_order' to cancel an order. Use action='none' for greetings, weather, jokes, questions, writing, or negated requests. Never invent dishes.",
          },
          { role: "user", content: text },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.message?.content;
    if (typeof raw !== "string") return null;
    const parsed = planSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.action === "none") return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export async function placeCurrentCart(
  shop: Shop,
  u: Awaited<ReturnType<Shop["read"]>>,
  pendingAckId: string | undefined,
  onPending: (confirmationId: string) => void,
  mcpClient?: McpSession,
) {
  const cart = mcpClient ? await mcpClient.call("view_cart", {}) : await shop.view();
  if (!cart.items.length)
    return {
      kind: "cart",
      text: "Your cart is empty. Tell me what you’re craving and I’ll order it for you.",
      cart,
    };
  if (cart.warnings?.length)
    return {
      kind: "safety",
      text:
        "I paused before placing this order because of your allergy protection: " +
        cart.warnings.join(" "),
      cart,
      open: true,
    };
  if (u.safetyHold)
    return {
      kind: "safety",
      text: "Ordering is paused until you clarify your allergies.",
      cart,
    };
  const preview = mcpClient
    ? await mcpClient.call("preview_order", {
        ...(pendingAckId ? { acknowledge_high_value: pendingAckId } : {}),
        revision: u.revision,
      })
    : await shop.preview(pendingAckId, u.revision);
  if (preview.requires_extra_confirmation) {
    onPending(preview.confirmation_id);
    return {
      kind: "review",
      text:
        "This order is ₹" +
        preview.total +
        " (above ₹2,000), so it needs one quick extra confirmation. Say “confirm order” or approve it in Cart to place the demo order.",
      cart,
      open: true,
    };
  }
  const order = mcpClient
    ? await mcpClient.call("place_order", {
        confirmation_id: preview.confirmation_id,
      })
    : await shop.place(preview.confirmation_id);
  const freshCart = mcpClient ? await mcpClient.call("view_cart", {}) : await shop.view();
  const summary = order.items
    .map((i) => i.quantity + " × " + i.name)
    .join(", ");
  return {
    kind: "order",
    text:
      "Done! Placed demo order " +
      order.order_id.slice(0, 8) +
      " for " +
      summary +
      " · ₹" +
      order.total +
      " · ETA ~" +
      order.eta_minutes +
      " min.\nDelivering to: " +
      formatAddress(freshCart.address, freshCart.city) +
      "\nStatus: " +
      order.status,
    order,
    cart: freshCart,
    ordersOpen: true,
    ordersChanged: true,
  };
}

export async function pickSafeCandidate(
  shop: Shop,
  u: Awaited<ReturnType<Shop["read"]>>,
  text: string,
  plan: AutoPlan,
  visible: string[],
  priorFilters: Record<string, unknown> | undefined,
  avoid: string[],
  mcpClient?: McpSession,
) {
  if (plan.query === "__visible__" && visible.length) {
    const id = visible[0];
    const d = food(id);
    const r = restaurants.find((x) => x.id === d.restaurant_id);
    if (r) return { dish: d, restaurant: r.name };
  }

  const hasVariantWords =
    /\b(?:large|regular|special|combo|chicken|mutton|egg|paneer|hyderabadi|mysore)\b/i.test(
      plan.query,
    );
  // First try the authoritative discovery engine for rich filters (unless a specific dish variant is requested)
  if (!hasVariantWords) {
    const searchPrompt =
      plan.query && plan.query !== text
        ? "show me " +
          plan.query +
          (plan.max_price ? " under ₹" + plan.max_price : "") +
          (plan.max_eta ? " within " + plan.max_eta + " minutes" : "")
        : text;
    const discovered = await discover(shop, searchPrompt, priorFilters, avoid, undefined, mcpClient);
    if (discovered?.options?.length) {
      const chosen = discovered.options[0];
      return { dish: food(chosen.id), restaurant: chosen.restaurant };
    }
  }

  // Fallback: fetch all safe, available dishes in user's city within profile diet/allergens/budget
  const allSafe: { dish: (typeof dishes)[number]; restaurant: string; eta: number }[] = [];
  for (const r of restaurants.filter(
    (x) => x.city === u.profile.city && x.is_open,
  )) {
    const menu = mcpClient
      ? await mcpClient.call("get_menu", {
          restaurant_id: r.id,
          available_only: true,
        })
      : await tools.get_menu.run(shop, {
          restaurant_id: r.id,
          available_only: true,
        });
    for (const d of menu.dishes) {
      if (
        (plan.max_price == null || d.price <= plan.max_price) &&
        (plan.max_eta == null || d.eta_minutes <= plan.max_eta) &&
        (!avoid.length || !avoid.some((a) => d.allergens.includes(a as any)))
      ) {
        allSafe.push({
          dish: food(d.id),
          restaurant: menu.restaurant.name,
          eta: d.eta_minutes,
        });
      }
    }
  }
  if (!allSafe.length) return null;

  const qLower = plan.query.toLowerCase().trim();
  const namedDishInCatalog = dishes.find(
    (d) =>
      d.name.toLowerCase() === qLower ||
      (qLower.length >= 4 && d.name.toLowerCase().includes(qLower)),
  );
  if (namedDishInCatalog) {
    const exactSafe = allSafe.find(
      (x) =>
        x.dish.name.toLowerCase() === namedDishInCatalog.name.toLowerCase(),
    );
    return exactSafe ?? null;
  }
  if (qLower === "spicy") {
    allSafe.sort((a, b) => b.dish.spice_level - a.dish.spice_level || a.eta - b.eta);
    return allSafe[0];
  }
  if (qLower === "dessert") {
    const sweet = allSafe.filter((x) =>
      /rasmalai|gulab jamun|brownie|ice cream|kheer|halwa|jalebi/i.test(
        x.dish.name,
      ),
    );
    return sweet[0] ?? null;
  }
  if (qLower) {
    const fuzzy = rankDishesFuzzy(
      plan.query,
      allSafe.map((x) => x.dish),
      5,
    );
    if (fuzzy.length && fuzzy[0].score >= 0.65) {
      return allSafe.find((x) => x.dish.id === fuzzy[0].dish.id) ?? null;
    }
    const matched = allSafe.filter(
      (x) =>
        x.dish.name.toLowerCase().includes(qLower) ||
        x.restaurant.toLowerCase().includes(qLower),
    );
    if (!matched.length) return null;
    matched.sort((a, b) => a.eta - b.eta || a.dish.price - b.dish.price);
    return matched[0];
  }
  // Surprise / general safe fallback only when no specific dish or style was named
  allSafe.sort(
    (a, b) => b.dish.rating - a.dish.rating || a.eta - b.eta || a.dish.price - b.dish.price,
  );
  return allSafe[0];
}
