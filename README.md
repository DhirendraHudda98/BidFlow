# BidFlow — Real-Time Auction Platform

BidFlow is a full-stack real-time auction platform built with the MERN stack, Socket.IO, Redis, and BullMQ. Sellers list items, buyers bid live with instant updates across all connected clients, and an atomic MongoDB update pipeline guarantees concurrency-safe bidding under contention.

## Screenshots / Demo

> _Add screenshots or GIFs of the Live Auction Room, Anti-Sniping Countdown, and Seller/Buyer Dashboard here._

## Architecture

```mermaid
flowchart TD
    Client["React 18 + Vite + Tailwind\n(Socket.IO Client + Zustand)"]
    API["Express + Socket.IO Server\n(npm run server)"]
    Worker["BullMQ Worker Process\n(npm run worker)"]
    Mongo[("MongoDB Atlas\n(Atomic findOneAndUpdate)")]
    Redis[("Redis / Upstash\n(Socket.IO Adapter, BullMQ, Rate Limit)")]
    Cloudinary["Cloudinary\n(Signed Direct Uploads)"]
    SMTP["SMTP / Nodemailer\n(Outbid & Close Emails)"]

    Client -- "REST (HTTPS)" --> API
    Client -- "WebSocket (Socket.IO)" --> API
    Client -- "Direct Upload" --> Cloudinary
    API -- "Atomic Bid & CRUD" --> Mongo
    API -- "Pub/Sub + Rate Limit + Jobs" --> Redis
    Worker -- "Delayed Start / Close / Ending Soon" --> Redis
    Worker -- "Idempotent Close & Notifications" --> Mongo
    Worker -- "Emails" --> SMTP
```

## Tech Stack

- **Frontend:** React 18, Vite, React Router, Zustand, Axios, `socket.io-client`, Tailwind CSS, `react-hot-toast`, `lucide-react`
- **Backend:** Node.js 20+, Express, Socket.IO, Mongoose, Zod, `bcrypt`, `jsonwebtoken`, `helmet`, `cors`, `express-rate-limit`, `pino`, `nodemailer`
- **Data & Messaging:** MongoDB Atlas, Redis / Upstash (`ioredis`, `@socket.io/redis-adapter`), BullMQ
- **Testing & CI:** Jest, Supertest, `mongodb-memory-server`, k6, GitHub Actions

## How Concurrent Bids Stay Correct

1. **Single Atomic `findOneAndUpdate`:** `placeBid` in `server/src/services/bid.service.js` never performs a read-then-check-then-write. Instead, all invariants are enforced inside one MongoDB `findOneAndUpdate` filter:
   - `status: 'live'` and `endsAt > now` (server time)
   - `sellerId != userId` and `currentWinnerId != userId`
   - `$expr: { $gte: [amount, { $add: ['$currentPrice', '$minIncrement'] }] }`
2. **Previous Winner Capture:** Passing `{ new: false }` returns the pre-update document atomically so outbid notifications target the exact displaced bidder.
3. **Idempotency Keys:** Every bid carries a client-generated `idempotencyKey` backed by a unique sparse index on `Bid`. Network retries or duplicate socket emits return the original bid without double-incrementing `bidCount`.
4. **Per-User Rate Limiting:** Redis `INCR` + `PEXPIRE` caps each user at 5 bids/sec.

## How It Scales

- **Horizontal WebSocket Scaling:** `@socket.io/redis-adapter` syncs room broadcasts (`bid:new`, `auction:extended`, `viewers:count`) across multiple API server instances on different ports/hosts.
- **Separate Worker Process:** BullMQ delayed jobs (`start:<id>`, `close:<id>`, `ending-soon:<id>`) run in a dedicated `npm run worker` process, keeping the API event loop responsive.
- **Boot Recovery:** On startup, `recoverAuctions()` closes overdue live auctions, starts due scheduled auctions, and re-creates missing BullMQ jobs.

## Local Setup (No Docker)

### Prerequisites
- Node.js 20+
- MongoDB Atlas URI (or local MongoDB)
- Redis / Upstash URL (optional for basic REST; required for BullMQ worker and multi-instance Socket.IO adapter)

