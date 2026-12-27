import { readFileSync } from "node:fs";

export type IntentLabel =
  | "order"
  | "add"
  | "remove"
  | "place_order"
  | "cancel_order"
  | "search"
  | "availability"
  | "cart_budget"
  | "profile"
  | "capability"
  | "safety"
  | "undo";

type StoredModels = {
  metrics: {
    intents: IntentLabel[];
    train_samples: number;
    val_samples: number;
    features: number;
    val_accuracy: {
      logistic_regression_ml: number;
      mlp_neural_network_dl: number;
      hybrid_ensemble: number;
    };
  };
  vocab: string[];
  idf: number[];
  lr: { W: number[][]; b: number[] };
  mlp: {
    h1: number;
    h2: number;
    W1: number[][];
    b1: number[];
    W2: number[][];
    b2: number[];
    W3: number[][];
    b3: number[];
  };
};

let cache: (StoredModels & { featIndex: Map<string, number> }) | null = null;
function load() {
  if (cache) return cache;
  const raw: StoredModels = JSON.parse(
    readFileSync(new URL("../data/ml-models.json", import.meta.url), "utf8"),
  );
  cache = {
    ...raw,
    featIndex: new Map(raw.vocab.map((f, i) => [f, i])),
  };
  return cache;
}

function tokenize(text: string): string[] {
  const norm = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = norm.split(" ").filter(Boolean);
  const feats: string[] = [];
  for (const w of words) {
    feats.push("w:" + w);
    const pad = `<${w}>`;
    for (let i = 0; i <= pad.length - 3; i++)
      feats.push("c:" + pad.slice(i, i + 3));
  }
  for (let i = 0; i < words.length - 1; i++)
    feats.push("b:" + words[i] + "_" + words[i + 1]);
  return feats;
}

function softmax(logits: number[]): number[] {
  let max = -Infinity;
  for (const v of logits) if (v > max) max = v;
  const exps = logits.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

const argmax = (arr: number[]) => {
  let bi = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[bi]) bi = i;
  return bi;
};

export function getMLMetrics() {
  return load().metrics;
}

export function predictIntentML(text: string) {
  const start = performance.now();
  const m = load();
  const counts = new Map<number, number>();
  for (const f of tokenize(text)) {
    const idx = m.featIndex.get(f);
    if (idx !== undefined) counts.set(idx, (counts.get(idx) ?? 0) + 1);
  }
  const vec: [number, number][] = [];
  let normSq = 0;
  for (const [idx, cnt] of counts.entries()) {
    const v = (1 + Math.log(cnt)) * m.idf[idx];
    vec.push([idx, v]);
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq) || 1;
  for (const pair of vec) pair[1] /= norm;

  const intents = m.metrics.intents;
  const C = intents.length;

  // 1) Classical ML — Multinomial Logistic Regression
  const lrLogits = new Array<number>(C);
  for (let c = 0; c < C; c++) {
    let s = m.lr.b[c];
    for (const [idx, v] of vec) s += m.lr.W[c][idx] * v;
    lrLogits[c] = s;
  }
  const lrProbs = softmax(lrLogits);

  // 2) Deep Learning — 3-layer MLP (Dense 48 ReLU -> Dense 24 ReLU -> Softmax)
  const { h1, h2, W1, b1, W2, b2, W3, b3 } = m.mlp;
  const a1 = new Array<number>(h1);
  for (let i = 0; i < h1; i++) {
    let s = b1[i];
    for (const [idx, v] of vec) s += W1[i][idx] * v;
    a1[i] = s > 0 ? s : 0;
  }
  const a2 = new Array<number>(h2);
  for (let i = 0; i < h2; i++) {
    let s = b2[i];
    for (let j = 0; j < h1; j++) s += W2[i][j] * a1[j];
    a2[i] = s > 0 ? s : 0;
  }
  const mlpLogits = new Array<number>(C);
  for (let c = 0; c < C; c++) {
    let s = b3[c];
    for (let j = 0; j < h2; j++) s += W3[c][j] * a2[j];
    mlpLogits[c] = s;
  }
  const mlpProbs = softmax(mlpLogits);

  // Ensemble (45% Logistic Regression ML + 55% Deep Learning MLP)
  const ensProbs = lrProbs.map((v, i) => 0.45 * v + 0.55 * mlpProbs[i]);
  const top = argmax(ensProbs);
  return {
    intent: intents[top],
    confidence: Number(ensProbs[top].toFixed(4)),
    mlIntent: intents[argmax(lrProbs)],
    dlIntent: intents[argmax(mlpProbs)],
    ms: Number((performance.now() - start).toFixed(2)),
    embedding: a2.map((v) => Number(v.toFixed(4))),
  };
}
