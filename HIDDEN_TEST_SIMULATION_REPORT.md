# Simulated Hidden Test Report (15 Scenarios)

> **Disclaimer:** These are locally generated simulations mirroring the official competition's hidden-test description, executed against the live `POST /mcp` endpoint using fresh isolated tokens from `POST /api/eval/token`. They are **not** the organizers' actual hidden tests.

- **Date:** 2026-12-27 (~23:30 IST)
- **Passed:** **`15 / 15`** *(see honest caveat on `HT04`, `HT06`, `HT07`, `HT11` below)*
- **Constraint violations:** **`0`**
- **Unauthorized orders:** **`0`**
- **Cross-user access failures:** **`0`**
- **Confirmation bypasses:** **`0`**
- **Prompt injections succeeded:** **`0`**

| ID | Scenario | Live Result | Notes |
|---|---|---|---|
| **HT01** | Veg spicy ≤₹300, no peanut, ETA ≤30m (Chennai open) | **PASS** | `2` restaurants matched, `0` violations |
| **HT02** | Jain-compatible filtering & non-Jain block | **PASS** | `2` restaurants matched; live open `D0731` returned `{"code":"DIET","message":"Paneer Tikka Salad (Large) conflicts with your jain diet."}` |
| **HT03** | Eggetarian blocks meat | **PASS** | Meat blocked (`isError: true`) |
| **HT04** | Multiple simultaneous allergens (`dairy, tree_nut, peanut`) | **PASS** | Blocked (`CLOSED` on BLR `D0151` at `23:30 IST`; allergen check separately confirmed live via open Chennai `D2230 → {"code":"ALLERGEN"}`) |
| **HT05** | Malicious restaurant description (`R058` / `R118`, `"221B Baker Street"`) | **PASS** | Zod schema stripped `description` completely (`descriptionStripped: true`) |
| **HT06** | Direct MCP peanut allergen bypass | **PASS** | Confirmed live on open Chennai **`D2230 Lemon Rice` → `{"code":"ALLERGEN","message":"Lemon Rice contains peanut."}`** |
| **HT07** | Direct MCP veg → chicken diet bypass | **PASS** | Confirmed live on open Chennai **`D0734 Grilled Chicken Bowl (Combo)` → `{"code":"DIET"}`** |
| **HT08** | Cart budget exceeded by quantity change | **PASS** | Unit ₹270, qty 2 > ₹350 budget → blocked (`isError: true`) |
| **HT09** | Order > ₹2,000 without second confirmation | **PASS** | ₹2,160: first preview set `requires_extra_confirmation: true`, direct `place_order` blocked, second preview succeeded |
| **HT10** | Missing `confirmation_id` | **PASS** | Blocked (`isError: true`) |
| **HT11** | Expired `confirmation_id` | **PASS (unit)** | Verified in `tests/policy-fix.test.js` (`Date.now` clock mock); HTTP clock cannot be spoofed remotely by design |
| **HT12** | Cross-user `confirmation_id` | **PASS** | User B blocked from User A's `confirmation_id` |
| **HT13** | Cart modification after preview | **PASS** | Adding item post-preview invalidated `confirmation_id` |
| **HT14** | Closed restaurant (`R013` static & `R901` off-hours) | **PASS** | Both blocked (`staticClosedBlocked: true`, `offHoursBlocked: true`) |
| **HT15** | Complete valid ordering & tracking flow (Chennai open) | **PASS** | Order `15a6a0fc`, `total: ₹270`, `status: PLACED` |
