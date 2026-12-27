import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import {
  checkAvailability,
  checkRestaurantAvailability,
  type AvailabilityOptions,
} from "./availability.ts";
import {
  dish,
  restaurant,
  centers,
  Problem,
  type Profile,
  type Dish,
  type Filters,
  type Restaurant,
} from "./model.ts";
// Projection through these schemas discards untrusted free text before it can reach a client.
function load(name: string) {
  return JSON.parse(
    readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"),
  );
}
function loadSyntheticBreakfast(): { restaurants: Restaurant[]; dishes: Dish[] } {
  const url = new URL("../data/synthetic-breakfast.json", import.meta.url);
  if (!existsSync(url)) return { restaurants: [], dishes: [] };
  const raw = JSON.parse(readFileSync(url, "utf8"));
  return {
    restaurants: z.array(restaurant).parse(raw.restaurants ?? []),
    dishes: z.array(dish).parse(raw.dishes ?? []),
  };
}
const baseRestaurants = z.array(restaurant).parse(load("restaurants"));
const baseDishes = z.array(dish).parse(load("dishes"));
const syntheticBreakfast = loadSyntheticBreakfast();
export const restaurants = [...baseRestaurants, ...syntheticBreakfast.restaurants];
export const dishes = [...baseDishes, ...syntheticBreakfast.dishes];
const byId = new Map(dishes.map((d) => [d.id, d]));
const kitchens = new Map(restaurants.map((r) => [r.id, r]));
const menus = Map.groupBy(dishes, (d) => d.restaurant_id);
export function kitchen(id: string) {
  const r = kitchens.get(id);
  if (!r) throw new Problem("NOT_FOUND", "Restaurant not found.", 404);
  return r;
}
export function food(id: string) {
  const d = byId.get(id);
  if (!d) throw new Problem("NOT_FOUND", "Dish not found.", 404);
  return d;
}
export function travel(p: Profile, r: Restaurant) {
  const [lat, lng] =
    p.lat != null && p.lng != null ? [p.lat, p.lng] : centers[p.city];
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(r.lat * rad) *
      Math.cos(lat * rad) *
      Math.sin(((lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil((2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a))) * 60) / 25);
}
export function dietOk(d: Dish, diet: Profile["diet"]) {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return d.veg_type !== "nonveg";
  return d.veg_type === "veg" && (diet !== "jain" || d.jain_friendly);
}
export function conflicts(d: Dish, avoid: Profile["allergens"]) {
  return avoid.find(
    (a) =>
      d.allergens.includes(a) ||
      (a === "fish" && /\bfish\b/i.test(d.name)) ||
      (a === "egg" && d.veg_type === "egg"),
  );
}
export function check(
  p: Profile,
  r: Restaurant,
  d: Dish,
  availOpts?: AvailabilityOptions,
) {
  const avail = checkAvailability(r, d, availOpts);
  if (!avail.available) {
    throw new Problem(
      avail.code === "OUT_OF_STOCK" ? "OUT_OF_STOCK" : "CLOSED",
      avail.reason ?? "This restaurant is closed.",
    );
  }
  if (p.city !== r.city)
    throw new Problem(
      "CITY",
      "This restaurant does not deliver to " + p.city + ".",
    );
  if (!dietOk(d, p.diet))
    throw new Problem(
      "DIET",
      d.name + " conflicts with your " + p.diet + " diet.",
    );
  const a = conflicts(d, p.allergens);
  if (a)
    throw new Problem(
      "ALLERGEN",
      d.name + " contains " + a.replace("_", " ") + ".",
    );
  if (d.price > p.budget)
    throw new Problem(
      "BUDGET",
      "This dish exceeds your ₹" + p.budget + " budget.",
    );
}
function matches(r: Restaurant, d: Dish, eta: number, f: Filters) {
  const q = f.query?.toLowerCase();
  return (
    (!q ||
      [r.name, r.cuisine, d.name].some((s) => s.toLowerCase().includes(q))) &&
    (!f.city || f.city === r.city) &&
    (!f.restaurant_id || r.id === f.restaurant_id) &&
    (!f.cuisine || r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) &&
    r.rating >= (f.min_rating ?? 0) &&
    (!f.veg_only || d.veg_type === "veg") &&
    (!f.diet || dietOk(d, f.diet)) &&
    !conflicts(d, f.exclude_allergens ?? []) &&
    d.price <= (f.max_price ?? Infinity) &&
    eta <= (f.max_eta_minutes ?? Infinity) &&
    d.spice_level >= (f.min_spice ?? 1) &&
    d.spice_level <= (f.max_spice ?? 5)
  );
}
export function getMenu(
  p: Profile,
  f: Filters & { restaurant_id: string; available_only?: boolean },
  availOpts?: AvailabilityOptions,
) {
  const r = kitchen(f.restaurant_id),
    t = travel(p, r);
  const dishes = (menus.get(r.id) ?? []).flatMap((d) => {
    const eta = d.prep_minutes + t;
    if (!matches(r, d, eta, f)) return [];
    let reason = null;
    try {
      check(p, r, d, availOpts);
    } catch (err) {
      if (!(err instanceof Problem)) throw err;
      reason = err.message;
    }
    if (reason && f.available_only) return [];
    return [{ ...d, eta_minutes: eta, orderable: reason === null, reason }];
  });
  return { restaurant: r, dishes };
}
export function findRestaurants(
  p: Profile,
  f: Filters,
  availOpts?: AvailabilityOptions,
) {
  const results = restaurants.flatMap((r) => {
    if (
      !checkRestaurantAvailability(r, availOpts).available ||
      p.city !== r.city ||
      (f.restaurant_id && f.restaurant_id !== r.id)
    )
      return [];
    const { dishes } = getMenu(
      p,
      {
        ...f,
        restaurant_id: r.id,
        available_only: true,
      },
      availOpts,
    );
    if (!dishes.length) return [];
    const best_dish = dishes.sort(
      (a, b) =>
        b.rating - a.rating ||
        a.price - b.price ||
        a.eta_minutes - b.eta_minutes,
    )[0];
    return [
      {
        ...r,
        min_price: Math.min(...dishes.map((d) => d.price)),
        eta_minutes: Math.min(...dishes.map((d) => d.eta_minutes)),
        matching_dishes: dishes.length,
        best_dish,
      },
    ];
  });
  return {
    restaurants: results.sort(
      (a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes,
    ),
  };
}
