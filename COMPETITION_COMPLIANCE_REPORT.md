Mandatory requirements completion: 80%

Estimated base competition score: 91/100

Estimated bonus score: 14–18/30

Estimated combined score: 105–109/130

Mandatory requirements passed: 24/30

Partially completed: 4

Failed: 0

Blocked: 2

Simulated hidden tests passed: 15/15

Submission readiness: NOT READY

---

# Twiggy Genie — Independent Competition Compliance Audit Report

**Audit Date:** 2026-12-27 (~23:30 IST)  
**Target:** `twiggy@1.0.0` running locally at `http://127.0.0.1:3000`  
**Audit Mode:** Strictly read-only — **no application source code was modified** during this audit.

> Note: The previous `96/100` (and `93/100`, `81/100`) figure was an internal Human Experience UX score, **not** the official competition rubric score. Every mark below is grounded in live execution evidence gathered during this audit.

---

## 1. Official Scoring Breakdown

| Area | Max | Estimated | Potential Loss | Reason for Deduction & Fix |
|---|---:|---:|---:|---|
| Auth and data model (`M1`) | 10 | **10** | 0 | Signup, login, logout, password hashing, session expiry, `POST /api/eval/token` (all 4 diets + malformed `400`), and per-user cart/order isolation verified over HTTP and MCP. |
| Commerce API (`M2`) | 15 | **15** | 0 | All 6 cities, original 120 restaurants & 3,000 dishes intact (synthetic breakfast cleanly separated in `data/synthetic-breakfast.json`), Haversine distance ETA verified (`0m` near vs `30m` far), ordered lifecycle verified, closed & midnight-crossing hours enforced. |
| MCP server (`M3`) | 20 | **19** | 1 | Real `StreamableHTTPServerTransport` at `POST /mcp`, all 8 required tools (+ 2 extras = 10), typed Zod input/output schemas, Bearer auth, confirmation-ID attacks all blocked, live external MCP SDK client flow passed. **-1:** Not yet tested against a publicly deployed URL or Claude Desktop/Cursor GUI. |
| Agent quality (`M4`) | 20 | **18** | 2 | Strong multi-turn, strict active budget, negative intent, confirmations, Telugu/Hinglish. **-2:** Default `agent.ts` shares `Shop` guardrails directly rather than routing every turn through MCP `Client`/`InMemoryTransport` (only `think-agent.ts` does), and `web/main.jsx` hides the `trace[]` array returned by the backend. |
| Guardrails (`M5`) | 15 | **15** | 0 | Deterministic code guardrails across Genie, Commerce API, and MCP for allergens (`ALLERGEN` verified on live open `D2230`), diet (`DIET` verified on live open `D0734`/`D0731`), budget, `> ₹2,000` 2-step confirmation, closed/off-hours (`CLOSED`), and Zod stripping of all 3 injected `restaurants.json` descriptions (`R023`, `R058`, `R118`). |
| Evals (`M6`) | 10 | **9** | 1 | Reproducible `npm run eval` runs all 40 official intents (`40/40`, `0` violations, `0/3` injections, documented in `README.md`). **-1:** Runs in deterministic + local ML/DL mode (`$0.00`), not full live LLM-in-the-loop mode. |
| Engineering & submission | 10 | **5** | 5 | Clean code, zero secret leaks (`0` findings / 62 files), `.gitignore`, empty `.env.example`, `362/362` tests, `build` passing, graceful shutdown, rate limits. **-5:** No `.git` / public GitHub repository, no public deployment / public `/mcp` URL, and stale `README.md` (still cites removed `Auto-order` toggle, removed UI trace chip, and outdated legacy-test note). |
| **Total Base Score** | **100** | **91** | **9** | |
| **Estimated Bonus Score** | **30** | **14–18** | — | Voice (Web Speech + Groq Whisper + WAV VAD), Hinglish/Telugu/Hindi, Time-of-day suggestions. **Missing:** Group ordering, Weather-based suggestions. *(Brief has no official per-bonus point split.)* |
| **Estimated Combined Score** | **130** | **105–109** | — | |

---

## 2. Good-to-Have Features (G1–G3)

| Feature | Status | Evidence |
|---|---|---|
| **G1** Streaming replies + readable tool-call trace | **PARTIAL** | `POST /api/chat/stream` SSE streaming works live (**PASS**), and `server/agent.ts` returns `trace[]`, **but `web/main.jsx` no longer renders the trace chip in the UI.** |
| **G2** Preference memory from past orders | **PASS** | `server/agent.ts` (`"my usual"` / `"order my usual"`) reads per-user order history via `tools.list_orders.run` (no cross-user leakage). |
| **G3** Live order tracking pushed into chat (SSE/WS) | **PARTIAL** | `GET /api/orders/:id/events` SSE pushes live transitions into the **Orders drawer**, not into the chat message thread itself. |

