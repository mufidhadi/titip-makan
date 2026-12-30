# SRS-MULTI-MENU-ORDER-001 — Multi-Menu Order in One Submission

| Field | Value |
|---|---|
| ID / Version / Date | SRS-MULTI-MENU-ORDER-001 / Draft 1.0 / 2026-12-30 |
| Author / Related | mas mufid / ADR-MULTI-MENU-ORDER-0001 |

## Purpose & Scope
Let a MTN CORE member order several menu items (e.g. food + drink, or two dishes) in **one submission**, without reopening the modal and re-typing their name for every item. Orders remain individual rows in the same session so existing aggregation, recap, payment, and coordinator flows stay intact. Out of scope: per-item quantity column, cross-session cart, changing the single-item API contract.

## Functional Requirements
| ID | Requirement | Priority |
|---|---|---|
| FR-1 | The order modal shall allow adding the current menu line to a draft list ("Tambah Menu Lain") without submitting, then clearing item fields for the next menu while keeping the user name. | Must |
| FR-2 | The draft list shall show each queued item (vendor, menu, notes, price), allow removing an item, and show the running count/total. | Must |
| FR-3 | Submitting shall send all queued items plus any filled current line in a single batch request (`POST /api/v1/sessions/{id}/orders/batch`), creating all order rows atomically. | Must |
| FR-4 | Backward compatibility: submitting one item (no queue) keeps using the existing single-order endpoint and behavior. | Must |
| FR-5 | Batch validation: empty items, >20 items, blank user/vendor/menu, closed session, or passed cutoff shall reject the whole batch with zero rows saved. | Must |
| FR-6 | Success step and WhatsApp notification shall list every submitted menu with prices and total. | Should |
| FR-7 | Editing an existing order remains single-item; draft UI is hidden in edit mode. | Must |

## Business Rules
- All items in one batch belong to the same `user_name` and session; price auto-fill from the catalog applies per item.
- Queued items are client-side until submit; closing/reopening the modal resets the draft.

## Acceptance Criteria
- [ ] User adds 2+ menus via "Tambah Menu Lain" and saves once → all rows created, count/total correct.
- [ ] Saving with a filled current line + queued items includes the current line.
- [ ] Single-item submit still calls the old endpoint (existing browser flow test green).
- [ ] Failed batch (closed/expired/blank) saves 0 rows.
- [ ] Success preview + WA link/copy text list all items and total.
