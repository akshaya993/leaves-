# Feature 02 — Bus Tracking & Arrival Alarm — Deep Dive

The long reference, same shape as the other features' deep dives. Per file:
plain-English purpose, **UI** / **logic** / **data**, imports and why, who
imports it, edge cases. WHY lives in `02-0-decisions.md`; this file is WHAT
exists and HOW it connects.

---

# PART A — THE BIG PICTURE

```
DRIVER'S PHONE                     PARENT'S PHONE
app/bus/driver/page.js            app/bus/parent/page.js
  -> DriverConsole.js               -> ParentTracker.js
       |  PUT /api/bus/location          |  GET /api/bus/live/[busId] (35 s poll)
       v                                 v      GET/POST/DELETE /api/bus/alarm
   ONE UPDATE on the bus row ............│
        buses.last_lat/last_lng/last_ping_at
                                        │
workers/busAlarmWorker.js (separate Node process, every 60 s)
   getAlarmPairs() -> eta.js -> createWithRecipients() (bell) + lib/push.js (buzz)
                                   -> fired_on = today (never twice in a day)

ADMIN: app/bus/admin/page.js -> CreateBusForm.js + BusAssignPanel.js
   POST /api/bus/create | POST/DELETE /api/bus/assign | GET /api/bus/students
```

The golden rules:
1. Live location is ONE in-place UPDATE per ping — never a row per ping.
2. A ping older than 3 minutes means "unavailable", computed in SQL.
3. Alarms fire once per day per parent (`fired_on` DATE stamp).
4. Bus accounts are real profiles with role `bus`; the location route is the
   only endpoint they can write to (every other route's role list excludes
   them by construction).

---

# PART B — THE FILES

## B1. `lib/eta.js` — LOGIC (pure, zero imports)

`haversineKm(lat1, lng1, lat2, lng2)` — great-circle distance in km.
`etaMinutes(distanceKm, avgSpeedKmh = 25)` — rough minutes (defensive: null
for nonsense inputs). Shared by the worker today; safe for any future caller.

## B2. `lib/repos/busRepo.js` — DATA (every SQL statement)

**Imports:** `query`/`withTransaction` from `../db.js` — a RELATIVE path on
purpose, so the plain-Node worker can import this file without the `@/`
alias. Next.js resolves both forms identically.
**Imported by:** the seven `app/api/bus/*` routes, the three bus pages, and
`workers/busAlarmWorker.js`.

- `createBus({...})` — ONE transaction: the driver profile (role 'bus',
  must_change_password=true) + the linked bus row. Duplicate phone → friendly
  409 (the unique-violation is caught and translated).
- `listBuses(branchId)` — the fleet table with driver phone, assignment
  count, and a COMPUTED live flag.
- `getBusByProfileId(profileId)` — the driver's own bus (profile_id is
  UNIQUE). `updateLocation(profileId, {lat?, lng?, sharing})` — THE hot path:
  one UPDATE, coords COALESCE'd (a stop ping never blanks the last fix),
  ping time only advances with real coords.
- `listBusesForParent(branchId)` — the plain picker list.
- `getLiveLocation(busId, branchId)` — position + the SQL-side 3-minute
  staleness flag; branch-scoped (a foreign bus id finds nothing).
- `getAlarm` / `setAlarm` (upsert; re-saving clears today's fired stamp so a
  close bus still alerts once) / `removeAlarm`.
- `listStudentsWithBus(branchId)` — the assignment picker (class names +
  current bus). `assignStudentToBus` (upsert rides the one-bus-per-student
  PK; both ids verified against the branch) / `unassignStudent`.
- The worker's pair: `getAlarmPairs()` (ONE query: sharing+fresh buses ×
  unfired-today alarms) and `markAlarmFired(alarmId)`.

**Errors:** `BusError(message, status)` — the shared catch-by-name pattern.

## B3. The API routes — LOGIC (write doors)

| Route | Method + role | What it does |
| --- | --- | --- |
| `bus/create/route.js` | POST — admin | Generates a policy-compliant temp password (`crypto.randomInt`, bcryptjs hash in the route), creates profile+bus in one transaction, audits `bus.create`, returns the credentials ONCE |
| `bus/location/route.js` | PUT — bus | The hot path: `{lat?, lng?, sharing}` → one UPDATE. Coord range validation. No success logging |
| `bus/list/route.js` | GET — any signed-in role | the branch's buses with the computed live flag |
| `bus/live/[busId]/route.js` | GET — parent/admin | one bus's live position (stale = not sharing, in SQL) |
| `bus/alarm/route.js` | GET / POST / DELETE — parent | read the current alarm / upsert (10 or 20 only, real coords required) / "Off" |
| `bus/assign/route.js` | POST / DELETE — admin | assign (moves if already on a bus) / unassign |
| `bus/students/route.js` | GET — admin | the assignment picker source |

