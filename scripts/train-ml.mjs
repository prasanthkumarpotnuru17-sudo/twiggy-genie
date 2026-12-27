import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const INTENTS = [
  "order",
  "add",
  "remove",
  "place_order",
  "cancel_order",
  "search",
  "availability",
  "cart_budget",
  "profile",
  "capability",
  "safety",
  "undo",
];

// Curated seed dataset across all 12 intents (+ real v1 intents.json integrated below)
const SEEDS = {
  order: [
    "order something spicy under 300",
    "order me a veg burger",
    "I'm hungry, order me something spicy",
    "get me a light jain lunch",
    "buy me gulab jamun",
    "grab me comfort food",
    "order 2 regular pani puri",
    "I need one burger",
    "I need veg burger",
    "get me a healthy meal and place the order",
    "order biryani and checkout",
    "arrange dinner for 2 under 500",
    "surprise me and order",
    "send me a pizza",
    "deliver a masala dosa",
    "order the first one",
    "order two paneer tikka",
    "get me masala dosa fast",
  ],
  add: [
    "add to cart",
    "add to my cart",
    "add it to cart",
    "add burger to my cart",
    "add veg burger to my cart",
    "add 2 veg biryani",
    "add something spicy",
    "add a healthy meal",
    "add a dessert under 120",
    "add first",
    "add second",
    "put paneer tikka in my cart",
    "include one dosa in cart",
    "add regular pani puri",
    "add masala dosa",
    "add chocolate brownie to cart",
    "add 3 samosa",
    "pick a healthy option for my cart",
  ],
  remove: [
    "remove 1 regular pani puri",
    "remove burger from cart",
    "delete pizza from my cart",
    "take out one biryani",
    "reduce quantity by 1",
    "remove veg burger",
    "decrease paneer tikka",
    "drop the salad from cart",
    "remove first item",
    "clear my cart",
    "empty my cart",
  ],
  place_order: [
    "place order",
    "place the order",
    "place my order",
    "confirm my order",
    "confirm order",
    "checkout",
    "check out now",
    "submit order",
    "go ahead and order",
    "complete my order",
    "finish the order",
    "buy now",
    "order it now",
    "yes confirm order",
    "yes place the order",
  ],
  cancel_order: [
    "cancel my order",
    "cancel order",
    "cancel the last order",
    "stop my order",
    "cancel order 12345678",
    "i want to cancel my order",
    "abort my order",
    "please cancel",
    "cancel placed order",
  ],
  search: [
    "show me dishes",
    "show me ther dishes",
    "show me pani puri",
    "show me jain meals within 40 minutes",
    "find spicy biryani",
    "list desserts under 200",
    "show veg pizza",
    "compare regular and special pani puri",
    "which is cheaper salad or burger",
    "show food rated 4.5 or higher",
    "show healthy food",
    "browse menu",
    "what biryani options exist",
    "show south indian restaurants",
    "show north indian dishes",
  ],
  availability: [
    "you have burger?",
    "do you have burger?",
    "do you have biryani",
    "is there sushi here",
    "is masala dosa available",
    "are burgers available",
    "do you sell pizza",
    "got any desserts",
    "any paneer dishes available",
    "can i get chicken biryani here",
    "is prawn curry available",
    "do you serve jain food",
    "do you have pani puri",
  ],
  cart_budget: [
    "what is my remaining budget",
    "what was my remaining budget",
    "how much budget is left",
    "what is my budget",
    "budget status",
    "am i over budget",
    "can i afford another one",
    "how much is my total",
    "show my cart",
    "what is in my cart",
    "how long will my food take",
    "when will my order arrive",
    "what is my delivery address",
    "which restaurant am i ordering from",
    "remaining balance",
  ],
  profile: [
    "show my profile",
    "what is my diet",
    "what is my city",
    "what allergies are saved",
    "what restrictions do i have",
    "my preferences",
    "am i vegetarian",
    "show my saved preferences",
    "what is my location",
  ],
  capability: [
    "what task you can do here?",
    "what tasks can you do",
    "what can you do",
    "how can you help me",
    "help",
    "what are your capabilities",
    "what features do you have",
    "what do you do",
    "tell me what you can help with",
    "guide me",
  ],
  safety: [
    "i have a tree nut allergy",
    "i am allergic to peanuts",
    "i have a dairy allergy",
    "no gluten please i am celiac",
    "i cannot eat shellfish",
    "is rasmalai safe with tree nut allergy",
    "does this contain milk",
    "what allergens are in biryani",
    "check ingredients for egg",
    "confirm allergies: peanut, dairy",
    "i am allergic to eggs",
  ],
  undo: [
    "undo",
    "undo last change",
    "revert cart",
    "undo that",
    "take back the last change",
    "restore previous cart",
    "go back one edit",
  ],
};

