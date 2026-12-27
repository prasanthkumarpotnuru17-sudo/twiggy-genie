import { z } from "zod";
import { allergen } from "./model.ts";
import { spellCorrectText } from "./fuzzy.ts";

const numberNames = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
export function numeric(raw: string) {
  const n = numberNames.indexOf(raw);
  return n < 0 ? (/^\d+$/.test(raw) ? Number(raw) : NaN) : n;
}
export const countToken = "(?:\\d+|" + numberNames.join("|") + ")";

// The arithmetic recognizer accepts an entire expression, not a matching
// substring in a price, a date, an address or an instruction.
function arithmetic(part: string) {
  if (
    /₹|\b(minutes?|mins?|people|persons?|rupees?|servings?|ratings?|order|price|from|between|date|by tomorrow)\b/.test(
      part,
    )
  )
    return;
  const input = part
    .replace(
      /^(?:(?:and |please )?(?:what(?:'s| is)|calculate|compute|how much is|solve) )?/,
      "",
    )
    .replace(/[?!.]+$/, "")
    .trim();
  const normal = input
    .replace(/multiplied by|times|x|×/g, "*")
    .replace(/divided by|÷/g, "/")
    .replace(/plus/g, "+")
    .replace(/minus/g, "-");
  const tokens = normal.match(/\d+(?:\.\d+)?|[-+*/()]/g) || [];
  if (tokens.join("") !== normal.replace(/\s/g, "")) return;
  if (
    !tokens.some((t) => /^[+*/-]$/.test(t)) ||
    tokens.length < 3 ||
    tokens.length > 100
  )
    return;
  let i = 0;
  const atom = (): number => {
    const t = tokens[i++];
    if (t === "-") return -atom();
    if (t === "(") {
      const v = sum();
      if (tokens[i++] !== ")") return NaN;
      return v;
    }
    return Number(t);
  };
  function product() {
    let v = atom();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++],
        value = atom();
      if (op === "/" && value === 0) return NaN;
      v = op === "*" ? v * value : v / value;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++],
        value = product();
      v = op === "+" ? v + value : v - value;
    }
    return v;
  }
  const result = sum();
  if (i !== tokens.length || !Number.isFinite(result))
    return "That calculation is undefined.";
  return input + " = " + Number(result.toPrecision(12));
}

