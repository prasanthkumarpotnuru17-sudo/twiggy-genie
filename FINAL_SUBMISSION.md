# Final Submission — Twiggy Genie

## Submission Links

- **Project Name:** Twiggy Genie
- **Public GitHub Repository:** https://github.com/prasanthkumarpotnuru17-sudo/twiggy-genie *(created `2026-12-27 23:39:47 IST` / `2026-12-27T18:09:47Z`)*
- **Live Application URL *(Railway Cloud — independent of laptop)*:** https://twiggy-genie-production-4c45e451.up.railway.app
- **Public MCP Endpoint *(Streamable HTTP)*:** https://twiggy-genie-production-4c45e451.up.railway.app/mcp
- **Evaluation Token Endpoint:** `POST https://twiggy-genie-production-4c45e451.up.railway.app/api/eval/token`

> **Hosting Availability Note:** Deployed independently on **Railway** (region `ams`, Docker Node 24, persistent volume `twiggy-sqlite-data` at `/app/var`). Workspace is currently on Railway's **30-day `$5.00` trial plan** (started `2026-12-27`, ~`2027-01-26`); upgrade to Hobby (`$5/mo`) in Railway Billing to guarantee availability through **January 31, 2027**.

---

## Concise Project Description (Ready to Paste into Submission Form)

> **Twiggy Genie** is an AI-powered food ordering platform that exposes its full commerce catalogue, cart, and order lifecycle over an authenticated **Streamable HTTP MCP server (`/mcp`)** alongside Genie's own React web assistant. Built on the `twiggy_genie_v1` dataset (120 restaurants, 3,000 dishes, 6 cities), every read and write from both external MCP clients and Genie runs through the same 10 typed MCP tools (including all 8 mandatory tools) and deterministic SQLite guardrails: strict diet/allergen enforcement, centralized timezone-aware availability, single-use expiring `confirmation_id` tokens with two-step verification above ₹2,000, and Zod stripping of prompt-injected restaurant descriptions. Features streaming chat with visible tool-call traces (`G1`), past-order memory (`G2`), live SSE order tracking in chat (`G3`), multilingual support (English, Hinglish, Hindi, Telugu), voice input with silence gating + Groq Whisper, and unified Groq/Gemini/local ML+DL orchestration.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, Lucide React, CSS (desktop & mobile responsive)
- **Backend:** Node.js 24+ (native TS + `node:sqlite`), Hono 5, Zod 4
- **MCP Protocol:** `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport` at `/mcp`, `InMemoryTransport` for Genie)
- **Database:** SQLite (`WAL` mode, foreign keys, migrations in `drizzle/*.sql`)
- **AI / ML:** Groq (`qwen/qwen3.8-27b`, `whisper-large-v3-turbo`), Google Gemini (`gemini-3.5-flash-lite`), optional OpenAI (circuit breaker), optional Ollama, custom JS ML + DL intent ensemble + fuzzy spell-correction

---

## Implemented Mandatory Requirements

| Req | Status | Summary |
|---|---|---|
| **M1** Auth & Profile | **IMPLEMENTED** | Signup, login, logout, scrypt password hashing, session expiry, per-user cart/order isolation, exact `POST /api/eval/token` contract |
| **M2** Commerce API | **IMPLEMENTED** | 6 cities, 120 official restaurants & 3,000 dishes (+ separated synthetic breakfast), Haversine distance ETA, closed/midnight hours, ordered lifecycle simulator |
| **M3** MCP Server | **IMPLEMENTED** | Remote Streamable HTTP `/mcp`, Bearer auth, all 8 mandatory tools (+ 2 helpers), Zod input/output schemas, code-enforced `confirmation_id` & > ₹2,000 2-step check |
| **M4** Genie Agent | **IMPLEMENTED** | Routes commerce actions through authenticated MCP `connect(shop, onTrace)`, multi-turn edits, clarifying questions, preview-before-order |
| **M5** Code Guardrails | **IMPLEMENTED** | Deterministic allergen, diet, budget, high-value, closed-hour, and Zod prompt-injection stripping |
| **M6** Evals | **IMPLEMENTED** | Reproducible `npm run eval` (40/40 deterministic, `$0.00`) + optional `npm run eval -- --live` (real Groq/Gemini MCP tool-calling harness) |

