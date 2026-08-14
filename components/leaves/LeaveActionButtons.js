"use client";

// Per-row approve / reject buttons in the admin pending queue.
// Approve flips the status (days were already deducted when the teacher
// applied); reject flips it AND refunds the days. Both ask first, and both
// tell the teacher through the bell (the API route handles that).

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LeaveActionButtons({ leaveId, teacherName, dateRange }) {
	const router = useRouter();
	const [busy, setBusy] = useState("");
	const [error, setError] = useState("");

	async function act(action) {
		if (busy) return;
		const verb = action === "approve" ? "Approve" : "Reject";
		const consequence =
			action === "reject"
				? " The days go back to their balance."
				: "";
		const sure = window.confirm(
			`${verb} the leave request from ${teacherName} (${dateRange})?${consequence}`
		);
		if (!sure) return;

		setBusy(action);
		setError("");
		try {
			const response = await fetch(`/api/leaves/${leaveId}/action`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy("");
		}
	}

	return (
		<span className="inline-flex flex-col items-start gap-1">
			<span className="flex gap-2">
				<button
					type="button"
					onClick={() => act("approve")}
					disabled={busy !== ""}
					className="pill min-h-11 bg-ok-soft px-4 py-2 text-ok"
				>
					{busy === "approve" ? "Approving..." : "Approve"}
				</button>
				<button
					type="button"
					onClick={() => act("reject")}
					disabled={busy !== ""}
					className="pill min-h-11 bg-danger-soft px-4 py-2 text-danger"
				>
					{busy === "reject" ? "Rejecting..." : "Reject"}
				</button>
			</span>
			{error ? <span className="text-xs text-danger">{error}</span> : null}
		</span>
	);
}
