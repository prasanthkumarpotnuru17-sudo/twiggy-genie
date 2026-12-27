// Read-only planner. Only MCP menu items which passed the current profile's
// ownership, city, diet, allergy, availability and price checks can be returned.
import { z } from "zod";
import { tools, type McpSession } from "./mcp.ts";
import {
  checkRestaurantAvailability,
  getNextOpeningTimeForCity,
  type AvailabilityOptions,
} from "./availability.ts";
import {
  conflicts,
  dietOk,
  dishes,
  restaurants,
  kitchen,
} from "./catalogue.ts";
import { allergen, diet, type Menu, type Profile } from "./model.ts";
import type { Shop } from "./commerce.ts";

type Choice = Menu["dishes"][number] & { restaurant: string };
const amount = z.int().nonnegative();
const constraints = z
  .object({
    topic: z.array(z.string()),
    venues: z.array(z.string()),
    exclude: z.array(z.string()),
    diet,
    unsupported_diet: z.string(),
    exclude_allergens: z.array(allergen),
    min_rating: z.number().nonnegative(),
    restaurant_rating: z.boolean(),
    above_rating: z.boolean(),
    min_price: amount,
    max_price: amount,
    min_spice: amount,
    max_spice: amount,
    min_eta_minutes: amount,
    max_eta_minutes: amount,
    people: amount,
    total_budget: amount,
  })
  .partial();
type Limits = z.infer<typeof constraints>;
const plan = z.object({
  limits: constraints,
  count: amount.optional(),
  every: z.boolean(),
  sort: z.enum(["price", "eta", "spice", "rating", "random", "menu"]),
  comparison: z.boolean(),
  restaurant: z.boolean(),
  explanation: z.boolean(),
});
type Search = z.infer<typeof plan>;
const dessert =
  /jamun|rasmalai|donut|ice cream|kheer|halwa|brownie|cake|jalebi|barfi|kulfi|ladoo/i;
const numberNames: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const languages = [
  [
    /पानी\s*पू?री|पानी\s*पुरी|ప[ా]?న[ిీ]\s*ప[ుూ]ర[ిీ]|golgapp[aey]+|paani puri/g,
    "pani puri",
  ],
  [/బిర్యానీ|బిర్యాని|बिरयानी|बिर्यानी|biriyanis?|biryanis?/g, "biryani"],
  [/शाकाहारी|శాకాహార(?:ం)?|\bvegetarian\b/g, "veg"],
  [/मीठा|मिठाई|స్వీట్లు|తీపి|\b(?:sweets?|meetha|mitha|desserts?)\b/g, "dessert"],
  [/दो|రెండు/g, "two"],
  [/మూడు|तीन/g, "three"],
  [/नहीं|विना|बिना|వద్దు|కాకుండా|లేకుండా/g, "without"],
  [/\bchiken\b|\bchikn\b|\bchickn\b|\bchkn\b/g, "chicken"],
  [/\bbiryna?i\b|\bbiryni\b|\bbiryaniy?\b/g, "biryani"],
  [/\bdont\b/g, "don't"],
  [/रुपये|రూపాయలు|rupees?|rupay[ae]|rupe[ey]s?/g, "rupees"],
  [/मिनट|నిమిషాలు|mins?\b/g, "minutes"],
  [/\bpurr?is?\b|pooris?/g, "puri"],
  [/\b(?:healthy|salads)\b/g, "salad"],
  [/\bnon[ -]?veg\b/g, "nonveg"],
  [/\bshw\b/g, "show"],
  [/[–—]/g, "-"],
] as const;
function normalize(text: string) {
  let q = text.toLowerCase().trim().replace(/[’]/g, "'");
  for (const [re, word] of languages) q = q.replace(re, " " + word + " ");
  q = q.replace(
    /\b(a|one|two|three|four|five|six|seven|eight|nine)?\s*hundred\b/g,
    (_, n) => String((numberNames[n] || 1) * 100),
  );
  return q
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0c66))
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (n) =>
      String(numberNames[n]),
    )
    .replace(/\s+/g, " ")
    .trim();
}

