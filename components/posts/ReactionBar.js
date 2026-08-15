"use client";

// The three Facebook-style reaction buttons with live counts. One reaction
// per person (the DB's primary key): tap to set, tap again to clear, tap
// another to switch. Optimistic UI: the bar redraws from local state the
// instant you tap and reconciles if the server disagrees.

import { useState } from "react";

import { REACTION_OPTIONS } from "@/lib/postConstants";

export default function ReactionBar({ postId, reactions, myReaction, onChanged }) {
	const [busy, setBusy] = useState(false);

	async function handleTap(reaction) {
		if (busy) return;
		setBusy(true);

		// Optimistic: redraw now, reconcile on the answer.
		const clearing = myReaction === reaction;
		onChanged(clearing ? null : reaction);

		try {
			const response = await fetch(`/api/posts/${postId}/react`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ reaction: clearing ? null : reaction }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				// Roll the optimistic tap back on failure.
				onChanged(myReaction);
			}
		} catch {
			onChanged(myReaction);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="flex gap-2">
			{REACTION_OPTIONS.map((option) => {
				const count = reactions?.[option.value] ?? 0;
				const mine = myReaction === option.value;
				return (
					<button
						key={option.value}
						type="button"
						onClick={() => handleTap(option.value)}
						disabled={busy}
						className={`pill min-h-11 px-4 py-2 ${
							mine ? "bg-cta text-cta-text" : "bg-raised text-muted"
						}`}
						aria-label={option.label}
					>
						{option.emoji} {count > 0 ? count : ""}
					</button>
				);
			})}
		</div>
	);
}
