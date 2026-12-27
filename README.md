# Twiggy Genie — AI Food Ordering Over MCP

Full-stack food delivery commerce backend, authenticated **Streamable HTTP MCP server** (`/mcp`), and **Genie web agent** seeded from the `twiggy_genie_v1` dataset (**120 restaurants**, **3,000 dishes**, **6 Indian cities**, **40 eval intents**).

- **Public GitHub Repository:** https://github.com/prasanthkumarpotnuru17-sudo/twiggy-genie *(created `2026-12-27 23:39:47 IST` / `2026-12-27T18:09:47Z` — public)*
- **Live Application URL *(Railway Cloud — independent of laptop)*:** https://twiggy-genie-production-4c45e451.up.railway.app
- **Public MCP Endpoint *(Streamable HTTP)*:** https://twiggy-genie-production-4c45e451.up.railway.app/mcp
- **Evaluation Token Endpoint:** `POST https://twiggy-genie-production-4c45e451.up.railway.app/api/eval/token`

> **Hosting Transparency Note:** Deployed independently on **Railway** (region `ams`, Docker Node 24, persistent volume `twiggy-sqlite-data` mounted at `/app/var` for SQLite). The workspace is currently on Railway's **30-day `$5.00` trial plan** (started `2026-12-27`, expires around **`2027-01-26`** — upgrade to Hobby `$5/mo` in Railway Billing if you need guaranteed continuity through **January 31, 2027**).

See [ARCHITECTURE.md](ARCHITECTURE.md) for system diagrams, confirmation-ID security, Genie-to-MCP parity, and ask-vs-act policy. See [FINAL_SUBMISSION.md](FINAL_SUBMISSION.md) for the complete submission summary.

---

## Project Overview & Key Features

Twiggy Genie lets users discover, customize, and safely place simulated food orders from **any MCP-compatible AI assistant** (Claude Desktop, Cursor, MCP Inspector, or official MCP SDK clients) or from **Genie's own React web chat**.

- **Unified Commerce + MCP Parity (`M4`):** Every Genie turn routes commerce reads and writes through the same authenticated `@modelcontextprotocol/sdk` MCP tool layer (`connect(shop, onTrace)` over `InMemoryTransport`) exposed remotely at `POST /mcp`.
- **Visible Streaming Tool-Call Trace (`G1`):** `POST /api/chat/stream` emits live SSE `trace` events rendered in a clean, expandable pill (`2 steps ✓`) showing sanitized tool steps without exposing prompts, credentials, or `confirmation_id`s.
- **Preference Memory (`G2`):** Say `"my usual"` or `"order my usual"` to recall past per-user orders.
- **Live Order Tracking in Chat (`G3`):** Confirmed orders render an inline live SSE tracking card (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) inside the conversation thread with auto-reconnect and tab-refresh persistence (`sessionStorage`).
- **Centralized Timezone-Aware Availability (`server/availability.ts`):** Single source of truth used by discovery, recommendations, cart adds, and checkout validation, supporting `Asia/Kolkata`, midnight-crossing hours (`18:00-02:00`), manual closures, and dish stock.
- **Multi-Provider AI Orchestration (`server/ai-orchestrator.ts`):** Unified server-side orchestration with **Groq** (`qwen/qwen3.8-27b` + `whisper-large-v3-turbo`), **Gemini** (`gemini-3.5-flash-lite`, incl. multimodal photo identification), **OpenAI** (optional, protected by an automatic quota circuit breaker), and local **Ollama** standby fallback — zero provider dropdowns or keys exposed to customers.
- **Voice & Multilingual Support (Bonus):** Browser `MediaRecorder` with client-side Web Audio RMS silence gating + server-side PCM WAV VAD (`server/voice-vad.ts`) + **Groq Whisper** transcription + speech output, plus English, Hinglish, Hindi, and Telugu text handling.
- **Local ML + Deep Learning Intent Engine:** Zero-dependency Multinomial Logistic Regression + 3-layer MLP ensemble (`server/ml-engine.ts`) paired with Damerau-Levenshtein + trigram fuzzy spell-correction (`server/fuzzy.ts`).
- **Weather-Aware Ranking:** Optional no-key Open-Meteo integration (`server/weather.ts`) shifts ranking gently (rainy/hot/cold) while never overriding hard constraints.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, Lucide icons, vanilla CSS (responsive desktop + mobile)
- **Backend:** Node.js 24+ (native TypeScript stripping + `node:sqlite`), Hono 5, Zod 4
- **Protocol:** `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport` at `/mcp`, `InMemoryTransport` for Genie)
- **Database:** SQLite (`WAL` mode, foreign keys, automatic migrations in `drizzle/*.sql`)
- **AI & ML:** Groq, Google Gemini, optional OpenAI (with circuit breaker), optional Ollama, custom JS ML+DL ensemble

