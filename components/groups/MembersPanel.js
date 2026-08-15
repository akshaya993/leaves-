"use client";

// The "Group info / Members" slide-out panel.
//
// THE PRIVACY RULE IS IN THE SQL, NOT HERE: a parent viewer receives only
// names, roles and subject labels from the API - this panel simply renders
// what it is given (there are no hidden fields to leak). Parents get NO
// message buttons and NO contact info (owner: no direct chats for parents).
// Staff viewers get a Message button on staff rows. Admins additionally get
// the add/remove controls.

import { useEffect, useState } from "react";

import { senderRoleLabel } from "@/lib/groupConstants";

export default function MembersPanel({ group, me, staffDirectory, onClose, onOpenDirect }) {
	const [members, setMembers] = useState(null);
	const [error, setError] = useState("");
	const [candidates, setCandidates] = useState(null);
	const [addTarget, setAddTarget] = useState("");
	const [busy, setBusy] = useState(false);

	const isStaffViewer = ["admin", "teacher"].includes(me.role);

	async function loadMembers() {
		try {
			const response = await fetch(`/api/groups/${group.id}/members`);
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not load members.");
				return;
			}
			setMembers(result.data.members);
		} catch {
			setError("Could not reach the server.");
		}
	}

	useEffect(() => {
		// The zero-timeout defers the load out of the effect's synchronous body -
		// React's lint rules forbid calling setState directly inside an effect.
		const boot = setTimeout(() => {
			loadMembers();
		}, 0);
		return () => clearTimeout(boot);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [group.id]);

	async function loadCandidates() {
		const response = await fetch(`/api/groups/${group.id}/members?candidates=true`);
		const result = await response.json();
		if (response.ok && result.ok) setCandidates(result.data.candidates);
	}

	async function handleAdd() {
		const profileId = Number(addTarget);
		if (!profileId || busy) return;
		setBusy(true);
		try {
			const response = await fetch(`/api/groups/${group.id}/members`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ profileId }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not add that person.");
				return;
			}
			setAddTarget("");
			setCandidates(null);
			await loadMembers();
		} finally {
			setBusy(false);
		}
	}

	async function handleRemove(member) {
		if (busy) return;
		const sure = window.confirm(
			`Remove ${member.fullName} from ${group.name}? Their past messages stay.`
		);
		if (!sure) return;
		setBusy(true);
		try {
			const response = await fetch(
				`/api/groups/${group.id}/members?profileId=${member.profileId}`,
				{ method: "DELETE" }
			);
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not remove that person.");
				return;
			}
			await loadMembers();
		} finally {
			setBusy(false);
		}
	}

	async function handleMessage(member) {
		if (busy) return;
		setBusy(true);
		try {
			const response = await fetch("/api/groups/direct", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ profileId: member.profileId }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not open the chat.");
				return;
			}
			onOpenDirect(result.data.groupId);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="fixed inset-0 z-40 flex justify-end bg-page/60" onClick={onClose}>
			<div
				className="h-full w-full max-w-sm overflow-y-auto border-l border-line bg-surface p-4"
				onClick={(event) => event.stopPropagation()}
			>
				<div className="flex items-center justify-between">
					<p className="label-micro text-muted">GROUP INFO</p>
					<button type="button" onClick={onClose} className="icon-button" aria-label="Close">
						✕
					</button>
				</div>

				<h2 className="mt-2 text-xl">{group.name}</h2>
				<p className="mt-0.5 text-xs text-muted">
					{group.type === "direct" ? "Direct chat" : group.type === "staff" ? "Staff group" : "Class group"}
					{members ? ` · ${members.length} member(s)` : ""}
				</p>

				{/* admin's add-member control - ON TOP, per the owner's call. Class
				    groups offer every non-member staffer plus that class's
				    non-member parents; staff groups offer branch staff. */}
				{me.role === "admin" && group.type !== "direct" ? (
					<div className="mt-3 rounded-lg border border-line p-3">
						<p className="label-micro text-muted">ADD A MEMBER</p>
						{candidates === null ? (
							<button
								type="button"
								className="pill mt-2 min-h-11 bg-raised px-4 py-2 text-muted"
								onClick={loadCandidates}
							>
								Show people I can add
							</button>
						) : candidates.length === 0 ? (
							<p className="mt-2 text-xs text-muted">Nobody left to add.</p>
						) : (
							<div className="mt-2 flex gap-2">
								<select
									className="field min-w-0 flex-1"
									value={addTarget}
									onChange={(event) => setAddTarget(event.target.value)}
								>
									<option value="">Pick a person...</option>
									{candidates.map((candidate) => (
										<option key={candidate.profileId} value={candidate.profileId}>
											{candidate.fullName} ({candidate.role})
										</option>
									))}
								</select>
								<button
									type="button"
									className="cta shrink-0"
									onClick={handleAdd}
									disabled={!addTarget || busy}
								>
									Add
								</button>
							</div>
						)}
					</div>
				) : null}

				{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}

				{members === null ? (
					<p className="mt-6 text-sm text-muted">Loading members...</p>
				) : (
					<ul className="mt-4 flex flex-col divide-y divide-soft">
						{members.map((member, index) => (
							<li key={member.profileId ?? index} className="flex items-center justify-between gap-2 py-2">
								<span className="min-w-0">
									<span className="block truncate text-sm">{member.fullName}</span>
									<span className="text-xs text-muted">
										{senderRoleLabel(member.role, member.subjectName)}
									</span>
								</span>
								{/* Message buttons: staff viewers only, staff targets only,
								    never for myself. Parents see plain text - no buttons. */}
								{isStaffViewer && member.profileId && member.profileId !== me.profileId &&
								["admin", "teacher"].includes(member.role) ? (
									<span className="flex shrink-0 gap-1">
										<button
											type="button"
											className="pill min-h-11 bg-raised px-3 py-2 text-muted"
											onClick={() => handleMessage(member)}
											disabled={busy}
										>
											Message
										</button>
										{me.role === "admin" && group.type !== "direct" ? (
											<button
												type="button"
												className="pill min-h-11 bg-danger-soft px-3 py-2 text-danger"
												onClick={() => handleRemove(member)}
												disabled={busy}
											>
												Remove
											</button>
										) : null}
									</span>
								) : null}
							</li>
						))}
					</ul>
				)}
				{/* Rename + delete live in the sidebar row's ... menu (admin,
				    staff-type groups only) - one place, the owner's call. */}
			</div>
		</div>
	);
}
