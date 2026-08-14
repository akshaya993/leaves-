"use client";

// Approves EVERY pending request in the branch with one click (and one SQL
// statement on the server). Bulk mutations always confirm first - the dialog
// states exactly what will happen, per the design rules.

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ApproveAllButton({ pendingCount }) {
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function handleApproveAll() {
		if (busy || pendingCount === 0) return;
		const sure = window.confirm(
			`Approve all ${pendingCount} pending leave request(s)? Every applicant will be notified.`
		);
		if (!sure) return;

		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/leaves/approve-all", { method: "POST" });
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	if (pendingCount === 0) return null;

	return (
		<span className="inline-flex flex-col items-start gap-1">
			<button
				type="button"
				onClick={handleApproveAll}
				disabled={busy}
				className="cta"
			>
				{busy ? "Approving..." : `Approve all (${pendingCount})`}
			</button>
			{error ? <span className="text-xs text-danger">{error}</span> : null}
		</span>
	);
}