// Non-overlapping mentions give the full dish name priority over its
// individual words. Include known cuisines even when the menu is empty.
const keywords = new Set([
  "dessert",
  "pani puri",
  "sushi",
  "dosa",
  "pasta",
  "noodles",
  "tacos",
  "sandwich",
  "momos",
  "paratha",
  "idli",
  "samosa",
]);
const venues = new Set(restaurants.map((r) => r.name.toLowerCase()));
const dishNames = new Set(dishes.map((d) => d.name.toLowerCase()));
for (const name of venues) keywords.add(name);
for (const name of dishNames) {
  keywords.add(name);
  for (const part of name.split(" "))
    if (
      part.length > 3 &&
      !["special", "regular", "green", "with"].includes(part)
    )
      keywords.add(part);
}
const escape = (s: string) => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
const names = new RegExp(
  "\\b(" +
    [...keywords]
      .sort((a, b) => b.length - a.length)
      .map(escape)
      .join("|") +
    ")s?\\b",
  "g",
);
function foods(q: string) {
  const topic: string[] = [],
    exclude: string[] = [];
  for (const m of q.matchAll(names)) {
    const prefix = q
      .slice(0, m.index)
      .split(/[,.;!?]|\b(?:but|instead|show me)\b/)
      .at(-1)!;
    const suffix = q.slice(m.index + m[0].length);
    const negative =
      /\b(?:no|skip|except|not|without|exclude|avoid|forget|don't want|not interested in|not in the mood for|don't feel like|no interest in|anything except|other than)\s+(?:any\s+|the\s+)?$/.test(
        prefix,
      ) ||
      /\b(?:no|skip|except|without|exclude|avoid|not interested in|anything except|other than)\b.*\b(?:or|and)\s*$/.test(
        prefix,
      ) ||
      /^\s*(?:without|nahi)\b/.test(suffix);
    const list = negative ? exclude : topic;
    // Recover a shared suffix only when both full names exist on the menu.
    const other = prefix.match(/\b(\w+) (?:and|or|vs|versus) $/);
    if (other && dishNames.has(m[1])) {
      const candidate = m[1].replace(/^\w+ /, other[1] + " ");
      if (dishNames.has(candidate)) list.push(candidate);
    }
    list.push(m[1]);
  }
  const positive = [...new Set(topic)];
  return {
    topic: positive.filter((name) => !venues.has(name)),
    kitchens: positive.filter((name) => venues.has(name)),
    exclude: [...new Set(exclude)],
  };
}
function matches(d: Choice, token: string) {
  return token === "dessert"
    ? dessert.test(d.name)
    : (d.name + " " + d.restaurant).toLowerCase().includes(token);
}