## B4. The pages and components — UI

| File | Type | Job |
| --- | --- | --- |
| `app/bus/admin/page.js` | server | the fleet manager: create form + live fleet table + per-bus assignment panels |
| `app/bus/driver/page.js` | server | finds the driver's own bus → renders the console; a friendly card when no bus is linked |
| `app/bus/parent/page.js` | server | the bus list → the tracker |
| `components/bus/CreateBusForm.js` | client | name + route + driver phone → the one-time credentials card with a copy button |
| `components/bus/BusAssignPanel.js` | client | per-bus members list, search + assign (with a move-warning confirm), remove |
| `components/bus/DriverConsole.js` | client | the giant Start/Stop toggle, GPS watch + 35 s pings, wake lock, "Last sent" line, plain-English GPS error states |
| `components/bus/ParentTracker.js` | client | bus picker, on-demand geolocation (button gesture, per browser rules), the 35 s visibility-gated poll, the alarm setter (Off / 10 / 20) |
| `components/bus/BusLiveCard.js` | presentational | live status, last update, and the FREE Google Maps directions handoff (no API key) |

## B5. `workers/busAlarmWorker.js` — LOGIC (plain Node, outside Next)

Runs with `node --env-file=.env.local workers/busAlarmWorker.js` (native Node
22 env loading — no dotenv). Imports the app's own files via relative paths:
`../lib/db.js`, `../lib/eta.js`, `../lib/repos/busRepo.js`,
`../lib/push.js`, `../lib/repos/notificationRepo.js`. It deliberately does
NOT import `lib/notify.js` (that file orchestrates human broadcasts and pulls
app-scoped imports); the worker calls the same underlying write function
(`createWithRecipients`) + `sendPushToProfiles` directly. Fails LOUDLY on
boot if the DB is down; a per-pair failure logs and the loop continues;
`fired_on` stamps only after a successful send.

## B6. Existing files touched

- `proxy.js` — `/bus/driver|parent|admin` gates inserted BEFORE the `/bus`
  catch-all (first-match ordering; a regression here was caught and fixed in
  testing).
- `app/page.js` — `ROLE_HOME.bus = "/bus/driver"` (feature-13 debt resolved).
- `app/bus/page.js` — the Drive card added (Leaves card preserved).
- `app/admin/page.js`, `app/parent/page.js` — the BUS card.
- `lib/audit.js` — `bus.create` added to `AUDIT_ACTIONS` (deliberate).
- `lib/push.js`, `lib/repos/deviceTokenRepo.js`,
  `lib/repos/notificationRepo.js` — ONE import line each, `@/...` → relative
  (owner-approved, zero logic change, full suite re-run).
- `package.json` — `"type": "module"` (every source file is already ESM; the
  worker starts without the reparse warning).

---

# PART C — VERIFY ANY OF IT

- Health: `/api/health` → `{"ok":true,"students":400}`.
- Admin: `9000000001` / `Pass@123` → `/bus/admin` (fleet, create, assign).
- Driver: `9000000021` / `Pass@123` → `/bus/driver` (the giant toggle).
- Parent: `9810000176` / `Pass@123` → `/bus/parent` (picker, live card, alarm).
- Worker: `node --env-file=.env.local workers/busAlarmWorker.js` — "worker up"
  and silent while nobody is driving.
- Alarm trail: `SELECT * FROM notifications WHERE source='bus';` and
  `SELECT id, fired_on FROM bus_alarms;`.


Notes for you
Zero new packages — Haversine math, free Maps URL, native node --env-file. Only approved config changes: 3 one-line import paths (worker compatibility) + "type": "module" in package.json (all source was already ESM; it silences the worker's warning). The full suite re-passed after both.
To run the worker in dev: node --env-file=.env.local workers/busAlarmWorker.js in a second terminal. In production it becomes a second pm2 process (the deploy feature owns the ecosystem file).
Test residue in the dev DB: "Bus 3" (created in testing) + two fired alarms — both features' own data, safe to keep or clean.
Docs: context/features/02-bus/02-0-decisions.md + 02-1-deep-dive.md (incl. how to run the worker), tracker + README updated.