# ADR-EARLY-ORDER-0001 — Open the Existing Daily Session Early for Same-Day Early Orders

- **Status:** Accepted
- **Date:** 2026-12-30
- **Approved by:** mas mufid (feature request)
- **Related SRS:** SRS-EARLY-ORDER-001
- **Mandate deviated from:** None (personal internal FastAPI/SQLite app, not Madhani ONE platform)

## Context
The current scheduler (`src/titip_makan/services/scheduler_service.py`) creates the daily lunch session only in the 10:00–10:29 WIB window with a fixed 10:30 WIB cutoff. Members with a 10:00–12:00 meeting cannot submit an order at all. The requirement is to allow ordering **before 10:00 WIB on the same day**, treated as an early order, without splitting the coordinator's recap.

## Decision
Open the existing automatic daily session early at `EARLY_ORDER_OPEN_HOUR` WIB (default 08:00, env-configurable) on weekdays while keeping the cutoff fixed at 10:30 WIB. Replace the hour-specific duplicate check (`created_wib.hour == 10`) with a WIB-date-based check so only one automatic session exists per day. Label the pre-10:00 window as "Early Order" in the web banner and WA announcement. No schema change or new table is introduced.

## Alternatives Considered
1. **Separate early-order session + merge into the 10:00 session:** requires new state/migration, reconciliation of orders, and double announcements; high risk of duplicate orders and split recaps for an internal app with ~10 daily users. Rejected.
2. **On-demand session creation on the first early-order page visit:** avoids a fixed open hour, but races on concurrent first visitors and creates no session if nobody opens the page; harder to notify the group reliably. Rejected.
3. **Open existing session early (chosen):** reuses the single-session model, order service, auto-order idempotency, and coordinator recap with minimal surface area. The scheduler already polls every 30 s, so creation is reliable.

## Consequences
- Early orders appear in the same `pool_sessions` row and WhatsApp recap as regular orders; coordinator workflow is unchanged.
- WA group announcement is now sent at early-open time (08:00 WIB by default) instead of 10:00 WIB, and explicitly states the early-order window and 10:30 WIB cutoff.
- Auto random orders are placed when the early session opens; users who enable auto order can still edit/cancel before cutoff (existing behavior).
- Changing `EARLY_ORDER_OPEN_HOUR` in `.env` moves the early window without code changes; cutoff remains `DAILY_CUTOFF_HOUR:DAILY_CUTOFF_MINUTE` (default 10:30 WIB).
