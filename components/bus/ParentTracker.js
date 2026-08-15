"use client";

// The parent's tracker: pick a bus (plain list - the owner's choice), see its
// live position (35 s visibility-gated poll), and set the arrival alarm.
// Location permission is requested from a BUTTON TAP (browsers require a user
// gesture), and the captured coordinates double as the alarm's home point.

import { useEffect, useRef, useState } from "react";

import BusLiveCard from "@/components/bus/BusLiveCard";

const POLL_MS = 35000;

export default function ParentTracker({ buses }) {
	const [busId, setBusId] = useState(null);
	const [live, setLive] = useState(null);
	const [parentCoords, setParentCoords] = useState(null);
	const [locationNote, setLocationNote] = useState("");
	const [alarm, setAlarm] = useState(undefined); // undefined = not loaded
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const timerRef = useRef(null);

	const selectedBus = buses.find((bus) => bus.id === busId) ?? null;

	async function refreshLive(id) {
		try {
			const response = await fetch(`/api/bus/live/${id}`);
			const result = await response.json();
			if (response.ok && result.ok) setLive(result.data);
		} catch {
			// A failed poll is silent - the next tick retries.
		}
	}

	async function loadAlarm(id) {
		try {
			const response = await fetch(`/api/bus/alarm?busId=${id}`);
			const result = await response.json();
			if (response.ok && result.ok) setAlarm(result.data.alarm);
		} catch {
			setAlarm(null);
		}
	}

	function handleSelectBus(id) {
		setBusId(id);
		setLive(null);
		setAlarm(undefined);
		if (!id) {
			if (timerRef.current) clearInterval(timerRef.current);
			return;
		}
		refreshLive(id);
		loadAlarm(id);
		if (timerRef.current) clearInterval(timerRef.current);
		timerRef.current = setInterval(() => {
			if (document.visibilityState === "visible") refreshLive(id);
		}, POLL_MS);
	}

	// Unmount: stop polling.
	useEffect(() => {
		return () => {
			if (timerRef.current) clearInterval(timerRef.current);
		};
	}, []);

	function captureLocation() {
		setLocationNote("");
		if (!("geolocation" in navigator)) {
			setLocationNote("This device has no GPS support.");
			return;
		}
		navigator.geolocation.getCurrentPosition(
			(position) => {
				setParentCoords({
					lat: position.coords.latitude,
					lng: position.coords.longitude,
				});
			},
			(geoError) => {
				setLocationNote(
					geoError.code === geoError.PERMISSION_DENIED
						? "Location permission denied. The map link and the alarm need it."
						: "Could not read your location. Try again outside."
				);
			},
			{ enableHighAccuracy: true, timeout: 10000 }
		);
	}

	async function handleAlarmChange(value) {
		if (!selectedBus || busy) return;
		setError("");
		setBusy(true);
		try {
			if (value === "off") {
				const response = await fetch(`/api/bus/alarm?busId=${selectedBus.id}`, { method: "DELETE" });
				const result = await response.json();
				if (!response.ok || !result.ok) throw new Error(result.error || "Could not turn the alarm off.");
				setAlarm(null);
				return;
			}

			// An alarm needs the parent's home point. Capture it on demand.
			let coords = parentCoords;
			if (!coords) {
				coords = await new Promise((resolve) => {
					navigator.geolocation.getCurrentPosition(
						(position) =>
							resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
						() => resolve(null),
						{ enableHighAccuracy: true, timeout: 10000 }
					);
				});
				if (!coords) {
					setError("We need your location once, as the alarm's reference point. Allow it and try again.");
					return;
				}
				setParentCoords(coords);
			}

			const response = await fetch("/api/bus/alarm", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					busId: selectedBus.id,
					thresholdMinutes: Number(value),
					parentLat: coords.lat,
					parentLng: coords.lng,
				}),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) throw new Error(result.error || "Could not save the alarm.");
			setAlarm({ thresholdMinutes: Number(value) });
		} catch (err) {
			setError(err.message || "Something went wrong.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="card">
				<p className="label-micro text-muted">PICK A BUS</p>
				{buses.length === 0 ? (
					<p className="mt-3 text-sm text-muted">No buses in this school yet.</p>
				) : (
					<div className="mt-3 flex flex-wrap gap-2">
						{buses.map((bus) => (
							<button
								key={bus.id}
								type="button"
								onClick={() => handleSelectBus(bus.id)}
								className={`pill min-h-11 px-4 py-2 ${
									busId === bus.id ? "bg-cta text-cta-text" : "bg-raised text-muted"
								}`}
							>
								{bus.busName}
								{bus.isLive ? " · live" : ""}
							</button>
						))}
					</div>
				)}
			</div>

			{selectedBus ? (
				<>
					{!parentCoords ? (
						<div className="card">
							<p className="text-sm text-muted">
								Share your location once so the map can guide you and the alarm knows
								where &quot;away from me&quot; is.
							</p>
							<button type="button" className="cta mt-3" onClick={captureLocation}>
								Share my location
							</button>
							{locationNote ? <p className="mt-2 text-xs text-danger">{locationNote}</p> : null}
						</div>
					) : null}

					<BusLiveCard bus={selectedBus} live={live} parentCoords={parentCoords} />

					<div className="card">
						<p className="label-micro text-muted">ARRIVAL ALARM</p>
						<p className="mt-1 text-xs text-muted">
							Buzz my phone when the bus is about this many minutes away. Fires once a day.
						</p>
						<select
							className="field mt-3"
							value={alarm === undefined ? "" : alarm === null ? "off" : String(alarm.thresholdMinutes)}
							disabled={busy}
							onChange={(event) => handleAlarmChange(event.target.value)}
						>
							<option value="" disabled={alarm !== undefined}>
								{alarm === undefined ? "Loading..." : "Choose..."}
							</option>
							<option value="off">Off</option>
							<option value="10">10 minutes before</option>
							<option value="20">20 minutes before</option>
						</select>
						{error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
					</div>
				</>
			) : null}
		</div>
	);
}
