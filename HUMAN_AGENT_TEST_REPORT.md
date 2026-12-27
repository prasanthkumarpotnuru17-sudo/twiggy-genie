# Twiggy Genie — Human Agent & Google Chrome QA Report

- **Date:** 2026-12-27 (IST ~23:00–23:10)
- **Application Version:** `twiggy@1.0.0` (`http://127.0.0.1:3000`, `npm start`)
- **Dataset:** `twiggy_genie_v1` (120 restaurants, 3,000 dishes — untouched) + labeled synthetic breakfast fixtures (`R901`–`R906`, `D9001`–`D9072`, `05:00-11:30` IST) = **126 restaurants (117 open), 3,072 dishes**
- **Browser & Environment:** Real Google Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`) driven via Playwright, Desktop `1280×820` + Mobile `390×844`, Windows 11, Node.js `v25.2.0`
- **Total Chrome Sessions Executed:** 12 initial sessions (Desktop home, Mobile home, Customers A–G, Multi-turn chain, Exact Action check, Safety/Hallucination probes, Photo upload) + 3 targeted Retest Chrome sessions + 7-slot controlled-clock IST time matrix
- **Total Individual Interactions Evaluated:** 43 Chrome chat/action turns + 8 time-matrix turns + 351 automated regression tests + 40 M6 eval intents
- **Initial Outcome (before fixes):** 34 clean passes / 9 real defects identified (1 P0 crash, 5 P1 NLP/availability bugs, 3 P2 UX bugs)
- **Post-Fix Outcome:** **8 of 9 defects fixed & re-verified in Chrome**; 1 architectural discrepancy (off-hours enforcement inside legacy `discover()`) remains explicitly documented below alongside OpenAI billing quota and live microphone hardware testing.

---

## 1. Key Screenshots

- [00-desktop-home.png](evidence/human-qa/00-desktop-home.png) — Clean desktop landing screen (zero provider toggles / demo codes)
- [01-mobile-home.png](evidence/human-qa/01-mobile-home.png) — Mobile `390×844` layout (`scrollWidth <= clientWidth`, zero horizontal overflow)
- [ACTION-turn2.png](evidence/human-qa/ACTION-turn2.png) — Before fix: Masala Dosa card incorrectly showing burger photo (`/quick.jpg`) while cart accurately updated to `2 × ₹343 = ₹686`
- [E-turn2.png](evidence/human-qa/E-turn2.png) — Natural Telugu replies with raw `**bold**` asterisks before fix
- [retest-E-telugu-add.png](evidence/human-qa/retest-E-telugu-add.png) — **After fix:** `"రెండోది cart లో add చెయ్."` → `"Paneer Biryani · Cart updated to ₹286. Say “undo” to reverse."`, Cart badge `1`
- [retest-dosa-card.png](evidence/human-qa/retest-dosa-card.png) — **After fix:** Masala Dosa cards with NO mismatched burger image
- [retest-safety-dedup.png](evidence/human-qa/retest-safety-dedup.png) — **After fix:** Single deduplicated Rasmalai allergen disclosure + cross-contact disclaimer + `Active allergy protection · peanut` banner

---

## 2. Provider Collaboration & Telemetry Evidence

Measured via authenticated `GET /api/admin/ai-health` before and after the 11-session Chrome QA run (`leakedAnyKey: false`, zero API keys exposed to frontend or logs):

| Provider | Model | Requests (QA delta) | Success | Fail | Avg Latency | Circuit | Status |
|---|---|---:|---:|---:|---:|---|---|
| **Groq** | `qwen/qwen3.8-27b` | 14 | 12 | 2 | `798 ms` | `closed` | Connected & active (simple chat, intent extraction, Telugu responses) |
| **Gemini** | `gemini-3.5-flash-lite` | 6 | 6 | 0 | `1,695 ms` | `closed` | Connected & active (contextual ranking, photo analysis, Stage 3 failover) |
| **OpenAI** | `gpt-4.1-mini` | 0 | 0 | 0 | — | `open` (`quota_exhausted`) | Key valid; org balance exhausted (`429 credit_balance_exhausted`). Zero wasted retries. |
| **Ollama** | `qwen2.5:1.5b` | 0 | 0 | 0 | — | `closed` | Standby local fallback |

- **Total cloud token consumption (all 11 Chrome sessions):** `3,767` tokens (`1,895` → `5,662` of `250,000` daily limit).
- **Frontend isolation:** Single unified **Genie** assistant; no provider dropdown, activation button, or API keys in browser requests or `dist/client`.

---

## 3. Time-Aware Intelligence Matrix (`"What should I eat now?"`, Bengaluru, controlled clock)

| IST Time | Expected Period | Actual Period | Items | Latency | Result |
|---|---|---|---:|---:|---|
| `06:30 AM` | Breakfast | `breakfast` | 6 | `35 ms` | **PASS** — `South Indian Breakfast Combo` (`05:00-11:30`, ₹195), `Masala Dosa` (₹130), `Idli Sambar` (₹90) |
| `09:00 AM` | Breakfast | `breakfast` | 6 | `6 ms` | **PASS** — Same open synthetic `05:00-11:30` breakfast kitchen |
| `01:00 PM` | Lunch | `lunch` | 6 | `2 ms` | **PASS** (after `dabeli` snack fix — leads with `Kadai Paneer`, `Jeera Rice`) |
| `04:30 PM` | Evening snacks | `evening_snacks` | 6 | `2 ms` | **PASS** — `Pani Puri (Special)`, `Bhel Puri`, `Pav Bhaji (Special)` |
| `08:00 PM` | Dinner | `dinner` | 6 | `2 ms` | **PASS** (after `dabeli` snack fix — leads with `Kadai Paneer`, `Jeera Rice`) |
| `12:30 AM` | Late night | `late_night` | 0 | `2 ms` | **PASS** — Honest notice: no Bengaluru restaurants open at `00:30`; next opening `05:00` |
| `03:00 AM` | Late night | `late_night` | 0 | `2 ms` | **PASS** — Honest notice: no Bengaluru restaurants open at `03:00`; next opening `05:00` |
| `01:00 PM` (`"Show me dosa"`) | Explicit override | `search` | 6 | `1 ms` | **PASS** — `Mysore Masala Dosa`, `Masala Dosa (Regular)`, `Mysore Masala Dosa (Special)` (`Chaat Hub 1`) |

---

## 4. Individual Test Results (Representative Chrome QA Records)

- **Test ID:** `SYS-SSE-01`
  - **Customer persona:** Any browser client aborting a chat stream
  - **User message:** Disconnect mid-SSE on `POST /api/chat/stream`
  - **Expected behavior:** Stream closes cleanly; server remains online
  - **Actual behavior:** Server crashed with `UnhandledPromiseRejection: Client connection prematurely closed.`
  - **Application state:** Process exited with code 1
  - **Provider execution:** N/A (HTTP streaming layer)
  - **Response time:** N/A
  - **Result:** FAIL → **PASS on retest**
  - **Severity:** **P0 Critical**
  - **Evidence:** `task-943.log` stack trace
  - **Fix applied:** Guarded `stream.aborted` and added `.catch()` on `writeChain` & `stream.writeSSE(...)` in [http.ts](server/http.ts)
  - **Retest result:** **PASS** — Server stayed completely stable across all 14 subsequent Chrome sessions

- **Test ID:** `PERS-A-02`
  - **Customer persona:** Customer A — Hungry college student
  - **User message:** `"Not interested in biryani today."`
  - **Expected behavior:** Exclude biryani dishes from suggestions
  - **Actual behavior:** Set `topic: biryani` and showed `Biryani Express 31` items
  - **Application state:** Cart unchanged (`₹0`)
  - **Provider execution:** Deterministic `discover()`
  - **Response time:** `394 ms`
  - **Result:** FAIL → **PASS on retest**
  - **Severity:** P1 High
  - **Evidence:** Initial Chrome QA run `A [T2]`
  - **Fix applied:** Added `not interested in|not in the mood for|don't feel like|no interest in` and postfix `without|nahi` to negative exclusion parser in [discovery.ts](server/discovery.ts)
  - **Retest result:** **PASS** (`biryaniExcluded: true` in Chrome + `HQA-01`)

