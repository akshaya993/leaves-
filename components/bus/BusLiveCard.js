// The parent's live bus card: name, route, live status, last update, and the
// FREE Google Maps handoff (a directions URL from the parent's position to the
// bus - no API key, no billing, opens the phone's own Maps app).
//
// Presentational: everything arrives as props from ParentTracker, which owns
// the polling. A stale or stopped bus shows "Location unavailable" - never a
// frozen pin pretending to be live.

export default function BusLiveCard({ bus, live, parentCoords }) {
	const canMap =
		parentCoords && live && live.isSharing && live.lat !== null && live.lng !== null;

	const mapsUrl = canMap
		? `https://www.google.com/maps/dir/?api=1&origin=${parentCoords.lat},${parentCoords.lng}&destination=${live.lat},${live.lng}`
		: null;

	return (
		<div className="card border-l-[3px] border-l-ok">
			<div className="flex items-center justify-between gap-3">
				<div>
					<p className="font-serif text-xl">{bus.busName}</p>
					<p className="mt-0.5 text-xs text-muted">{bus.routeName || "No route name"}</p>
				</div>
				<span className={`pill ${live?.isSharing ? "bg-ok-soft text-ok" : "bg-raised text-muted"}`}>
					{live?.isSharing ? "LIVE" : "Not sharing"}
				</span>
			</div>

			<p className="mt-3 text-sm text-muted">
				{live === null
					? "Loading..."
					: live.isSharing
						? `Last update: ${new Date(live.lastPingAt).toLocaleTimeString("en-IN")}`
						: "Location unavailable right now."}
			</p>

			{mapsUrl ? (
				<a href={mapsUrl} target="_blank" rel="noreferrer" className="cta mt-4 inline-flex">
					Open in Google Maps
				</a>
			) : null}
		</div>
	);
}
