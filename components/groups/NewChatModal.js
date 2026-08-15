"use client";

// The "New chat" modal for staff: pick one colleague (admin or teacher) and
// open the 1-on-1 direct group (created on first use, reused after). Parents
// never see this - they have no direct chats (owner's rule).

import { useState } from "react";

import { senderRoleLabel } from "@/lib/groupConstants";

export default function NewChatModal({ staffDirectory, onClose, onOpen }) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [search, setSearch] = useState("");

	const needle = search.trim().toLowerCase();
	const visible = needle
		? staffDirectory.filter((person) => person.fullName.toLowerCase().includes(needle))
		: staffDirectory;

	async function handlePick(profileId) {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/groups/direct", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ profileId }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not open the chat.");
				setBusy(false);
				return;
			}
			onOpen(result.data.groupId);
		} catch {
			setError("Could not reach the server. Please try again.");
			setBusy(false);
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4" onClick={onClose}>
			<div
				className="card max-h-[85vh] w-full max-w-md overflow-y-auto"
				onClick={(event) => event.stopPropagation()}
			>
				<p className="label-micro text-muted">NEW DIRECT CHAT</p>
				<input
					type="text"
					className="field mt-3"
					placeholder="Search staff..."
					value={search}
					onChange={(event) => setSearch(event.target.value)}
				/>

				<div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-line">
					{visible.length === 0 ? (
						<p className="px-3 py-4 text-sm text-muted">Nobody matches.</p>
					) : (
						visible.map((person) => (
							<button
								key={person.profileId}
								type="button"
								disabled={busy}
								onClick={() => handlePick(person.profileId)}
								className="flex min-h-11 w-full items-center justify-between border-b border-soft px-3 py-2 text-left text-sm hover:bg-raised"
							>
								<span>{person.fullName}</span>
								<span className="text-xs text-muted">
									{senderRoleLabel(person.role, person.subjectName)}
								</span>
							</button>
						))
					)}
				</div>

				{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}

				<button
					type="button"
					className="pill mt-4 min-h-11 bg-raised px-4 py-2 text-muted"
					onClick={onClose}
				>
					Cancel
				</button>
			</div>
		</div>
	);
}
