import { z } from "zod";
export type ModelConfig = { key: string; name: string };
const response = z.object({
  intent: z.literal("general"),
  answer: z.string().trim().min(1).max(3600),
});
const metrics = {
  requests: 0,
  timeouts: 0,
  invalid: 0,
  failures: 0,
  aborted: 0,
};
export async function respond(
  text: string,
  model: ModelConfig | undefined,
  history: { role: string; content: string }[],
  writing: boolean,
  signal?: AbortSignal,
) {
  const local = process.env.OLLAMA_MODEL;
  const provider = process.env.GENIE_GGUF
    ? "gguf"
    : local
      ? "ollama"
      : model
        ? "openai"
        : null;
  if (!provider)
    return {
      kind: "clarify",
      text: "Language generation is offline. I can still browse the menu or check your cart.",
    };
  // Short English translations get an independent pass without the source
  // phrase in context. Round trips catch wrong scripts and obvious mismatches,
  // but are not a substitute for review by a fluent speaker.
  const translation = text
    .trim()
    .match(
      /^(?:please )?translate\s+['"“‘]?([a-z][a-z ,'-]{0,119}?)['"”’]?\s+(?:into|to)\s+(telugu|hindi)\b[.!? ]*$/i,
    );
  const toLanguage = (source: string, target: string, phrase: string) => [
    {
      role: "system",
      content:
        "Translate from " +
        source +
        " to " +
        target +
        ". Reply only with the translation in the target script. No explanation or transliteration.",
    },
    { role: "user", content: phrase },
  ];
  const normalize = (v: string) =>
    v
      .toLowerCase()
      .trim()
      .replace(/[.!?,’'"“”]/g, "")
      .replace(/\s+/g, " ");
  const lineMatch = writing
    ? text
        .match(/\b(two|three|four|five|six|[2-8])[- ]lines?\b/i)?.[1]
        ?.toLowerCase()
    : undefined;
  const lineCount = lineMatch
    ? Number(lineMatch) ||
      { two: 2, three: 3, four: 4, five: 5, six: 6 }[lineMatch]
    : undefined;
  const lineSchema =
    local && lineCount
      ? {
          type: "object",
          properties: Object.fromEntries(
            Array.from({ length: lineCount }, (_, i) => [
              "line" + (i + 1),
              { type: "string" },
            ]),
          ),
          required: Array.from({ length: lineCount }, (_, i) => "line" + (i + 1)),
        }
      : undefined;
  const messages = [
    {
      role: "system",
      content: lineSchema
        ? "You are a helpful writing assistant. Return only a JSON object with one short distinct line per field. Do not wrap lines in quotes. Include the occasion and subject explicitly. You cannot take actions."
        : writing
          ? "Give a concise direct answer in the user language. Reply with only the requested text, respecting any requested line count. You cannot access live data, take actions or describe restaurant availability. Never claim you did."
          : "Give a concise direct answer in the user language. If unsure say so. You cannot access live data, take actions or describe restaurant availability. Never claim you did.",
    },
    ...history,
    { role: "user", content: text },
  ];
  const start = Date.now();
  const phase = metrics.requests++ ? "warm" : "first";
  const deadline = AbortSignal.timeout(
    provider === "gguf" ? 45000 : provider === "ollama" ? 30000 : 15000,
  );
  const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
  let outcome = "ok";
  try {
    const generate = async (
      messages: { role: string; content: string }[],
      writing: boolean,
      format?: Record<string, unknown>,
    ) => {
      stop.throwIfAborted();
      let result;
      if (provider === "gguf")
        result = await (
          await import("./local-model.ts")
        ).generate(messages, writing, stop);
      else {
        const res = await fetch(
          local
            ? "http://127.0.0.1:11434/api/chat"
            : "https://api.openai.com/v1/chat/completions",
          {
            method: "POST",
            signal: stop,
            headers: {
              "Content-Type": "application/json",
              ...(!local ? { Authorization: "Bearer " + model!.key } : {}),
            },
            body: JSON.stringify({
              model: local || model!.name,
              messages,
              stream: false,
              ...(local
                ? {
                    think: false,
                    ...(format ? { format } : {}),
                    options: {
                      temperature: writing && !format ? 0.25 : 0,
                      num_predict: writing ? 220 : 180,
                    },
                  }
                : { max_completion_tokens: 360 }),
            }),
          },
        );
        if (!res.ok) throw Error("provider");
        const data = await res.json();
        let answer = (data.message ?? data.choices?.[0]?.message)?.content;
        if (format && typeof answer === "string") {
          const parsed = JSON.parse(answer);
          answer = Object.keys(format.properties as Record<string, unknown>)
            .map((k) =>
              String(parsed[k] ?? "")
                .replace(/\s+/g, " ")
                .trim(),
            )
            .filter(Boolean)
            .join("\n");
        }
        result = {
          intent: "general",
          answer,
        };
      }
      stop.throwIfAborted();
      return response.parse(result).answer;
    };

    let answer;
    if (translation) {
      const [, phrase, target] = translation;
      const script =
        target.toLowerCase() === "telugu"
          ? /^[\p{Script=Telugu}\s,.!?]+$/u
          : /^[\p{Script=Devanagari}\s,.!?।]+$/u;
      answer = await generate(toLanguage("English", target, phrase), false);
      if (!script.test(answer) || !/\p{L}/u.test(answer))
        throw Error("translation");
      const back = await generate(toLanguage(target, "English", answer), false);
      if (normalize(phrase) !== normalize(back)) throw Error("translation");
    } else answer = await generate(messages, writing, lineSchema);
    if (
      /₹|\b(?:your (?:order|cart)|i (?:have |just )?(?:added|placed|cancelled|charged|sent|ordered|booked|scheduled)|we (?:deliver|serve|offer)|our menu)\b/i.test(
        answer,
      )
    )
      throw Error("ungrounded");
    return { kind: "general", text: answer };
  } catch (e) {
    if (signal?.aborted) {
      outcome = "aborted";
      metrics.aborted++;
      throw e;
    }
    if (deadline.aborted || e.name === "TimeoutError") {
      outcome = "timeout";
      metrics.timeouts++;
    } else if (
      e instanceof z.ZodError ||
      e instanceof SyntaxError ||
      e.message === "ungrounded" ||
      e.message === "translation"
    ) {
      outcome =
        e.message === "translation" ? "translation_mismatch" : "invalid";
      metrics.invalid++;
    } else {
      outcome = "unavailable";
      metrics.failures++;
    }
    return {
      kind: "clarify",
      text:
        (outcome === "timeout"
          ? "The language model timed out."
          : outcome === "translation_mismatch"
            ? "I couldn’t verify this translation. Please check it with a fluent speaker."
            : outcome === "invalid"
              ? "I couldn’t verify the generated response."
              : "The language model is unavailable.") +
        " Try a shorter question or use Explore. Your cart is unchanged.",
    };
  } finally {
    console.info(
      JSON.stringify({
        event: "inference",
        provider,
        phase,
        ms: Date.now() - start,
        outcome,
        ...metrics,
      }),
    );
  }
}
