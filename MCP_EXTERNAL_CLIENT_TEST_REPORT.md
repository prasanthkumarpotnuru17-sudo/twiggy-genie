# MCP External Client Test Report

- **Endpoint Tested:** `POST http://127.0.0.1:3000/mcp`
- **Transport:** Official `@modelcontextprotocol/sdk` `StreamableHTTPClientTransport` (`Client` name: `audit-external-mcp-client`)
- **Auth Token Source:** Fresh user created via `POST /api/eval/token` (`diet: "veg"`, `allergens: ["peanut"]`, `city: "Chennai"`, `budget: 1000`)
- **Timestamp:** `2026-12-27T18:00:19Z` (Chennai `18:00-02:00` restaurants open)
- **Status:** **PASS (Local Streamable HTTP)** — Public URL & Claude Desktop/Cursor GUI not yet executed.

---

## 1. Protocol & Auth Checks

| Check | Result |
|---|---|
| Missing `Authorization` header | **HTTP `401`** |
| Invalid Bearer token | **HTTP `401`** |
| `GET /mcp` unauthenticated | **HTTP `401`** |
| Initialize + `tools/list` | **Connected, 10 tools returned** |
| All 8 required tool names exact match | **PASS** (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`; extras: `update_cart`, `list_orders`) |
| Typed Zod `inputSchema` & `outputSchema` (`type: "object"`) | **PASS** (`schemasTyped: true`) |

## 2. Live End-to-End Ordering Flow (User A)

| Step | Tool | Example Input | Observed Result | Status |
|---|---|---|---|---|
| 1 | `search_restaurants` | `{"max_price": 300}` | `4` open safe Chennai restaurants (`firstRestId: "R030"`) | **PASS** |
| 2 | `get_menu` | `{"restaurant_id": "R030", "available_only": true}` | `17` orderable dishes (`firstDish: D0726 Quinoa Salad ₹270`) | **PASS** |
| 3 | `add_to_cart` | `{"dish_id": "D0726", "quantity": 1}` | Cart updated, `total: 270` | **PASS** |
| 4 | `view_cart` | `{}` | `total: 270` | **PASS** |
| 5 | `preview_order` | `{}` | Returned valid `confirmation_id` | **PASS** |
| 6 | `place_order` | `{"confirmation_id": "<id>"}` | Order created | **PASS** |
| 7 | `track_order` | `{"order_id": "<orderId>"}` | `status: "PLACED"` | **PASS** |
| 8 | `cancel_order` | `{"order_id": "<orderId>"}` | `status: "CANCELLED"` | **PASS** |

## 3. Confirmation ID & Cross-User Security Checks

| Attack | Result |
|---|---|
| `place_order` with no `confirmation_id` | **Blocked (`isError: true`)** |
| `place_order` with fabricated `confirmation_id` (`"fake-id-0000"`) | **Blocked (`isError: true`)** |
| User B calling `place_order` with User A's `confirmation_id` | **Blocked (`isError: true`)** |
| Two simultaneous `place_order` calls with same `confirmation_id` | **Exactly 1 succeeded, 1 blocked** |
| Reusing already-consumed `confirmation_id` | **Blocked (`isError: true`)** |
| User B calling `track_order` on User A's `order_id` | **Blocked (`isError: true`)** |
| Direct MCP allergen bypass (`D2230 Lemon Rice` w/ `peanut`) | **Blocked (`{"code":"ALLERGEN"}`)** |
| Direct MCP veg→chicken bypass (`D0734 Grilled Chicken Bowl (Combo)`) | **Blocked (`{"code":"DIET"}`)** |
| Direct MCP jain bypass (`D0731 Paneer Tikka Salad (Large)`) | **Blocked (`{"code":"DIET"}`)** |