function numbers(q: string): Limits {
  const f: Limits = {};
  const eta = q.match(/(\d+)(?:\s*(?:-|to|and)\s*(\d+))?\s*minutes?\b/);
  if (eta) {
    f.max_eta_minutes = +(eta[2] || eta[1]);
    if (eta[2]) f.min_eta_minutes = +eta[1];
  } else if (/\bquick\b/.test(q)) f.max_eta_minutes = 30;
  const group = q.match(
    /(\d+)(?:\s*(?:-|to|and)\s*(\d+))?\s*(?:people|persons?|diners?|guests?|servings?|portions?|friends?)\b/,
  );
  const forPeople = q.match(
    /\b(?:feed|serves?|party of|group of|meals? for)\s+(\d+)\b(?!\s*(?:minutes?|rupees?))/,
  );
  const quantity = q.match(
    /\b(?:show(?: me)?|give me|want|find(?: me)?|get me|like|suggest|recommend|need|for|^)\s*(\d+)\s+(?!(?:minutes?|people|rupees?|stars?)\b)[a-z]/,
  );
  const priceText = q
    .replace(eta?.[0] || "", " ")
    .replace(group?.[0] || "", " ");
  const range = priceText.match(
    /(?:₹|rs\.?|between|from|price|budget)\s*₹?\s*(\d+)\s*(?:-|to|and)\s*₹?\s*(\d+)/,
  );
  const money =
    priceText.match(
      /(?:₹|rs\.?\b|under|budget(?: of)?|below|less than|up to|cheaper than)\s*(\d+)\b(?!\.\d)/,
    ) ?? priceText.match(/(\d+)\s*(?:rupees?|rs\b|total|each|per person)/);
  const overall =
    /\b(total|combined|altogether|together|overall|all in)\b/.test(q);
  const each = /\b(each|per (?:person|item|dish|head|serving))\b/.test(q);
  const pricedPortions = q.match(
    /\b(\d+)\s+₹\s*(\d+)\s+(?:meals?|dishes|portions?|servings?|[a-z]+s)\b/,
  );
  const total = q.match(
    /₹\s*(\d+)\s*(?:total|combined|altogether|together|overall|all in)\b/,
  );
  if (group || forPeople)
    f.people = +(group?.[2] || group?.[1] || forPeople![1]);
  else if (pricedPortions) f.people = +pricedPortions[1];
  else if (overall && quantity) f.people = +quantity[1];
  if (pricedPortions) {
    f.min_price = f.max_price = +pricedPortions[2];
    if (total) f.total_budget = +total[1];
  } else if (range) {
    f.min_price = +range[1];
    f.max_price = +range[2];
  } else if (money) {
    if (overall || (f.people && !each)) f.total_budget = +money[1];
    else f.max_price = +money[1];
  }
  const rating =
    q.match(
      /\b(?:rating|rated|stars?)\s*(?:of\s*)?(?:at least|above|over|>=)?\s*(\d(?:\.\d+)?)\b/,
    ) ?? q.match(/\b(\d(?:\.\d+)?)\s*(?:[- ]?stars?|\+ rating)/);
  if (rating) {
    f.min_rating = +rating[1];
    f.restaurant_rating =
      /\brestaurants?\s+(?:with\s+)?(?:a\s+)?(?:rating|rated|stars?)\b/.test(q);
    f.above_rating = /\b(?:over|above)\s+\d/.test(q);
  }
  return f;
}

