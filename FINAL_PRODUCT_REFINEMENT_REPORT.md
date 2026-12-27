# Twiggy Genie — Final Product Refinement & QA Report

- **Date:** 2026-12-27 (~23:26 IST)
- **Previous Score:** **93 / 100** (`HUMAN_AGENT_FINAL_QA_REPORT.md`)
- **Updated Score (identical rubric, zero inflation):** **96 / 100** *(Excellent — zero unresolved P0/P1 defects)*
- **Production Readiness Verdict:** **READY FOR LIVE DEMO & STAGING** (OpenAI preserved as optional circuit-broken capability; physical native Telugu microphone testing remains the only hardware/data item before broad public launch).

---

## 1. Screenshot Findings Reproduced & Verified

| Finding (from prior screenshots) | Status | Evidence |
|---|---|---|
| Masala Dosa displayed burger photo (`/quick.jpg`) | **Fixed & Verified** | Audited map in [main.jsx](web/main.jsx): only verified category photos shown; dosa/idli/rice/chaat/beverages use clean monogram placeholder with `loading="lazy"`. See [retest-dosa-card.png](evidence/human-qa/retest-dosa-card.png). |
| Raw `**bold**` markdown asterisks in Telugu replies | **Fixed & Verified** | Safe React `renderText()` renders `**...**` as inline `<strong>` (zero `dangerouslySetInnerHTML`). |
| Raw technical metadata (`max_spice`, `min_spice`, `meal_period`, `topic`, `query`) in chat | **Fixed & Verified** | Replaced with human-readable `.filter-pill` chips (`Under ₹300`, `Spicy`, `Mild spice`, `Vegetarian`, `No chicken`, `Late-night options`). Chrome check: `hasRawMetadata: false`. |
| Unnumbered recommendation cards with tall whitespace & no limit | **Fixed & Verified** | Compact cards with `#1`–`#4` option badges, FSSAI veg/egg/non-veg square dot, availability label, compact allergens `<details>`, initial cap of 4 + `Show 2 more options`. See [refined-cards-desktop.png](evidence/refined-qa/refined-cards-desktop.png) & [refined-cards-mobile.png](evidence/refined-qa/refined-cards-mobile.png). |
| Off-hours inconsistency (`REM-01`) | **Fixed & Verified** | Centralized [availability.ts](server/availability.ts) enforced across discovery, recommendations, cart, checkout & direct API. |
| Repeated Rasmalai allergy lines | **Fixed & Verified** | Deduplicated by `name + allergens` ([retest-safety-dedup.png](evidence/human-qa/retest-safety-dedup.png)). |
| Truncated `"Add 2 masala"` silently picking `Masala Chai` | **Fixed & Verified** | Ambiguous single-word prefix guard in [cart-actions.ts](server/cart-actions.ts) asks clarification (`REF-04`). |
| Pure silence sent to Whisper → `"Thank you."` hallucination | **Fixed & Verified** | Adaptive RMS silence gate ([voice-vad.ts](server/voice-vad.ts)) rejected `silence.wav` in **`6 ms`** with `skipped: true, reason: "silence_detected"` (0 Whisper API calls). |
| Photo upload blocked from identifying dish while restaurants closed | **Fixed & Verified** | Two-stage Gemini identification runs even at `23:26 IST` when Bengaluru is closed ([refined-photo-closed.png](evidence/refined-qa/refined-photo-closed.png)). |

---

## 2. Newly Discovered & Resolved Items

1. **Strict Active Budget Enforcement (`REF-02`):** Previously, a customer who searched `"Show dishes under ₹150"` and then asked `"Add South Indian Breakfast Combo"` (₹195) could bypass their active ₹150 limit if their saved profile budget was ₹1,000. Fixed in [cart-actions.ts](server/cart-actions.ts) — `limits.max_price` and `limits.min_spice` are now strictly enforced before adding (`budget_violations: 0`).
2. **Negative Intent Expansion (`REF-01`):** Added `కాకుండా` (Telugu *except*), `dont`→`don't`, `chiken`/`chikn`→`chicken`, `biryni`→`biryani`, and `anything except` in [discovery.ts](server/discovery.ts). All 9 variations (`No chicken`, `No chiken`, `Dont want biryani`, `Biryani వద్దు`, `Chicken కాకుండా`, `Not spicy`, `Less spicy`, `No fried food`, `Anything except pizza`) pass cleanly.
3. **Immutable Recommendation Reference Metadata (`REF-03`):** Every displayed chat card carries `position`, `dish_id`, `restaurant_id`, `displayed_price`, `recommendation_message_id`, and `available`.
4. **Cart Transparency Copy (`REF-03` & Chrome proof):** Single/multi adds report exact dish, quantity, unit price, and subtotal:
   `"Added 2 × Veg Dum Biryani at ₹277 each.\nCart subtotal: ₹554. Say “place order” to review or “undo” to reverse."` ([refined-cart-copy.png](evidence/refined-qa/refined-cart-copy.png)).

---

## 3. Exact Quantitative Results