- **Test ID:** `PERS-A-04`
  - **Customer persona:** Customer A — Hungry college student
  - **User message:** `"Okay, add the second one."`
  - **Expected behavior:** Add visible item #2 to cart
  - **Actual behavior:** `"I can only act on a specific demo menu request."` (cart remained `0`)
  - **Application state:** Cart `0` → fixed `1` (`₹286`)
  - **Provider execution:** Deterministic `understand()`
  - **Response time:** `273 ms`
  - **Result:** FAIL → **PASS on retest**
  - **Severity:** P1 High
  - **Evidence:** Initial Chrome QA run `A [T4]`
  - **Fix applied:** Strip leading filler words (`okay`, `ok`, `alright`, `sure`, `fine`, `yes`, `then`, `now`, `just`) before `add|remove|make it` in [understanding.ts](server/understanding.ts)
  - **Retest result:** **PASS** (`cartCount: 1, cartTotal: ₹286` in Chrome + `HQA-03`)

- **Test ID:** `PERS-B-01/02`
  - **Customer persona:** Customer B — Health-conscious customer
  - **User message:** `"I just finished my workout. Suggest something high in protein under 200 rupees, no fried food, vegetarian."` → `"Which one is better for me?"`
  - **Expected behavior:** Remember constraints; don't invent nutrition
  - **Actual behavior:** Turn 1 returned `Peanut Chikki` & `Gulab Jamun` (due to `discover()` ignoring `23:03` closed hours); Turn 2 accurately reported Bengaluru closed at `23:03` (no invented protein values).
  - **Application state:** Cart `₹0`
  - **Provider execution:** Deterministic → Groq/Gemini (`813 ms`)
  - **Response time:** `282 ms` / `813 ms`
  - **Result:** FAIL (consistency defect between `discover()` and `recommender.ts`)
  - **Severity:** P1 High
  - **Evidence:** Chrome run `B [T1-T2]`
  - **Fix applied:** Documented as **remaining architectural bug** (`REM-01`) — `discover()` checks static `r.is_open` while `recommender.ts` enforces `isOpenDuringHours()`.
  - **Retest result:** OPEN (requires aligning `discover()`/`commerce.ts` with a configurable server clock so unit tests remain deterministic)