// Parse allergy disclosures separately from search-only exclusions. All
// supported aliases map to the same identifiers as the validated catalogue.
const names: Record<string, RegExp> = {
  peanut: /\b(?:peanuts?|groundnuts?|moongphali)\b|मूंगफली|వేరుశెనగ/g,
  tree_nut:
    /\b(?:tree[ _-]?nuts?|almonds?|cashews?|hazelnuts?|walnuts?|pecans?|pistachios?|badam|kaju)\b|काजू|బాదం/g,
  dairy: /\b(?:dairy|milk|lactose|doodh)\b|दूध|పాలు/g,
  gluten: /\b(?:gluten|wheat|celiac|coeliac)\b|गेहूं|గోధుమ/g,
  egg: /\beggs?\b|अंड[ेा]|గుడ్డు/g,
  soy: /\bsoya?\b/g,
  shellfish: /\b(?:shellfish|prawns?|shrimps?|crab|lobster)\b/g,
  fish: /\bfish\b/g,
  sesame: /\b(?:sesame|til)\b/g,
};
export function restrictions(q: string) {
  const values = new Set<string>();
  let rest = q;
  for (const [id, re] of Object.entries(names)) {
    rest = rest.replace(re, () => {
      values.add(id);
      return " # ";
    });
  }
  rest = rest.replace(/\b(nuts?|seafood)\b/g, (_, word) => {
    for (const n of word === "seafood"
      ? ["fish", "shellfish"]
      : ["peanut", "tree_nut"])
      values.add(n);
    return " # ";
  });
  const confirmation = /^confirm allergies\s*:/i.test(q);
  const allergy =
    /\ballerg(?:y|ies|ic|en|ens)\b|intoleran|anaphyla|celiac|coeliac|एलर्जी|అలర్జీ/.test(
      q,
    );
  const personal =
    /\b(?:i|we|my|our|child|friend|guests?|family|kid|daughter|son|someone|she|he)\b|मुझे|నాకు/.test(
      q,
    );
  // A denial never removes an existing protection. Explicit lists with
  // unrecognised entries require confirmation before any further additions.
  const denial =
    /^(?:i |we )?(?:(?:have |have got )?no (?:food )?allergies|(?:am |are |'m |'re )?not allergic(?: to [^.?!,]+)?|(?:do not|don't) have (?:any |a )?(?:food )?allergies)[.! ]*$/.test(
      q.replace(/^(i|we)'/, "$1 '"),
    ) && !/\b(?:but|except|however|although)\b/.test(q);
  const explicit =
    !denial &&
    (confirmation ||
      (/allerg(?:y|ies|ic)\b|intoleran|anaphyla|celiac|coeliac|एलर्जी|అలర్జీ/.test(
        q,
      ) &&
        (personal || !/[?]|\b(?:what|explain|is it|does|safe)\b/.test(q))) ||
      (/\b(?:cannot|can't|must not|can never) (?:eat|have|tolerate)\b/.test(
        q,
      ) &&
        (values.size > 0 || !/(?:hot|spicy) food/.test(q))));
  const negative =
    /\b(?:without|avoid(?:ing)?|no|excluding|exclude|free of|free from|allergic|cannot eat|can't eat|must not eat|do not eat|don't eat|(?:do not|don't|doesn't|does not|not|never) (?:include|contain|show|recommend|suggest|with|have))\b|[- ]free\b|intoleran|celiac|coeliac|बिना|లేకుండా/.test(
      q,
    );
  const safeQuestion =
    /\b(?:safe|contains?|ingredients?|guarantee|allergens?|can i eat|can i have)\b|cross[ -]?contact/.test(
      q,
    );
  const masked = rest.replace(/\s+/g, " ").trim();
  const unknown =
    /#[ ]*(?:,|and\b|or\b|&|\/)[ ]*(?!(?:and )?#|(?:show|find|what|please|is|can|do|but|i|which|could|my|tell|give|add|avoid|no|safe|must|allerg\w*|cannot|how|where)\b)[a-z]+|\b(?:allergic to|allergies to|intolerant to|can't eat|cannot eat) (?!#|(?:hot|spicy) food)[a-z]+|\b[a-z]+ (?:and|or) # allerg/.test(
      masked,
    );
  const uncertain = !!(
    explicit &&
    (!values.size ||
      unknown ||
      (confirmation &&
        rest
          .replace(/^confirm allergies\s*:/, "")
          .replace(/#|\band\b|[,.\s&]/g, "") !== ""))
  );
  return {
    values: allergen.array().parse([...values]),
    confirmation,
    explicit,
    negative,
    safeQuestion,
    allergy,
    uncertain,
  };
}
const act = z.enum([
  "cart",
  "math",
  "edit",
  "review",
  "orders",
  "safety",
  "search",
  "general",
  "undo",
  "clear",
  "hypothetical",
]);
const planSchema = z.object({
  acts: z.array(act).min(1),
  negated: z.boolean(),
  calculation: z.string().optional(),
  edit: z
    .object({
      verb: z.enum(["add", "remove", "set"]),
      target: z.string().min(1),
    })
    .optional(),
  allergens: z.array(allergen),
  date: z.string().optional(),
});
export function understand(q: string) {
  const protection = restrictions(q);
  const acts: z.infer<typeof act>[] = [];
  const negated =
    /\b(?:not|never|no|don't|do not|won't|stop|unless|without|instead of|except|avoid|cancel|don't want|cannot|can't)\b/.test(
      q,
    );
  const qFixed = spellCorrectText(q).corrected;
  const typedLimit =
    /^(?:please )?(?:make it|change it to|set it to)\b.*(?:₹|\b(?:minutes?|mins?|rupees?|ratings?|stars?|people)\b)/.test(
      q,
    ) ||
    /^(?:please )?(?:make it|change it to|set it to)\b.*(?:₹|\b(?:minutes?|mins?|rupees?|ratings?|stars?|people)\b)/.test(
      qFixed,
    );
  const teluguOrdinalMap: Record<string, string> = {
    మొదటిది: "first",
    ఒకటోది: "first",
    రెండోది: "second",
    రెండవది: "second",
    మూడోది: "third",
    మూడవది: "third",
    నాలుగోది: "fourth",
    నాలుగవది: "fourth",
    ఐదోది: "fifth",
  };
  const teAdd = q.match(/(మొదటిది|ఒకటోది|రెండోది|రెండవది|మూడోది|మూడవది|నాలుగోది|నాలుగవది|ఐదోది).*(?:add|యాడ్|వేయ)/i);
  const qLead = q.replace(/^(?:(?:okay|ok|alright|sure|fine|yes|then|now|please|pls|just)[, ]+)+/i, "").trim();
  const qFixedLead = qFixed.replace(/^(?:(?:okay|ok|alright|sure|fine|yes|then|now|please|pls|just)[, ]+)+/i, "").trim();
  const match = typedLimit
    ? null
    : teAdd
      ? [teAdd[0], "add", teluguOrdinalMap[teAdd[1]]]
      : qLead.match(
          /^(add|remove|make it|change it to|set it to)\s+(.+?)\s*[.!]?$/,
        ) ??
        qFixedLead.match(
          /^(add|remove|make it|change it to|set it to)\s+(.+?)\s*[.!]?$/,
        );
  const edit = match
    ? {
        verb:
          match[1] === "remove" ? "remove" : match[1] === "add" ? "add" : "set",
        target: match[2],
      }
    : undefined;
  const calculation = q
    .split(/\s+and\s+|[;,]/)
    .map((p) => arithmetic(p.trim()))
    .find(Boolean);
  const date = q.match(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/)?.[0];
  if (
    protection.explicit ||
    protection.allergy ||
    (protection.negative && protection.values.length)
  )
    acts.push("safety");
  if (calculation) acts.push("math");
  const searchLike =
    /\b(?:show|find|list|browse|search|under|below|between|dishes?|meals?|food under|buy|add|remove)\b/.test(
      q,
    ) && !/\b(?:my|our)\s+(?:remaining\s+|left\s+|current\s+|saved\s+)?budget\b/.test(q);
  const etaQuestion =
    /\b(?:how long|when)\b.*\b(?:food|meal|delivery|order)\b.*\b(?:take|arrive|reach|come)\b/.test(
      q,
    ) && !/\b(?:cancel|placed|previous|last|history|status|track)\b/.test(q);
  const budgetQuestion =
    etaQuestion ||
    (!searchLike &&
      !calculation &&
      !/\border\s+(?:a|an|me|some|\d+|the|my|it|this|that)\b/.test(q) &&
      !/^(?:what if|suppose|imagine|if i|how much would|how much will)\b/.test(q) &&
      (/\b(?:my|our)\s+(?:remaining\s+|left\s+|current\s+|saved\s+|total\s+)?budget\b/.test(q) ||
        /\b(?:remaining|left)\s+(?:budget|balance|money|amount|spend)\b/.test(q) ||
        /\b(?:how much|what(?:'s| is| was))\b.*\b(?:budget|left|remaining|spend|bill|cost|total)\b/.test(q) ||
        /\bbudget\b.*\b(?:left|remaining|balance|status|limit)\b/.test(q) ||
        /\b(?:can i|could i|do i have enough to)\s+afford\b/.test(q) ||
        /\bam i (?:over|within|under) budget\b/.test(q) ||
        /\b(?:what(?:'s| is| was)|where(?:'s| is))\s+(?:my\s+)?(?:delivery\s+)?(?:address|eta|total|bill|restaurant)\b/.test(q) ||
        /\bwhich restaurant\b.*\b(?:order|cart|from|is it)\b/.test(q)));
  if (!teAdd && (/\b(?:cart|basket|bag mein)\b/.test(q) || budgetQuestion))
    acts.push("cart");
  if (
    /^(?:what if|suppose|imagine|if i|how much would|how much will)\b/.test(q)
  )
    acts.push("hypothetical");
  if (
    /^(((please )?(clear|empty)( my| the)? cart)|confirm clear cart)[.!]?$/.test(
      q,
    )
  )
    acts.push("clear");
  if (
    /^(?:confirm )?(?:undo|revert)(?: that| last change)?(?:[.!]?(?: i only asked .*)?)$/.test(
      q,
    )
  )
    acts.push("undo");
  if (
    /\b(track|cancel|where|my|show|list|history|status)\b.*\borders?\b|\border (history|status)\b/.test(
      q,
    )
  )
    acts.push("orders");
  if (
    /\b(?:checkout|check out|place (?:my |the )?order|confirm (?:my |the )?order)\b/.test(
      qFixed,
    ) &&
    !negated
  )
    acts.push("review");
  if (edit && !negated && !/[?]|\b(if|but|instead|maybe|or|actually)\b/.test(q))
    acts.push("edit");
  if (!acts.length)
    acts.push(
      /\b(food|meals?|show|menu|find|under|spice|desserts?)\b/.test(q)
        ? "search"
        : "general",
    );
  return {
    ...planSchema.parse({
      acts,
      calculation,
      edit,
      date,
      negated,
      allergens: protection.values,
    }),
    protection,
  };
}