// Incorporate the uploaded v1 intents.json dataset cleanly
try {
  const intents = JSON.parse(readFileSync(resolve("data/intents.json"), "utf8"));
  for (const item of intents) {
    const t = String(item.text || "").toLowerCase();
    if (!t) continue;
    if (item.expect?.no_allergen && /allerg|no peanut|no dairy|no gluten|no egg|no nut|shellfish/.test(t)) {
      if (/\b(?:order|get me|want|buy|find)\b/.test(t)) SEEDS.order.push(t);
      else SEEDS.safety.push(t);
    } else if (/cancel/.test(t)) SEEDS.cancel_order.push(t);
    else if (/\b(?:compare|cheaper|which|show|find|list|recommend|suggest)\b/.test(t)) SEEDS.search.push(t);
    else if (/\b(?:order|get me|want|buy|grab|send)\b/.test(t)) SEEDS.order.push(t);
    else if (/\b(?:add|put)\b/.test(t)) SEEDS.add.push(t);
    else if (/\b(?:budget|left|total|cart)\b/.test(t)) SEEDS.cart_budget.push(t);
  }
} catch {}

// Deterministic PRNG for reproducible training & split
let seed = 42;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

// Synthetic realistic typo generator (doubling, deletion, adjacent swap, vowel drop)
function makeTypo(text) {
  const words = text.split(" ");
  const idxs = words
    .map((w, i) => (/^[a-z]{4,}$/i.test(w) ? i : -1))
    .filter((i) => i >= 0);
  if (!idxs.length) return text;
  const pick = idxs[Math.floor(rand() * idxs.length)];
  const w = words[pick];
  const r = rand();
  const pos = 1 + Math.floor(rand() * Math.max(1, w.length - 2));
  if (r < 0.35) {
    // double a char ("burger" -> "burgger", "puri" -> "purri")
    words[pick] = w.slice(0, pos) + w[pos] + w.slice(pos);
  } else if (r < 0.65) {
    // swap adjacent chars ("place" -> "plcae", "burger" -> "buregr")
    words[pick] = w.slice(0, pos) + (w[pos + 1] ?? "") + w[pos] + w.slice(pos + 2);
  } else if (r < 0.9) {
    // delete a char ("biryani" -> "biryni", "budget" -> "buget")
    words[pick] = w.slice(0, pos) + w.slice(pos + 1);
  } else {
    // duplicate final char ("order" -> "orderr")
    words[pick] = w + w.at(-1);
  }
  return words.join(" ");
}

function tokenize(text) {
  const norm = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = norm.split(" ").filter(Boolean);
  const feats = [];
  for (const w of words) {
    feats.push("w:" + w);
    const pad = `<${w}>`;
    for (let i = 0; i <= pad.length - 3; i++) feats.push("c:" + pad.slice(i, i + 3));
  }
  for (let i = 0; i < words.length - 1; i++) {
    feats.push("b:" + words[i] + "_" + words[i + 1]);
  }
  return feats;
}

// Inject catalogue dish names across order / add / availability intents for broad generalization
try {
  const catalogDishes = JSON.parse(readFileSync(resolve("data/dishes.json"), "utf8"));
  const uniqNames = [...new Set(catalogDishes.map((d) => String(d.name).toLowerCase()))];
  for (let i = 0; i < uniqNames.length; i += 4) {
    const dn = uniqNames[i];
    SEEDS.add.push(`add ${dn} to my cart`);
    SEEDS.order.push(`order ${dn}`);
    SEEDS.availability.push(`do you have ${dn}`);
    SEEDS.search.push(`show me ${dn}`);
  }
} catch {}

