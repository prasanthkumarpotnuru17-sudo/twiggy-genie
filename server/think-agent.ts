import type { Shop } from "./commerce.ts";
import { connect, type ToolName, type Trace } from "./mcp.ts";
import { food, kitchen } from "./catalogue.ts";
import { formatAddress } from "./autopilot.ts";
import type { ModelConfig } from "./language.ts";

export type SlotState = {
  last_query?: string;
  last_dish_id?: string;
  last_dish_name?: string;
  last_restaurant_id?: string;
  last_shown_restaurants?: string[];
  excluded_restaurants?: string[];
  pending_confirmation_id?: string;
};

type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: {
    id?: string;
    type?: "function";
    function: { name: string; arguments: Record<string, unknown> | string };
  }[];
  tool_call_id?: string;
  name?: string;
};

const mcpToolDefs = [
  {
    type: "function",
    function: {
      name: "search_restaurants",
      description: "Search open safe restaurants in user city.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          max_price: { type: "integer" },
          min_spice: { type: "integer" },
          max_spice: { type: "integer" },
          max_eta_minutes: { type: "integer" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_menu",
      description: "Get restaurant menu with dish_id, price, allergens, ETA.",
      parameters: {
        type: "object",
        properties: {
          restaurant_id: { type: "string" },
          query: { type: "string" },
          available_only: { type: "boolean" },
        },
        required: ["restaurant_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "view_cart",
      description: "Get cart items, total, budget left, revision.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "add_to_cart",
      description: "Add dish_id with quantity to cart.",
      parameters: {
        type: "object",
        properties: {
          dish_id: { type: "string" },
          quantity: { type: "integer" },
        },
        required: ["dish_id", "quantity"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_cart",
      description: "Replace cart lines atomically ([] clears).",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                dish_id: { type: "string" },
                quantity: { type: "integer" },
              },
              required: ["dish_id", "quantity"],
            },
          },
          revision: { type: "integer" },
        },
        required: ["items", "revision"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "preview_order",
      description: "Get confirmation_id before place_order.",
      parameters: {
        type: "object",
        properties: {
          acknowledge_high_value: { type: "string" },
          revision: { type: "integer" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "place_order",
      description: "Place demo order using confirmation_id.",
      parameters: {
        type: "object",
        properties: { confirmation_id: { type: "string" } },
        required: ["confirmation_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_orders",
      description: "List recent orders.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "track_order",
      description: "Track live order status.",
      parameters: {
        type: "object",
        properties: { order_id: { type: "string" } },
        required: ["order_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cancel_order",
      description: "Cancel PLACED/ACCEPTED order_id.",
      parameters: {
        type: "object",
        properties: { order_id: { type: "string" } },
        required: ["order_id"],
      },
    },
  },
];

export function getAgentModelConfig(hosted?: ModelConfig): {
  kind: "openai" | "ollama";
  url: string;
  model: string;
  apiKey?: string;
} | null {
  if (hosted?.key) {
    const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
    return {
      kind: "openai",
      url: base + "/chat/completions",
      model: process.env.OPENAI_MODEL || hosted.name,
      apiKey: hosted.key,
    };
  }
  const toolModel =
    process.env.OLLAMA_TOOL_MODEL ||
    (process.env.OLLAMA_MODEL && !/phi3/i.test(process.env.OLLAMA_MODEL)
      ? process.env.OLLAMA_MODEL
      : "");
  if (toolModel) {
    return {
      kind: "ollama",
      url: "http://127.0.0.1:11434/api/chat",
      model: toolModel,
    };
  }
  return null;
}

function safeParseArgs(raw: Record<string, unknown> | string): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return p && typeof p === "object" ? p : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? raw : {};
}

export async function runThinkingAgent(params: {
  shop: Shop;
  text: string;
  history: { role: string; content: string }[];
  slots: SlotState;
  autoOrder: boolean;
  negated: boolean;
  hostedModel?: ModelConfig;
  signal?: AbortSignal;
}): Promise<{
  kind: string;
  text: string;
  cart: Awaited<ReturnType<Shop["view"]>>;
  options?: any[];
  order?: any;
  ordersOpen?: boolean;
  ordersChanged?: boolean;
  open?: boolean;
  trace: { name: string; summary: string }[];
  slots: SlotState;
  usedThinking: true;
} | null> {
  const cfg = getAgentModelConfig(params.hostedModel);
  if (!cfg) return null;

  const { shop, text, history, autoOrder, negated, signal } = params;
  const slots: SlotState = { ...params.slots };
  const trace: { name: string; summary: string }[] = [];
  const u = await shop.read();
  const initialCart = await shop.view();
  const recentOrders = (await shop.orders()).slice(0, 5);
  const nextOptions: any[] = [];
  let placedOrder: any = undefined;
  let ordersChanged = false;
  let ordersOpen = false;
  let openCart = false;
  let mutatedCart = false;

  const deadline = AbortSignal.timeout(cfg.kind === "openai" ? 20000 : 30000);
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;

  const cartLinesSummary = initialCart.items.length
    ? initialCart.items
        .map((i) => `${i.quantity}x ${i.name} (${i.id}, ₹${i.price})`)
        .join(", ")
    : "empty";
  const ordersSummary = recentOrders.length
    ? recentOrders
        .map((o) => `${o.order_id.slice(0, 8)} ₹${o.total} ${o.status}`)
        .join(", ")
    : "none";

  const systemPrompt = [
    "Twiggy Genie food agent. ALWAYS call search_restaurants before suggesting food; never invent dishes or prices.",
    `User: ${u.profile.city}, ${formatAddress(u.profile.address, u.profile.city)}, diet=${u.profile.diet}, allergens=[${u.profile.allergens.join(",") || "none"}], budget=₹${u.profile.budget}.`,
    `Cart(rev=${initialCart.revision}): ${cartLinesSummary}. Total=₹${initialCart.total}, left=₹${initialCart.budget - initialCart.total}.`,
    `Orders: ${ordersSummary}. Memory: dish=${slots.last_dish_name || "none"}, prevRests=[${(slots.last_shown_restaurants || []).slice(0, 4).join(",")}].`,
    `Mode: autoOrder=${autoOrder ? "ON" : "OFF"}, negated=${negated ? "YES" : "NO"}.`,
    "Be concise. Never mutate when negated. If autoOrder=OFF, stop after preview_order. Above ₹2000, ask again after preview_order.",
  ].join("\n");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...history.slice(-4).map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: m.content.slice(0, 350),
    })),
    { role: "user", content: text },
  ];

  const mcpClient = await connect(shop, (ev: Trace) => {
    trace.push({ name: ev.name, summary: ev.summary });
  });

  try {
    trace.push({ name: "thinking_agent", summary: `${cfg.kind}:${cfg.model}` });

    for (let step = 0; step < 4; step++) {
      stop.throwIfAborted();
      const body: Record<string, unknown> = {
        model: cfg.model,
        messages,
        tools: mcpToolDefs,
        stream: false,
      };
      if (cfg.kind === "ollama") {
        body.keep_alive = "30m";
        body.options = { temperature: 0, num_ctx: 2048, num_predict: 160 };
      } else {
        body.temperature = 0;
        body.tool_choice = "auto";
      }

      const res = await fetch(cfg.url, {
        method: "POST",
        signal: stop,
        headers: {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const msg = cfg.kind === "ollama" ? data.message : data.choices?.[0]?.message;
      if (!msg) return null;

      const toolCalls = msg.tool_calls;
      if (!Array.isArray(toolCalls) || !toolCalls.length) {
        const finalText = String(msg.content || "").trim();
        if (!finalText) return null;
        const freshCart = await shop.view();
        const kind = placedOrder
          ? "order"
          : mutatedCart
            ? "edit"
            : nextOptions.length
              ? "search"
              : "general";
        return {
          kind,
          text: finalText,
          cart: freshCart,
          ...(nextOptions.length ? { options: nextOptions.slice(0, 6) } : {}),
          ...(placedOrder ? { order: placedOrder } : {}),
          ...(ordersOpen ? { ordersOpen: true } : {}),
          ...(ordersChanged ? { ordersChanged: true } : {}),
          ...(openCart ? { open: true } : {}),
          trace,
          slots,
          usedThinking: true,
        };
      }

      messages.push({
        role: "assistant",
        content: String(msg.content || ""),
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        const name = tc?.function?.name as ToolName;
        const args = safeParseArgs(tc?.function?.arguments ?? {});
        const callId = tc.id || `call_${step}_${name}`;

        // Hard code guardrails enforced regardless of what the LLM asks for
        let toolOutput: string;
        if (
          negated &&
          ["add_to_cart", "update_cart", "place_order", "cancel_order"].includes(name)
        ) {
          toolOutput = JSON.stringify({
            error: "BLOCKED_NEGATION",
            message: "User explicitly negated this action. Do not mutate cart or orders.",
          });
          trace.push({ name: "guardrail_block", summary: `${name} blocked (negation)` });
        } else if (!autoOrder && name === "place_order") {
          openCart = true;
          toolOutput = JSON.stringify({
            error: "MANUAL_CONFIRM_REQUIRED",
            message: "Auto-order is OFF. Show the preview and ask the user to confirm using the checkout button.",
          });
          trace.push({ name: "guardrail_block", summary: "place_order blocked (Auto-order OFF)" });
        } else {
          try {
            const out: any = await mcpClient.call(name, args as any);
            if (name === "search_restaurants" && Array.isArray(out.restaurants)) {
              slots.last_shown_restaurants = out.restaurants.map((r: any) => r.id);
              if (args.query) slots.last_query = String(args.query);
              for (const r of out.restaurants.slice(0, 6)) {
                if (r.best_dish) {
                  nextOptions.push({
                    ...r.best_dish,
                    restaurant: r.name,
                  });
                }
              }
            } else if (name === "get_menu" && Array.isArray(out.dishes)) {
              const rName = out.restaurant?.name ?? "";
              for (const d of out.dishes.filter((x: any) => x.orderable).slice(0, 6)) {
                nextOptions.push({
                  ...d,
                  restaurant: rName,
                });
              }
            } else if (name === "add_to_cart" || name === "update_cart") {
              mutatedCart = true;
              if (out.items?.length) {
                const last = out.items.at(-1);
                slots.last_dish_id = last.id;
                slots.last_dish_name = last.name;
                slots.last_restaurant_id = last.restaurant_id;
              }
            } else if (name === "preview_order") {
              slots.pending_confirmation_id = out.confirmation_id;
              if (out.requires_extra_confirmation) openCart = true;
            } else if (name === "place_order") {
              placedOrder = out;
              ordersChanged = true;
              ordersOpen = true;
              slots.pending_confirmation_id = undefined;
              // Fast exit: return authoritative confirmation directly without an extra slow LLM pass
              const freshCart = await shop.view();
              const summary = out.items.map((i: any) => `${i.quantity} × ${i.name}`).join(", ");
              return {
                kind: "order",
                text: `Done! Placed demo order ${out.order_id.slice(0, 8)} for ${summary} · ₹${out.total} · ETA ~${out.eta_minutes} min.\nDelivering to: ${formatAddress(freshCart.address, freshCart.city)}\nStatus: ${out.status}`,
                cart: freshCart,
                order: out,
                ordersOpen: true,
                ordersChanged: true,
                trace,
                slots,
                usedThinking: true,
              };
            } else if (name === "cancel_order") {
              ordersChanged = true;
              ordersOpen = true;
              return {
                kind: "orders",
                text: `Done! Cancelled demo order ${out.order_id.slice(0, 8)} · ₹${out.total}. Status: ${out.status}.`,
                cart: await shop.view(),
                ordersOpen: true,
                ordersChanged: true,
                trace,
                slots,
                usedThinking: true,
              };
            }
            // Never expose raw confirmation_id in untrusted user-facing text; keep compact JSON for the tool loop
            toolOutput = JSON.stringify(out).slice(0, 4500);
          } catch (e: any) {
            toolOutput = JSON.stringify({
              error: e.code || "TOOL_ERROR",
              message: e.message || "Tool call failed.",
            });
          }
        }

        const toolMsg: ChatMessage = {
          role: "tool",
          content: toolOutput,
          name,
          ...(cfg.kind === "openai" ? { tool_call_id: callId } : {}),
        };
        messages.push(toolMsg);
      }
    }

    const fallbackCart = await shop.view();
    return {
      kind: placedOrder ? "order" : mutatedCart ? "edit" : "clarify",
      text: "I checked the menu and updated what I could. Please review your cart and tell me what you’d like next.",
      cart: fallbackCart,
      ...(nextOptions.length ? { options: nextOptions.slice(0, 6) } : {}),
      trace,
      slots,
      usedThinking: true,
    };
  } catch {
    return null;
  } finally {
    await mcpClient.close();
  }
}
