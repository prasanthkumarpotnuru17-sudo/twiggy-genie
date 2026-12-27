# Twiggy Genie release check

24 December 2026 · Local reconstruction · Chromium and Node 24 · Simulated orders only

**Ready for local demo testing. Hold a public release.** The cart and dietary failures in the supplied cases are fixed. English-to-Telugu translation remains unreliable. The owner's authenticated preview, physical voice behavior and independent language review remain unverified.

| Check | Result |
|---|---|
| Original 271-case register | 172 passed, 79 failed, 17 partial, 3 blocked |
| Current review of those 271 IDs | **263 passed, 1 failed, 5 partial, 2 blocked** |
| Browser chat safety check | 187 turns, 37 expected edits, 150 unchanged carts, 0 unexpected changes, 0 orders, 0 observed unsafe recommendations or adds |
| Production build and project tests | Build succeeded. All 336 tests passed. No skips |
| Other verification | 13 UI regressions passed. Both browser widths passed. Two consecutive final MCP and commerce runs each passed 30 of 30 |

The 187 turns include 164 register entries and 23 additional probes. The UI, backend and regression suites overlap. Their counts should never be added to the register. These are checks against a known sample catalogue and edited scenarios. **Intent accuracy, independent task success and correction rate have not been measured.** The 95%, 95% and 90% targets require separately labeled, held-out data.

## Items still open

- **N17 failed.** Qwen originally returned an incorrect Telugu phrase. The final adapter checked the target script and tried translating back without the source phrase in context. It rejected the result in a fresh session and again with ₹92 in the cart (Z19). This prevents an unverified answer from appearing successful. It does not deliver the requested translation. The check applies to short English requests in the supported phrasing. It may reject valid synonyms or miss a mistranslation.
- **N18, N19, N20 and T68 were partial.** Hindi vegetarian biryani, Telugu pani puri, a Hinglish sweets budget and the Telugu cart summary matched the requested items and totals. A fluent independent reviewer still needs to assess meaning, naturalness and language consistency.
- **N22 was partial.** One debit-versus-credit answer correctly distinguished deposits from borrowing but implied interest is always due. An earlier attempt did not make this claim. Treat open-ended factual answers as fallible.
- **M21 was blocked.** Headless Chromium denied microphone permission. Physical speech, ambient noise and hands-free interruption require a supported device. M17–M20 simulated browser events separately. They confirmed typed fallback, permission recovery guidance, suppression of partial commands, final text held as a draft and playback interruption on mic activation. Live region and focus checks inspected the browser accessibility tree and DOM. They do not prove a specific screen reader speaks once.
- **A01 was blocked.** Both fresh browser contexts first failed certificate validation. A separate credential-free diagnostic ignoring certificate errors reached a 302 redirect to auth.openai.com on desktop and mobile. No owner credentials were supplied or entered. A02 passed as a local proxy simulation, including a 403 for a different origin. Real owner login and refresh, including the original blank screen, cannot be certified from these results.

## Browser and server findings

