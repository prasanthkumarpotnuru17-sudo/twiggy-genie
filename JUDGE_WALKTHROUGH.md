# Judge Walkthrough Guide — Twiggy Genie

Prepared strictly from the actual repository implementation (zero invented details).

---

## Q1: Why does the `confirmation_id` live in server-side code instead of the AI prompt?

- **Implementation:** `server/commerce.ts` (`Shop.preview()`, `Shop.place()`, `Confirmation` stored in SQLite `users.confirmation`) and `server/mcp.ts` (`preview_order`, `place_order`).
- **Why:** Prompts are probabilistic and vulnerable to prompt injections (e.g., malicious restaurant descriptions in `R023`, `R058`, `R118`) or LLM hallucinations. By generating a single-use, expiring (5-minute) `confirmation_id` bound in SQLite to `(user_id, cart_hash, revision, profile_version, expiry, second_approval_flag)`:
  1. `place_order` cannot run without a valid server-issued ID.
  2. Changing the cart, quantity, profile/allergens, or address after preview immediately invalidates the ID.
  3. Simultaneous duplicate calls race on an atomic SQLite `UPDATE ... WHERE` guard — only **1** order can ever succeed.
  4. Orders strictly above **₹2,000** force `requires_extra_confirmation: true` and require a second `preview_order` passing `acknowledge_high_value`.

## Q2: How does the agent decide when to ask a question versus execute an action?

- **Implementation:** `server/understanding.ts` (`understand()`), `server/cart-actions.ts` (`changeLines()`), `server/agent.ts` (`chat()`), `server/availability.ts` (`checkAvailability()`), and the live tool-calling prompt in `scripts/eval.mjs`.
- **Policy:**
  - **Ask (never mutate)** when:
    - Request is ambiguous (`"add it"`, `"something nice"`, `"add 2 masala"` matching both `Masala Dosa` and `Masala Chai`), negated (`"do not add"`, `"Biryani వద్దు"`), conditional (`"add if cheap"`), or refers to a stale/expired/missing `viewId`.
    - Destructive cart edits (`clear cart`, ambiguous `undo`) or final order placement (`place order` in confirmation-first mode).
    - Restaurant is closed/off-hours (`REM-01` fix) or an item violates active search/profile constraints (`max_price`, `diet`, `allergens`).
  - **Act through MCP** when:
    - The target dish resolves uniquely against the active `viewId` or catalogue (`"add 2 masala dosa"`, `"add the first one"`, `"రెండోది cart లో add చెయ్"`), passes `availability.ts` + `check()` + active `max_price`/`min_spice` guards, and stays within budget.
    - Every commerce call routes through the authenticated MCP `Client` ↔ `McpServer` (`connect(shop, onTrace)` in `server/mcp.ts`) and streams sanitized progress into the expandable **`G1` trace pill**.

## Q3: Describe one real evaluation / QA failure and the exact change that fixed it.

- **Failure #1 — Live Chrome QA (`REM-01` at `23:03 IST`):**
  - At `23:03 IST` in Bengaluru (when all `10:00-23:00` and `05:00-11:30` restaurants are closed), `server/recommender.ts` correctly reported Bengaluru closed, **but `server/discovery.ts` and `server/commerce.ts` only checked static `r.is_open`**, allowing breakfast items to appear as `Available` and be added to cart at `23:03 IST`.
  - **Fix:** Built centralized [availability.ts](server/availability.ts) (`checkRestaurantAvailability`, `checkAvailability`, `getNextOpeningTimeForCity`, `setTestClock`), wired across `catalogue.ts`, `discovery.ts`, `recommender.ts`, `commerce.ts`, `cart-actions.ts`, `http.ts`, and `agent.ts`, backed by 12-boundary IST tests in [availability-consistency.test.js](tests/availability-consistency.test.js).
- **Failure #2 — Live LLM+MCP Eval (`npm run eval -- --live`, intent `#4`):**
  - On vague intent `#4` (`"something nice"`), the live LLM eagerly called `add_to_cart` instead of asking a clarifying question.
  - **Fix:** Updated the live tool-calling system policy to explicitly forbid `add_to_cart` on vague/ambiguous requests and ask one concise clarifying question instead.

---

## Live 3-Minute Demo Sequence
1. Show `POST /api/eval/token` creating a fresh isolated user (`diet: "veg"`, `allergens: ["peanut"]`, `city: "Chennai"`, `budget: 1000`).
2. Connect via MCP SDK / Inspector to `POST /mcp` → `tools/list` (all 10 typed tools incl. all 8 mandatory names).
3. Attempt direct `add_to_cart` on `D2230` (`peanut`) → deterministic `ALLERGEN` block; attempt `D0734` (`nonveg`) → `DIET` block; attempt fake `confirmation_id` → blocked.
4. In Genie Chrome UI (`http://127.0.0.1:3000`): point out live Open-Meteo weather pill beside meal-period heading, search `"show me biryani under 400"`, **expand the `2 steps ✓` MCP trace pill**, add `"add the first one"`, confirm order in Cart drawer, and show the **live SSE order tracker card right inside the chat thread** (`Placed → Accepted → Preparing → On the way → Delivered`) persisting across page reload!