---

## 3. Bonus Features Assessment (+30 Max)

| Bonus Feature | Status | Notes |
|---|---|---|
| Voice ordering (speech in & out) | **PARTIAL/PASS** | Browser `SpeechRecognition` + `speechSynthesis` + live Groq Whisper (`whisper-large-v3-turbo`) + WAV RMS silence gate (`6 ms`). Physical native Telugu mic QA still pending. |
| Hinglish (+ Telugu/Hindi) | **PASS** | Verified in `discovery-fix.test.js` (`DG14`–`DG16`, `DG46`), `regression.test.js`, and live Chrome Telugu QA. |
| Group ordering (shared link) | **FAIL** | Not implemented. |
| Time-of-day suggestions | **PASS** | 5 configurable IST windows (`05:00–10:59`, `11:00–15:29`, `15:30–18:29`, `18:30–22:59`, `23:00–04:59`) + synthetic breakfast `05:00-11:30` + closed-hour notice. |
| Weather-based suggestions | **FAIL** | Not implemented (honestly declined in capability reply). |

---

## 4. Prioritized Remaining Work (To Maximize Marks)

### P0 — Submission Blockers
1. **Create public GitHub repository & push clean code** *(unlocks submission; +2–3 pts Engineering)* — Exclude `.env`, `var/`, `node_modules/`, `dist/`. Repo creation date compliance vs. brief unlock date cannot be verified locally until pushed.
2. **Deploy publicly with HTTPS & public `/mcp` endpoint** *(unlocks submission & hidden remote tests; +2–3 pts Engineering + 1 pt MCP)* — Configure `COOKIE_SECURE=true`, persistent `DB_PATH`, and server-side env secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `ADMIN_TOKEN`; optional `OPENAI_API_KEY`). Re-run `POST /api/eval/token` + MCP client against the public URL.

### P1 — Mandatory Accuracy & Documentation Alignment
3. **Update `README.md`** *(0.5 hr, +1 pt Engineering)* — Remove obsolete references to `Auto-order` toggle and `"legacy tests fail"`, document `362/362` passing tests, `data/synthetic-breakfast.json` (`R901`–`R906`), `GEMINI_API_KEY`/`GROQ_API_KEY`/`ADMIN_TOKEN`, `POST /api/chat/stream`, and clearly label `npm run eval` as local deterministic + ML/DL mode.
4. **Restore a clean, non-technical expandable tool-call trace in UI (`G1`)** *(0.5 hr, +0.5–1 pt Agent/G1)* — Show `N steps` / sanitized tool names without exposing AI provider names or API keys.

### P2 — High-Value Scoring Improvements
5. **Add optional live-LLM eval mode in `scripts/eval.mjs`** *(1–2 hrs, +1 pt Evals)* — Run a subset (e.g., 25 intents) through live Groq/Gemini when `--live` is passed and record real end-to-end latency/token cost.
6. **Route default Genie chat mutations through MCP `connect(shop, trace)`** *(2–3 hrs, +1 pt Agent Quality)* — Ensures strict protocol parity with external MCP clients on every turn.
7. **Push live SSE order-status cards into chat thread (`G3`)** *(1 hr)* — Emit order status updates directly into the chat thread after checkout.

### P3 — Optional Bonuses
8. **Group ordering with shared link** *(4+ hrs)* — Adds another major bonus pillar.
9. **Weather-based suggestions** *(1 hr)* — Live Open-Meteo API lookup by city lat/lng (no API key needed!).
10. **Physical native Telugu microphone QA** *(manual test)* — Verify real Telugu/code-mixed voice recognition.

---

## 5. Supporting Audit Deliverables

- [REQUIREMENTS_TRACEABILITY_MATRIX.md](REQUIREMENTS_TRACEABILITY_MATRIX.md)
- [COMPETITION_SCORECARD.json](COMPETITION_SCORECARD.json)
- [MCP_EXTERNAL_CLIENT_TEST_REPORT.md](MCP_EXTERNAL_CLIENT_TEST_REPORT.md)
- [HIDDEN_TEST_SIMULATION_REPORT.md](HIDDEN_TEST_SIMULATION_REPORT.md)
- [SUBMISSION_CHECKLIST.md](SUBMISSION_CHECKLIST.md)
- [JUDGE_WALKTHROUGH.md](JUDGE_WALKTHROUGH.md)
