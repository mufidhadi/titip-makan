# SRS-EARLY-ORDER-001 — Same-Day Early Order (Before 10:00 WIB)

| Field | Value |
|---|---|
| ID / Version / Date | SRS-EARLY-ORDER-001 / Draft 1.0 / 2026-12-30 |
| Author / Related | mas mufid / ADR-EARLY-ORDER-0001 |

## Purpose & Scope
MTN CORE members who have meetings from 10:00 WIB until noon cannot join the 10:00–10:30 WIB titip makan session. Enable them to submit their order before 10:00 WIB on the **same day** as an early order, into the same lunch session and coordinator recap. Out of scope: next-day pre-orders, a separate early-order queue/table, and payment-flow changes.

## Functional Requirements
| ID | Requirement | Priority |
|---|---|---|
| FR-1 | On weekdays (Mon–Fri), the automatic daily session shall open at `EARLY_ORDER_OPEN_HOUR` WIB (default 08:00, configurable via env) instead of 10:00 WIB. | Must |
| FR-2 | The daily cutoff shall remain 10:30 WIB; orders submitted from early open until cutoff, including all orders before 10:00 WIB, shall be accepted. | Must |
| FR-3 | At most one automatic daily session shall exist per WIB calendar day; repeated scheduler ticks shall not create duplicates or re-broadcast. | Must |
| FR-4 | The web banner and WA announcement shall indicate the early-order window (order before 10:00 WIB) when the session opens before 10:00 WIB. | Should |
| FR-5 | Auto random order, coordinator recap, cutoff extension, and reopen shall keep working unchanged on early-opened sessions. | Must |

## Business Rules
- Early order is the same session, not a second phase: no duplicate orders and one recap.
- Weekends remain excluded; coordinator cutoff extension / temporary reopen still applies.
- If the scheduler only starts after cutoff, no session is auto-created for that day.

## Acceptance Criteria
- [ ] Weekday 08:00 WIB creates an OPEN session with cutoff 10:30 WIB.
- [ ] An order submitted at 09:xx WIB succeeds and appears in the session summary.
- [ ] Scheduler ticks at 09:xx and 10:xx WIB on the same day create nothing.
- [ ] Weekend 08:00 WIB creates nothing.
- [ ] Existing 10:00 WIB creation and 10:30 WIB cutoff tests remain green.
