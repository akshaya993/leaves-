"use client";

// Admin's "create a bus" form: bus name + route + the driver's real 10-digit
// phone. On success the ONE-TIME credentials card appears with a copy button -
// the temporary password is shown exactly once, never again (the driver sets
// their own at first login).

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CreateBusForm() {
	const router = useRouter();
	const [busName, setBusName] = useState("");
	const [routeName, setRouteName] = useState("");
	const [driverPhone, setDriverPhone] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [created, setCreated] = useState(null);
	const [copied, setCopied] = useState(false);

	async function handleCreate(event) {
		event.preventDefault();
		if (busy) return;
		setError("");
		setCopied(false);

		if (!busName.trim()) return setError("Enter the bus name.");
		if (!/^\d{10}$/.test(driverPhone.trim())) {
			return setError("Enter the driver's 10-digit phone number.");
		}

		setBusy(true);
		try {
			const response = await fetch("/api/bus/create", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					busName: busName.trim(),
					routeName: routeName.trim(),
					driverPhone: driverPhone.trim(),
				}),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not create the bus.");
				return;
			}
			setCreated(result.data.credentials);
			setBusName("");
			setRouteName("");
			setDriverPhone("");
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	async function copyCredentials() {
		if (!created) return;
		try {
			await navigator.clipboard.writeText(
				`Bus driver login - Phone: ${created.phoneNumber}  Temporary password: ${created.tempPassword}  (they set their own password at first login)`
			);
			setCopied(true);
		} catch {
			// Clipboard blocked - the text is on screen to read out.
		}
	}

	return (
		<div className="card">
			<p className="label-micro text-muted">CREATE A BUS</p>
			<form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3">
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<div>
						<label htmlFor="bus-name" className="label-micro mb-1 block text-muted">Bus name / number</label>
						<input
							id="bus-name" type="text" className="field" maxLength={60}
							placeholder="Bus 3" value={busName}
							onChange={(event) => setBusName(event.target.value)}
						/>
					</div>
					<div>
						<label htmlFor="bus-route" className="label-micro mb-1 block text-muted">Route (optional)</label>
						<input
							id="bus-route" type="text" className="field" maxLength={80}
							placeholder="Madhapur Route" value={routeName}
							onChange={(event) => setRouteName(event.target.value)}
						/>
					</div>
					<div>
						<label htmlFor="bus-phone" className="label-micro mb-1 block text-muted">Driver&apos;s phone (login)</label>
						<input
							id="bus-phone" type="text" inputMode="numeric" className="field" maxLength={10}
							placeholder="9700000031" value={driverPhone}
							onChange={(event) => setDriverPhone(event.target.value)}
						/>
					</div>
				</div>
				{error ? <p className="text-sm text-danger">{error}</p> : null}
				<button type="submit" className="cta" disabled={busy}>
					{busy ? "Creating..." : "Create bus + driver login"}
				</button>
			</form>

			{created ? (
				<div className="mt-4 rounded-lg border border-ok bg-ok-soft p-4">
					<p className="label-micro text-ok">DRIVER LOGIN (shown once - copy it now)</p>
					<p className="mt-2 font-mono text-sm">
						Phone: {created.phoneNumber}
						<br />
						Temporary password: {created.tempPassword}
					</p>
					<p className="mt-1 text-xs text-muted">
						The driver is asked to set their own password at first login.
					</p>
					<button type="button" className="pill mt-3 min-h-11 bg-raised px-4 py-2 text-muted" onClick={copyCredentials}>
						{copied ? "Copied ✓" : "Copy credentials"}
					</button>
				</div>
			) : null}
		</div>
	);
}