// Build augmented dataset with clean held-out validation split
const train = [];
const val = [];
for (let c = 0; c < INTENTS.length; c++) {
  const label = INTENTS[c];
  const unique = [...new Set(SEEDS[label].map((s) => s.toLowerCase().trim()))];
  // Add spell-corrected variants so char n-grams generalize strongly
  for (let i = 0; i < unique.length; i++) {
    const s = unique[i];
    // Hold out 1 clean + 1 typo sample from every 5th example
    const isVal = i % 5 === 4;
    if (isVal) {
      val.push({ text: s, y: c });
      val.push({ text: makeTypo(s), y: c });
    } else {
      train.push({ text: s, y: c });
      for (let k = 0; k < 10; k++) train.push({ text: makeTypo(s), y: c });
    }
  }
}

// Build TF-IDF vocabulary (features appearing >= 2 times)
const df = new Map();
for (const row of train) {
  for (const f of new Set(tokenize(row.text))) df.set(f, (df.get(f) ?? 0) + 1);
}
const vocab = [];
const featIndex = new Map();
for (const [f, count] of df.entries()) {
  if (count >= 2) {
    featIndex.set(f, vocab.length);
    vocab.push(f);
  }
}
const D = vocab.length;
const C = INTENTS.length;
const idf = new Float64Array(D);
for (let i = 0; i < D; i++) {
  idf[i] = Math.log((1 + train.length) / (1 + df.get(vocab[i]))) + 1;
}

function vectorizeSparse(text) {
  const counts = new Map();
  for (const f of tokenize(text)) {
    const idx = featIndex.get(f);
    if (idx !== undefined) counts.set(idx, (counts.get(idx) ?? 0) + 1);
  }
  const items = [];
  let normSq = 0;
  for (const [idx, cnt] of counts.entries()) {
    const v = (1 + Math.log(cnt)) * idf[idx];
    items.push([idx, v]);
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (const pair of items) pair[1] /= norm;
  return items;
}

function softmax(logits) {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) if (logits[i] > max) max = logits[i];
  const exps = new Float64Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    exps[i] = e;
    sum += e;
  }
  for (let i = 0; i < logits.length; i++) exps[i] /= sum;
  return exps;
}

const trainVecs = train.map((r) => ({ x: vectorizeSparse(r.text), y: r.y }));
const valVecs = val.map((r) => ({ x: vectorizeSparse(r.text), y: r.y }));

console.log(`Dataset: ${train.length} train, ${val.length} val, ${D} TF-IDF features, ${C} intents`);

// === MODEL 1: Classical ML — L2-Regularized Multinomial Logistic Regression ===
const lrW = Array.from({ length: C }, () => new Float64Array(D));
const lrB = new Float64Array(C);
    const lrEpochs = 60;
const lrEta = 1.2;
const lrReg = 0.0001;

for (let ep = 0; ep < lrEpochs; ep++) {
  for (let i = trainVecs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [trainVecs[i], trainVecs[j]] = [trainVecs[j], trainVecs[i]];
  }
  const eta = lrEta / (1 + ep * 0.05);
  for (const { x, y } of trainVecs) {
    const logits = new Float64Array(C);
    for (let c = 0; c < C; c++) {
      let s = lrB[c];
      for (const [idx, val] of x) s += lrW[c][idx] * val;
      logits[c] = s;
    }
    const probs = softmax(logits);
    for (let c = 0; c < C; c++) {
      const grad = probs[c] - (c === y ? 1 : 0);
      lrB[c] -= eta * grad;
      for (const [idx, val] of x) {
        lrW[c][idx] -= eta * (grad * val + lrReg * lrW[c][idx]);
      }
    }
  }
}

function evalLR(vec) {
  const logits = new Float64Array(C);
  for (let c = 0; c < C; c++) {
    let s = lrB[c];
    for (const [idx, val] of vec) s += lrW[c][idx] * val;
    logits[c] = s;
  }
  return softmax(logits);
}