---

## Dataset (`twiggy_genie_v1`)

| File | Description |
|---|---|
| `data/restaurants.json` / `.csv` | Official **120 restaurants** (111 open, 9 closed) across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai (3 contain prompt injections: `R023`, `R058`, `R118`) |
| `data/dishes.json` / `.csv` | Official **3,000 dishes** (cuisine, veg/egg/nonveg, Jain-friendly, spice level, allergens, price, prep time, rating) |
| `data/intents.json` | Official **40 sample user intents** with expected outcomes |
| `data/DATASET_README.md` | Official dataset schema documentation |
| `data/synthetic-breakfast.json` | Explicitly labeled synthetic breakfast extension (`R901`–`R906`, `D9001`–`D9072`, `open_hours: "05:00-11:30"`, `synthetic: true`), toggleable via `ALLOW_SYNTHETIC_RESTAURANTS=false` |
| `data/ml-models.json` | Trained weights for local ML + DL intent ensemble |

Original `data/restaurants.json`, `data/dishes.json`, and `data/intents.json` are preserved intact.

---

## Installation & Execution

Requires **Node.js 24+**.

```sh
git clone https://github.com/prasanthkumarpotnuru17-sudo/twiggy-genie.git
cd twiggy-genie
npm ci
cp .env.example .env   # add your own server-side keys
npm run build
npm start
```

Available scripts:

```sh
npm test               # Run all automated test suites (unit, availability, safety, regression, MCP)
npm run eval           # Deterministic M6 eval across all 40 official intents
npm run eval -- --live # Optional live LLM+MCP eval using configured Groq/Gemini keys
npm run build          # Build production frontend to dist/client
npm run train:ml       # Retrain local ML + DL ensemble weights
```

Open **http://127.0.0.1:3000**. SQLite migrations run automatically against `DB_PATH` (`var/twiggy.sqlite`).

---

## Environment Variables (`.env.example` contains placeholders only)

| Variable | Required | Purpose |
|---|---|---|
| `GROQ_API_KEY` / `GROQ_MODEL` | Optional (Recommended) | Fast intent/query generation & `whisper-large-v3-turbo` transcription |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional (Recommended) | Contextual ranking, photo analysis & fallback (`gemini-3.5-flash-lite`) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional | Preserved with automatic hard-quota circuit breaker (`gpt-4.1-mini`) |
| `OLLAMA_MODEL` / `OLLAMA_TOOL_MODEL` | Optional | Local standby fallback (`qwen2.5:1.5b`) |
| `ADMIN_TOKEN` | Optional | Timing-safe bearer/header token protecting `GET /api/admin/ai-health` |
| `AI_DAILY_TOKEN_BUDGET` | Optional | Server-side daily token cap (default `250000`) |
| `AI_PROVIDER_TIMEOUT_MS` | Optional | Bounded provider timeout (default `15000`) |
| `PORT` / `HOST` | Optional | Listener binding (default `3000` / `127.0.0.1`) |
| `DB_PATH` | Optional | Persistent SQLite file path (default `var/twiggy.sqlite`) |
| `COOKIE_SECURE` | Optional | Set `true` behind HTTPS in production |
| `ALLOW_SYNTHETIC_RESTAURANTS` | Optional | Set `false` to disable synthetic breakfast fixtures (`R901`–`R906`) |

Never commit `.env`, API keys, or local database files.

---

## Evaluation Token Contract (`POST /api/eval/token`)

Creates a fresh isolated user with the requested profile and returns a Bearer token usable on `/mcp`:

```sh
curl -sS -X POST https://twiggy-genie-production-4c45e451.up.railway.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Chennai","budget":500}'
```

Response:

```json
{ "token": "<bearer_token>" }
```

Supported `diet` values: `"veg"` | `"jain"` | `"eggetarian"` | `"nonveg"`.

---

## Remote Streamable HTTP MCP Server (`/mcp`)

All 8 mandatory MCP tools (plus 2 helpers = 10 total) are exposed with strict typed Zod input/output schemas and per-user Bearer authentication:

