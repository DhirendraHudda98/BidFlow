# Automated Listing Creation — Load & Spread Benchmark

## Test Scenarios
1. **500-row CSV Bulk Import:** Chunked processing (`25` rows/chunk) via `ingestion.service.js`, atomic Redis quota reservation, and `(sellerId, externalId)` upsert.
2. **50 Concurrent `/api/v1/listings` Requests:** Bearer API key auth (`SHA-256` + constant-time compare), sliding-window rate limiter, and 24h `Idempotency-Key` replay cache.
3. **200 Scheduled Endings in the Same Window:** `assignSpreadEndTime` with `maxEndsPerMinute: 10` and `02:00–06:00` quiet-hour avoidance.

## Observed Guarantees
- **Per-minute ending cap:** Verified in `automation.phase4.test.js` — `maxEndsPerMinute` is never exceeded; overflow slots advance deterministically by 1 minute.
- **Idempotency & concurrency:** Partial unique index `{ sellerId: 1, externalId: 1 }` (`externalId` string filter) prevents duplicate SKUs under concurrent imports.
- **k6 Load Command:**
  ```bash
  k6 run -e BASE_URL=http://localhost:5000/api/v1 -e API_KEY=bf_live_... loadtest/bid.k6.js
  ```