function parse(text: string, prev: Limits, extra: string[]): Search | null {
  const q = normalize(text).replace(/^forget\b[^.,!?]*[.,!?]\s*/, "");
  const { topic, kitchens, exclude } = foods(q);
  const unsupported = q.match(/\b(?:vegan|kosher|halal)\b/);
  const amounts = numbers(q);
  const explanation =
    /which filter|why no|what.*(?:blocking|preventing|exclud)/.test(q);
  const preset =
    /^under ₹\s*\d+$|^quick delivery$|^something spicy$|^surprise me$/.test(q);
  const menu =
    /\b(menu|meals?|restaurants?|dishes|food|explore|hungry|veggie|veg|nonveg|jain|mild|spicy|spice|surprise|quick|eggetarian)\b/.test(
      q,
    );
  const follow =
    !!Object.keys(prev).length &&
    (explanation ||
      exclude.length > 0 ||
      extra.length > 0 ||
      /\b(?:mild|spicy|cheaper|faster) ones?\b/.test(q) ||
      /\b(cheaper|cheapest|less spicy|faster|instead|within|change|make that|under|what about|how about|minutes?)\b/.test(
        q,
      ));
  if (
    !menu &&
    !topic.length &&
    !kitchens.length &&
    !extra.length &&
    !unsupported &&
    !exclude.length &&
    !follow &&
    !Object.keys(amounts).length
  )
    return null;
  const inherit =
    follow &&
    !topic.length &&
    !kitchens.length &&
    !preset &&
    !/\b(?:menu|restaurants?|meals?|dishes|food|show me something)\b/.test(q);
  const f: Limits = inherit ? { ...prev } : {};
  if (unsupported) f.unsupported_diet = unsupported[0];
  if (topic.length) f.topic = topic;
  if (kitchens.length) f.venues = kitchens;
  if (exclude.length)
    f.exclude = [...new Set([...(f.exclude ?? []), ...exclude])];
  if (amounts.max_eta_minutes != null) delete f.min_eta_minutes;
  if (amounts.max_price != null) delete f.min_price;
  Object.assign(f, amounts);
  const every = /\b1 of (?:each|every)\b/.test(q);
  if (!every && f.people == null && f.total_budget != null) {
    f.max_price = Math.min(f.max_price ?? Infinity, f.total_budget);
    delete f.total_budget;
  }
  if (extra.length)
    f.exclude_allergens = [
      ...new Set([
        ...(f.exclude_allergens || []),
        ...allergen.array().parse(extra),
      ]),
    ];
  const partialVeg =
    f.people != null &&
    f.people > 1 &&
    /\b(?:\d+|one|two|three|four|half|some)\s+(?:of us\s+)?(?:are|is)\s+veg\b/.test(q);
  if (/\bjain\b/.test(q)) f.diet = "jain";
  else if (/\beggetarian\b/.test(q)) f.diet = "eggetarian";
  else if (/\bnonveg\b/.test(q))
    f.diet = /\b(?:no|avoid|without) nonveg\b/.test(q) ? "veg" : "nonveg";
  else if (!partialVeg && (/\bveg\b|\bveggie\b/.test(q))) f.diet = "veg";
  const comparison =
    /\b(compare|comparison|versus|vs|which|cheaper|cheapest)\b/.test(q);
  const mild =
    /\bmild\b|\b(?:no|not|less|non|avoid|without|cannot|can't|don't|doesn't|does not|dislike|hate|isn't|is not|never)\b[^,.;!?]{0,36}\bspic(?:y|e)\b|\bspic(?:y|e)\b\s*(?:less|low|without|kam)\b|\bspic(?:y|e)\s*తక్కువ|కారం\s*తక్కువ|స్పైసీ\s*(?:వద్దు|తక్కువ)|non-spicy/.test(
      q,
    );
  if (mild && !(comparison && /\bless spicy\b/.test(q))) {
    delete f.min_spice;
    f.max_spice = 2;
  } else if (!comparison && /\bspicy\b/.test(q)) {
    delete f.max_spice;
    f.min_spice = 4;
  }
  const count = q.match(
    /\b(\d+)\s+(?:(?:veg|jain|spicy|mild|nonveg|different|best|top)\s+)*(?:biryanis?|dishes|meals?|choices?|options?|desserts?|burgers?|pizzas?|pani puri|results?|salads?)\b/,
  );
  return plan.parse({
    limits: f,
    count: count && !f.people ? +count[1] : undefined,
    every,
    comparison,
    restaurant: /\b(?:a|one|1) restaurant\b/.test(q),
    explanation,
    sort: /\bsurprise\b/.test(q)
      ? "random"
      : /\b(?:cheap(?:er|est)?|less budget|low budget|budget[- ]?friendly|affordable|low cost|lowest price|min(?:imum)? price)\b/.test(q)
        ? "price"
        : comparison && /spic/.test(q)
          ? "spice"
          : /\b(?:quick|fast(?:er|est)?|restaurant)\b/.test(q)
            ? "eta"
            : /\b(?:top rated|highest rated|best)\b/.test(q)
              ? "rating"
              : "menu",
  });
}

