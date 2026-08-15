// workers/busAlarmWorker.js
// -----------------------------------------------------------------------------
// THE ARRIVAL-ALARM WORKER. A standalone Node loop, NOT part of the Next.js
// server: it runs beside the app (a second pm2 process in production; a
// second terminal in development).
//
// Run it:   node --env-file=.env.local workers/busAlarmWorker.js
//           (--env-file is native Node 22 - no dotenv package, per the
//           project's free-forever rule)
//
// THE LOOP, once per minute:
//   1. ONE query (busRepo.getAlarmPairs): buses that are sharing AND fresh
//      (pinged in the last 3 minutes) crossed with alarms that have not fired
//      today. Zero rows outside school-run hours = the worker costs nothing
//      overnight.
//   2. For each bus-alarm pair: Haversine distance -> rough ETA minutes.
//   3. ETA <= the parent's threshold -> bell row (notificationRepo's real
//      write path) + phone buzz (lib/push.js), then fired_on = today so it
//      can never fire twice in a day.
//
// The worker imports the SAME repo/push files the app uses (relative paths,
// plain Node compatible). It never imports lib/notify.js: that file's job is
// validating human broadcasts, and its import chain is app-scoped. The worker
// calls the same underlying write function (createWithRecipients) directly.
// -----------------------------------------------------------------------------

import { query } from "../lib/db.js";
import { etaMinutes, haversineKm } from "../lib/eta.js";
import { sendPushToProfiles } from "../lib/push.js";
import { getAlarmPairs, markAlarmFired } from "../lib/repos/busRepo.js";
import { createWithRecipients } from "../lib/repos/notificationRepo.js";

const TICK_MS = 60 * 1000;

// The alarm message - one place, one shape. bus_name already reads like a
// name ("Bus 1"), so it is used as-is, never prefixed with another "Bus".
function alarmText(busName, minutes) {
  return {
    title: `${busName} is almost here`,
    body: `${busName} is approximately ${minutes} minute${minutes === 1 ? "" : "s"} away!`,
  };
}

async function fireAlarm(pair, minutes) {
  const { title, body } = alarmText(pair.busName, minutes);

  // The bell row first - the durable record parents can open later.
  await createWithRecipients({
    branchId: pair.branchId,
    title,
    body,
    priority: "important",
    kind: "notice",
    source: "bus",
    linkUrl: "/bus/parent",
    createdBy: null, // the system fired this, not a person
    recipientProfileIds: [pair.parentId],
  });

  // Then the phone buzz. Never awaited blocking the loop beyond the send, and
  // sendPushToProfiles never throws (it prunes dead tokens and logs the rest).
  await sendPushToProfiles([pair.parentId], {
    title,
    body,
    linkUrl: "/bus/parent",
    kind: "notice",
    priority: "important",
    notificationId: null,
  });

  await markAlarmFired(pair.alarmId);
  console.log(
    `[bus-alarm] ${new Date().toISOString()} fired: alarm ${pair.alarmId}, ` +
      `bus "${pair.busName}" ~${minutes} min from parent ${pair.parentId}`
  );
}

async function tick() {
  const pairs = await getAlarmPairs();
  if (pairs.length === 0) return; // nobody is driving - nothing to do

  for (const pair of pairs) {
    // Defensive: a fresh ping without coordinates can never compute an ETA.
    if (pair.busLat === null || pair.busLng === null) continue;

    const distanceKm = haversineKm(pair.parentLat, pair.parentLng, pair.busLat, pair.busLng);
    const minutes = etaMinutes(distanceKm);
    if (minutes === null) continue;

    if (minutes <= pair.thresholdMinutes) {
      try {
        await fireAlarm(pair, minutes);
      } catch (err) {
        // One bad pair must never stop the others, and the next minute tries
        // again (fired_on is stamped only after a successful send).
        console.error(`[bus-alarm] alarm ${pair.alarmId} failed:`, err.message);
      }
    }
  }
}

async function main() {
  // Fail fast and LOUD if the database is not reachable - a silently dead
  // worker is worse than no worker.
  await query("SELECT 1");
  console.log(`[bus-alarm] worker up - checking every ${TICK_MS / 1000}s`);

  // First tick immediately, then on the minute cadence.
  await tick().catch((err) => console.error("[bus-alarm] tick failed:", err));
  setInterval(() => {
    tick().catch((err) => console.error("[bus-alarm] tick failed:", err));
  }, TICK_MS);
}

main().catch((err) => {
  console.error("[bus-alarm] fatal:", err);
  process.exit(1);
});
