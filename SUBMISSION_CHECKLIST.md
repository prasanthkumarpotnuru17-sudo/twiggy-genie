# Submission Checklist — Twiggy Genie

| Item | Status | Notes |
|---|---|---|
| Official dataset preserved (`data/restaurants.json` 120, `dishes.json` 3,000, `intents.json` 40) | **READY** | Synthetic breakfast isolated in `data/synthetic-breakfast.json` (`R901`–`R906`) |
| Public GitHub repo created after Dec 21, 2026, 12 AM IST | **READY** | Created `2026-12-27 23:39:47 IST` (`private: false`) |
| Independent cloud deployment (no laptop dependency) | **READY** | Live on Railway (`https://twiggy-genie-production-4c45e451.up.railway.app`, region `ams`) |
| Persistent database storage | **READY** | Volume `twiggy-sqlite-data` mounted at `/app/var` (`DB_PATH=/app/var/twiggy.sqlite`) |
| `POST /api/eval/token` exact contract (4 diets, fresh user, Bearer token) | **READY** | Verified live on Railway |
| Remote Streamable HTTP MCP endpoint at `/mcp` | **READY** | `https://twiggy-genie-production-4c45e451.up.railway.app/mcp` |
| All 8 required MCP tools with typed Zod schemas | **READY** | 10 tools total incl. all 8 exact names |
| `confirmation_id` & `> ₹2,000` 2-step enforcement in code | **READY** | Invalid confirmation rejected live on Railway |
| Allergen, diet, budget, closed-hour & injection guardrails in code | **READY** | Verified live on MCP & REST |
| Genie-to-MCP parity (`M4`) + visible `G1` trace + `G3` live order card in chat | **READY** | Verified in Chrome desktop & mobile |
| Incognito browser check on live Railway URL | **READY** | Loaded cleanly, answered chat, `0` page errors |
| `npm test` passing | **READY** | **`365 / 365` passed** (`362` baseline + `3` new tests) |
| `npm run eval` (≥25 intents) passing | **READY** | **`40 / 40` passed** (`0` violations, `$0.00` deterministic) |
| `npm run build` passing | **READY** | Clean production build |
| Zero exposed credentials in repo & full Git history | **READY** | `0` findings across `2,964,144` bytes scanned |
| `README.md` & `ARCHITECTURE.md` & `FINAL_SUBMISSION.md` | **READY** | Updated with live Railway URLs, honest AI usage log & limitations |
| **Hosting availability through Jan 31, 2027** | **ACTION NEEDED** | Railway **trial plan** (`$5` credits, started `2026-12-27`) lasts ~30 days (to ~`2027-01-26`). Upgrade to **Hobby ($5/mo)** before expiry so judges can reach it through Jan 31, 2027. |