## Implemented Good-to-Have & Bonus Features

- **G1** Streaming SSE chat + expandable sanitized tool-call trace pill in UI (**implemented & verified in Chrome**)
- **G2** Past-order preference memory (`"my usual"`) (**implemented**)
- **G3** Live SSE order tracking card inside chat thread with reconnect & refresh persistence (**implemented & verified in Chrome**)
- **Bonus:** Voice input/output (Web Audio RMS silence gate + WAV VAD + Groq Whisper + SpeechSynthesis), Hinglish/Hindi/Telugu text handling, time-aware meal-period recommendations, optional Open-Meteo weather-aware ranking

---

## Verified Evaluation Results *(Internal / Deterministic / Simulated — Not Official Judge Scores)*

- **Automated tests (`npm test`):** `362 / 362` passed pre-upgrade; `365 / 365` passed after adding `tests/competition-upgrades.test.js`
- **Official sample intent evaluation (`npm run eval`):** `40 / 40` passed (`100.0%`), `0` constraint violations, `0 / 3` prompt injections succeeded, `avg_tool_calls: 2.65`, `avg_mcp_calls: 1.57`, `$0.00`
- **Simulated hidden tests:** `15 / 15` passed
- **Internal Human Experience QA score:** `96 / 100`
- **Pre-deployment estimated competition base score:** `91 / 100` *(before GitHub publication, M4 MCP parity, G1/G3 completion, and live HTTPS tunnel)*
- **Live public HTTPS smoke test (`https://twiggy-genie-production-4c45e451.up.railway.app`):**
  - `GET /health` → `200 { "ok": true }`
  - `GET /` → `200` (Twiggy Genie HTML)
  - `POST /api/auth/signup` + `POST /api/auth/login` → `200` (cookie issued)
  - `POST /api/chat` → `200` (`kind: "search"`, `6` options, `3` trace steps)
  - `POST /api/eval/token` → `200` (fresh Bearer token issued)
  - Official MCP SDK `StreamableHTTPClientTransport` → `10` tools (`8/8` mandatory present), `search_restaurants` (`4` open late-night Chennai), `get_menu` (`17` dishes), `add_to_cart` (`₹270`), `preview_order` (`confirmation_id` issued), invalid `confirmation_id` rejected (`isError: true`)

---

## External MCP Client Setup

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

Obtain `<TOKEN_FROM_POST_API_EVAL_TOKEN>`:

```sh
curl -sS -X POST https://twiggy-genie-production-4c45e451.up.railway.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Chennai","budget":500}'
```

---

## Known Limitations

- Deployed on Railway's **trial plan** (`$5.00` credits, started `2026-12-27`); upgrade to Hobby (`$5/mo`) before `2027-01-26` to ensure uptime through **January 31, 2027**.
- OpenAI API key is preserved as optional but hits `429 credit_balance_exhausted` (circuit breaker active); live cloud AI runs on Groq and Gemini.
- Free-tier Groq/Gemini RPM limits can return `429` under bursts; deterministic fallback protects ordering.
- Genuine native Telugu physical microphone QA and group ordering remain unimplemented/pending.

---

## Final Submission Readiness

**READY FOR SUBMISSION** (public GitHub repo created `2026-12-27` after Dec 21, zero secrets in repo or full Git history, independent Railway HTTPS app + `/mcp` + `/api/eval/token` + persistent SQLite volume verified live and in incognito Chrome). Upgrade the Railway trial plan before `2027-01-26` to guarantee availability through **January 31, 2027**.
