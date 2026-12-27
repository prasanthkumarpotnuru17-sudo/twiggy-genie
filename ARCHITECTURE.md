# Twiggy Genie — Architecture

Twiggy Genie separates **language understanding** from **state mutation authority**. Every commerce read and write from both **external MCP clients** and **Genie's own web agent** runs through the **same authenticated MCP tool contracts** (`server/mcp.ts`) and deterministic SQLite guardrails (`server/commerce.ts`).

## System Overview

```mermaid
flowchart LR
  U["User (Web UI / Claude / Cursor / MCP Inspector)"]
  WEB["React 19 Web App (web/main.jsx)\nG1 Trace · G3 Live Order Card · Voice VAD"]
  HTTP["Hono HTTP Server (server/http.ts)\nSSE /api/chat/stream · /api/orders/:id/events"]
  MCP["Streamable HTTP MCP (/mcp · server/mcp.ts)"]
  INMEM["Authenticated MCP Client (InMemoryTransport)"]
  AGENT["Genie Agent (server/agent.ts)"]
  ORCH["Multi-Provider Orchestrator (server/ai-orchestrator.ts)\nGroq · Gemini · OpenAI (breaker) · Ollama"]
  ML["ML+DL Intent Ensemble + Fuzzy (server/ml-engine.ts · fuzzy.ts)"]
  AVAIL["Centralized Availability Engine (server/availability.ts)"]
  WEATHER["Open-Meteo Weather Helper (server/weather.ts)"]
  SHOP["Commerce & Guardrails Engine (server/commerce.ts)"]
  CAT["Zod-Projected Catalogue (server/catalogue.ts)"]
  DB[("SQLite + Migrations (drizzle/*.sql)")]

  U --> WEB
  U -->|"Bearer token"| MCP
  WEB --> HTTP
  HTTP --> MCP
  HTTP --> AGENT
  AGENT --> ML
  AGENT --> ORCH
  AGENT --> INMEM
  INMEM -->|"Same McpServer & Zod schemas"| MCP
  MCP --> SHOP
  SHOP --> AVAIL
  SHOP --> CAT
  SHOP --> DB
  AGENT --> WEATHER
  ORCH --> AVAIL
  ORCH --> WEATHER
```

## 1. Genie-to-MCP Architecture Parity (`M4`)

- Every turn in `server/agent.ts` opens an authenticated per-user MCP session via `connect(shop, onTrace)` (`@modelcontextprotocol/sdk` `Client` + `McpServer` over `InMemoryTransport`).
- All commerce calls (`view_cart`, `get_menu`, `search_restaurants`, `add_to_cart`, `update_cart`, `preview_order`, `place_order`, `list_orders`, `track_order`, `cancel_order`) run through the **exact same registered tool handlers, Zod input/output schemas, error codes, and `Shop` guardrails** exposed remotely at `POST /mcp`.
- Internal `onTrace` events emit sanitized tool names, summaries, durations, and `success`/`failed` status (stripping `confirmation_id`, `acknowledge_high_value`, API keys, and prompts) directly over SSE (`event: "trace"`) into the customer-facing expandable trace pill (`G1`).
- *(Note: internal agent state such as conversation scope, safety-hold flags, and undo-without-recording-a-new-undo stays on `Shop`.)*

## 2. Data Model, Catalogue & Prompt-Injection Defense

