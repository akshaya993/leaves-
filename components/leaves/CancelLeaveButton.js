"use client";

// Cancels the owner's own PENDING leave request.
//
// The rules live on the server (only pending, only before the start date,
// refund to the same bucket). This button is only rendered for rows where
// those rules already hold; the server still re-checks everything.

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CancelLeaveButton({ leaveId }) {
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function handleCancel() {
		if (busy) return;
		const sure = window.confirm(
			"Cancel this leave request? The days will be returned to your balance."
		);
		if (!sure) return;

		setBusy(true);
		setError("");
		try {
			const response = await fetch(`/api/leaves/${leaveId}/action`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action: "cancel" }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not cancel. Please try again.");
				return;
			}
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
				onClick={handleCancel}
				disabled={busy}
				className="pill min-h-11 bg-danger-soft px-4 py-2 text-danger"
			>
				{busy ? "Cancelling..." : "Cancel"}
			</button>
			{error ? <span className="text-xs text-danger">{error}</span> : null}
		</span>
	);
}