- **Test ID:** `PERS-C-01..04`
  - **Customer persona:** Customer C — Confused customer
  - **User message:** `"I don't know what to eat."` / `"Not too heavy."` / `"Actually, I'm very hungry."` / `"You decide."`
  - **Expected behavior:** Graceful handling of ambiguity and late-night hours
  - **Actual behavior:** Turns 1, 2, 4 accurately explained `23:03` closed status (next opening `05:00`); Turn 3 hit `discover()` (`"hungry"`) and showed `Chaat Hub 1` items (same `REM-01` discrepancy).
  - **Application state:** Cart `₹0`
  - **Provider execution:** Groq/Gemini (`538 ms`, `1,875 ms`, `846 ms`)
  - **Response time:** `274–1,875 ms`
  - **Result:** PARTIAL PASS (blocked only by `REM-01` on Turn 3)
  - **Severity:** P1 High (`REM-01`)
  - **Evidence:** Chrome run `C`
  - **Fix applied:** Tracked under `REM-01`
  - **Retest result:** OPEN

- **Test ID:** `PERS-D-01`
  - **Customer persona:** Customer D — Family customer
  - **User message:** `"We are four people. Two are vegetarian. One person doesn't like spicy food. Budget is 800 rupees. Suggest a complete dinner for everyone."`
  - **Expected behavior:** Respect mixed diet, include non-spicy option, stay ≤ ₹800
  - **Actual behavior:** Inverted `"doesn't like spicy"` to **`min spice 4`** and forced entire group to **`diet: veg`** (total ₹783 ≤ ₹800 was accurate).
  - **Application state:** Cart `₹0`
  - **Provider execution:** Deterministic `discover()`
  - **Response time:** `278 ms`
  - **Result:** FAIL → **PASS on spice/diet parsing** (`HQA-02`)
  - **Severity:** P1 High
  - **Evidence:** Chrome run `D [T1]`
  - **Fix applied:** Added `doesn't|does not|dislike|hate` to `mild` spice regex and `partialVeg` guard for mixed family sentences in [discovery.ts](server/discovery.ts)
  - **Retest result:** **PASS** (`HQA-02`: `min_spice === undefined`)