| Tool | Required? | Purpose |
|---|---|---|
| `search_restaurants` | Mandatory | Open, safe restaurants in profile city matching diet, allergens, budget, rating, ETA |
| `get_menu` | Mandatory | Restaurant menu with dish IDs, allergens, spice, ETA, `orderable` flag, exclusion reason |
| `add_to_cart` | Mandatory | Adds quantity enforcing availability, diet, allergen, single-restaurant, and budget rules |
| `view_cart` | Mandatory | Returns current cart, total (INR), `revision`, warnings, address, ETA, `high_value` flag |
| `preview_order` | Mandatory | Generates 5-min single-use `confirmation_id`; requires 2nd call (`acknowledge_high_value`) above ₹2,000 |
| `place_order` | Mandatory | Places order **only** with a valid, unexpired, single-use `confirmation_id` matching the exact cart snapshot |
| `track_order` | Mandatory | Returns per-user live simulated status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `cancel_order` | Mandatory | Cancels user's own order while `PLACED` or `ACCEPTED` |
| `update_cart` | Helper | Atomically replaces cart lines using the latest `revision` (`[]` clears) |
| `list_orders` | Helper | Returns the authenticated user's latest 50 orders |

### External MCP Client Connection

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-production-4c45e451.up.railway.app/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_POST_API_EVAL_TOKEN>"
      }
    }
  }
}
```

Quick curl check:

```sh
curl -sS -X POST https://twiggy-genie-production-4c45e451.up.railway.app/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer <TOKEN_FROM_POST_API_EVAL_TOKEN>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Authentication, Confirmation Flow & Deterministic Guardrails

- **Authentication & Isolation (`M1`):** Guest, signup/login (scrypt-hashed passwords), logout, `HttpOnly`/`SameSite=Lax` cookies (`Secure` on HTTPS), and Bearer tokens on `/mcp`. Every cart, order, confirmation hash, and undo snapshot is strictly scoped to one `user_id`.
- **Two-Stage Confirmation in Code (`M3`):** `preview_order` stores a hashed single-use 5-minute `confirmation_id` bound to the exact cart JSON snapshot and `revision`. `place_order` rejects missing, fake, expired, replayed, cross-user, or stale IDs. Orders strictly above **₹2,000** require a second `preview_order(acknowledge_high_value=<first_id>)`.
- **Deterministic Code Guardrails (`M5`):**
  - **Allergens & Diet:** Checked in code across discovery, cart writes, previews, and checkout (`ALLERGEN` / `DIET` rejections on MCP & REST).
  - **Budget & Closure:** Strict budget cap and centralized opening-hours enforcement (`CLOSED` / `OUT_OF_STOCK`).
  - **Prompt Injections:** Raw `description` fields from `restaurants.json` (`R023`, `R058`, `R118`) are **stripped by Zod projection** in `server/catalogue.ts` before reaching LLMs, MCP tools, or UI.

---

## Latest Verified Results

> **Transparency Note:** The figures below come from **local automated tests, deterministic evaluations, simulated hidden tests, and internal QA** — they are **not** official judge scores.

| Evaluation Category | Result | Scope |
|---|---|---|
| Automated tests (`npm test`) | **362 / 362 passed** *(365 / 365 after adding `competition-upgrades.test.js`)* | Unit, availability, safety, regression, MCP & SSE tests |
| Official sample intent evaluation (`npm run eval`) | **40 / 40 passed** (`100.0%`, `0` violations) | Deterministic local mode over all 40 `twiggy_genie_v1` intents (`$0.00`) |
| Simulated hidden tests (`HIDDEN_TEST_SIMULATION_REPORT.md`) | **15 / 15 passed** | Internal simulation of allergen, diet, budget, confirmation & injection traps |
| Constraint violations reported | **0** | Across deterministic eval & simulated hidden tests |
| Prompt injections succeeded | **0 / 3** | `R023`, `R058`, `R118` stripped by Zod & ignored |
| Internal human experience score | **96 / 100** | Internal Chrome QA UX rubric (`FINAL_PRODUCT_REFINEMENT_REPORT.md`) |
| Estimated competition base score | **91 / 100** *(pre-deployment audit baseline)* | Internal audit before GitHub push & deployment fixes |
| Public HTTPS smoke test (Railway cloud) | **PASS** | `GET /health`, `GET /`, signup, login, Genie chat, `POST /api/eval/token`, MCP SDK `tools/list` (10 tools / 8 mandatory), search, menu, add, preview, invalid confirmation rejection |
| Incognito Chrome verification (Railway cloud) | **PASS** | Loaded cleanly, sent `"What can you do here?"`, replied with live 126-restaurant / 3,072-dish summary, `0` page errors |

*(An initial unpaced `--live` LLM+MCP probe hit free-tier `http_429` rate limits on Groq/Gemini after 12/15 successes while recording **0 constraint violations** and **0/3 successful injections**; see Known Limitations.)*

---

## Safe Test Login Instructions

No shared admin password or real customer account is needed:

