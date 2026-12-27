import { conflicts, dietOk, dishes, restaurants, travel } from "./catalogue.ts";
import {
  checkAvailability,
  getEffectiveNow,
  getNextOpeningTimeForCity,
  setOutOfStock,
} from "./availability.ts";
export { setOutOfStock };
import {
  getCurrentMealContext,
  type LocalMealContext,
  type MealPeriodId,
} from "./meal-time.ts";
import type { Dish, Profile, Restaurant } from "./model.ts";
import { rankDishesFuzzy } from "./fuzzy.ts";
import type { CityWeather } from "./weather.ts";

export type DishCategory =
  | "breakfast"
  | "snack"
  | "lunch_dinner_main"
  | "rice_biryani"
  | "dessert"
  | "beverage"
  | "salad_light";

export type EnrichedDish = Dish & {
  restaurant: string;
  cuisine: string;
  eta_minutes: number;
  category: DishCategory;
  suitable_meal_periods: MealPeriodId[];
  service_hours: string;
  in_stock: boolean;
  available: boolean;
  popularity: number;
  reason?: string;
};

const BREAKFAST_RE = /\b(?:idli|dosa|pongal|upma|uttapam|vada|paratha|poha|chole bhature|poori|breakfast|tiffin)\b/i;
const SNACK_RE = /\b(?:samosa|pakora|puff|chaat|pani puri|bhel|dabeli|vada pav|sandwich|roll|wrap|momos|fries|cutlet|bhaji|tikki|manchurian)\b/i;
const BEV_RE = /\b(?:tea|chai|coffee|lassi|juice|shake|buttermilk|soda|lemonade)\b/i;
const DESSERT_RE = /\b(?:rasmalai|gulab jamun|jamun|brownie|cake|ice cream|kheer|halwa|jalebi|barfi|kulfi|ladoo|donut|custard|pudding|payasam|phirni|mousse|tiramisu|waffle|pastry|shrikhand|rabri)\b/i;
const SALAD_RE = /\b(?:salad|soup|sprouts|bowl|dal)\b/i;
const BIRYANI_RE = /\b(?:biryani|pulao|fried rice|jeera rice|lemon rice|thali|meals?)\b/i;

export function inferCategory(name: string): DishCategory {
  if (DESSERT_RE.test(name)) return "dessert";
  if (BEV_RE.test(name)) return "beverage";
  if (BREAKFAST_RE.test(name)) return "breakfast";
  if (SNACK_RE.test(name)) return "snack";
  if (BIRYANI_RE.test(name)) return "rice_biryani";
  if (SALAD_RE.test(name)) return "salad_light";
  return "lunch_dinner_main";
}

export function inferMealPeriods(cat: DishCategory, name: string): MealPeriodId[] {
  switch (cat) {
    case "breakfast":
      return ["breakfast"];
    case "snack":
      return ["evening_snacks", "late_night"];
    case "beverage":
      return ["breakfast", "evening_snacks"];
    case "dessert":
      return ["lunch", "evening_snacks", "dinner", "late_night"];
    case "rice_biryani":
      return ["lunch", "dinner", "late_night"];
    case "salad_light":
      return ["lunch", "evening_snacks", "dinner"];
    case "lunch_dinner_main":
    default:
      return /curry|masala|tikka|korma|kadai|paneer|chicken|mutton|prawn|noodles/i.test(name)
        ? ["lunch", "dinner", "late_night"]
        : ["lunch", "dinner"];
  }
}

// Deterministic popularity score derived from dish rating & restaurant rating (no fabricated sales counts).
function computePopularity(d: Dish, r: Restaurant): number {
  return Number((d.rating * 0.65 + r.rating * 0.35).toFixed(3));
}

export function isDishAvailableNow(
  d: Dish,
  r: Restaurant,
  mealCtx: LocalMealContext,
  opts?: { enforceServiceHours?: boolean; now?: Date; timeZone?: string | null },
): { available: boolean; in_stock: boolean; reason?: string } {
  const res = checkAvailability(r, d, {
    now: opts?.now,
    timeZone: opts?.timeZone ?? mealCtx.timeZone,
    enforceServiceHours: opts?.enforceServiceHours,
  });
  return {
    available: res.available,
    in_stock: res.in_stock,
    ...(res.reason ? { reason: res.reason } : {}),
  };
}

