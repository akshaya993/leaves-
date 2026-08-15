# ⚠️ DB CONTRACT (SCHEMA v1.1 FINAL) — READ BEFORE ANY PROMPT BELOW

The database schema is FINALIZED in `00-FINAL-DB-SCHEMA.md` (Part A =
`db/schema.sql`) and already exists before this feature is built. Rules for the
AI coding tool — repeat them in every generated file's header comment:

1. NEVER run CREATE TABLE / ALTER TABLE / DROP in this feature.
2. NEVER invent tables or columns. Use ONLY the exact names below.
3. If a column you need seems missing, STOP and report it — do not add it.
4. If any SQL inside the prompts below differs from this contract, THE
   CONTRACT WINS (some prompts predate schema v1.1).
5. All indexes already exist in db/schema.sql — do not create or drop indexes.

## Database connection (identical in every feature)

`.env.local`: `DATABASE_URL=postgres://school_app:<password>@localhost:5432/school`

All queries go through the existing `lib/db.js` (pg Pool, max 15) — import
`query(text, params)` and `withTransaction(fn)`. No ORM, no `new Pool` anywhere
else, parameterized queries only ($1, $2).

## Tables this feature OWNS (reads + writes)

```sql
CREATE TABLE buses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  profile_id BIGINT UNIQUE REFERENCES profiles(id),  -- the bus login account (role 'bus')
  bus_name TEXT NOT NULL,
  route_name TEXT,
  is_sharing BOOLEAN NOT NULL DEFAULT false,
  last_lat DOUBLE PRECISION,       -- telemetry updated IN PLACE:
  last_lng DOUBLE PRECISION,       -- one row per bus, NEVER one row per ping
  last_ping_at TIMESTAMPTZ
);

CREATE TABLE bus_assignments (
  student_id BIGINT PRIMARY KEY REFERENCES students(id),
  bus_id BIGINT NOT NULL REFERENCES buses(id)
);

CREATE TABLE bus_alarms (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bus_id BIGINT NOT NULL REFERENCES buses(id),
  parent_id BIGINT NOT NULL REFERENCES profiles(id),
  threshold_minutes SMALLINT NOT NULL,      -- 10 or 20
  parent_lat DOUBLE PRECISION NOT NULL,
  parent_lng DOUBLE PRECISION NOT NULL,
  fired_on DATE,                            -- anti-spam: fire once per day
  UNIQUE (bus_id, parent_id)
);

-- SHARED with Feature 09 (notifications): web-push subscriptions
CREATE TABLE device_tokens (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `students(id, branch_id, class_id, parent_profile_id, full_name, roll_number, ..., is_active, created_at)` — filter `is_active = true`
- `profiles(id, branch_id, role[admin|teacher|parent|bus], full_name, phone_number, ...)`
- `classes(id, branch_id, class_number, section)`

---

# FEATURE 02 — BUS TRACKING & ARRIVAL ALARM (Master Prompt File)

**How to use:** Copy ONE prompt at a time into your AI coding tool, in order (0 → 5). Same stack and structure as `01-ATTENDANCE-master-prompts.md`: Next.js (App Router, JavaScript) + PostgreSQL + raw `pg`. Reuses `lib/db.js`, `lib/auth.js` from Feature 01 Prompt 0.

**Files this feature will create:**

```
school-app/
├── db/schema.sql                              (Prompt 0 — adds bus tables)
├── lib/repos/busRepo.js                       (Prompts 0, 4)
├── lib/eta.js                                 (Prompt 5 — Haversine math)
├── workers/busAlarmWorker.js                  (Prompt 5)
├── components/bus/BusLiveCard.js              (Prompt 3)
├── app/bus/admin/page.js                      (Prompt 1)
├── app/bus/driver/page.js                     (Prompt 2)
├── app/bus/parent/page.js                     (Prompt 3)
└── app/api/bus/
    ├── create/route.js                        (Prompt 4)
    ├── list/route.js                          (Prompt 4)
    ├── location/route.js                      (Prompt 4)
    ├── live/[busId]/route.js                  (Prompt 4)
    └── alarm/route.js                         (Prompt 4)
