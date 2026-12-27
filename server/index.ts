import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { loadEnvFile } from "./env.ts";
loadEnvFile();
import { app } from "./http.ts";
import { localDatabase } from "./local.ts";
import { sharedOrchestrator } from "./ai-orchestrator.ts";
const db = localDatabase(process.env.DB_PATH ?? "var/twiggy.sqlite");
app.get("*", serveStatic({ root: "./dist/client" }));
const key = process.env.OPENAI_API_KEY;
const model = key
  ? { key, name: process.env.OPENAI_MODEL ?? "gpt-4.1-mini" }
  : undefined;
const server = serve(
  {
    port: Number(process.env.PORT ?? 3000),
    hostname: process.env.HOST || "127.0.0.1",
    fetch: (req, env) =>
      app.fetch(req, {
        db,
        model,
        orchestrator: sharedOrchestrator,
        secure: process.env.COOKIE_SECURE === "true",
        ip: env.incoming.socket.remoteAddress ?? "local",
      }),
  },
  (info) =>
    console.log(
      JSON.stringify({
        event: "server_started",
        host: info.address,
        port: info.port,
      }),
    ),
);

function shutdown(signal: string) {
  console.log(JSON.stringify({ event: "server_shutdown", signal }));
  const force = setTimeout(() => process.exit(0), 5000);
  force.unref?.();
  server.close(() => {
    try {
      (db as any).db?.close?.();
    } catch {}
    clearTimeout(force);
    process.exit(0);
  });
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