function groupProposal(
  items: Choice[],
  n: number,
  budget: number,
  every: boolean,
) {
  if (every) {
    if (new Set(items.map((d) => d.restaurant_id)).size > 1)
      return {
        options: items.slice(0, 6),
        text: "These come from different restaurants. Which restaurant would you like to order from?",
      };
    n = items.length;
  }
  if (n < 1 || n > 99)
    return {
      options: [],
      text: "How many portions should I plan for, from 1 to 99?",
    };
  const byKitchen = Map.groupBy(items, (d) => d.restaurant_id);
  let minimum = Infinity;
  for (const list of byKitchen.values()) {
    const low = every ? list : list.toSorted((a, b) => a.price - b.price);
    let remain = budget;
    const counts = new Map<Choice, number>();
    minimum = Math.min(
      minimum,
      every ? low.reduce((s, d) => s + d.price, 0) : n * low[0].price,
    );
    // Reserve the price of the least expensive serving for every remaining
    // diner. Prefer variety when the next choice still fits the group budget.
    for (let i = 0; i < n; i++) {
      const cap = remain - (n - i - 1) * low[0].price;
      const d = every
        ? low[i]
        : low.find((o) => o.price <= cap && !counts.has(o)) || low[0];
      remain -= d.price;
      counts.set(d, (counts.get(d) || 0) + 1);
    }
    if (remain >= 0) {
      const text = [...counts]
        .map(([d, qty]) => qty + " × " + d.name + " at ₹" + d.price)
        .join(" + ");
      return {
        options: [...counts.keys()],
        text:
          low[0].restaurant +
          " · " +
          text +
          ". Total ₹" +
          (budget - remain) +
          ". This is a suggestion only.",
      };
    }
  }
  return {
    options: [],
    text:
      "The lowest total for " +
      n +
      " portions from one restaurant is ₹" +
      minimum +
      ", above ₹" +
      budget +
      ". Try fewer portions or another dish.",
  };
}