```

---

## PROMPT 0 — Bus Schema Additions

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js + PostgreSQL school app. **Files that already exist:** `lib/db.js`, `lib/auth.js`, `db/schema.sql` (with `branches`, `profiles`, `students`). Append these tables to `db/schema.sql` and create an empty `lib/repos/busRepo.js`:
>
> - `buses(id, branch_id → branches, profile_id → profiles, bus_name, route_name, is_sharing BOOLEAN DEFAULT false, last_lat DOUBLE PRECISION, last_lng DOUBLE PRECISION, last_ping_at TIMESTAMPTZ, created_at)` — **live location is stored update-in-place on this one row. NEVER insert a new row per GPS ping** (a row every 35s would create ~1,000 junk rows per bus per day).
> - `bus_alarms(id, bus_id → buses, parent_id → profiles, threshold_minutes INT CHECK (threshold_minutes IN (10,20)), parent_lat DOUBLE PRECISION, parent_lng DOUBLE PRECISION, fired_on DATE, UNIQUE(bus_id, parent_id))` — one alarm per parent per bus; `fired_on` prevents re-firing the same day.
> - `device_tokens(id, profile_id → profiles, token TEXT UNIQUE, platform, created_at)` — for free web-push/FCM notifications.
>
> The `profiles.role` CHECK already includes `'bus'` — bus login accounts are normal profiles with role 'bus'.
>
> *Confirmation: Telemetry is one UPDATE per ping on a single row — near-zero storage cost.*

---

## PROMPT 1 — Admin "Fleet Manager" UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. **Files that already exist:** `lib/db.js`, `lib/auth.js`, `lib/repos/busRepo.js`. Build ONLY the UI (mock data).
>
> **Create `app/bus/admin/page.js`:**
> 1. A "Create New Bus" form with just two inputs: "Bus Name/Number" (this is how parents will see it) and "Assigned Route". On submit, show the auto-generated driver login (username = bus name) with a "Copy credentials" button.
> 2. A data table of all buses in the admin's branch: Bus Name, Route, Sharing status (green dot = live, grey = off), Last ping time.
> 3. A back button to the admin dashboard.
>
> *Confirmation: Creating a bus takes two fields; the driver account is generated automatically.*

---

## PROMPT 2 — Driver Interface UI

Copy and paste this into your AI:

> Act as an expert frontend developer. Continue my Next.js school app. Build ONLY the UI (mock data).
>
> **Create `app/bus/driver/page.js`:**
> 1. This page is what a role='bus' account sees after normal login (no 2FA). Keep it EXTREMELY simple — a driver taps it while near a vehicle.
> 2. One massive full-screen toggle button: "Start Sharing Location" (whole screen turns green) / "Stop Sharing" (turns red).
> 3. When sharing is ON, use the browser Geolocation API (`navigator.geolocation.watchPosition`) and send coordinates to `/api/bus/location` every 35 seconds. Show a tiny "Last sent: HH:MM:SS" line.
> 4. Keep the screen awake while sharing (Screen Wake Lock API).
>
> *Confirmation: One giant foolproof button; nothing else on the screen.*

---

## PROMPT 3 — Parent Live Tracker & Alarm UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. **Files that already exist:** driver + admin bus pages. Build ONLY the UI (mock data).
>
> 1. **Create `components/bus/BusLiveCard.js`:** a card showing bus name, route, live status (sharing / not sharing), last update time, and an "Open in Google Maps" button that opens the native Google Maps URI (`https://www.google.com/maps/dir/?api=1&origin=<parentLat>,<parentLng>&destination=<busLat>,<busLng>`) — parent's current location as origin, bus's live coordinates as destination. This is FREE — no Maps API key needed.
> 2. **Create `app/bus/parent/page.js`:**
>    - List of all buses for the parent's branch.
>    - On selecting a bus: prompt for device location permission, then render `BusLiveCard`, refreshing the bus's live coordinates every 35 seconds by polling `/api/bus/live/[busId]`.
>    - An "Arrival Alarm" block: dropdown "Remind me before: [Off, 10 Minutes, 20 Minutes]" — only ONE option selectable. Saving the alarm also captures the parent's current coordinates (used as their home point).
>
> *Confirmation: Parent gets live tracking with a free Google Maps handoff and a one-choice alarm setter.*