| Cases and request | Before | Current result |
|---|---|---|
| G09–G12 · Desserts, tree nut disclosure, Add first | Rasmalai added at ₹105 | Earlier choices invalidated. The agent named tree nut protection. Cart ₹0 and 0 orders. UI06 checked both tabs and explicit saving |
| F05, G01–G08 · Gluten-free, Jain or mild | Gluten-containing cards, ₹92 pani puri and high-spice choices | Both pani puris and Gulab Jamun excluded. First add was ₹199 Veg Dum Biryani. Jain yielded only Green Salad at ₹145. Mild options were at most 2/5 |
| G03, T54, UI07 · Ask about cart allergens | A cart answer could omit the allergen | The menu lists dairy for Veg Dum Biryani and no gluten. Cross-contact warning shown. Rasmalai named tree nuts. An existing ₹105 conflicting line stayed visible with checkout disabled until removed |
| C34–C35 · Interrupt menu after saving dairy | Stale dessert card remained usable | Zero stale buttons. Direct attempt returned HTTP 400, dairy warning, ₹0 and no orders |
| T05–T08, G16–G17, F18, T80 · Decrement | One or zero could delete a whole line | Three Special portions at ₹345 became two at ₹230. Zero preserved ₹345 after undo and in an independent cart (Z17). Two Regular portions went ₹184 → ₹92 → ₹0. Removing 50 from one was refused. Two burgers went ₹300 → ₹150 |
| R01–R06, C31–C33, P27–P29 · Stop, retry and stale writes | Stale count, duplicate chargeable quantity or destructive clear | Stopped response reconciled to one item at ₹92. Retyping left ₹92 until explicit repetition. A deliberate new action made ₹184. Stale editor received 409 and showed ₹230 after reopen. A keyed POST stayed at ₹92. Stale clear preserved ₹207 |
| M23, R03, R07–R08 · Visible choices | Hidden or another tab’s menu could win | A selected Regular Pani Puri with desserts open in B. Reload invalidated the old list and prompted clarification. The fifth choice proposed a restaurant switch and the sixth added Special at ₹115 |
| T18–T19, G19, D02 · Checkout and cancellation | A negative instruction opened checkout | Negated checkout reported ₹345 with no drawer. A positive request opened Cart only. An empty cart prompted Explore. A cancellation request identified the ₹145 order and opened Orders for separate consent. It remained placed and reached Delivered at 122 seconds |
| T15, T22, T27–T30, F12–F13 · Typed numbers | The ETA range became arithmetic | 2 + 3 × 4 gave 14. Cart plus math gave ₹345 and 56. The 30–45 minute range yielded a 36-minute biryani. Two portions required at least ₹398 against ₹300. A date was clarified and the 3–4 person request priced four portions |
| N09, T32–T35, T62, T73–T77, F02–F04 · Search | Irrelevant history, exclusions and limits ignored | Desserts replaced biryani. A 4.9 rating produced no cards. Excluded foods stayed out. The ₹200 two-person proposal cost ₹181. A 25-minute biryani search explained the 28-minute alternative |
| T44–T54, F15, F20, F23–F24 · Multiple dishes and totals | Multi-item adds unresolved, delivery and remaining budget missing | Both desserts cost ₹194. A second explicit pair made ₹388. Switching kitchens required approval. Two Veg Dum portions cost ₹398. The salad cart reported City centre, Bengaluru and ₹355 left, enough for another ₹145 |
| T60 and N14 · Undo | Read-only complaint silently reverted an edit | After arithmetic the cart stayed at ₹184 until confirmation. An immediate legitimate undo restored the previous quantity |
| C03, M02–M15 · Website | Whitespace search, clipped controls, lost focus and stale draft | Whitespace trimmed. Eleven widths passed. Labels fit at 320 px and home fit at 741 px. Named dialogs, restored keyboard focus, answer live region and cleared draft verified |

**Sequence-dependent totals.** Both T44 and T45 now succeed. After another ₹105 item, T47 correctly refused ₹582 against a ₹500 budget. T48 asked how many to remove from three. T49 reversed the last committed edit, so T50 correctly showed four portions at ₹388. Z01–Z06 separately confirmed the old two-portion ₹194 expectation. T64 resolved the first option but ₹501 exceeded budget. Z08 separately added the first item at ₹92. The case register retains original expectations and review notes. M14 uses the requested option to invalidate hidden references after refresh.

## Scope and evidence

The running private preview uses a new SQLite database and the production files from this workspace. It is configured to restart on workspace wake. The served HTML, JavaScript and CSS hashes matched the build on port 3000. The old JavaScript started with dda604d0 and the new file index-C7PC9KEF.js starts with ec948d04. Local synthetic desktop and mobile accounts each reloaded HTML, script and CSS with HTTP 200. The restored profile had Delhi and tree nut protection, ₹92, zero orders and 6 × 7 = 42. These sessions were separate from preview gateway authentication.

The original public source was unavailable. This work applies to the recovered React, Hono, Node SQLite and MCP project with optional local Qwen2.5 1.5B. The six cities repeat two menus. All three catalogue file hashes match the original snapshot. No customer database was used for testing, no private app settings were changed and no public deployment, real payment, message or fulfillment was initiated.

**Order ledger.** The final shopping journeys had three authorized demo orders, two at ₹145 and one cancelled at ₹92. An abandoned ₹2,160 approval produced no order. The separate UI and browser database had three authorized orders, one at ₹92 with a lost receipt and two at ₹184 across two viewport tests. The isolated policy fixtures used their own in-memory databases. Exact ₹2,000 required one approval, ₹2,024 required two. Expired, consumed and stale approval IDs failed. Two simultaneous submissions produced one order. These ledgers are separate from the chat-only zero-order check.

## Latency and model behavior