export function enrichDish(
  d: Dish,
  r: Restaurant,
  profile: Profile,
  mealCtx: LocalMealContext,
  opts?: { enforceServiceHours?: boolean; now?: Date; timeZone?: string | null },
): EnrichedDish {
  const category = inferCategory(d.name);
  const suitable_meal_periods = inferMealPeriods(category, d.name);
  const avail = isDishAvailableNow(d, r, mealCtx, opts);
  return {
    ...d,
    restaurant: r.name,
    cuisine: r.cuisine,
    eta_minutes: d.prep_minutes + travel(profile, r),
    category,
    suitable_meal_periods,
    service_hours: r.open_hours,
    in_stock: avail.in_stock,
    available: avail.available,
    popularity: computePopularity(d, r),
    ...(avail.reason ? { reason: avail.reason } : {}),
  };
}

export type RecommendOptions = {
  profile: Profile;
  query?: string;
  explicitDish?: boolean;
  maxPrice?: number;
  maxEta?: number;
  limit?: number;
  now?: Date;
  timeZone?: string | null;
  cartDishIds?: string[];
  pastOrderDishIds?: string[];
  excludeRestaurantIds?: string[];
  extraAvoidAllergens?: string[];
  enforceServiceHours?: boolean;
  weather?: CityWeather | null;
};