### Installation
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### Configuration
Copy `.env.example` files and fill in your credentials:
```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

### Seed Demo Data & Run
```bash
npm run seed   # Creates demo users (password: password123) and 16 auctions
npm run dev    # Starts server, worker, and client concurrently
```

## Environment Variables

| Variable | Side | Required | Description |
| --- | --- | --- | --- |
| `PORT` | Server | No (5000) | HTTP/Socket.IO port |
| `MONGO_URI` | Server | Yes | MongoDB connection string |
| `REDIS_URL` | Server | Recommended | Redis/Upstash URL for BullMQ, rate limit, Socket.IO adapter |
| `JWT_SECRET` | Server | Yes | Access token signing secret (min 16 chars) |
| `JWT_REFRESH_SECRET` | Server | Yes | Refresh cookie signing secret (min 16 chars) |
| `CLIENT_URL` | Server | Yes | Allowed CORS origin (e.g. `http://localhost:5173`) |
| `CLOUDINARY_CLOUD_NAME` | Server | Optional | Cloudinary cloud name for signed uploads |
| `CLOUDINARY_API_KEY` | Server | Optional | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Server | Optional | Cloudinary API secret |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` | Server | Optional | SMTP credentials for Nodemailer |
| `VITE_API_URL` | Client | Yes | Backend REST base URL |
| `VITE_SOCKET_URL` | Client | Yes | Backend Socket.IO URL |

## API Reference Summary

- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Auctions:** `GET /api/auctions`, `GET /api/auctions/:id`, `POST /api/auctions`, `PATCH /api/auctions/:id`, `DELETE /api/auctions/:id`
- **Bidding:** `POST /api/auctions/:id/bids`, `GET /api/auctions/:id/bids`
- **User:** `GET /api/me/auctions`, `GET /api/me/bids`, `GET/POST/DELETE /api/watchlist`
- **Notifications:** `GET /api/notifications`, `PATCH /api/notifications/read`
- **Uploads & Admin:** `POST /api/uploads/sign`, `GET /api/admin/auctions`, `PATCH /api/admin/auctions/:id/cancel`, `GET /api/admin/users`

## Test & Load-Test Results

- **Automated Suite (`npm test`):** 5 test suites, 30 tests passing (`auth`, `auction`, `bid.concurrency` with 100 simultaneous bids, `lifecycle`, `admin.notification`).
- **k6 Load Test (`loadtest/bid.k6.js`):**
  - Command: `k6 run -e BASE_URL=http://localhost:5000/api -e AUCTION_ID=<id> -e TOKENS=<t1,t2,...> loadtest/bid.k6.js`
  - `bid_latency_ms` p95: `_TBD ms_` (run against target environment to record)

## Hard Problems Solved

- **Race-free high-contention bidding:** Eliminated TOCTOU bugs using a single atomic MongoDB `findOneAndUpdate` with `$expr` and `new: false`.
- **Anti-sniping + delayed job rescheduling:** Late bids in the final 60s atomically extend `endsAt` (capped at 20 extensions) and replace deterministic BullMQ `close:<id>` jobs, while the close worker re-checks `endsAt` from MongoDB before closing.
- **Clock skew immunity:** Server sends `serverTime` on state snapshots; clients compute an offset so all viewers see synchronized countdowns.

## Account Types, Seller Verification & Permissions

### Seller Verification State Machine

```mermaid
stateDiagram-v2
    [*] --> unverified: Seller signup / Become a Seller
    unverified --> pending: Submit profile + docs
    pending --> approved: Moderator/Admin approves
    pending --> needs_info: Moderator requests info
    pending --> withdrawn: Applicant withdraws
    needs_info --> pending: Applicant resubmits
    pending --> rejected: Moderator/Admin rejects (7d cooldown)
    rejected --> pending: Reapply after cooldown
    approved --> suspended: Moderator (<=7d) / Admin suspends
    suspended --> approved: Admin reinstates
```

### Permission Matrix (`server/src/auth/permissions.js`)

| Permission | Allowed |
| --- | --- |
| `auction:view` | Everyone |
| `bid:place` | Active, email-verified user (not seller of that auction) |
| `listing:draft` | `accountType: 'seller'`, `sellerStatus !== 'suspended'` |
| `listing:publish` | `accountType: 'seller'`, `sellerStatus === 'approved'`, `emailVerified` |
| `seller:apply` | `accountType: 'seller'`, `emailVerified`, `unverified` or `rejected` (past cooldown) |
| `seller:review` / `listing:moderate` | `role: 'moderator'` or `'admin'` |
| `seller:suspend` | Moderator (<=7 days) or Admin (permanent/any) |
| `seller:revoke`, `user:ban`, `role:assign`, `staff:manage`, `audit:viewAll` | `role: 'admin'` |

### Security Notes
- **Mass-assignment protection:** All auth and onboarding routes use Zod `.strict()` schemas; `role`, `sellerStatus`, and `emailVerified` are never accepted from public inputs.
- **Verification documents:** Validated by **magic bytes** (JPG/PNG/WebP/PDF, max 5 MB), EXIF/metadata stripped, stored privately outside web root, streamed via **60-second HMAC-SHA256 signed URLs**, and every staff view is recorded in `AuditLog`.
- **Session invalidation:** Banning a user, suspending a seller, or changing a role increments `tokenVersion` and emits `session:invalidate` to disconnect active Socket.IO sessions.

## AI-Assisted Listing Creation

Sellers can upload photos and receive an editable, structured draft without allowing the model to publish, access the database, or invent prices.

