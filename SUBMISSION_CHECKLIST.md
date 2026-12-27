# Submission Checklist — Twiggy Genie

| Item | Status | Notes |
|---|---|---|
| Official dataset preserved (`data/restaurants.json` 120, `dishes.json` 3,000, `intents.json` 40) | **READY** | Synthetic breakfast isolated in `data/synthetic-breakfast.json` (`R901`–`R906`) |
| `POST /api/eval/token` exact contract (4 diets, fresh user, Bearer token) | **READY** | Verified live over public HTTPS |
| Remote Streamable HTTP MCP endpoint at `/mcp` | **READY (temp tunnel)** | `https://parallelly-unbluffed-desmond.ngrok-free.dev/mcp` (live local server + ngrok) |
| All 8 required MCP tools with typed Zod schemas | **READY** | 10 tools total incl. all 8 exact names |
| `confirmation_id` & `> ₹2,000` 2-step enforcement in code | **READY** | Verified live (invalid/replayed/cross-user blocked) |
| Allergen, diet, budget, closed-hour & injection guardrails in code | **READY** | Verified live on MCP & REST |
| Genie-to-MCP parity (`M4`) + visible `G1` trace + `G3` live order card in chat | **READY** | Verified in Chrome desktop & mobile |
| `npm test` passing | **READY** | **`365 / 365` passed** (`362` baseline + `3` new tests) |
| `npm run eval` (≥25 intents) passing | **READY** | **`40 / 40` passed** (`0` violations, `$0.00` deterministic) |
| `npm run build` passing | **READY** | Clean production build (`865 ms`) |
| Zero exposed credentials / `.gitignore` / empty `.env.example` | **READY** | `0` findings across all scanned project files |
| `README.md` & `ARCHITECTURE.md` & `FINAL_SUBMISSION.md` | **READY** | Updated with live links, honest results & limitations |
| Public GitHub repository pushed (`main`) | **PENDING PUSH** | Pushing to `https://github.com/prasanthkumarpotnuru17-sudo/twiggy-genie` |
| Permanent cloud hosting (optional post-deadline upgrade) | **FOLLOW-UP** | Currently served via temporary `ngrok` HTTPS tunnel |