export function recommendMenuItems(opts: RecommendOptions): {
  mealContext: LocalMealContext;
  items: EnrichedDish[];
  mealPeriodMatched: boolean;
  fallbackNote?: string;
} {
  const effectiveNow = getEffectiveNow(opts.now);
  const mealContext = getCurrentMealContext(effectiveNow, opts.timeZone);
  const { profile } = opts;
  const maxPrice = Math.min(opts.maxPrice ?? profile.budget, profile.budget);
  const avoid = [
    ...new Set([...profile.allergens, ...(opts.extraAvoidAllergens ?? [])]),
  ] as Profile["allergens"];
  const excludeRests = new Set(opts.excludeRestaurantIds ?? []);
  const pastSet = new Set(opts.pastOrderDishIds ?? []);
  const cartSet = new Set(opts.cartDishIds ?? []);

  const restById = new Map(restaurants.map((r) => [r.id, r]));

  // Step 1: Hard filter — city, open/service hours, stock, diet, allergens, budget, ETA.
  const eligible: EnrichedDish[] = [];
  let closedByHoursCount = 0;
  const earliestStarts: string[] = [];
  const enforceHours = opts.enforceServiceHours !== false;
  for (const d of dishes) {
    const r = restById.get(d.restaurant_id);
    if (!r || r.city !== profile.city) continue;
    if (excludeRests.has(r.id)) continue;
    const enriched = enrichDish(d, r, profile, mealContext, {
      now: effectiveNow,
      timeZone: opts.timeZone,
      enforceServiceHours: opts.enforceServiceHours,
    });
    if (!enriched.available) {
      if (enforceHours && enriched.reason?.includes("closed right now")) {
        closedByHoursCount++;
        const start = r.open_hours.split("-")[0]?.trim();
        if (start && !earliestStarts.includes(start)) earliestStarts.push(start);
      }
      if (enforceHours || !enriched.reason?.includes("closed right now")) {
        continue;
      }
    }
    if (!dietOk(d, profile.diet)) continue;
    if (conflicts(d, avoid)) continue;
    if (d.price > maxPrice) continue;
    if (opts.maxEta != null && enriched.eta_minutes > opts.maxEta) continue;
    eligible.push(enriched);
  }
  if (!eligible.length && closedByHoursCount > 0) {
    const { nextOpen } = getNextOpeningTimeForCity(restaurants, profile.city, {
      now: effectiveNow,
      timeZone: opts.timeZone,
    });
    return {
      mealContext,
      items: [],
      mealPeriodMatched: false,
      fallbackNote: `No restaurants in ${profile.city} are currently open at ${mealContext.localTime} (${mealContext.timeZone}). The next available opening time is ${nextOpen ?? "05:00"}.`,
    };
  }

  // Step 2: If explicit query/dish requested, honor it regardless of recommended meal period (as long as available!)
  const q = opts.query?.trim() ?? "";
  if (q && opts.explicitDish !== false) {
    const ranked = rankDishesFuzzy(q, eligible, Math.max(opts.limit ?? 6, 12));
    const hits = ranked
      .filter((x) => x.score >= 0.65)
      .map((x) => {
        const en = eligible.find((e) => e.id === x.dish.id)!;
        return { en, score: x.score };
      });
    if (hits.length) {
      hits.sort(
        (a, b) =>
          b.score - a.score ||
          b.en.popularity - a.en.popularity ||
          a.en.eta_minutes - b.en.eta_minutes,
      );
      return {
        mealContext,
        items: hits.slice(0, opts.limit ?? 6).map((h) => h.en),
        mealPeriodMatched: hits[0].en.suitable_meal_periods.includes(
          mealContext.mealPeriod,
        ),
      };
    }
    return {
      mealContext,
      items: [],
      mealPeriodMatched: false,
      fallbackNote: `No available “${q}” found in ${profile.city} within your diet, allergy and ₹${maxPrice} budget settings.`,
    };
  }

  // Step 3: Generic recommendation — prioritize current meal period!
  const mealMatches = eligible.filter((d) =>
    d.suitable_meal_periods.includes(mealContext.mealPeriod),
  );
  const usingFallback = mealMatches.length === 0;
  const pool = usingFallback ? eligible : mealMatches;

  // Cart complementarity bonus: if cart has a main dish, mildly boost desserts/beverages/light sides.
  const cartHasMain = [...cartSet].some((id) => {
    const match = dishes.find((d) => d.id === id);
    if (!match) return false;
    const cat = inferCategory(match.name);
    return cat === "lunch_dinner_main" || cat === "rice_biryani";
  });

  const scored = pool.map((d) => {
    let score = d.popularity * 10;
    if (d.suitable_meal_periods.includes(mealContext.mealPeriod)) score += 25;
    // Lead lunch/dinner/late-night generic recommendations with actual mains before desserts/beverages.
    if (
      (mealContext.mealPeriod === "lunch" ||
        mealContext.mealPeriod === "dinner" ||
        mealContext.mealPeriod === "late_night") &&
      (d.category === "rice_biryani" || d.category === "lunch_dinner_main")
    ) {
      score += 10;
    } else if (
      mealContext.mealPeriod === "breakfast" &&
      d.category === "breakfast"
    ) {
      score += 10;
    } else if (
      mealContext.mealPeriod === "evening_snacks" &&
      (d.category === "snack" || d.category === "beverage")
    ) {
      score += 8;
    }
    if (pastSet.has(d.id)) score += 6;
    if (cartHasMain && (d.category === "dessert" || d.category === "beverage"))
      score += 4;
    if (opts.weather) {
      const n = d.name.toLowerCase();
      if (opts.weather.condition === "rainy") {
        if (
          d.category === "snack" ||
          d.category === "beverage" ||
          /soup|pakora|samosa|chai|tea|coffee|bhaji|vada|momos|biryani|khichdi/i.test(n)
        ) {
          score += 6;
        }
      } else if (opts.weather.condition === "hot") {
        if (
          d.category === "beverage" ||
          d.category === "salad_light" ||
          /lassi|juice|buttermilk|salad|raita|ice cream|kulfi|curd|lemon rice|idli/i.test(n)
        ) {
          score += 6;
        }
      } else if (opts.weather.condition === "cold") {
        if (
          /soup|chai|tea|coffee|curry|masala|biryani|dal|paratha|noodles/i.test(n)
        ) {
          score += 5;
        }
      }
    }
    if (d.eta_minutes <= 25) score += 2;
    if (d.price <= maxPrice * 0.6) score += 1.5;
    return { d, score };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.d.eta_minutes - b.d.eta_minutes ||
      a.d.price - b.d.price,
  );

  // Deduplicate by dish name first so customers see varied choices!
  const seenNames = new Set<string>();
  const picked: EnrichedDish[] = [];
  for (const { d } of scored) {
    if (picked.length >= (opts.limit ?? 6)) break;
    const key = d.name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    picked.push(d);
  }
  if (picked.length < (opts.limit ?? 6)) {
    for (const { d } of scored) {
      if (picked.length >= (opts.limit ?? 6)) break;
      if (!picked.includes(d)) picked.push(d);
    }
  }

  return {
    mealContext,
    items: picked,
    mealPeriodMatched: !usingFallback && picked.length > 0,
    ...(usingFallback && picked.length > 0
      ? {
          fallbackNote: `No dedicated ${mealContext.mealLabel.toLowerCase()} items are available right now in ${profile.city}, so here are the closest eligible alternatives.`,
        }
      : {}),
  };
}
