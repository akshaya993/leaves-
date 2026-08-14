"use client";

// The year reset. Every casual bucket in the branch goes to 0; earned
// balances carry forward untouched. This is the closest thing leaves has to
// a destructive action, so the confirmation states the exact consequence and
// the server demands an explicit confirm flag.

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ResetYearButton() {
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");

	async function handleReset() {
		if (busy) return;
		const sure = window.confirm(
			"Reset the leave year for ALL staff?\n\nEvery CASUAL balance becomes 0. EARNED balances carry forward unchanged. Everyone is notified. This cannot be undone."
		);
		if (!sure) return;

		setBusy(true);
		setError("");
		setSuccess("");
		try {
			const response = await fetch("/api/leaves/reset", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ confirm: true }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			setSuccess(`Leave year reset for ${result.data.resetCount} accounts. Use Assign Leaves to credit the new casual quota.`);
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<span className="inline-flex flex-col items-start gap-1">
			<button
				type="button"
				onClick={handleReset}
				disabled={busy}
				className="pill min-h-11 bg-danger-soft px-4 py-2 text-danger"
			>
				{busy ? "Resetting..." : "Reset leave year"}
			</button>
			{error ? <span className="text-xs text-danger">{error}</span> : null}
			{success ? <span className="text-xs text-ok">{success}</span> : null}
		</span>
	);
}