---

## PROMPT 4 — Bus Backend APIs

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Files that already exist:** `lib/db.js`, `lib/auth.js`, `lib/repos/busRepo.js`, all bus UI pages. Wire everything to real data.
>
> **Add to `lib/repos/busRepo.js`:** `createBus`, `listBuses(branchId)`, `updateLocation(busProfileId, lat, lng)`, `getLiveLocation(busId)`, `setAlarm`, `setSharing`.
>
> **Create API routes:**
> 1. `app/api/bus/create/route.js` — POST, admin only. In ONE transaction: insert a `profiles` row (role='bus', phone_number = bus name as login, password = bcrypt HASH of the bus name — never store it as plain text even though it equals the name) + insert the `buses` row linked via `profile_id`.
> 2. `app/api/bus/location/route.js` — PUT, role='bus' only. Body `{lat, lng, sharing}`. ONE `UPDATE buses SET last_lat=$1, last_lng=$2, last_ping_at=now(), is_sharing=$3 WHERE profile_id=$4`. This endpoint is hit every 35s — keep it to a single UPDATE, no joins, no logging.
> 3. `app/api/bus/list/route.js` — GET, any logged-in user, buses of their branch only.
> 4. `app/api/bus/live/[busId]/route.js` — GET, parent/admin. Return `{lat, lng, lastPingAt, isSharing}`. If `last_ping_at` older than 3 minutes, return `isSharing:false` (stale = driver's phone died) so the UI shows "Location unavailable".
> 5. `app/api/bus/alarm/route.js` — POST/DELETE, parent only. Upsert into `bus_alarms` with the parent's coordinates and threshold; DELETE removes it (the "Off" option).
>
> *Confirmation: Telemetry costs one indexed UPDATE per ping; stale GPS is auto-detected.*

---

## PROMPT 5 — ETA Alarm Worker (background job)

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Files that already exist:** all bus APIs, `db/schema.sql` with `bus_alarms` and `device_tokens`.
>
> 1. **Create `lib/eta.js`:** export `haversineKm(lat1,lng1,lat2,lng2)` and `etaMinutes(distanceKm, avgSpeedKmh = 25)`. Pure math, zero external API cost.
> 2. **Create `workers/busAlarmWorker.js`:** a standalone Node script (run with `node workers/busAlarmWorker.js`, kept alive by pm2 — free and open source). Every 60 seconds:
>    - ONE SQL query joining `buses` (is_sharing = true AND last_ping_at > now() - interval '3 minutes') with `bus_alarms` (fired_on IS NULL OR fired_on < CURRENT_DATE).
>    - For each pair, compute ETA with `lib/eta.js`. If ETA ≤ threshold_minutes: send a high-priority push via the free `web-push` npm package (VAPID keys from env vars) to the parent's `device_tokens`: "Bus [Name] is approximately [X] minutes away!", then set `fired_on = CURRENT_DATE` so it never fires twice in a day.
>    - Skip everything instantly if no bus is sharing (the query returns 0 rows — the worker costs ~nothing outside school-run hours).
>
> *Confirmation: Free Haversine ETA, one query per minute, alarms fire exactly once per day per parent.*

---

## NOTES — decisions & corrections

1. **Security fix:** password = bus name is kept for driver simplicity, BUT it is stored bcrypt-hashed like every other password, and bus accounts can ONLY hit the location endpoint (role check). Recommend an admin "reset bus password" option later.
2. **Waste removed:** storing GPS pings as rows. Live location is one UPDATE on the bus row.
3. **Added:** `fired_on` date on alarms — without it, the worker re-notifies every minute once the bus is close (notification spam).
4. **Added:** 3-minute staleness check — without it, parents see a frozen bus position and think tracking works.
5. **Morning + evening:** `fired_on` is a DATE, so the alarm fires once per day. If you want separate morning/evening alarms later, change `fired_on` to a timestamp and add an AM/PM flag — flagged as a v2 item, not needed for launch.
6. **Google Maps URI is free** — no API key, no billing. Do not add a paid Maps SDK.
