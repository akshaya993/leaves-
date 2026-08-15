// lib/eta.js
// -----------------------------------------------------------------------------
// Pure math for the bus alarm worker. ZERO imports - it must run identically
// inside Next.js AND inside the standalone worker (plain Node). No maps API,
// no billing, no network: a straight-line Haversine distance and a calm
// average speed. City traffic is averaged into the 25 km/h default - the
// alarm fires "approximately N minutes away", which is all a parent needs.
// -----------------------------------------------------------------------------

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance between two coordinates, in kilometres. */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Distance -> rough minutes of travel. 25 km/h is the default school-run
 * speed (stop-start city traffic); it can be tuned per call site.
 */
export function etaMinutes(distanceKm, avgSpeedKmh = 25) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
  if (avgSpeedKmh <= 0) return null;
  return Math.round((distanceKm / avgSpeedKmh) * 60);
}
