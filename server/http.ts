import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import {
  authenticate,
  createUser,
  credentials,
  digest,
  lifetime,
  limit,
  login,
} from "./auth.ts";
import { Shop } from "./commerce.ts";
import type { Database } from "./db.ts";
import { remote, tools } from "./mcp.ts";
import { parseProfile, Problem } from "./model.ts";
import { chat, turnSchema, type ModelConfig } from "./agent.ts";
import { getMLMetrics } from "./ml-engine.ts";
import { dishes, restaurants } from "./catalogue.ts";
import { getCurrentMealContext } from "./meal-time.ts";
import { getEffectiveNow } from "./availability.ts";
import { recommendMenuItems } from "./recommender.ts";
import { redactSecrets, sharedOrchestrator, type AIOrchestrator } from "./ai-orchestrator.ts";
import { analyzeWavSilence } from "./voice-vad.ts";
import { getCityWeather } from "./weather.ts";
import { timingSafeEqual } from "node:crypto";

type Env = {
  Bindings: {
    db: Database;
    ip: string;
    model?: ModelConfig;
    orchestrator?: AIOrchestrator;
    secure?: boolean;
  };
  Variables: { shop: Shop; token: string };
};
export const app = new Hono<Env>();
const cookie = "twiggy_session";
const json = async (c: Context) =>
  z.record(z.string(), z.unknown()).parse(await c.req.json());