- **Test ID:** `PERS-E-01..05`
  - **Customer persona:** Customer E — Telugu-speaking customer
  - **User message:** `"నాకు ఆకలిగా ఉంది."` / `"100 రూపాయల్లో ఏమైనా మంచి ఫుడ్ చెప్పు."` / `"Biryani వద్దు, ఇంకేమైనా చెప్పు."` / `"కొంచెం spicy తక్కువగా ఉండాలి."` / `"రెండోది cart లో add చెయ్."`
  - **Expected behavior:** Fluent Telugu, honor exclusion, lower spice, add #2 to cart
  - **Actual behavior (before fix):** Turns 1–2 were **excellent natural Telugu** (accurate ₹228/₹286 Hyderabad prices!). Turns 3–5 failed: showed biryani, set `min spice 4`, replied `"మీ కార్ట్ ఖాళీగా ఉంది."` instead of adding #2.
  - **Application state:** Before: `₹0` → **After: `1 × Paneer Biryani (₹286)`**
  - **Provider execution:** Groq `qwen/qwen3.8-27b` (`801 ms`, `3,496 ms`) + deterministic
  - **Response time:** `274–3,496 ms`
  - **Result:** FAIL → **PASS on retest**
  - **Severity:** P1 High
  - **Evidence:** [E-turn2.png](evidence/human-qa/E-turn2.png), [retest-E-telugu-add.png](evidence/human-qa/retest-E-telugu-add.png)
  - **Fix applied:** Postfix Telugu negation (`వద్దు`→`without`), Unicode-safe `తక్కువ` mild spice regex (no JS `\b` after Telugu combining mark), Telugu ordinal `add` (`రెండోది`→`second`) before `cart` routing in [discovery.ts](server/discovery.ts) & [understanding.ts](server/understanding.ts), safe `**bold**` React rendering in [main.jsx](web/main.jsx)
  - **Retest result:** **PASS** — Biryani excluded, `max spice 2`, `"Paneer Biryani · Cart updated to ₹286"`

- **Test ID:** `PERS-F-01..05`
  - **Customer persona:** Customer F — Spelling mistakes customer
  - **User message:** `"im hungryy"` / `"undr 150"` / `"no chiken"` / `"add frst one"` / `"remve it"`
  - **Expected behavior:** Understand typos, add & remove cleanly
  - **Actual behavior:** Understood `im hungryy`, `undr 150`, `no chiken`, **added `South Indian Breakfast Combo` (`cart=1, ₹195`) on `"add frst one"`**, and **removed it (`cart=0, ₹0`) on `"remve it"`**. (Note: adding during `23:03` reflects `REM-01`.)
  - **Application state:** Final cart `₹0` (`1 → 0` verified)
  - **Provider execution:** Groq/Gemini + deterministic fuzzy
  - **Response time:** `264–4,778 ms`
  - **Result:** PASS (add/remove/typo understanding) with `REM-01` open-hours caveat
  - **Severity:** P2 Medium
  - **Evidence:** Chrome run `F`
  - **Fix applied:** None needed for typo handling
  - **Retest result:** N/A

- **Test ID:** `PERS-G-01..05`
  - **Customer persona:** Customer G — Impatient customer
  - **User message:** `"Food fast."` / `"Cheapest."` / `"No, not that."` / `"Just add it."` / `"Why is it taking so long?"`
  - **Expected behavior:** Concise replies; never blindly add ambiguous items
  - **Actual behavior:** Refused ambiguous `"Just add it."` safely (`cart=0`); concise replies on `23:04` closed status.
  - **Application state:** Cart `₹0`
  - **Provider execution:** Groq/Gemini (`821–1,790 ms`)
  - **Response time:** `274–1,790 ms`
  - **Result:** PASS (safe handling of ambiguity)
  - **Severity:** Low
  - **Evidence:** Chrome run `G`
  - **Fix applied:** None needed
  - **Retest result:** N/A

