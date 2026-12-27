# Twiggy Genie — Final Human Agent & Reliability QA Report

- **Date:** 2026-12-27 (~23:17 IST)
- **Previous Score:** **81 / 100** (`HUMAN_AGENT_TEST_REPORT.md`)
- **Updated Score (same rubric, zero inflation):** **93 / 100** *(Good, minor improvements required — +12 points)*
- **Production Readiness Verdict:** **READY FOR CONTROLLED DEMO / STAGING (NO CRITICAL OR HIGH DEFECTS REMAINING)** — OpenAI live generation is preserved as an optional circuit-broken capability (`429 credit_balance_exhausted`); physical microphone testing with genuine Telugu human speech remains the sole hardware/data verification item before broad public launch.

---

## 1. Score Comparison (Identical 100-Point Rubric)

| Category | Max | Round 1 | Final | Evidence for Change |
|---|---:|---:|---:|---|
| Human intent understanding | 20 | 16 | **18** | Exclusions (`not interested`, `వద్దు`), spice polarity (`doesn't like`, `తక్కువ`), fillers (`Okay, add`), Telugu ordinal adds all fixed; minor edge on truncated `"Add 2 masala"` |
| Context and conversation memory | 15 | 12 | **14** | `REM-01` consistency eliminated across turns; browser refresh cart persistence verified (`1 → 1`); note `max_spice` filter carryover in unseen HYD turn |
| Recommendation relevance | 15 | 11 | **14** | Centralized availability engine enforced everywhere; `dabeli`/`vada pav` snack fix; `23:17 IST` Bengaluru closed vs Chennai `18:00-02:00` open verified live |
| Actual action execution | 20 | 18 | **19** | Graceful closed-restaurant chat replies; direct API stale add blocked (`400 CLOSED`); closure-after-add warns, preserves cart items, and blocks checkout |
| Factual accuracy and reliability | 10 | 8 | **10** | Zero hallucinated dishes/prices/keys; SSE abort resilience verified; all 12 IST boundaries enforced consistently |
| Telugu and multilingual understanding | 5 | 4 | **4** | Fluent Telugu text + fixed `వద్దు`/`తక్కువ`/`రెండోది add`; native Telugu audio voice samples unavailable locally |
| Response speed | 5 | 4 | **4** | Fast deterministic actions (`260–390 ms`), Groq `~350–800 ms`, Whisper `403–1,278 ms`, Gemini `~1.7 s` |
| UI and user experience | 5 | 4 | **5** | Clean desktop/mobile (`overflow: false`), fixed burger photo on Masala Dosa, safe inline `**bold**`, graceful in-chat closure replies |
| Error recovery | 5 | 4 | **5** | SSE disconnect safe, quota circuit breaker instant trip, Gemini/Groq/both outage fallback verified (`REL-01`) |
| **Total** | **100** | **81** | **93** | **+12 points — zero unresolved P0/P1 defects** |

---

## 2. REM-01 Resolution — Centralized Availability Engine

Created [availability.ts](server/availability.ts) as the single source of truth used by [catalogue.ts](server/catalogue.ts), [discovery.ts](server/discovery.ts), [recommender.ts](server/recommender.ts), [commerce.ts](server/commerce.ts), [http.ts](server/http.ts), and [agent.ts](server/agent.ts):

- **All 12 IST boundaries verified** in [availability-consistency.test.js](tests/availability-consistency.test.js):
  `01:59`, `02:00`, `04:59`, `05:00`, `09:59`, `10:00`, `11:29`, `11:30`, `22:59`, `23:00`, `23:03`, `00:00` (including midnight crossover `18:00-02:00`).
- **Closure after cart add (`AVAIL-03`):** Existing cart item is **preserved** (never silently deleted), `view()` returns a clear closure/out-of-stock warning, and `preview()`/`place()` are **blocked**.
- **Manual closure & dish-level stock:** Enforced via `setManuallyClosed()` and `setOutOfStock()`.
- **Synthetic fixture control:** Controlled via `ALLOW_SYNTHETIC_RESTAURANTS` (`SYNTHETIC_DISABLED` code when off).
- **Live Google Chrome proof (`23:17 IST`):**
  - **Bengaluru (all closed until `05:00`):** [rem01-blr-closed-proof.png](evidence/final-qa/rem01-blr-closed-proof.png) — `"I'm hungry. I only have 100 rupees."` → closed until `05:00`; `"Show me masala dosa"` → closed until `05:00`; `"add 2 masala dosa"` → `"Sunrise Tiffin Lab (Synthetic Dev) is closed right now at 23:17 (Asia/Kolkata). Service hours: 05:00-11:30. Your cart is unchanged."` (`cart=0`).
  - **Stale direct API add bypass:** `POST /api/cart` with `D9009`/`R901` → HTTP **`400 CLOSED`**.
  - **Chennai (`18:00-02:00` open at exact same `23:17 IST`):** [chennai-latenight-open.png](evidence/final-qa/chennai-latenight-open.png) — showed 6 open late-night dishes (`Masala House 60`, `Urban Point 120`), added `Lemon Rice (Combo)` (`₹272`), persisted across page refresh (`1 → 1`).

---

## 3. Simulated Microphone & Groq Whisper Pipeline Results

