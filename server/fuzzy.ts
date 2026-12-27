import { dishes, restaurants, type Dish } from "./catalogue.ts";

// Damerau-Levenshtein distance handles insertions, deletions, substitutions, and adjacent transpositions.
export function editDistance(a: string, b: string): number {
  const m = a.length,
    n = b.length;
  if (!m) return n;
  if (!n) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array(n + 1).fill(0),
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

export function charTrigrams(s: string): Set<string> {
  const padded = `  ${s}  `;
  const out = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) out.add(padded.slice(i, i + 3));
  return out;
}

export function similarity(a: string, b: string): number {
  const x = a.toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim();
  const y = b.toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim();
  if (!x || !y) return 0;
  if (x === y) return 1;
  const maxLen = Math.max(x.length, y.length);
  const lev = 1 - editDistance(x, y) / maxLen;
  const tx = charTrigrams(x),
    ty = charTrigrams(y);
  let hit = 0;
  for (const g of tx) if (ty.has(g)) hit++;
  const tri = hit / Math.max(1, tx.size + ty.size - hit);
  return Math.max(lev, tri, 0.55 * lev + 0.45 * tri);
}

// Collapse repeated typos like "burgger" -> "burger", "pani purri" -> "pani puri", "pizzza" -> "pizza".
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9\u0900-\u097f\u0c00-\u0c7f\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const collapseRepeats = (w: string) => w.replace(/(.)\1{2,}/g, "$1$1");

// Dynamic vocabulary built from the live catalogue (dishes, cuisines, restaurants) + core commands.
const coreVocab = [
  "add",
  "remove",
  "delete",
  "cart",
  "basket",
  "order",
  "orders",
  "place",
  "confirm",
  "cancel",
  "checkout",
  "budget",
  "remaining",
  "balance",
  "total",
  "afford",
  "delivery",
  "address",
  "profile",
  "allergies",
  "allergy",
  "allergic",
  "diet",
  "veg",
  "vegetarian",
  "nonveg",
  "jain",
  "eggetarian",
  "spicy",
  "mild",
  "sweet",
  "dessert",
  "desserts",
  "healthy",
  "quick",
  "fast",
  "cheap",
  "under",
  "below",
  "within",
  "minutes",
  "show",
  "find",
  "have",
  "available",
  "dishes",
  "dish",
  "menu",
  "restaurant",
  "restaurants",
  "compare",
  "undo",
  "clear",
  "help",
  "capabilities",
  "tasks",
  "task",
  "need",
  "want",
  "burger",
  "biryani",
  "pizza",
  "dosa",
  "idli",
  "paneer",
  "chicken",
  "salad",
  "pasta",
  "noodles",
  "curry",
  "samosa",
  "paratha",
  "naan",
  "roti",
  "thali",
  "roll",
  "wrap",
  "momos",
  "tikka",
  "masala",
  "chole",
  "dal",
  "pulao",
  "fried",
  "rice",
  "soup",
  "sandwich",
  "cake",
  "brownie",
  "ice",
  "cream",
  "gulab",
  "jamun",
  "rasmalai",
  "halwa",
  "kheer",
  "lassi",
  "chai",
  "coffee",
  "pani",
  "puri",
  "chaat",
  "prawn",
  "fish",
  "egg",
  "donut",
  "mutton",
  "kebab",
  "tandoori",
  "butter",
  "cheese",
  "chocolate",
  "hyderabadi",
  "margherita",
  "mysore",
];

let vocabCache: Set<string> | null = null;
function getVocab(): Set<string> {
  if (vocabCache) return vocabCache;
  const v = new Set(coreVocab);
  for (const d of dishes) {
    for (const w of d.name.toLowerCase().split(/[^a-z]+/)) {
      if (w.length >= 3) v.add(w);
    }
  }
  for (const r of restaurants) {
    for (const w of (r.cuisine + " " + r.name).toLowerCase().split(/[^a-z]+/)) {
      if (w.length >= 3) v.add(w);
    }
  }
  vocabCache = v;
  return v;
}

