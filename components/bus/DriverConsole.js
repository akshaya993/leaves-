"use client";

// The driver console - deliberately ONE giant button and nothing else (a
// driver taps it standing next to a vehicle, on a cheap phone, in sunlight).
//
// HOW SHARING WORKS: the browser's Geolocation watch keeps the freshest fix
// in a ref; a 35-second interval PUTs it to /api/bus/location (ONE UPDATE
// server-side, per the DB contract). The screen is kept awake with the Wake
// Lock API while sharing. Everything degrades politely: no GPS permission or
// no wake-lock support shows a plain-English line, never a crash.

import { useEffect, useRef, useState } from "react";

const PING_EVERY_MS = 35000;

export default function DriverConsole({ bus }) {
	const [sharing, setSharing] = useState(bus.isSharing ?? false);
	const [lastSentAt, setLastSentAt] = useState(null);
	const [error, setError] = useState("");

	const watchIdRef = useRef(null);
	const timerRef = useRef(null);
	const wakeLockRef = useRef(null);
	const latestCoordsRef = useRef(null);

	async function pingNow(sharingFlag) {
		try {
			const coords = latestCoordsRef.current;
			await fetch("/api/bus/location", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					lat: coords?.lat ?? null,
					lng: coords?.lng ?? null,
					sharing: sharingFlag,
				}),
			});
			setLastSentAt(new Date());
		} catch {
			// A missed ping is retried by the next interval - never block the
			// button on one bad cell signal moment.
		}
	}

	async function startSharing() {
		setError("");

		if (!("geolocation" in navigator)) {
			setError("This phone has no GPS support. Location cannot be shared.");
			return;
		}

		latestCoordsRef.current = null;
		watchIdRef.current = navigator.geolocation.watchPosition(
			(position) => {
				latestCoordsRef.current = {
					lat: position.coords.latitude,
					lng: position.coords.longitude,
				};
			},
			(geoError) => {
				setError(
					geoError.code === geoError.PERMISSION_DENIED
						? "Location permission denied. Allow GPS access and try again."
						: "Could not read GPS. Check the phone's location setting."
				);
			},
			{ enableHighAccuracy: true, maximumAge: 15000 }
		);

		// Keep the screen awake while sharing (best-effort: unsupported browsers
		// simply skip this).
		try {
			if ("wakeLock" in navigator) {
				wakeLockRef.current = await navigator.wakeLock.request("screen");
			}
		} catch {
			// Non-fatal by design.
		}

		setSharing(true);
		// Send immediately (the bus flips to live now), then every 35s.
		pingNow(true);
		timerRef.current = setInterval(() => pingNow(true), PING_EVERY_MS);
	}

	async function stopSharing() {
		if (watchIdRef.current !== null && "geolocation" in navigator) {
			navigator.geolocation.clearWatch(watchIdRef.current);
			watchIdRef.current = null;
		}
		if (timerRef.current) {
			clearInterval(timerRef.current);
			timerRef.current = null;
		}
		try {
			await wakeLockRef.current?.release();
		} catch {
			// Releasing a stale lock is harmless.
		}
		wakeLockRef.current = null;

		setSharing(false);
		// The stop ping deliberately carries NO coordinates: the server keeps
		// the last known fix but marks the bus not-sharing (parents see
		// "Location unavailable", never a frozen live pin).
		pingNow(false);
	}

	// Unmount safety: never leave a watcher or a lock running.
	useEffect(() => {
		return () => {
			if (watchIdRef.current !== null && "geolocation" in navigator) {
				navigator.geolocation.clearWatch(watchIdRef.current);
			}
			if (timerRef.current) clearInterval(timerRef.current);
			wakeLockRef.current?.release().catch(() => {});
		};
	}, []);

	return (
		<div className="flex flex-col gap-4">
			<button
				type="button"
				onClick={sharing ? stopSharing : startSharing}
				className={`flex min-h-[40vh] w-full flex-col items-center justify-center rounded-2xl border px-6 text-center transition-colors duration-200 ${
					sharing
						? "border-danger bg-danger-soft text-danger"
						: "border-ok bg-ok-soft text-ok"
				}`}
			>
				<span className="font-serif text-3xl">
					{sharing ? "Stop sharing" : "Start sharing location"}
				</span>
				<span className="mt-2 text-sm text-muted">
					{sharing ? "Live now - tap when the trip ends" : "Tap when the trip starts"}
				</span>
			</button>

			<p className="text-center text-xs text-muted">
				{sharing
					? lastSentAt
						? `Live. Last sent: ${lastSentAt.toLocaleTimeString("en-IN")}`
						: "Live. Sending the first location..."
					: "Not sharing."}
			</p>

			{error ? <p className="text-center text-sm text-danger">{error}</p> : null}
		</div>
	);
}
