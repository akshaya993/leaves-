# Feature 02 — Bus Tracking & Arrival Alarm — Decisions

Status: **DONE — fully tested 2026-08-15** (build clean, lint 0 errors, live
worker run verified). Read this before touching the `buses` /
`bus_assignments` / `bus_alarms` tables, any `/bus*` route, or
`workers/busAlarmWorker.js`.

If anything here conflicts with `02-BUS-master-prompts (1).md`, THIS FILE
WINS — every rule below was locked with the product owner.

---

## 1. Database — zero DDL

All four tables (`buses`, `bus_assignments`, `bus_alarms`, `device_tokens`)
already existed in the frozen schema with every constraint the feature needs
(the in-place telemetry row, `UNIQUE(bus_id, parent_id)` on alarms, the 10/20
threshold CHECK). **No migration was written.** Seed reality: 2 buses with
linked bus-role logins, 80 student assignments, 2 alarms.

## 2. Locked owner decisions

| Question | Decision |
| --- | --- |
| Driver account creation | Admin enters bus name + route + the driver's REAL 10-digit phone. The system generates a policy-compliant temp password (`Bus@` + 4 crypto digits), shown ONCE with a copy button; `must_change_password = true` forces the driver to set their own at first login. The master file's "bus name as login + password" was REJECTED: it breaks the login's 10-digit rule and the password policy. |
| Alarm delivery | **Bell row + phone push** (createWithRecipients + sendPushToProfiles), source `'bus'`, priority `important`, linkUrl `/bus/parent`. A missed buzz still leaves the bell record. |
| Parent's default bus | **Plain bus list** (owner's choice — no auto-select from the child's assignment). |
| Worker imports | The worker reuses the app's real files via RELATIVE imports. Three one-line import-path edits were approved and made: `lib/push.js`, `lib/repos/deviceTokenRepo.js`, `lib/repos/notificationRepo.js` (`@/lib/...` → relative). Zero logic changes; the full suite re-passed. |
| Packages | **None added.** Haversine is hand-written (`lib/eta.js`), Google Maps handoff is a free directions URL, the worker runs on native Node (`--env-file` is built into Node 22). |
| Audit | `'bus.create'` was DELIBERATELY added to `AUDIT_ACTIONS` (the sanctioned way) — creating a login account is security-relevant and belongs in the trail. |

## 3. Architecture notes

- **Telemetry invariant:** ONE `UPDATE` per ping on the bus's single row —
  never a row per ping. The location route does no joins and no success
  logging (it's hit every 35 s per bus).
- **Staleness is computed IN SQL:** a ping older than 3 minutes reports
  `isSharing=false` even if the flag says true — a dead phone can never draw
  a frozen "live" bus. Stopping keeps the last known coordinates but flips
  the flag (parents see "Location unavailable").
- **The driver console** (`components/bus/DriverConsole.js`): one giant
  toggle. `watchPosition` keeps the freshest fix in a ref; a 35 s interval
  PUTs it. Wake Lock holds the screen on. Stop → clearWatch + clearInterval +
  release lock + a coords-free stop ping.
- **The alarm worker** (`workers/busAlarmWorker.js`) is plain Node with a
  60 s cadence: ONE query (fresh sharing buses × unfired-today alarms) →
  Haversine ETA (25 km/h average) → fires at/below the parent's threshold →
  bell + push → `fired_on = today`. A failed pair logs and the loop carries
  on; `fired_on` is stamped only AFTER a successful send, so a failure retries
  next minute, and a success can never double-fire.
- **proxy.js ordering matters:** `/bus/driver`, `/bus/parent`, `/bus/admin`
  sit BEFORE the `/bus` catch-all in ROLE_PREFIXES, because `.find()` returns
  the first match (this bit us once and was caught in testing).
- `app/page.js`: bus logins now land on `/bus/driver` (the feature-13 debt
  item "bus login has no dedicated redirect target" is RESOLVED).
- **Do not do this:** `bus_name` already reads like a name — never prefix it
  with another "Bus" in messages (the worker's first draft read "Bus Bus 1").

## 4. Running the worker

Development: `node --env-file=.env.local workers/busAlarmWorker.js` (a second
terminal; the first runs `npm run dev`). Production: a second pm2 process
(the deploy feature's ecosystem file will carry it). If the DB is unreachable
the worker exits loudly instead of idling silently.

`package.json` gained `"type": "module"` — every project source file is
already ESM, and it lets the worker run without Node's module-type reparse
warning. Build + all features re-verified after the change.

## 5. What this feature owes later features

1. **Feature 14 / admissions:** new students who ride a bus need
   `bus_assignments` rows (today: the admin's fleet page, per bus).
2. **Bus password reset** belongs to Feature 11 (profile management) — the
   master file's own note. `Profiles` and `otp` machinery already supports it.
3. **Morning/evening separate alarms:** `fired_on` is a DATE (once per day).
   Splitting AM/PM is a v2 item (flagged by the master file; not built).
4. **Feature 02's `lib/eta.js`** is deliberately standalone — the attendance
   or fees features must NOT start importing it for unrelated math.

## 6. Test evidence (all live, 2026-08-15)

- Telemetry: driver ping → live read shows real coords + sharing=true;
  stop → coords kept, sharing=false; parent pinging → 403; a bus role on
  `/bus/admin` or `/bus/parent` bounces; a parent on `/bus/driver` bounces;
  bus login → `/` → `/bus/driver`.
- Alarms: set (10 min, coords) → get → delete; 15-minute threshold → 400;
  missing coords → 400 with a plain-English message.
- Create bus: credentials returned once (temp password passes the shared
  policy), `bus.create` audit row written; duplicate phone → 409.
- Assignment: assign → move (upsert) → unassign → unassign-again 404;
  picker source returns all 400 active students.
- **Live worker run:** bus 1 sharing at a known point + a parent's alarm 15 m
  away → the worker fired it (~0 min ETA), wrote the bell row
  (`source='bus'`, priority important, recipient = the parent), pushed, and
  stamped `fired_on`. The seeded alarm (parent 1431) fired the same tick.
  The bus that wasn't sharing did NOT fire. A second run fired NOTHING
  (anti-spam confirmed). After `"type": "module"`, the worker starts with no
  warnings.
- Regression: health `{"ok":true,"students":400}`; all six other features'
  pages 200; `npm run lint` 0 errors; `npm run build` clean (7 bus API
  routes + 3 bus pages registered).