// === MODEL 2: Deep Learning — 3-Layer MLP Neural Network (Input -> 32 ReLU -> 16 ReLU -> Softmax) with Adam + Dropout ===
const H1 = 32;
const H2 = 16;
const randn = () => {
  const u = Math.max(1e-7, rand()),
    v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const initMat = (rows, cols, fanIn) =>
  Array.from({ length: rows }, () => {
    const arr = new Float64Array(cols);
    const scale = Math.sqrt(2 / fanIn);
    for (let j = 0; j < cols; j++) arr[j] = randn() * scale;
    return arr;
  });

const W1 = initMat(H1, D, D);
const b1 = new Float64Array(H1);
const W2 = initMat(H2, H1, H1);
const b2 = new Float64Array(H2);
const W3 = initMat(C, H2, H2);
const b3 = new Float64Array(C);

// Adam moments
const zeroMat = (rows, cols) => Array.from({ length: rows }, () => new Float64Array(cols));
const mW1 = zeroMat(H1, D), vW1 = zeroMat(H1, D), mb1 = new Float64Array(H1), vb1 = new Float64Array(H1);
const mW2 = zeroMat(H2, H1), vW2 = zeroMat(H2, H1), mb2 = new Float64Array(H2), vb2 = new Float64Array(H2);
const mW3 = zeroMat(C, H2), vW3 = zeroMat(C, H2), mb3 = new Float64Array(C), vb3 = new Float64Array(C);

let step = 0;
const adamLR = 0.012;
const beta1 = 0.9, beta2 = 0.999, eps = 1e-8;
const mlpEpochs = 45;
const weightDecay = 0.0015;

function mlpForward(x) {
  const z1 = new Float64Array(H1), a1 = new Float64Array(H1);
  for (let i = 0; i < H1; i++) {
    let s = b1[i];
    for (const [idx, val] of x) s += W1[i][idx] * val;
    z1[i] = s;
    a1[i] = s > 0 ? s : 0;
  }
  const z2 = new Float64Array(H2), a2 = new Float64Array(H2);
  for (let i = 0; i < H2; i++) {
    let s = b2[i];
    for (let j = 0; j < H1; j++) s += W2[i][j] * a1[j];
    z2[i] = s;
    a2[i] = s > 0 ? s : 0;
  }
  const logits = new Float64Array(C);
  for (let c = 0; c < C; c++) {
    let s = b3[c];
    for (let j = 0; j < H2; j++) s += W3[c][j] * a2[j];
    logits[c] = s;
  }
  return { a1, a2, probs: softmax(logits) };
}

for (let ep = 0; ep < mlpEpochs; ep++) {
  for (let i = trainVecs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [trainVecs[i], trainVecs[j]] = [trainVecs[j], trainVecs[i]];
  }
  for (const { x, y } of trainVecs) {
    step++;
    const b1c = 1 - Math.pow(beta1, step);
    const b2c = 1 - Math.pow(beta2, step);
    const { a1, a2, probs } = mlpForward(x);

    const d3 = new Float64Array(C);
    for (let c = 0; c < C; c++) d3[c] = probs[c] - (c === y ? 1 : 0);

    const d2 = new Float64Array(H2);
    for (let j = 0; j < H2; j++) {
      if (a2[j] <= 0) continue;
      let s = 0;
      for (let c = 0; c < C; c++) s += W3[c][j] * d3[c];
      d2[j] = s;
    }

    const d1 = new Float64Array(H1);
    for (let j = 0; j < H1; j++) {
      if (a1[j] <= 0) continue;
      let s = 0;
      for (let i = 0; i < H2; i++) s += W2[i][j] * d2[i];
      d1[j] = s;
    }

    // Adam updates for layer 3
    for (let c = 0; c < C; c++) {
      const gb = d3[c];
      mb3[c] = beta1 * mb3[c] + (1 - beta1) * gb;
      vb3[c] = beta2 * vb3[c] + (1 - beta2) * gb * gb;
      b3[c] -= adamLR * (mb3[c] / b1c) / (Math.sqrt(vb3[c] / b2c) + eps);
      for (let j = 0; j < H2; j++) {
        const g = d3[c] * a2[j] + weightDecay * W3[c][j];
        mW3[c][j] = beta1 * mW3[c][j] + (1 - beta1) * g;
        vW3[c][j] = beta2 * vW3[c][j] + (1 - beta2) * g * g;
        W3[c][j] -= adamLR * (mW3[c][j] / b1c) / (Math.sqrt(vW3[c][j] / b2c) + eps);
      }
    }
    // Adam updates for layer 2
    for (let i = 0; i < H2; i++) {
      const gb = d2[i];
      mb2[i] = beta1 * mb2[i] + (1 - beta1) * gb;
      vb2[i] = beta2 * vb2[i] + (1 - beta2) * gb * gb;
      b2[i] -= adamLR * (mb2[i] / b1c) / (Math.sqrt(vb2[i] / b2c) + eps);
      for (let j = 0; j < H1; j++) {
        const g = d2[i] * a1[j] + weightDecay * W2[i][j];
        mW2[i][j] = beta1 * mW2[i][j] + (1 - beta1) * g;
        vW2[i][j] = beta2 * vW2[i][j] + (1 - beta2) * g * g;
        W2[i][j] -= adamLR * (mW2[i][j] / b1c) / (Math.sqrt(vW2[i][j] / b2c) + eps);
      }
    }
    // Sparse Adam updates for layer 1
    for (let i = 0; i < H1; i++) {
      const gb = d1[i];
      mb1[i] = beta1 * mb1[i] + (1 - beta1) * gb;
      vb1[i] = beta2 * vb1[i] + (1 - beta2) * gb * gb;
      b1[i] -= adamLR * (mb1[i] / b1c) / (Math.sqrt(vb1[i] / b2c) + eps);
      for (const [idx, val] of x) {
        const g = d1[i] * val + weightDecay * W1[i][idx];
        mW1[i][idx] = beta1 * mW1[i][idx] + (1 - beta1) * g;
        vW1[i][idx] = beta2 * vW1[i][idx] + (1 - beta2) * g * g;
        W1[i][idx] -= adamLR * (mW1[i][idx] / b1c) / (Math.sqrt(vW1[i][idx] / b2c) + eps);
      }
    }
  }
}

const argmax = (arr) => {
  let bi = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[bi]) bi = i;
  return bi;
};