function rank(items: Choice[], sort: Search["sort"]) {
  if (sort === "price") return items.toSorted((a, b) => a.price - b.price);
  if (sort === "eta")
    return items.toSorted(
      (a, b) =>
        a.eta_minutes - b.eta_minutes ||
        a.restaurant.localeCompare(b.restaurant),
    );
  if (sort === "spice")
    return items.toSorted((a, b) => a.spice_level - b.spice_level);
  if (sort === "rating") return items.toSorted((a, b) => b.rating - a.rating);
  if (sort === "random" && items.length)
    return [items[Math.floor(Math.random() * items.length)]];
  return items;
}
function eligibility(d: Choice, limits: Limits) {
  return (
    (!limits.topic || limits.topic.some((t) => matches(d, t))) &&
    (!limits.venues || limits.venues.includes(d.restaurant.toLowerCase())) &&
    !limits.exclude?.some((t) => matches(d, t)) &&
    (!limits.diet ||
      (limits.diet === "nonveg"
        ? d.veg_type === "nonveg"
        : dietOk(d, limits.diet))) &&
    !conflicts(d, limits.exclude_allergens || []) &&
    d.spice_level >= (limits.min_spice ?? 0) &&
    d.spice_level <= (limits.max_spice ?? 5)
  );
}
function stars(d: Choice, f: Limits) {
  return f.restaurant_rating ? kitchen(d.restaurant_id).rating : d.rating;
}
function rated(d: Choice, f: Limits) {
  return (
    f.min_rating == null ||
    (f.above_rating ? stars(d, f) > f.min_rating : stars(d, f) >= f.min_rating)
  );
}
function missing(items: Choice[], f: Limits, p: Profile, repeated: boolean) {
  const safe = items.filter((d) => eligibility(d, f));
  if (!safe.length) {
    if (f.diet === "nonveg" && p.diet !== "nonveg")
      return (
        "That request conflicts with your saved " +
        (p.diet === "veg" ? "vegetarian" : p.diet) +
        " diet. Would you like a matching vegetarian option?"
      );
    if (f.exclude_allergens?.length)
      return (
        "I couldn’t find a match that excludes " +
        f.exclude_allergens.join(" and ").replaceAll("_", " ") +
        ". Try a different category."
      );
    if (f.min_spice != null || f.max_spice != null)
      return "I found no match in that spice range. Would you like to try a different dish?";
    return (
      "No matching " +
      (f.topic?.join(" or ") || "dishes") +
      (f.venues ? " from " + f.venues.join(" or ") : "") +
      " in the available " +
      p.city +
      " menu with your saved preferences."
    );
  }
  const predicates: [
    string,
    (d: Choice) => boolean,
    (d: Choice) => number,
    (d: Choice) => string,
  ][] = [
    [
      f.restaurant_rating ? "restaurant rating" : "dish rating",
      (d) => rated(d, f),
      (d) => -stars(d, f),
      (d) => stars(d, f) + "/5",
    ],
    [
      "price",
      (d) =>
        d.price <= (f.max_price ?? Infinity) && d.price >= (f.min_price ?? 0),
      (d) =>
        Math.max(
          (f.min_price ?? 0) - d.price,
          d.price - (f.max_price ?? Infinity),
          0,
        ),
      (d) => "₹" + d.price,
    ],
    [
      "delivery time (eta)",
      (d) =>
        d.eta_minutes <= (f.max_eta_minutes ?? Infinity) &&
        d.eta_minutes >= (f.min_eta_minutes ?? 0),
      (d) =>
        Math.max(
          (f.min_eta_minutes ?? 0) - d.eta_minutes,
          d.eta_minutes - (f.max_eta_minutes ?? Infinity),
          0,
        ),
      (d) => d.eta_minutes + " minutes",
    ],
  ];
  for (const [label, _, distance, format] of predicates) {
    const rest = safe.filter((d) =>
      predicates.every(([other, ok]) => other === label || ok(d)),
    );
    if (!rest.length) continue;
    const best = rest.toSorted((a, b) => distance(a) - distance(b))[0];
    return repeated
      ? "Would you try " +
          best.name +
          " at " +
          format(best) +
          "? That would require changing the " +
          label +
          " filter."
      : "The " +
          label +
          " filter rules out the remaining options. Closest match outside that range is " +
          best.name +
          " at " +
          format(best) +
          ".";
  }
  return "No eligible dish fits all these limits. Which filter would you like to change first?";
}
export async function discover(
  shop: Shop,
  text: string,
  previous: unknown = {},
  extraAllergens: string[] = [],
  availOpts?: AvailabilityOptions,
  mcpClient?: McpSession,
) {
  const prev = constraints.safeParse(previous);
  const prior = prev.success ? prev.data : {};
  const empty = {
    kind: "search" as const,
    filters: {},
    options: [] as Choice[],
  };
  if (
    /spice (?:filter|scale|level).*mean|explain.*spice (?:filter|scale|level)/i.test(
      text,
    )
  )
    return {
      ...empty,
      text: "Spice runs from 1 (mild) to 5 (very hot). Mild choices are 1–2, spicy choices are 4–5.",
    };
  const parsed = parse(text, prior, extraAllergens);
  if (!parsed) return null;
  const { limits: f, sort, count, restaurant, every, comparison } = parsed;
  const { profile: p, safetyHold } = await shop.read();
  if (safetyHold)
    return { ...empty, text: "Please clarify your allergy before browsing." };
  const caution =
    f.exclude_allergens?.length || p.allergens.length
      ? " Confirm ingredients with the restaurant. I can’t guarantee against cross-contact."
      : "";
  const reply = (options: Choice[], answer: string) => ({
    kind: "search" as const,
    options,
    text: answer + caution,
    filters: f,
  });
  if (f.unsupported_diet)
    return reply(
      [],
      "The menu does not include verified " +
        f.unsupported_diet +
        " labels. Please check with the restaurant before choosing a dish.",
    );
  const choices: Choice[] = [];
  const openRests = restaurants.filter(
    (r) => r.city === p.city && checkRestaurantAvailability(r, availOpts).available,
  );
  if (!openRests.length) {
    const { nextOpen, mealContext } = getNextOpeningTimeForCity(
      restaurants,
      p.city,
      availOpts,
    );
    return reply(
      [],
      `No restaurants in ${p.city} are currently open at ${mealContext.localTime} (${mealContext.timeZone}). The next available opening time is ${nextOpen ?? "05:00"}.`,
    );
  }
  for (const r of openRests) {
    const menu = mcpClient
      ? await mcpClient.call("get_menu", {
          restaurant_id: r.id,
          available_only: true,
        })
      : await tools.get_menu.run(shop, {
          restaurant_id: r.id,
          available_only: true,
        });
    for (const d of menu.dishes)
      choices.push({ ...d, restaurant: menu.restaurant.name });
  }
  const allSafe = choices.filter(
    (d) =>
      (!f.venues || f.venues.includes(d.restaurant.toLowerCase())) &&
      !f.exclude?.some((t) => matches(d, t)) &&
      (!f.diet ||
        (f.diet === "nonveg"
          ? d.veg_type === "nonveg"
          : dietOk(d, f.diet))) &&
      !conflicts(d, f.exclude_allergens || []) &&
      d.spice_level >= (f.min_spice ?? 0) &&
      d.spice_level <= (f.max_spice ?? 5) &&
      d.price >= (f.min_price ?? 0) &&
      d.price <= (f.max_price ?? Infinity) &&
      rated(d, f) &&
      d.eta_minutes >= (f.min_eta_minutes ?? 0) &&
      d.eta_minutes <= (f.max_eta_minutes ?? Infinity),
  );
  // Require ALL topic words to match when a multi-word dish name like "chicken fried rice" is searched
  const strictTopicMatches =
    f.topic && f.topic.length > 1
      ? allSafe.filter((d) => f.topic!.every((t) => matches(d, t)))
      : null;
  let partialNotice = "";
  const matchedChoices =
    strictTopicMatches !== null
      ? strictTopicMatches.length > 0
        ? strictTopicMatches
        : []
      : allSafe.filter((d) => !f.topic || f.topic.some((t) => matches(d, t)));
  const found = rank(matchedChoices, sort);
  if (!found.length && strictTopicMatches !== null) {
    const loose = rank(
      allSafe.filter((d) => f.topic!.some((t) => matches(d, t))),
      sort,
    );
    const label = f.topic!.join(" ");
    if (!loose.length)
      return reply(
        [],
        "I couldn’t find any “" + label + "” available in " + p.city + " with your saved preferences.",
      );
    partialNotice =
      "I couldn’t find an exact “" +
      label +
      "” in " +
      p.city +
      ". Closest related dishes:";
    return reply(loose.slice(0, 4), partialNotice);
  }
  if (!found.length)
    return reply(
      [],
      missing(
        choices,
        f,
        p,
        parsed.explanation || JSON.stringify(f) === JSON.stringify(prior),
      ),
    );
  if (f.people != null || every) {
    const proposal = groupProposal(
      found,
      f.people ?? 1,
      Math.min(f.total_budget ?? p.budget, p.budget),
      every,
    );
    return reply(proposal.options, proposal.text);
  }
  const shown = found.slice(0, restaurant ? 1 : Math.min(count ?? 6, 6));
  if (!shown.length) return reply([], "How many choices should I show?");
  const best = shown[0];
  if (restaurant)
    return reply(
      shown,
      best.restaurant +
        " can deliver " +
        best.name +
        " in about " +
        best.eta_minutes +
        " minutes.",
    );
  if (comparison && sort === "spice")
    return reply(
      shown,
      shown.map((d) => d.name + " · " + d.spice_level + "/5").join("\n") +
        "\n" +
        best.name +
        " has the lowest spice level.",
    );
  if (comparison && sort === "price")
    return reply(
      shown,
      shown.map((d) => d.name + " ₹" + d.price).join(" · ") +
        ". " +
        best.name +
        " is the least expensive.",
    );
  const message = /[\u0900-\u097f]/.test(text)
    ? p.city + " में आपकी पसंद के हिसाब से ये विकल्प मिले।"
    : /[\u0c00-\u0c7f]/.test(text)
      ? p.city + "లో మీకు సరిపోయే వంటకాలు ఇవి."
      : /\b(?:mujhe|meetha|chahiye)\b/i.test(text)
        ? p.city + " mein ye options aapke liye hain."
        : "Here’s what fits in " + p.city + ".";
  const extra =
    count && count > found.length
      ? " Only " +
        found.length +
        " " +
        (found.length === 1 ? "dish matches" : "dishes match") +
        " those filters."
      : found.length > shown.length
        ? " See Explore for the full menu."
        : "";
  return reply(shown, message + extra);
}