```mermaid
flowchart LR
    Seller["Seller Wizard\n(Upload + Optional Hint)"] --> Upload["ImageAsset Service\n(Magic Bytes, EXIF Strip, SHA-256, pHash)"]
    Upload --> Queue["POST /api/ai/listing-analysis\n(Quota + Budget Check)"]
    Queue --> Cache{"Cache Hit?\n(SHA-256 + Hint + Version)"}
    Cache -- "Yes" --> Socket["ai:job:update\n(Private User Room)"]
    Cache -- "No" --> Provider["AIProvider Interface\n(AnthropicProvider / MockProvider)"]
    Provider --> Post["Post-Processor\n(Zod .strict(), Strip Claims/PII, Keywords)"]
    Post --> Pricing["Comparables Pricing\n(180d Sold Auctions, N >= 8)"]
    Pricing --> Socket
    Socket --> Review["Seller Review UI\n(Confidence, Evidence, Accuracy Checkbox)"]
    Review --> Publish["POST /api/auctions\n(Server Diff, RiskFlag, pHash Dedup)"]
```

### AI Safety & Privacy Guarantees
- **Suggest, never act:** AI outputs are validated drafts only; publishing requires explicit seller review and `sellerAccuracyConfirmed: true`.
- **Untrusted input & prompt injection defense:** Model outputs are validated with Zod `.strict()`, HTML/URLs/emails/phones are stripped, and authenticity claims (`100% authentic`, `guaranteed`, `certified`) are rewritten.
- **No invented prices:** Pricing suggestions come strictly from 180-day sold-auction comparables (`>= 8` required).
- **Duplicate & high-risk brand checks:** Cross-seller perceptual hash (`phash`) matches raise a `duplicate_image` `RiskFlag` for side-by-side staff review; same-seller relisting is allowed.
- **Data retention:** `AIJob` payloads are purged after 30 days (`cleanupExpiredAiJobs`), while listings retain only non-PII `aiAssist` metadata.
- **Evaluation harness:** Run `npm run ai:eval` to evaluate schema validity, category mapping, prohibited-item detection, and prompt-injection resistance (outputs [docs/ai-eval-report.md](docs/ai-eval-report.md)).

## Automated Listing Creation (Bulk Import, Seller API, Drip Schedules, House Account)

All automated entry points (CSV/JSON bulk import, `/api/v1` Seller REST API, drip schedules, and the staff-managed House Account) route through a single shared `ingestion.service.js` pipeline.

```mermaid
flowchart LR
    CSV["CSV / JSON Bulk Import\n(/seller/automation)"] --> Ingest["ingestion.service.js\n(Eligibility, Quota, Normalize, Zod, Dedupe)"]
    API["Seller API v1\n(bf_live_ Key, Scopes, Idempotency-Key)"] --> Ingest
    Sched["Drip Scheduler\n(DST-Safe IANA, Catch-Up)"] --> Ingest
    House["House Account\n(BidFlow Official)"] --> Ingest
    Ingest --> Fetch["safeFetchImage\n(DNS Pinning, SSRF Guard, EXIF Strip)"]
    Ingest --> Held{"Tier 1 / High-Risk?"}
    Held -- "Yes" --> Queue["moderationStatus: held_automation\n(/admin/automation)"]
    Held -- "No" --> Draft["Auction Draft\n(Unique sellerId + externalId)"]
    Draft --> Spread["Ending-Spread Engine\n(maxEndsPerMinute, Quiet Hours)"]
    Spread --> BullMQ["BullMQ Start & Close Jobs"]
```

### Trust Tiers, SSRF Defense & Scheduling Notes
- **Trust Tiers (`PlatformSettings.automation.tiers`):**
  - **Tier 0:** Manual wizard only.
  - **Tier 1:** CSV/JSON import (`<= 20` rows/batch, `2` batches/day), drip scheduling; new items held in `held_automation` until approved.
  - **Tier 2:** Up to `200` rows/batch, `/api/v1` API keys, `publish_now`, webhooks.
  - **House Account (`isHouseAccount: true`):** Staff-managed (`house:manage`), displays `"BidFlow Official"`, password login disabled, optional `charityPercent`.
- **SSRF Defense (`safeFetchImage.js`):** HTTPS-only, rejects embedded credentials and non-standard ports, resolves DNS and blocks private/loopback/CGNAT/link-local/IPv4-mapped IPv6 ranges, pins the validated IP on socket connect, re-validates up to 3 redirects, caps streaming bytes, and verifies magic bytes.
- **Idempotency & Scheduling:** `(sellerId, externalId)` partial unique index prevents duplicate SKUs; `/api/v1` POSTs require `Idempotency-Key` (24h replay); `ListingSchedule` uses `Intl.DateTimeFormat` for DST-safe next-run computation and atomic `lastRunAt` claims so downtime catch-up never double-publishes.
- **Demo Seed:** Run `npm run seed:automation-demo` (refuses to run in production).