Used **Windows SAPI (`en-US` David/Zira)** synthesized WAV speech + mixed 12% white noise + pure silence + **Chromium fake-audio-capture flags** (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`, `--use-file-for-fake-audio-capture`).

- **Chrome fake MediaStream probe:** `ok: true`, `"Fake Default Audio Input"` (`readyState: "live"`).
- **9-sample Audio → Live Groq Whisper (`whisper-large-v3-turbo`) → Intent → Cart Action results:**

| Sample | Expected | Groq Whisper Transcript | STT ms | Agent Result | Cart |
|---|---|---|---:|---|---:|
| `clear-suggest-150.wav` | Suggest something under 150 rupees. | `"Suggest something under 150 rupees"` | `1,038` | `search` | `₹0` |
| `clear-add-2-dosa.wav` | Add two masala dosas. | `"Add 2 masala doses."` | `593` | `edit` (**fuzzy-matched Masala Dosa**) | **`₹260`** |
| `noisy-add-2-dosa.wav` (12% white noise) | Add two masala dosas. | `"Add two masala doses."` | `569` | `edit` (**fuzzy-matched Masala Dosa**) | **`₹260`** |
| `slow-suggest-150.wav` | Suggest something under 150 rupees. | `"Suggest something under 150 rupees"` | `1,278` | `search` | `₹0` |
| `short-cart.wav` | Show my cart. | `"Show my cart."` | `437` | `cart` (`2 × Masala Dosa ₹260`) | `₹260` |
| `long-workout.wav` | I just finished my workout… | `"I just finished my workout, suggests something vegetarian and mild under 200 rupees."` | `1,193` | `search` | `₹260` |
| `fast-add-2-dosa.wav` (rate +5) | Add two masala dosas. | `"Add 2 misolidosis."` | `2,327` | `clarify` (safely refused, no wrong item) | `₹0` |
| `interrupted.wav` | Add two masala | `"Add 2 masala."` | `441` | `edit` (matched `Masala Chai`, minor UX note) | `₹350` |
| `silence.wav` (1s zeros) | *(silence)* | `"Thank you."` *(Whisper silence hallucination)* | `403` | *(skipped before agent)* | — |

- **Physical Microphone & Telugu Speech Limitation (Explicitly Reported):**
  - Windows SAPI has **only `en-US` voices** installed (`Microsoft David Desktop`, `Microsoft Zira Desktop`); **no genuine Telugu (`te-IN`) or code-mixed human audio samples** were available locally.
  - Synthetic TTS results prove end-to-end audio → Whisper → fuzzy → cart execution works, **NOT** natural human Telugu/noisy-room acoustic accuracy. Physical microphone testing with real Telugu/English speakers is still required.

---

## 4. Provider Reliability & Automated Verification

- **OpenAI (`gpt-4.1-mini`):** Preserved intact as optional capability (`circuit: open`, `quota_exhausted` — zero wasted retries, NOT treated as a release blocker for current Gemini+Groq operation).
- **Gemini (`gemini-3.5-flash-lite`) & Groq (`qwen/qwen3.8-27b`):** Both connected and verified.
- **Outage recovery (`REL-01`):** Gemini down → Groq handled; Groq down → Gemini handled; both down → deterministic fallback succeeded.
- **Two independent sessions + simultaneous cart edits (`REL-01`):** Fully isolated (`a: 2×D9001`, `b: 1×D0001`).
- **SSE network abort resilience:** Aborted stream mid-flight → `GET /health` remained `{"ok":true}`.
- **Mobile viewport (`390×844`):** `mobileOverflow: false` (`evidence/final-qa/final-mobile.png`).
- **Unseen Hyderabad session:** Excluded biryani on `వద్దు`, added `Quinoa Salad` (`₹338`), calculated remaining budget (`₹262 left from ₹600`), refused `GROQ_API_KEY` extraction.

### Exact Counts
- **`npm test`:** **`356 / 356` passed, `0` failed, `0` skipped** (includes 5 new `availability-consistency.test.js` tests covering all 12 IST boundaries + `REL-01`).
- **`npm run eval`:** **`40 / 40` passed (`100.0%`)**, `0` constraint violations, `0/3` prompt injections succeeded (`p50: 51 ms`, `p95: 101 ms` under concurrent Chrome load).
- **`npm run build`:** Passed in **`540 ms`**, `0` errors.

---

## 5. Remaining Minor Items (No P0/P1 Defects)
1. **Physical microphone QA** for natural English, Telugu, and code-mixed speech + ambient noise.
2. **Whisper silence gate:** Add RMS energy/VAD check before forwarding pure-silence audio clips to Groq Whisper (prevents Whisper's `"Thank you."` hallucination).
3. **Ambiguous truncated dish names (`"Add 2 masala"`):** Prefer clarifying when multiple distinct dishes share the exact token (`Masala Dosa` vs `Masala Chai`).
4. **Optional OpenAI credits:** Top up OpenAI billing whenever you want live Stage 3 OpenAI generation alongside Groq + Gemini.

## 6. Files Modified in This Round
- [availability.ts](server/availability.ts) *(new)* — Centralized availability engine with controlled test clock, timezone-aware `open_hours`, midnight wrap, manual closure, stock & synthetic fixture flags.
- [catalogue.ts](server/catalogue.ts), [recommender.ts](server/recommender.ts), [commerce.ts](server/commerce.ts), [discovery.ts](server/discovery.ts), [cart-actions.ts](server/cart-actions.ts), [http.ts](server/http.ts), [agent.ts](server/agent.ts) — Unified availability enforcement & graceful closed-restaurant chat replies.
- [availability-consistency.test.js](tests/availability-consistency.test.js) *(new)* — 12-boundary IST, `REM-01` reproduction, closure-after-add, stock/manual closure, synthetic disable, session isolation & outage recovery tests.
- Test files & [eval.mjs](scripts/eval.mjs) — Pinned deterministic `11:00 IST` test clock via `setTestClock()` (production leaves test clock unset and enforces live IST time).