const protectedShort = new Set([
  "the",
  "and",
  "for",
  "are",
  "but",
  "not",
  "you",
  "all",
  "can",
  "had",
  "her",
  "was",
  "one",
  "our",
  "out",
  "day",
  "get",
  "has",
  "him",
  "his",
  "how",
  "its",
  "may",
  "new",
  "now",
  "old",
  "see",
  "two",
  "way",
  "who",
  "yes",
  "non",
  "any",
  "too",
  "use",
  "put",
  "try",
  "ask",
  "own",
  "say",
  "she",
  "run",
  "set",
  "pay",
  "buy",
  "low",
  "hot",
  "eat",
  "off",
  "few",
  "veg",
  "egg",
  "dal",
  "tea",
  "make",
  "take",
  "give",
  "have",
  "want",
  "need",
  "like",
  "good",
  "best",
  "fast",
  "less",
  "more",
  "mins",
  "time",
  "what",
  "when",
  "that",
  "this",
  "with",
  "from",
  "your",
  "will",
  "just",
  "some",
  "only",
  "also",
  "then",
  "here",
  "same",
  "sure",
  "okay",
  "done",
  "stop",
  "wait",
  "kind",
  "list",
  "find",
  "show",
  "help",
  "much",
  "many",
  "left",
  "cost",
  "else",
  "full",
  "high",
  "half",
  "both",
  "very",
  "into",
  "over",
  "been",
  "were",
  "they",
  "them",
  "said",
  "keep",
  "tell",
  "next",
  "last",
  "back",
  "open",
  "near",
  "made",
  "late",
  "meal",
  "pick",
  "food",
  "work",
  "does",
  "fine",
  "diet",
  "cart",
  "menu",
  "free",
  "warm",
  "cold",
  "mild",
  "soft",
  "long",
  "many",
  "week",
  "days",
  "hour",
  "mins",
  "pack",
  "item",
  "dish",
  "plus",
  "each",
  "zero",
  "five",
  "four",
  "nine",
  "ones",
  "save",
  "safe",
  "skip",
  "sort",
  "swap",
  "edit",
  "info",
  "view",
  "send",
  "call",
  "chat",
  "talk",
  "plan",
  "care",
  "home",
  "city",
  "name",
  "rate",
  "size",
  "type",
  "real",
  "live",
  "else",
  "part",
  "even",
  "well",
  "such",
  "most",
  "down",
  "away",
  "come",
  "goes",
  "went",
  "know",
  "look",
  "love",
  "feel",
  "head",
  "body",
  "mind",
  "turn",
  "move",
  "read",
  "once",
  "both",
  "than",
  "must",
  "could",
  "would",
  "should",
  "after",
  "before",
  "about",
  "under",
  "above",
  "between",
  "worked",
  "healthy",
  "protein",
  "balanced",
  "suggest",
  "recommend",
  "arrives",
  "quickly",
  "because",
  "dinner",
  "breakfast",
  "lunch",
  "snacks",
  "evening",
  "morning",
  "night",
]);

export function correctWord(word: string): string {
  const w = collapseRepeats(word.toLowerCase());
  if (w.length < 4 || /^\d+$/.test(w) || protectedShort.has(w)) return word;
  const vocab = getVocab();
  if (vocab.has(w)) return w;
  // Also allow simple plural stemming ("burgers" -> "burger", "biryanis" -> "biryani")
  if (w.endsWith("s") && vocab.has(w.slice(0, -1))) return w;
  if (w.endsWith("es") && vocab.has(w.slice(0, -2))) return w;

  let best = word;
  let bestScore = 0;
  const maxDist = w.length <= 5 ? 1 : w.length <= 8 ? 2 : 3;
  // Also check single collapsed-double variant ("burgger" -> "burger", "purri" -> "puri")
  const dedup = w.replace(/(.)\1+/g, "$1");
  for (const cand of vocab) {
    if (Math.abs(cand.length - w.length) > maxDist) continue;
    const d1 = editDistance(w, cand);
    const d2 = editDistance(dedup, cand.replace(/(.)\1+/g, "$1"));
    const d = Math.min(d1, d2);
    if (d <= maxDist) {
      const score = 1 - d / Math.max(w.length, cand.length) + (w[0] === cand[0] ? 0.08 : 0);
      if (score > bestScore && (d2 === 0 || d1 <= maxDist)) {
        bestScore = score;
        best = cand;
      }
    }
  }
  return bestScore >= 0.72 ? best : word;
}

export function spellCorrectText(text: string): {
  corrected: string;
  changed: boolean;
} {
  let changed = false;
  const corrected = text
    .split(/(\s+)/)
    .map((tok) => {
      if (!/^[a-zA-Z]{4,}$/.test(tok)) return tok;
      const fixed = correctWord(tok);
      if (fixed.toLowerCase() !== tok.toLowerCase()) {
        changed = true;
        return fixed;
      }
      return tok;
    })
    .join("");
  return { corrected, changed };
}

export function rankDishesFuzzy(
  rawQuery: string,
  pool: Dish[],
  limit = 6,
): { dish: Dish; score: number }[] {
  const cleaned = normalizeText(rawQuery)
    .replace(/\b(?:the|a|an|my|some|please|pls|plz|one|to|cart|basket|dish|food|item|me|from)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  const corrected = spellCorrectText(cleaned).corrected;
  const tokens = corrected.split(" ").filter((t) => t.length >= 2);
  const scored: { dish: Dish; score: number }[] = [];

  for (const d of pool) {
    const name = normalizeText(d.name);
    let score = 0;
    if (name === cleaned || name === corrected) score = 1.0;
    else if (name.includes(corrected) && corrected.length >= 3) {
      score = 0.92 - Math.min(0.1, (name.length - corrected.length) / 100);
    } else if (name.includes(cleaned) && cleaned.length >= 3) {
      score = 0.9;
    } else {
      const nameWords = name.split(" ");
      let tokSum = 0;
      let tokHits = 0;
      for (const tok of tokens) {
        let bestTok = 0;
        for (const nw of nameWords) {
          if (nw === tok) {
            bestTok = 1;
            break;
          }
          const sim = similarity(tok, nw);
          if (sim > bestTok) bestTok = sim;
        }
        if (bestTok >= 0.72) tokHits++;
        tokSum += bestTok;
      }
      const tokenScore = tokens.length ? tokSum / tokens.length : 0;
      const wholeSim = similarity(corrected, name);
      if (tokHits === tokens.length && tokens.length > 0) {
        score = Math.max(wholeSim, 0.78 + 0.14 * tokenScore);
      } else {
        score = Math.max(wholeSim, tokenScore * 0.85);
      }
    }
    if (score >= 0.62) scored.push({ dish: d, score });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.dish.rating - a.dish.rating ||
      a.dish.price - b.dish.price,
  );
  return scored.slice(0, limit);
}

// Reset cache if catalogue changes at runtime
export function resetFuzzyCache() {
  vocabCache = null;
}
