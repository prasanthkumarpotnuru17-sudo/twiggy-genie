// Optional CPU-only inference. A single bounded queue protects local RAM.
let loaded,
  tail = Promise.resolve(),
  pending = 0;
async function init() {
  const { getLlama, LlamaChatSession } = await import("node-llama-cpp");
  const llama = await getLlama({ gpu: false, build: "never" });
  const model = await llama.loadModel({ modelPath: process.env.GENIE_GGUF });
  const context = await model.createContext({ contextSize: 3072, threads: 2 });
  return async (messages, writing, signal) => {
    const session = new LlamaChatSession({
      contextSequence: context.getSequence(),
      systemPrompt: writing
        ? "You are a helpful writing assistant. Reply with only the requested text, respecting the exact number of lines. Never perform actions."
        : messages[0].content,
    });
    try {
      if (writing) {
        const request = messages.at(-1).content;
        const count = request
          .match(/\b(two|three|four|five|six|[2-8])[- ]lines?\b/i)?.[1]
          ?.toLowerCase();
        const n =
          Number(count) ||
          { two: 2, three: 3, four: 4, five: 5, six: 6 }[count];
        if (n) {
          const lines = await llama.createGrammarForJsonSchema({
            type: "object",
            properties: Object.fromEntries(
              Array.from({ length: n }, (_, i) => [
                "line" + (i + 1),
                { type: "string" },
              ]),
            ),
          });
          const raw = await session.prompt(
            request +
              " Return a JSON object with one distinct sentence per line field. Include the occasion explicitly.",
            {
              grammar: lines,
              temperature: 0,
              maxTokens: 240,
              signal,
            },
          );
          const answer = Object.values(lines.parse(raw))
            .map((v) => String(v).replace(/\s+/g, " ").trim())
            .join("\n");
          return { intent: "general", answer, query: "" };
        }
        const answer = await session.prompt(request, {
          temperature: 0.25,
          maxTokens: 180,
          signal,
        });
        return { intent: "general", answer, query: "" };
      }
      const previous = messages
        .slice(1, -1)
        .map((m) => m.role + ": " + m.content.slice(0, 180))
        .join("\n");
      const translating = messages[0].content.startsWith("Translate from ");
      const input = translating
        ? messages.at(-1).content
        : (previous ? "Previous conversation:\n" + previous + "\n" : "") +
          "Current request: " +
          messages.at(-1).content;
      const answer = await session.prompt(input, {
        temperature: 0,
        maxTokens: translating ? 84 : 150,
        signal,
      });
      return { intent: "general", answer, query: "" };
    } finally {
      session.dispose({ disposeSequence: true });
    }
  };
}
export async function generate(
  messages,
  writing = false,
  signal = AbortSignal.timeout(45000),
) {
  if (pending >= 3) throw Error("Local inference queue full");
  pending++;
  const result = tail.then(async () => {
    signal.throwIfAborted();
    loaded ??= init().catch((e) => {
      loaded = undefined;
      throw e;
    });
    const predict = await loaded;
    signal.throwIfAborted();
    return predict(messages, writing, signal);
  });
  tail = result.then(
    () => {},
    () => {},
  );
  try {
    return await result;
  } finally {
    pending--;
  }
}
