import { z } from "zod";
export const centers = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
} as const;
export const city = z.enum(Object.keys(centers) as (keyof typeof centers)[]);
export const diet = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export const allergen = z.enum([
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "shellfish",
  "egg",
  "fish",
  "sesame",
]);
export const money = z.int().min(1).max(100000);
export const profile = z
  .strictObject({
    city: city.default("Bengaluru"),
    address: z.string().trim().min(1).max(180).default("City centre"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    diet: diet.default("veg"),
    allergens: z.array(allergen).max(12).default([]),
    budget: money.default(500),
  })
  .refine(
    (p) => (p.lat == null) === (p.lng == null),
    "Provide both latitude and longitude.",
  );
export type Profile = z.infer<typeof profile>;
export function parseProfile(data: unknown) {
  const p = z
    .object({
      allergens: z.array(z.string()).optional(),
      city: z.string().optional(),
      diet: z.string().optional(),
    })
    .passthrough()
    .parse(data);
  const alias: Record<string, string[]> = {
    peanuts: ["peanut"],
    groundnut: ["peanut"],
    groundnuts: ["peanut"],
    tree_nuts: ["tree_nut"],
    nuts: ["tree_nut", "peanut"],
    nut: ["tree_nut", "peanut"],
    cashew: ["tree_nut"],
    almond: ["tree_nut"],
    milk: ["dairy"],
    lactose: ["dairy"],
    eggs: ["egg"],
    soya: ["soy"],
    wheat: ["gluten"],
    seafood: ["shellfish", "fish"],
    prawn: ["shellfish"],
    shrimp: ["shellfish"],
  };
  if (p.allergens)
    p.allergens = [
      ...new Set(
        p.allergens.flatMap((a) => {
          const s = a.toLowerCase().trim().replace(/[ -]+/g, "_");
          return Object.hasOwn(alias, s) ? alias[s] : [s];
        }),
      ),
    ];
  if (p.city)
    p.city =
      city.options.find(
        (c) => c.toLowerCase() === p.city?.trim().toLowerCase(),
      ) ?? p.city;
  if (p.diet)
    p.diet = p.diet
      .toLowerCase()
      .replace(/[- ]/g, "")
      .replace("vegetarian", "veg");
  return profile.parse(p);
}
export const rid = z.string().regex(/^R\d{3}$/);
export const did = z.string().regex(/^D\d{4}$/);
export const restaurant = z.object({
  id: rid,
  name: z.string(),
  city,
  cuisine: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: z.string(),
  price_band: z.int(),
  synthetic: z.boolean().optional(),
});
export const dish = z.object({
  id: did,
  restaurant_id: rid,
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens: z.array(allergen),
  price: money,
  prep_minutes: z.int().positive(),
  rating: z.number(),
});
export type Dish = z.infer<typeof dish>;
export type Restaurant = z.infer<typeof restaurant>;
export const filters = z.strictObject({
  query: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe("Dish or restaurant name, e.g. masala dosa"),
  cuisine: z.string().trim().max(50).optional(),
  city: city.optional(),
  diet: diet.optional(),
  veg_only: z.boolean().optional(),
  exclude_allergens: z.array(allergen).max(12).optional(),
  max_price: money.optional().describe("Price per portion in rupees"),
  min_rating: z
    .number()
    .min(0)
    .max(5)
    .optional()
    .describe("Minimum restaurant rating"),
  max_eta_minutes: z.int().min(1).max(1440).optional(),
  min_spice: z.int().min(1).max(5).optional(),
  max_spice: z.int().min(1).max(5).optional(),
  restaurant_id: rid.optional(),
});
export type Filters = z.infer<typeof filters>;
export const item = dish.extend({
  eta_minutes: z.int(),
  quantity: z.int(),
  subtotal: z.int(),
});
export const cart = z.object({
  items: z.array(item),
  restaurant: restaurant.nullable(),
  total: z.int(),
  eta_minutes: z.int(),
  currency: z.literal("INR"),
  revision: z.int(),
  profileVersion: z.int().nonnegative().optional(),
  warnings: z.array(z.string()).optional(),
  budget: money,
  city,
  address: z.string(),
  high_value: z.boolean(),
});
export const preview = cart.extend({
  confirmation_id: z.string(),
  expires_at: z.string(),
  requires_extra_confirmation: z.boolean(),
});
export const statuses = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export const order = cart.extend({
  order_id: z.string(),
  created_at: z.string(),
  status: z.enum(statuses),
});
export const menu = z.object({
  restaurant,
  dishes: z.array(
    dish.extend({
      eta_minutes: z.int(),
      orderable: z.boolean(),
      reason: z.string().nullable(),
    }),
  ),
});
export const search = z.object({
  restaurants: z.array(
    restaurant.extend({
      min_price: z.int(),
      eta_minutes: z.int(),
      matching_dishes: z.int(),
      best_dish: dish.extend({ eta_minutes: z.int() }),
    }),
  ),
});
export const quantity = z.int().min(1).max(99);
export const line = z.strictObject({ dish_id: did, quantity });
export const orderId = z.strictObject({ order_id: z.string().uuid() });
export type Cart = z.infer<typeof cart>;
export type Preview = z.infer<typeof preview>;
export type Order = z.infer<typeof order>;
export type Line = z.infer<typeof line>;
export type Menu = z.infer<typeof menu>;
export type Search = z.infer<typeof search>;
export class Problem extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