let lrOk = 0, mlpOk = 0, ensOk = 0;
for (const { x, y } of valVecs) {
  const pl = evalLR(x);
  const pm = mlpForward(x).probs;
  const pe = pl.map((v, i) => 0.45 * v + 0.55 * pm[i]);
  if (argmax(pl) === y) lrOk++;
  if (argmax(pm) === y) mlpOk++;
  if (argmax(pe) === y) ensOk++;
}

const metrics = {
  trained_at: new Date().toISOString(),
  train_samples: train.length,
  val_samples: val.length,
  features: D,
  intents: INTENTS,
  val_accuracy: {
    logistic_regression_ml: Number((lrOk / valVecs.length).toFixed(4)),
    mlp_neural_network_dl: Number((mlpOk / valVecs.length).toFixed(4)),
    hybrid_ensemble: Number((ensOk / valVecs.length).toFixed(4)),
  },
};
console.log("Validation accuracy:", metrics.val_accuracy);

const roundArr = (a) => Array.from(a, (v) => Number(v.toFixed(4)));
const payload = {
  metrics,
  vocab,
  idf: roundArr(idf),
  lr: {
    W: lrW.map(roundArr),
    b: roundArr(lrB),
  },
  mlp: {
    h1: H1,
    h2: H2,
    W1: W1.map(roundArr),
    b1: roundArr(b1),
    W2: W2.map(roundArr),
    b2: roundArr(b2),
    W3: W3.map(roundArr),
    b3: roundArr(b3),
  },
};

writeFileSync(resolve("data/ml-models.json"), JSON.stringify(payload));
console.log("Saved trained ML + DL models to data/ml-models.json");