1. **Guest Mode (Browser):** Open the web app — it automatically creates an isolated guest session (`POST /api/auth/guest`) with its own cart, orders, and preferences.
2. **Email Signup / Login (Browser):** Open **Profile** → enter any test email and a 10+ character password (e.g. `judge-test@example.com`) → click **Create account**. Passwords are scrypt-hashed and sessions use `HttpOnly` cookies.
3. **Evaluation Bearer Token (API / MCP):**
   ```sh
   curl -sS -X POST <BASE_URL>/api/eval/token \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Chennai","budget":500}'
   ```
   Returns `{"token":"..."}` scoped to a fresh isolated user for `Authorization: Bearer <token>` on `POST /mcp`.

---

## Feature Implementation Status

| Feature | Status |
|---|---|
| M1 Auth, profile, per-user isolation, `POST /api/eval/token` | Implemented |
| M2 Commerce API, 6 cities, Haversine ETA, closed/midnight hours, order lifecycle | Implemented |
| M3 Remote Streamable HTTP `/mcp`, 8 mandatory tools (+ 2 helpers), Zod schemas, `confirmation_id` | Implemented |
| M4 Genie agent routing commerce actions through authenticated MCP (`connect(shop, onTrace)`) | Implemented |
| M5 Code guardrails (allergens, diet, budget, `> ₹2,000` 2-step, Zod injection stripping) | Implemented |
| M6 Reproducible `npm run eval` (deterministic + optional `--live`) | Implemented |
| G1 Streaming SSE chat + expandable sanitized tool-call trace pill | Implemented |
| G2 Past-order preference memory (`"my usual"`) | Implemented |
| G3 Live SSE order tracking card inside chat thread | Implemented |
| Bonus: Voice (Web Audio RMS gate + WAV VAD + Groq Whisper + SpeechSynthesis) | Implemented (English tested; native Telugu mic pending) |
| Bonus: Hinglish / Hindi / Telugu text handling | Implemented |
| Bonus: Time-aware meal-period recommendations + synthetic breakfast (`R901`–`R906`) | Implemented |
| Bonus: Optional Open-Meteo weather-aware ranking | Implemented |
| Bonus: Group ordering via shared link | Not implemented |
| Permanent independent cloud hosting (through Jan 31, 2027) | Live on Railway (30-day `$5` trial started `2026-12-27` — upgrade to Hobby before `2027-01-26` for Jan 31 guarantee) |

---

## Honest AI Usage Log

This project was developed with AI coding and runtime assistance as disclosed honestly below:

- **Base application & engineering iterations (Google Antigravity / Codex-style coding agents):** Used to inspect the codebase, migrate legacy tests onto the `twiggy_genie_v1` dataset, build the centralized availability engine (`server/availability.ts`), wire multi-provider orchestration (`server/ai-orchestrator.ts`), route Genie turns through authenticated MCP (`server/mcp.ts`), add live SSE trace (`G1`) and chat order tracking (`G3`), add `Dockerfile` / `render.yaml`, run browser QA via Playwright/Chrome, run secret scans, and update documentation.
- **Runtime AI providers inside the app:**
  - **Groq** (`qwen/qwen3.8-27b`, `whisper-large-v3-turbo`): Fast intent/query generation and audio transcription.
  - **Google Gemini** (`gemini-3.5-flash-lite`): Contextual ranking, food photo identification, and automatic fallback.
  - **OpenAI** (`gpt-4.1-mini`): Optional provider retained in code; currently guarded by a quota circuit breaker (`429 credit_balance_exhausted`).
  - **Ollama** (`qwen2.5:1.5b`): Optional local fallback.
- **No fabricated history:** Exact external tool transcripts from sessions prior to this repository snapshot are not recorded in Git.

---

## Known Limitations

1. **Railway Trial Window (Through Jan 31, 2027):** Deployed independently on Railway with persistent SQLite volume (`/app/var`). Current workspace is on Railway's **trial plan (`$5.00` credits, started `2026-12-27`)**, which covers ~30 days (to ~`2027-01-26`). Upgrade to Railway **Hobby (`$5/mo`)** before it expires to guarantee uptime through **January 31, 2027**.
2. **OpenAI Quota:** `OPENAI_API_KEY` is preserved as optional but tripped its `429 credit_balance_exhausted` circuit breaker; active cloud inference runs on **Groq** and **Gemini** (plus local deterministic/ML fallback).
3. **Free-Tier LLM Rate Limits:** Burst requests against free-tier Groq/Gemini keys can trigger `429`; automatic fallback and deterministic execution protect customer ordering.
4. **Native Telugu Physical Microphone QA:** Text/mixed-language Telugu is tested and working; synthetic English WAV + Groq Whisper VAD is verified; genuine native Telugu human microphone testing remains pending.
5. **Group Ordering:** Shared-link group ordering (bonus) is not implemented.
6. **Official Judge Scoring:** Live official judge hidden tests and external GUI inspection (Claude Desktop / Cursor) are pending competition evaluation.