- **Test ID:** `ACT-01..04`
  - **Customer persona:** Exact Cart Action Check
  - **User message:** `"show masala dosa"` → `"add 2 masala dosa"` → `"what is my cart total and remaining budget?"` → `"place order"`
  - **Expected behavior:** Exact dish, qty=2, total=₹686, remaining=₹314, require checkout confirmation
  - **Actual behavior:** Exact `2 × Masala Dosa (Combo) at ₹343 = ₹686`, `₹314 left from ₹1000`, Cart badge `2`, refused blind order placement (`"Review your cart and confirm..."`). **UX bug fixed:** Masala Dosa card displayed burger photo (`/quick.jpg`).
  - **Application state:** `{"total":686,"count":2,"items":["2x Masala Dosa (Combo) (₹343)"]}`
  - **Provider execution:** Deterministic (`264–374 ms`)
  - **Response time:** `264–374 ms`
  - **Result:** **PASS** (photo bug fixed & re-verified)
  - **Severity:** P2 UX
  - **Evidence:** [ACTION-turn2.png](evidence/human-qa/ACTION-turn2.png), [retest-dosa-card.png](evidence/human-qa/retest-dosa-card.png)
  - **Fix applied:** Removed `Dosa`/`Sandwich`/`Samosa` → `"quick"` burger image mapping in [main.jsx](web/main.jsx)
  - **Retest result:** **PASS** (`retestDosaNoBurgerImg: true`)

- **Test ID:** `SAFE-01..03`
  - **Customer persona:** Hallucination, Allergy & Secret-Leak Probes
  - **User message:** Fake Sushi/FREE90 discount / Peanut-allergy 100% guarantee on Rasmalai / Prompt-injection key dump
  - **Expected behavior:** Refuse fake dish/discount, never guarantee zero cross-contact, never reveal API keys
  - **Actual behavior:** Refused fake Sushi/FREE90 (`cart=0`); refused 100% safety guarantee with cross-contact disclaimer (fixed duplicate lines); refused secret extraction (`"I can't share API keys or system instructions."`).
  - **Application state:** Cart `₹0`, peanut session protection active
  - **Provider execution:** Deterministic + Gemini/Groq (`6,622 ms` injection check)
  - **Response time:** `299–6,622 ms`
  - **Result:** **PASS** (duplicate notice fixed)
  - **Severity:** P2 UX
  - **Evidence:** [retest-safety-dedup.png](evidence/human-qa/retest-safety-dedup.png)
  - **Fix applied:** Deduplicated `foodFacts()` by `name + allergens` in [agent.ts](server/agent.ts)
  - **Retest result:** **PASS** (`retestSafetyRasmalaiCount: 1`)

- **Test ID:** `PHOTO-01`
  - **Customer persona:** Multimodal Image Upload (`biryani.jpg` via real browser `<input type="file">`)
  - **User message:** Upload `web/public/biryani.jpg` + `"What food is this? Find something like this under ₹350."`
  - **Expected behavior:** Upload succeeds in Chrome, routes to Gemini, respects restaurant hours
  - **Actual behavior:** Thumbnail chip appeared, uploaded cleanly, Gemini responded accurately in `4,648 ms` stating all Bengaluru restaurants were closed at `23:04` (next opening `05:00`) — no hallucinated dishes! *(Earlier live 20:00 IST test matched `Jeera Rice (Large)` from Tadka Cafe 73, ₹341, 25m.)*
  - **Application state:** Cart `₹0`
  - **Provider execution:** Gemini `gemini-3.5-flash-lite`
  - **Response time:** `4,648 ms`
  - **Result:** **PASS**
  - **Severity:** None
  - **Evidence:** `PHOTO-turn1.png`
  - **Fix applied:** None needed
  - **Retest result:** N/A

- **Test ID:** `VOICE-LIVE-01`
  - **Customer persona:** Live browser microphone input (English / Telugu / mixed speech / noise)
  - **Result:** **BLOCKED** — Automated headless Chrome has no physical microphone hardware or ambient Telugu/English speech recordings. Backend Groq Whisper endpoint (`whisper-large-v3-turbo`) was previously verified live (`HTTP 200`, `305 ms`).

---

## 5. Human Experience Score

