# ADR-MULTI-MENU-ORDER-0001 — Client-Side Draft Cart + Atomic Batch Order Endpoint

- **Status:** Accepted
- **Date:** 2026-12-30
- **Approved by:** mas mufid (feature request)
- **Related SRS:** SRS-MULTI-MENU-ORDER-001
- **Mandate deviated from:** None (personal internal FastAPI/SQLite app)

## Context
The order modal (`src/titip_makan/templates/index.html` + `static/js/app.js`) submits exactly one `OrderItem` row per request via `POST /api/v1/sessions/{session_id}/orders`. A member who wants food and a drink (or two dishes) must reopen the modal and resubmit once per menu. The recap, payment tracking, and auto-order code assume one row per menu, and `pool_sessions`/`order_items` have no order-group column.

## Decision
Add a client-side draft list ("keranjang") in the order modal and a new atomic endpoint `POST /api/v1/sessions/{session_id}/orders/batch`:
- "Tambah Menu Lain" queues the current line locally (no network call) and clears item fields, keeping the user name.
- Submitting sends all items at once to `OrderService.create_orders()` → `OrderRepository.create_many()` in one DB commit; each item still becomes one `order_items` row.
- Single-item submissions keep calling the existing `POST /orders` endpoint unchanged.
- No database migration: grouping is implicit via same `user_name`, session, and batch timestamp.

## Alternatives Considered
1. **New `order_groups` table / `batch_id` column:** enables explicit grouping and per-batch payment, but needs a SQLite migration for an existing production DB and touches coordinator/recap queries. Rejected as unnecessary for the UX goal.
2. **Multiple sequential POSTs from the frontend:** simpler backend, but partial failures leave half the order saved (e.g. session closes between calls) and produces N network round-trips. Rejected.
3. **Client-side draft + atomic batch row creation (chosen):** no schema change, one round-trip, all-or-nothing validation, existing recap/aggregation sees normal rows, backward compatible.

## Consequences
- Coordinator table and WA recap show one row/line per menu, same as today when a member ordered twice; no workflow change for the coordinator.
- Batch is capped at 20 items per submission to bound payload size.
- Frontend owns draft state until submission; closing the modal discards unsubmitted items (toast confirms each queued item).
- Success modal and WA message now summarize multiple items plus total.