app.use(
  "*",
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      imgSrc: ["'self'", "data:"],
      fontSrc: ["'self'", "data:"],
    },
  }),
);
app.use("/api/chat", bodyLimit({ maxSize: 3_500_000 }));
app.use("/api/chat/stream", bodyLimit({ maxSize: 3_500_000 }));
app.use("/api/voice/transcribe", bodyLimit({ maxSize: 4_500_000 }));
app.use("*", async (c, next) => {
  if (
    c.req.path === "/api/chat" ||
    c.req.path === "/api/chat/stream" ||
    c.req.path === "/api/voice/transcribe"
  ) {
    return next();
  }
  return bodyLimit({ maxSize: 65536 })(c, next);
});
app.onError((e, c) => {
  if (e instanceof Problem) {
    if (e.status === 401) c.header("WWW-Authenticate", 'Bearer realm="Twiggy"');
    return c.json({ error: e.code, message: e.message }, e.status as 400);
  }
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    return c.json(
      {
        error: "INVALID",
        message:
          e instanceof z.ZodError
            ? e.issues[0].path.join(".") + " " + e.issues[0].message
            : "Expected JSON.",
      },
      400,
    );
  console.error(
    JSON.stringify({
      event: "server_error",
      name: e.name,
      message: redactSecrets(e.message).slice(0, 140),
      path: c.req.path,
      method: c.req.method,
    }),
  );
  return c.json(
    { error: "INTERNAL", message: "Something went wrong. Please try again." },
    500,
  );
});
app.get("/health", (c) => c.json({ ok: true }));
app.get("/api/meal-period", async (c) => {
  const tz = c.req.query("tz");
  const cityParam = c.req.query("city");
  const validCities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
  const city = validCities.find((x) => x.toLowerCase() === cityParam?.toLowerCase());
  const weather =
    city && process.env.DISABLE_LIVE_WEATHER !== "1"
      ? await getCityWeather(city)
      : null;
  const meal = getCurrentMealContext(getEffectiveNow(), tz);
  const quickActionsByPeriod: Record<string, { label: string; query: string; img: string }[]> = {
    breakfast: [
      { label: "Breakfast picks", query: "Suggest something for breakfast", img: "healthy" },
      { label: "Crispy dosa", query: "Show me dosa", img: "quick" },
      { label: "Under ₹200", query: "Breakfast under ₹200", img: "pizza" },
      { label: "Quick delivery", query: "Quick delivery", img: "quick" },
      { label: "Idli & more", query: "Show me idli", img: "healthy" },
      { label: "Surprise me", query: "Suggest something to eat", img: "biryani" },
    ],
    lunch: [
      { label: "Lunch picks", query: "Suggest something for lunch", img: "biryani" },
      { label: "Under ₹300", query: "Lunch under ₹300", img: "pizza" },
      { label: "Something spicy", query: "Something spicy", img: "spicy" },
      { label: "Quick delivery", query: "Quick delivery", img: "quick" },
      { label: "Healthy meals", query: "Healthy meals", img: "healthy" },
      { label: "Surprise me", query: "Suggest something to eat", img: "biryani" },
    ],
    evening_snacks: [
      { label: "Evening snacks", query: "Suggest evening snacks", img: "quick" },
      { label: "Under ₹250", query: "Snacks under ₹250", img: "pizza" },
      { label: "Quick delivery", query: "Quick delivery", img: "quick" },
      { label: "Something spicy", query: "Something spicy", img: "spicy" },
      { label: "Desserts", query: "Desserts", img: "dessert" },
      { label: "Surprise me", query: "Suggest something to eat", img: "biryani" },
    ],
    dinner: [
      { label: "Dinner picks", query: "Suggest something for dinner", img: "biryani" },
      { label: "Something spicy", query: "Something spicy", img: "spicy" },
      { label: "Under ₹300", query: "Dinner under ₹300", img: "pizza" },
      { label: "Healthy meals", query: "Healthy meals", img: "healthy" },
      { label: "Desserts", query: "Desserts", img: "dessert" },
      { label: "Quick delivery", query: "Quick delivery", img: "quick" },
    ],
    late_night: [
      { label: "Late-night bites", query: "Suggest late-night food", img: "spicy" },
      { label: "Quick delivery", query: "Quick delivery", img: "quick" },
      { label: "Under ₹300", query: "Food under ₹300", img: "pizza" },
      { label: "Biryani", query: "Show me biryani", img: "biryani" },
      { label: "Desserts", query: "Desserts", img: "dessert" },
      { label: "Surprise me", query: "Suggest something to eat", img: "biryani" },
    ],
  };
  return c.json({
    ...meal,
    ...(weather ? { weather } : {}),
    quickActions: quickActionsByPeriod[meal.mealPeriod] ?? quickActionsByPeriod.lunch,
  });
});
app.get("/api/admin/ai-health", (c) => {
  const expected = (process.env.ADMIN_TOKEN ?? "").trim();
  if (!expected) {
    return c.json({ error: "ADMIN_DISABLED", message: "Admin endpoint is not configured." }, 403);
  }
  const provided =
    c.req.header("X-Admin-Token")?.trim() ||
    c.req.header("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1] ||
    "";
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return c.json({ error: "UNAUTHORIZED", message: "Invalid admin credentials." }, 401);
  }
  return c.json((c.env.orchestrator ?? sharedOrchestrator).getAIHealth());
});
app.get("/api/ml/status", (c) => {
  return c.json({
    dataset: {
      restaurants: restaurants.length,
      open_restaurants: restaurants.filter((r) => r.is_open).length,
      dishes: dishes.length,
    },
    ai_ready: true,
    ml: getMLMetrics(),
  });
});
app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  // A preview proxy may rewrite Host while retaining the browser's HTTPS Origin.
  const preview = process.env.CODEX_PREVIEW_HOST;
  const trustedPreview = preview && origin === "https://" + preview;
  if (c.req.path === "/" || c.req.path === "/index.html")
    c.header("Cache-Control", "no-store");
  if (c.req.path.startsWith("/api") || c.req.path === "/mcp") {
    if (
      origin &&
      !trustedPreview &&
      (!URL.canParse(origin) ||
        new URL(c.req.url).host !== new URL(origin).host)
    )
      throw new Problem("ORIGIN", "Invalid origin.", 403);
    c.header("Cache-Control", "no-store");
    if (c.req.method === "POST" || c.req.method === "PUT") {
      if (!c.req.header("content-type")?.includes("application/json"))
        throw new Problem("JSON", "Use application/json.", 415);
    }
  }
  await next();
});
app.post("/api/eval/token", async (c) => {
  await limit(c.env.db, "eval" + c.env.ip, 120);
  const token = await createUser(c.env.db, parseProfile(await json(c)));
  return c.json({ token });
});
app.post("/api/auth/:action{guest|signup|login}", async (c) => {
  const action = c.req.param("action");
  await limit(c.env.db, "auth" + c.env.ip, 30);
  const body = await json(c),
    db = c.env.db;
  const token =
    action === "login"
      ? await login(db, credentials.parse(body))
      : await createUser(
          db,
          parseProfile(body.profile ?? {}),
          action === "signup" ? credentials.parse(body) : undefined,
        );
  setCookie(c, cookie, token, {
    httpOnly: true,
    path: "/",
    secure: c.env.secure || c.req.url.startsWith("https:"),
    sameSite: "Lax",
    maxAge: lifetime,
  });
  return c.json({ ok: true });
});
app.use("*", async (c, next) => {
  if (c.req.path === "/mcp" || c.req.path.startsWith("/api/")) {
    const auth = c.req.header("Authorization");
    const token =
      c.req.path === "/mcp"
        ? auth?.match(/^Bearer ([^\s]+)$/i)?.[1]
        : getCookie(c, cookie);
    const id = await authenticate(c.env.db, token);
    c.set("shop", new Shop(c.env.db, id));
    c.set("token", token!);
  }
  await next();
});
app.post("/mcp", (c) => remote(c.get("shop"), c.req.raw));
app.all("/mcp", (c) => c.body(null, 405, { Allow: "POST" }));
app.post("/api/auth/logout", async (c) => {
  await c.env.db.run(
    "DELETE FROM sessions WHERE digest=?",
    await digest(c.get("token")),
  );
  deleteCookie(c, cookie, { path: "/" });
  return c.json({ ok: true });
});
app.get("/api/profile", async (c) => {
  const u = await c.get("shop").read();
  return c.json({
    email: u.email,
    profile: u.savedProfile,
    sessionAllergens: u.sessionAllergens,
    profileVersion: u.profileVersion,
    safetyHold: u.safetyHold,
  });
});
function expectedProfileVersion(c: Context) {
  const raw = c.req.header("X-Profile-Version");
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw))
    throw new Problem("INVALID", "Invalid profile version.");
  return z.int().nonnegative().parse(Number(raw));
}
app.put("/api/profile", async (c) => {
  const shop = c.get("shop");
  shop.expectedProfileVersion = expectedProfileVersion(c);
  return c.json(await shop.profile(parseProfile(await json(c))));
});
function query(c: Context) {
  return Object.fromEntries(
    Object.entries(c.req.query()).map(([k, v]) => [
      k,
      k === "exclude_allergens"
        ? v.split(",")
        : k === "veg_only" || k === "available_only"
          ? z.stringbool().parse(v)
          : /^(max_|min_)/.test(k)
            ? Number(v)
            : v,
    ]),
  );
}
app.get("/api/restaurants", async (c) =>
  c.json(await tools.search_restaurants.run(c.get("shop"), query(c))),
);
app.get("/api/restaurants/:id/menu", async (c) =>
  c.json(
    await tools.get_menu.run(c.get("shop"), {
      ...query(c),
      restaurant_id: c.req.param("id"),
    }),
  ),
);
app.get("/api/cart", async (c) => c.json(await c.get("shop").view()));
app.post("/api/cart", async (c) => {
  c.get("shop").expectedProfileVersion = expectedProfileVersion(c);
  const input = tools.add_to_cart.inputSchema.parse(await json(c));
  const key = z
    .string()
    .min(1)
    .max(128)
    .optional()
    .parse(c.req.header("Idempotency-Key"));
  return c.json(
    await c
      .get("shop")
      .add(
        input.dish_id,
        input.quantity,
        input.restaurant_id,
        input.revision,
        key,
      ),
  );
});
app.put("/api/cart", async (c) => {
  const shop = c.get("shop");
  shop.expectedProfileVersion = expectedProfileVersion(c);
  shop.undoScope = z.uuid().optional().parse(c.req.header("X-Conversation-Id"));
  return c.json(await tools.update_cart.run(shop, await json(c)));
});
app.delete("/api/cart", async (c) => {
  c.get("shop").expectedProfileVersion = expectedProfileVersion(c);
  // Clients can also clear using PUT with an empty item list and a revision.
  const raw = c.req.query("revision");
  if (!raw || !/^\d+$/.test(raw))
    throw new Problem(
      "REVISION",
      "Read the cart and supply its revision before clearing.",
      428,
    );
  const revision = z.int().nonnegative().parse(Number(raw));
  return c.json(await c.get("shop").edit(() => [], revision));
});
app.post("/api/orders/preview", async (c) =>
  c.json(await tools.preview_order.run(c.get("shop"), await json(c))),
);
app.post("/api/orders", async (c) =>
  c.json(await tools.place_order.run(c.get("shop"), await json(c)), 201),
);
app.get("/api/orders", async (c) =>
  c.json(await tools.list_orders.run(c.get("shop"), {})),
);
app.get("/api/orders/:id", async (c) =>
  c.json(await c.get("shop").track(c.req.param("id"))),
);
app.post("/api/orders/:id/cancel", async (c) =>
  c.json(await c.get("shop").cancel(c.req.param("id"))),
);
app.get("/api/orders/:id/events", async (c) => {
  const shop = c.get("shop"),
    id = c.req.param("id");
  let current = await shop.track(id);
  return streamSSE(c, async (stream) => {
    let last = "";
    for (let i = 0; i < 70 && !stream.aborted; i++) {
      if (last !== current.status) {
        await stream.writeSSE({ data: JSON.stringify(current) });
        last = current.status;
      } else if (i % 5 === 0) await stream.write(": heartbeat\n\n");
      if (last === "CANCELLED" || last === "DELIVERED") break;
      await stream.sleep(2000);
      if (!stream.aborted) current = await shop.track(id);
    }
  });
});
app.get("/api/recommendations", async (c) => {
  const shop = c.get("shop");
  const u = await shop.read();
  const cartView = await shop.view();
  const tz = c.req.query("tz");
  const q = c.req.query("query");
  const limitRaw = Number(c.req.query("limit") ?? 6);
  const limitVal = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 20) : 6;
  const maxPriceRaw = c.req.query("max_price");
  const maxPrice = maxPriceRaw != null ? Number(maxPriceRaw) : undefined;
  const maxEtaRaw = c.req.query("max_eta");
  const maxEta = maxEtaRaw != null ? Number(maxEtaRaw) : undefined;
  const weather =
    process.env.DISABLE_LIVE_WEATHER === "1"
      ? null
      : await getCityWeather(u.profile.city);
  const rec = recommendMenuItems({
    profile: u.profile,
    query: q,
    explicitDish: Boolean(q && q.trim()),
    maxPrice: Number.isFinite(maxPrice) ? maxPrice : undefined,
    maxEta: Number.isFinite(maxEta) ? maxEta : undefined,
    limit: limitVal,
    timeZone: tz,
    cartDishIds: cartView.items.map((i) => i.id),
    weather,
  });
  return c.json({
    mealPeriod: rec.mealContext,
    ...(weather ? { weather } : {}),
    mealPeriodMatched: rec.mealPeriodMatched,
    ...(rec.fallbackNote ? { note: rec.fallbackNote } : {}),
    items: rec.items,
  });
});
app.post("/api/voice/transcribe", async (c) => {
  const shop = c.get("shop");
  await limit(c.env.db, "voice" + shop.id, 30);
  const body = z
    .strictObject({
      audioBase64: z.string().min(16).max(4_000_000),
      mimeType: z.string().min(3).max(60).default("audio/webm"),
      language: z.string().min(2).max(12).default("en-IN"),
    })
    .parse(await json(c));
  if (!/^audio\/(?:webm|mp4|mpeg|ogg|wav|m4a)(?:;.*)?$/i.test(body.mimeType)) {
    throw new Problem("INVALID", "Unsupported audio format.", 400);
  }
  const bytes = Buffer.from(body.audioBase64, "base64");
  const vad = analyzeWavSilence(bytes);
  if (vad.empty || vad.isSilent) {
    return c.json({
      text: "",
      skipped: true,
      reason: vad.reason ?? "silence_detected",
      vad: { durationSec: vad.durationSec, rms: vad.rms, peak: vad.peak, activeRatio: vad.activeRatio },
    });
  }
  const orchestrator = c.env.orchestrator ?? sharedOrchestrator;
  const result = await orchestrator.transcribeAudio(
    bytes,
    body.mimeType,
    body.language,
    c.req.raw.signal,
  );
  if (!result) {
    return c.json(
      {
        error: "TRANSCRIPTION_UNAVAILABLE",
        message: "Voice transcription is temporarily unavailable. Use browser speech or type your message.",
      },
      503,
    );
  }
  return c.json({ text: result.text });
});
app.post("/api/chat", async (c) => {
  const { text, ...meta } = turnSchema.parse(await json(c));
  const shop = c.get("shop");
  await limit(c.env.db, "chat" + shop.id, 40);
  const key = c.req.header("Idempotency-Key");
  if (key) {
    z.uuid().parse(key);
    if (
      !(await shop.db.run(
        "INSERT OR IGNORE INTO chat_requests VALUES(?,?,?)",
        shop.id,
        key,
        Date.now(),
      ))
    )
      throw new Problem("DUPLICATE", "Already received. Check your cart.", 409);
  }
  // Without a view, an ordinal cannot target anything left over from another page.
  return c.json(
    await chat(shop, text, c.env.model, {
      ...meta,
      orchestrator: c.env.orchestrator ?? sharedOrchestrator,
      conversationId: meta.conversationId ?? crypto.randomUUID(),
      signal: c.req.raw.signal,
    }),
  );
});
app.post("/api/chat/stream", async (c) => {
  const { text, ...meta } = turnSchema.parse(await json(c));
  const shop = c.get("shop");
  await limit(c.env.db, "chat" + shop.id, 40);
  const key = c.req.header("Idempotency-Key");
  if (key) {
    z.uuid().parse(key);
    if (
      !(await shop.db.run(
        "INSERT OR IGNORE INTO chat_requests VALUES(?,?,?)",
        shop.id,
        key,
        Date.now(),
      ))
    )
      throw new Problem("DUPLICATE", "Already received. Check your cart.", 409);
  }
  return streamSSE(c, async (stream) => {
    let writeChain = Promise.resolve();
    const enqueue = (event: string, data: unknown) => {
      if (stream.aborted || c.req.raw.signal.aborted) return;
      writeChain = writeChain
        .then(() => {
          if (stream.aborted || c.req.raw.signal.aborted) return;
          return stream.writeSSE({ event, data: JSON.stringify(data) });
        })
        .catch(() => {
          // Client disconnected mid-stream; ignore cleanly without crashing the server.
        });
    };
    try {
      await stream.writeSSE({ event: "status", data: JSON.stringify({ state: "thinking" }) }).catch(() => {});
      const result = await chat(shop, text, c.env.model, {
        ...meta,
        orchestrator: c.env.orchestrator ?? sharedOrchestrator,
        stream: true,
        onChunk: (chunk) => enqueue("delta", { chunk }),
        onTrace: (ev) => enqueue("trace", ev),
        conversationId: meta.conversationId ?? crypto.randomUUID(),
        signal: c.req.raw.signal,
      });
      await writeChain;
      if (!stream.aborted && !c.req.raw.signal.aborted) {
        await stream.writeSSE({ event: "done", data: JSON.stringify(result) }).catch(() => {});
      }
    } catch (e: any) {
      await writeChain;
      if (stream.aborted || c.req.raw.signal.aborted) return;
      const msg = e instanceof Problem ? e.message : "Something went wrong. Please try again.";
      await stream.writeSSE({ event: "error", data: JSON.stringify({ message: msg }) }).catch(() => {});
    }
  });
});

app.post("/api/reset", async (c) => {
  const s = c.get("shop");
  const u = await s.read();
  const { conversationId } = z
    .object({ conversationId: z.uuid().optional() })
    .parse(await json(c));
  const state: any = u.context;
  if (conversationId && state.scopes) delete state.scopes[conversationId];
  if (!conversationId || state.undo?.scope === conversationId)
    delete state.undo;
  await s.saveContext(conversationId ? state : {}, u.version);
  return c.json({ ok: true });
});