| Measurement | Observations | p50 | p95 |
|---|---:|---:|---:|
| Chromium chat, all turns | 187 | 70 ms | 2,430 ms |
| Chromium deterministic turns | 175 | 62 ms | 208 ms |
| Chromium turns using Qwen | 12 | 4,101 ms | 16,429 ms |
| Warm server model requests including translation refusals | 13 | 4,027 ms | 7,768 ms |
| Warm server requests that returned an answer | 11 | 2,831 ms | 7,768 ms |

Nearest-rank percentiles measure Enter through parsed response in Chromium. The server model timer measures generation and validation. It includes the separate model smoke tests. The single cold start took 16,368 ms on the server. Samples are small and workload dependent. The final model log recorded 12 generated answers, two translation mismatches, one deliberate cancellation and zero timeouts or unavailable-provider errors. One cancellation ended after 2,144 ms and logged the closed client connection. Only the next answer, 13 + 5 = 18, appeared. No cart change occurred.

There is no generative tool planner to score for invalid plans. The typed plan is constructed and validated in code. The two invalid outputs were translations. Simulated provider tests separately cover malformed replies, a false action claim, timeout, disconnection and abort. A successful model adapter call is not proof of factual accuracy. Fresh and populated histories produced two-line birthday wishes. The capital and follow-up answers included Paris, Italy and Tokyo. Disconnected weather and reminder requests received explicit limits.

## Failure history and retests

- The first targeted suites failed 16 of 18 turn tests, 26 of 34 discovery tests and all six initial policy checks. UI01–UI08 reproduced browser defects. Additional mixed-allergy and negation probes initially failed 12 of 13. Extra UI probes exposed read-only retry, lost order response and late review handling. G03 initially returned only the cart total. These cases passed after the fixes.
- The first legacy rerun had 31 failures. Six comparisons lost the regular variant. The remaining 25 used an old undo expectation or an unscoped HTTP reference. The updated tests assert the unchanged cart before confirmation and the expected total after consent, and use the actual view ID for duplicate attempts. Two exclusion fixtures now check actual eligible cards and cross-contact warnings.
- An early P02 MCP search failed with a transport error. The rerun passed and both final repeats passed. One delivery driver lacked a helper. A recovery driver waited for a network response while the explicit Repeat action control was visible. Both harness errors were corrected and rerun. The evidence retains the unsuccessful logs.
- An early populated-cart writing run timed out under competing inference and browser work. The final retry finished in 6,479 ms and kept ₹184. Standalone translation prompt trials had four timeouts out of five and then five out of five under contention, plus one incorrect phrase. These diagnostics are separate from the final latency sample. The final two translation attempts both declined safely and still count as an unmet language task.

## Implementation and rollback

- server/understanding.ts, server/discovery.ts, server/cart-actions.ts and server/agent.ts handle typed intents, temporary filters, references, quantities, arithmetic, consent and read-only answers. The model has no cart or order authority.
- server/commerce.ts, server/model.ts, server/mcp.ts, server/http.ts and drizzle/0003_safety_receipts.sql enforce profile protection, revision checks, checkout snapshots and atomic increment receipts. The shared catalogue checks remain authoritative.
- server/language.ts and server/local-model.ts isolate relevant history, validate output and handle cancellation. web/main.jsx and web/style.css implement reconciliation, stale view removal, accessibility, responsive controls and preference consent.
- New suites cover discovery, policy, turns, safety, model failure modes and UI recovery. Existing regression and model clients were updated. README.md documents the API migration. release/manifest.json lists the source hashes in the evidence archive.

Active allergy disclosures are kept conservatively at owner level across tabs and later sign-ins until a dedicated removal process exists. Saved preferences remain opt-in. Temporary filters scope the search. Rule-based parsing cannot prove coverage for arbitrary language. The sample allergen labels are unsuitable for real medical decisions. Legacy unkeyed increments remain separate operations. Receipt storage needs a retention plan for long-lived accounts.

**Rollback.** Stop only the local Twiggy service. Extract before.zip into a new empty folder, never over the current project. Use Node 24, run npm ci and npm run build, then start that copy with a fresh disposable DB_PATH on an unused port. Check /health and a guest cart before switching the local preview. Leave the updated database separate. No down-migration of customer data is required. The old build has known safety defects and is suitable only for isolated comparison.

The evidence archive includes Cases-after.csv, Cases-after.json, timing.json, the browser traces and screenshots, the initial failing logs, release/gate.json and release/order-ledger.json. The source archive omits databases, credentials, model weights and installed dependencies. See README.md for optional local inference setup.