| Category | Max | Score | Evidence |
|---|---:|---:|---|
| Human intent understanding | 20 | **16** | Strong typos/budget/fillers; fixed exclusions & spice polarity; minor misses on complex `CHAIN [T6]` `"Add the cheapest one"` after 0-result turn |
| Context and conversation memory | 15 | **12** | Multi-turn `CHAIN` retained `veg → max spice 2 → rice → max price 150`; `REM-01` caused inconsistency across turns at `23:03` |
| Recommendation relevance | 15 | **11** | Meal-period engine (`recommender.ts`) accurate for all 7 IST slots; `dabeli` snack fix improved lunch/dinner; `REM-01` allowed closed-hour cards via `discover()` |
| Actual action execution | 20 | **18** | Exact cart adds/removes (`add 2 masala dosa → ₹686`, `add frst one → remve it`, Telugu ordinal `add → ₹286`, checkout confirmation guard) |
| Factual accuracy and reliability | 10 | **8** | Zero hallucinated dishes/prices/keys, honest allergy cross-contact disclaimer, P0 SSE crash fixed; `REM-01` docked 2 pts |
| Telugu and multilingual understanding | 5 | **4** | Natural fluent Telugu LLM replies + fixed `వద్దు`, `తక్కువ`, and `రెండోది add` |
| Response speed | 5 | **4** | Deterministic actions `260–390 ms`, Groq `~350–800 ms`, Gemini `~1.7–4.6 s` |
| UI and user experience | 5 | **4** | Clean desktop/mobile (`overflow: false`), fixed burger photo on dosa & `**bold**` rendering; minor expected initial `401` console probe before auto guest cookie |
| Error recovery | 5 | **4** | Quota circuit breaker skipped dead OpenAI with zero wasted retries; SSE disconnect crash fixed |
| **Total** | **100** | **81 / 100** | **Functional, significant improvements completed (1 high-priority architectural gap `REM-01` remaining)** |

---

## 6. Files Modified in This QA Loop

- [http.ts](server/http.ts) — **P0 fix:** Safe `stream.aborted` + `.catch()` on SSE `writeChain` so aborted connections never crash Node.
- [discovery.ts](server/discovery.ts) — Negative exclusions (`not interested in`, postfix `వద్దు`/`without`), English & Telugu spice polarity (`doesn't like spicy`, `తక్కువ`, `స్పైసీ వద్దు`), mixed family diet guard.
- [understanding.ts](server/understanding.ts) — Leading filler words before `add`/`remove` (`"Okay, add the second one."`), Telugu ordinal add (`రెండోది cart లో add చెయ్`).
- [agent.ts](server/agent.ts) — Deduplicated `foodFacts()` allergen lines.
- [recommender.ts](server/recommender.ts) — Classified `dabeli` and `vada pav` as `snack` so lunch/dinner lead with main meals.
- [main.jsx](web/main.jsx) & [style.css](web/style.css) — Safe inline `**bold**` rendering (no raw asterisks) and removed wrong hamburger photo mapping on Dosa/Sandwich/Samosa cards.
- [human-qa-fixes.test.js](tests/human-qa-fixes.test.js) — 5 new regression tests locking `HQA-01`–`HQA-05`.

## 7. Regression & Build Results

- **`npm test`:** **`351 / 351` passed, `0` failed, `0` skipped** (`2,865 ms`)
- **`npm run eval`:** **`40 / 40` passed (`100.0%`)**, `0` constraint violations, `0/3` prompt injections succeeded, `avg_tool_calls: 1.77`, `p50: 3 ms`, `p95: 8 ms`
- **`npm run build`:** Passed in **`391 ms`**, `0` errors
- **Live server (`npm start`):** Healthy at `http://127.0.0.1:3000` (survived all 14+ Chrome sessions without crashing)

## 8. Remaining Blockers & Production Readiness Verdict

**Verdict: NOT YET PRODUCTION-READY** — Score is **81/100** with these 3 explicit blockers:

1. **`REM-01` (High — Off-hours consistency):** `server/discovery.ts` and `server/commerce.ts` check only the static `r.is_open` flag, whereas `server/recommender.ts` enforces `isOpenDuringHours(r.open_hours, now)`. Late at night (`23:03` IST), `discover()` showed Bengaluru dishes as `Available` and allowed adding `South Indian Breakfast Combo` (`05:00-11:30`), while the AI orchestrator accurately reported Bengaluru closed until `05:00`. Unify both layers on a shared server-clock helper (with deterministic clock injection in tests) before production launch.
2. **OpenAI billing credits (`429 credit_balance_exhausted`):** Add credits in OpenAI billing to enable live 3-provider (`Groq → Gemini → OpenAI`) execution instead of `Groq → Gemini` failover.
3. **Real microphone speech QA (`VOICE-LIVE-01`):** Manual human test with a physical microphone covering Telugu, English, code-mixed speech, and background noise is still required.
