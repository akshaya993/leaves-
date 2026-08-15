"use client";

// Admin's "New group" modal: a name + a staff checklist. Creates a
// staff-type group (a committee/team room). Class groups come from classes
// (and Feature 14's promotions sync) - never from here.

import { useState } from "react";

import { GROUP_NAME_MAX } from "@/lib/groupConstants";

export default function NewGroupModal({ staffDirectory, onClose, onCreated }) {
	const [name, setName] = useState("");
	const [selected, setSelected] = useState([]);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	function toggle(profileId) {
		setSelected((current) =>
			current.includes(profileId)
				? current.filter((id) => id !== profileId)
				: [...current, profileId]
		);
	}

	async function handleCreate() {
		if (busy) return;
		setError("");
		const trimmed = name.trim();
		if (!trimmed) return setError("Name the group.");
		if (selected.length === 0) return setError("Pick at least one staff member.");

		setBusy(true);
		try {
			const response = await fetch("/api/groups", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ name: trimmed, memberIds: selected }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not create the group.");
				return;
			}
			onCreated(result.data.groupId);
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4" onClick={onClose}>
			<div
				className="card max-h-[85vh] w-full max-w-md overflow-y-auto"
				onClick={(event) => event.stopPropagation()}
			>
				<p className="label-micro text-muted">NEW GROUP</p>
				<input
					type="text"
					className="field mt-3"
					placeholder={`Group name (max ${GROUP_NAME_MAX})`}
					maxLength={GROUP_NAME_MAX}
					value={name}
					onChange={(event) => setName(event.target.value)}
				/>

				<p className="label-micro mt-4 text-muted">MEMBERS ({selected.length})</p>
				<div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-line p-2">
					{staffDirectory.map((person) => (
						<label key={person.profileId} className="flex min-h-11 items-center gap-3 border-b border-soft px-2 text-sm">
							<input
								type="checkbox"
								checked={selected.includes(person.profileId)}
								onChange={() => toggle(person.profileId)}
								className="h-4 w-4"
							/>
							<span>
								{person.fullName}
								<span className="ml-2 text-xs text-muted">
									{person.role}{person.subjectName ? ` · ${person.subjectName}` : ""}
								</span>
							</span>
						</label>
					))}
				</div>

				{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}

				<div className="mt-4 flex gap-2">
					<button type="button" className="cta flex-1" onClick={handleCreate} disabled={busy}>
						{busy ? "Creating..." : `Create group (${selected.length})`}
					</button>
					<button type="button" className="pill min-h-11 bg-raised px-4 py-2 text-muted" onClick={onClose}>
						Cancel
					</button>
				</div>
			</div>
		</div>
	);
}