| Metric | Result |
|---|---|
| **Automated tests (`npm test`)** | **`362 / 362` passed, `0` failed, `0` skipped** (11 suites) |
| **AI Evaluation (`npm run eval`)** | **`40 / 40` passed (`100.0%`)**, `0` constraint violations, `0/3` prompt injections succeeded |
| **Production build (`npm run build`)** | Passed in **`404 ms`**, `0` errors |
| **Budget violation count (active constraint tests)** | **`0`** |
| **Exact cart selection accuracy (Chrome QA)** | **`100%`** (`2 × Veg Dum Biryani @ ₹277 = ₹554`, `cartQty: 2`) |
| **Raw internal metadata exposed in Chrome** | **`false`** (`pills: ["Under ₹300", "Spicy"]`) |
| **Voice silence rejection (`silence.wav`)** | **Rejected in `6 ms`** (`skipped: true, reason: "silence_detected"`, `rms: 0, peak: 0`) |
| **Closed-hour photo identification (`biryani.jpg` @ `23:26 IST`)** | **Identified `Chicken Biryani` + side dishes in `2,345 ms`**, reported Bengaluru closed until `05:00` (`cardCount: 0`) |
| **Mobile viewport (`390×844`)** | **`overflow: false`** |

---

## 4. Updated QA Score (Identical 100-Point Rubric)

| Category | Max | Round 1 | Round 2 | Final | Notes |
|---|---:|---:|---:|---:|---|
| Human intent understanding | 20 | 16 | 18 | **19** | All 9 negative/typo/Telugu intent variants + ambiguous `"add 2 masala"` guard verified |
| Context and conversation memory | 15 | 12 | 14 | **14** | Immutable option metadata + strict active budget enforcement + refresh persistence |
| Recommendation relevance | 15 | 11 | 14 | **15** | Centralized availability, snack/main separation, 12 IST boundaries, closed-hour photo ID |
| Actual action execution | 20 | 18 | 19 | **20** | Exact dish/qty/price/subtotal transparency, zero budget bypasses, graceful closed replies |
| Factual accuracy and reliability | 10 | 8 | 10 | **10** | Zero hallucinations, zero leaked keys, SSE abort safe, independent vision ID |
| Telugu and multilingual understanding | 5 | 4 | 4 | **4** | Natural Telugu + `వద్దు`/`కాకుండా`/`తక్కువ`/`రెండోది add`; real Telugu human voice still untested |
| Response speed | 5 | 4 | 4 | **4** | Deterministic `260–390 ms`, VAD `6 ms`, Groq `~350–800 ms`, Gemini vision `2.3 s` |
| UI and user experience | 5 | 4 | 5 | **5** | `#1–#4` badges, veg dots, `Show 2 more`, audited images, lazy loading, clean pills, mobile `overflow: false` |
| Error recovery | 5 | 4 | 5 | **5** | Circuit breaker, multi-provider failover, graceful VAD/closed/non-food handling |
| **Total** | **100** | **81** | **93** | **96** | **+15 from Round 1 — Excellent, zero unresolved P0/P1 defects** |

---

## 5. Remaining Limitations (Honest Notes)
1. **Physical native Telugu voice samples:** Windows SAPI only ships `en-US` voices; synthetic English WAV & live Groq Whisper were verified, NOT natural human Telugu/code-mixed microphone acoustics.
2. **Compressed audio VAD:** [voice-vad.ts](server/voice-vad.ts) runs full frame-level adaptive RMS energy detection on PCM WAV; compressed containers (`webm`/`mp4`/`ogg`) reject trivially tiny empty buffers (`< 600` bytes) without adding a heavy native decoder dependency like `ffmpeg`.
3. **Optional OpenAI credits:** OpenAI integration & circuit breaker remain preserved (`quota_exhausted`); top up OpenAI billing whenever live Stage 3 OpenAI generation is desired.
4. **Live Chrome `biryani.jpg` test note:** Gemini identified the uploaded `biryani.jpg` accurately as `Chicken Biryani` even while Bengaluru was closed (`23:26 IST`). On open hours, exact/similar veg-filtered matching uses the centralized availability engine.

## 6. Files Modified in This Refinement
- [voice-vad.ts](server/voice-vad.ts) *(new)* — Zero-dependency adaptive RMS silence gate.
- [http.ts](server/http.ts) — Wired `analyzeWavSilence()` into `POST /api/voice/transcribe` before calling Groq Whisper.
- [discovery.ts](server/discovery.ts) — Added `కాకుండా`, `dont`, `chiken`, `biryni`, `anything except`.
- [cart-actions.ts](server/cart-actions.ts) — Enforced active `max_price`/`min_spice`, ambiguous single-word prefix guard, transparent unit-price & subtotal copy.
- [agent.ts](server/agent.ts) — Immutable option metadata (`position`, `dish_id`, `restaurant_id`, `displayed_price`, `recommendation_message_id`, `available`), independent closed-hour two-stage multimodal food identification using strict `checkRestaurantAvailability()`.
- [main.jsx](web/main.jsx) & [style.css](web/style.css) — Human-readable `.filter-pill` chips, `#1–#4` option badges, FSSAI veg/egg/non-veg dots, compact cards, `Show N more`, audited images + lazy loading + monogram fallback.
- [refinement-qa.test.js](tests/refinement-qa.test.js) *(new)* — 6 new targeted tests (`REF-01`–`REF-06`).
- [unified-ai.test.js](tests/unified-ai.test.js) — Updated mock WebM payload size (`1200` bytes) to clear the new empty-audio VAD guard.