- **SQLite** via `node:sqlite` (`server/local.ts`) with automatic migrations (`drizzle/0000_commerce.sql` through `0003_safety_receipts.sql`), `WAL` mode, foreign keys, and `busy_timeout=5000`.
- **Per-user isolation:** Every session token (guest, signup/login, or `POST /api/eval/token`) maps to one `user_id`. Carts, orders, conversation scopes, confirmation hashes, undo snapshots, and safety holds are strictly keyed by `user_id`.
- **Authoritative dataset (`twiggy_genie_v1`):** `data/restaurants.json` (**120 restaurants**: 111 open, 9 closed) and `data/dishes.json` (**3,000 dishes**) across 6 cities (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Pune`, `Chennai`), preserved byte-for-byte intact.
- **Explicitly labeled synthetic breakfast extension:** `data/synthetic-breakfast.json` (`R901`–`R906`, `D9001`–`D9072`, `open_hours: "05:00-11:30"`, `synthetic: true`), toggleable via `ALLOW_SYNTHETIC_RESTAURANTS=false`.
- **Prompt-injection defense:** `server/catalogue.ts` projects all restaurant and dish records through strict Zod schemas (`server/model.ts`), **stripping untrusted free-text `description` fields** (including the 3 prompt injections in `R023`, `R058`, `R118`) before any data can reach MCP clients, LLMs, or UI.

## 3. Centralized Availability & Time/Weather Ranking

- **Single source of truth (`server/availability.ts`):** Evaluates current local time (default `Asia/Kolkata`, injectable test clock for tests/evals), restaurant `open_hours` including midnight wrap (`18:00-02:00`), manual closure, dish stock status, and synthetic fixture toggle. Shared across discovery, recommender, cart additions, quantity edits, and checkout validation.
- **ETA calculation:** `eta_minutes = dish.prep_minutes + haversine_travel_minutes(user_location, restaurant_location)` at `25 km/h`.
- **Meal periods (`server/meal-time.ts`):** `05:00–10:59` breakfast · `11:00–15:29` lunch · `15:30–18:29` evening snacks · `18:30–22:59` dinner · `23:00–04:59` late night. Explicit dish requests override meal-period preference when available.
- **Weather-aware ranking (`server/weather.ts`):** Queries Open-Meteo (no API key, 2.5s timeout, 15-min city cache, graceful `null` fallback). Shifts ranking softly (rainy → warm snacks/soups/chai; hot → light meals/beverages; cold → hearty warm meals) and **never overrides** budget, diet, allergen, availability, or ETA constraints.

## 4. MCP Server (`/mcp`) & Confirmation-ID Security

Served over **Streamable HTTP** (`WebStandardStreamableHTTPServerTransport` from `@modelcontextprotocol/sdk`), authenticated via `Authorization: Bearer <token>`:

| Tool | Read/Write | Key Code Guardrail |
|---|---|---|
| `search_restaurants` | Read | Profile city, availability engine, diet, allergens, budget |
| `get_menu` | Read | Per-dish `orderable` flag and exclusion `reason` |
| `view_cart` | Read | Returns authoritative `revision`, `warnings`, `budget`, `high_value` |
| `add_to_cart` | Write | Single restaurant, diet, allergen, budget, availability, optional `revision` |
| `update_cart` | Write | Atomic replacement with mandatory `revision` |
| `preview_order` | Read/Sign | Issues 5-min single-use hashed `confirmation_id`; requires 2nd call (`acknowledge_high_value`) when `total > ₹2,000` |
| `place_order` | Write | **Requires valid, unexpired, single-use `confirmation_id` matching exact cart JSON snapshot** |
| `track_order` | Read | Per-user ownership check + simulated status |
| `cancel_order` | Write | Allowed only while `PLACED` or `ACCEPTED` |
| `list_orders` | Read | Latest 50 orders for the authenticated user |

### Why `confirmation_id` Lives in Code

A prompt can be bypassed by prompt injection or model hallucination. By requiring a **server-generated random token hashed in SQLite (`users.confirmation`)**, bound to the exact cart JSON snapshot, `revision`, 5-minute expiry, and single-use consumption inside a compare-and-swap batch (`UPDATE ... WHERE version=?`), `place_order` mathematically **cannot** execute without a prior `preview_order`, and orders strictly above `₹2,000` **cannot** execute without a second `preview_order(acknowledge_high_value=first_id)`.

## 5. Unified Multi-Provider AI Orchestration

`server/ai-orchestrator.ts` runs entirely server-side behind a single customer-facing Genie interface (no provider dropdowns or activation codes in UI):

- **Groq (`qwen/qwen3.8-27b` & `whisper-large-v3-turbo`):** Fast intent extraction, simple queries, and voice transcription.
- **Gemini (`gemini-3.5-flash-lite`):** Contextual ranking, closed-hours-independent multimodal photo identification, and automatic fallback.
- **OpenAI (`gpt-4.1-mini`, optional):** Preserved with immediate 10-min hard-quota circuit breaker (`429 credit_balance_exhausted`) so zero retries or latency are wasted when quota is unavailable.
- **Ollama (`qwen2.5:1.5b`, optional):** Local standby fallback.
- **Deterministic + Local ML/DL (`server/ml-engine.ts`, `server/fuzzy.ts`):** Handles spell-correction, strict constraints, compound edits, negation, budget/ETA/price math, and zero-cost fallback if all cloud providers fail.

## 6. Streaming, Live Order Tracking (`G3`) & Voice Pipeline

- **Chat streaming (`POST /api/chat/stream`):** Emits SSE `status`, live `trace` (`G1`), `delta` chunks, and final `done` payload with abort-safe disconnect handling.
- **Live order tracking in chat (`G3`):** `OrderTrackerCard` inside the chat thread opens `EventSource("/api/orders/:id/events")` (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), auto-reconnects on transient drops, persists active card IDs across tab refresh via `sessionStorage`, cleans up streams on unmount/terminal state, and enforces per-user ownership server-side.
- **Voice silence detection:** Client-side Web Audio `AudioContext` + `AnalyserNode` RMS gate rejects silent compressed recordings (`webm`/`ogg`/`mp4`) before calling `/api/voice/transcribe`, complemented by server-side adaptive RMS PCM WAV gating (`server/voice-vad.ts`) before Groq Whisper. Transcripts populate the input box for customer review/edit prior to sending, with browser `SpeechRecognition` fallback.

## 7. Security & Production Controls

- **Secrets:** Stored only in gitignored `.env` (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, CSPRNG `ADMIN_TOKEN`); `.env.example` contains empty placeholders only. `redactSecrets()` scrubs logs and errors.
- **Admin health:** `GET /api/admin/ai-health` timing-safe gated by `ADMIN_TOKEN`.
- **Auth & cookies:** `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS / `COOKIE_SECURE=true`, per-endpoint rate limits, strict CSP headers, and Origin validation.
- **Graceful shutdown:** `SIGINT`/`SIGTERM` handlers cleanly close HTTP listeners and SQLite handles (`server/index.ts`).

## 8. Evaluation Failure & Fix Example (for Walkthrough)

- **Found during `--live` LLM+MCP evaluation:** On official intent `#4` (`"something nice"`), the live LLM eagerly called `add_to_cart` instead of asking a clarifying question.
- **Fixed:** Strengthened the ask-vs-act policy in the live tool-calling system prompt (`scripts/eval.mjs`) and enforced strict confirmation-first semantics (`place_order` always requires explicit user approval of `preview_order`), while deterministic mode continues to return `40/40` with `0` violations.
- **Found during earlier live QA (`REM-01`):** Discovery, recommender, and cart checks drifted on late-night restaurant hours (`23:03 IST`).
- **Fixed:** Unified all layers onto `server/availability.ts`, preventing stale cards from bypassing restaurant closure and preserving cart items with clear warnings if a restaurant closes after add.
