"use client";

// The sidebar: the group hierarchy, unread badges, mute/archive menus, and
// the admin/staff "new" entries.
//
//   CLASS GROUPS  - grouped by class number, expanding to sections
//   STAFF         - Staff Room + admin-created staff groups
//   DIRECT        - staff only: 1-on-1 chats, named by the other person
//   ARCHIVED      - archived groups sink into a closed folder at the bottom
//
// Unread rule (shared with the notification bell's design): a real count
// badge normally, a small red dot for muted groups - attention without noise.

import { useState } from "react";

function GroupRow({ group, selected, onSelect, onTogglePref, me, onRename, onDelete }) {
	const [menuOpen, setMenuOpen] = useState(false);
	const [renaming, setRenaming] = useState(false);
	const [nameDraft, setNameDraft] = useState(group.name);

	// Rename + delete: admin only, staff-type groups ONLY (the owner's rule:
	// class groups belong to their classes and direct groups are private).
	const canManage = me.role === "admin" && group.type === "staff";

	async function saveRename() {
		const name = nameDraft.trim();
		if (!name || name === group.name) {
			setRenaming(false);
			setNameDraft(group.name);
			return;
		}
		await onRename(group.id, name);
		setRenaming(false);
	}

	if (renaming) {
		return (
			<div className="flex items-center gap-1 rounded-lg border border-line bg-raised px-2 py-1">
				<input
					type="text"
					className="field min-h-9 min-w-0 flex-1 px-2 py-1 text-sm"
					value={nameDraft}
					maxLength={60}
					autoFocus
					onChange={(event) => setNameDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") saveRename();
						if (event.key === "Escape") {
							setRenaming(false);
							setNameDraft(group.name);
						}
					}}
				/>
				<button type="button" className="pill min-h-9 bg-ok-soft px-3 py-1 text-ok" onClick={saveRename}>
					Save
				</button>
				<button
					type="button"
					className="pill min-h-9 bg-raised px-3 py-1 text-muted"
					onClick={() => {
						setRenaming(false);
						setNameDraft(group.name);
					}}
				>
					Cancel
				</button>
			</div>
		);
	}

	return (
		<div
			className={`group relative flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors duration-150 ${
				selected ? "bg-raised border border-line" : "hover:bg-raised"
			}`}
		>
			<button
				type="button"
				onClick={() => onSelect(group.id)}
				className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
			>
				{/* No last-message preview: the owner ruled the sidebar shows group
				    names only - message text belongs inside the open group. */}
				<span className="block truncate">{group.name}</span>
				{group.unreadCount > 0 ? (
					group.isMuted ? (
						<span className="h-2 w-2 rounded-full bg-danger" aria-label="unread (muted)" />
					) : (
						<span className="pill bg-danger-soft text-danger">{group.unreadCount}</span>
					)
				) : null}
			</button>

			<button
				type="button"
				aria-label="Group options"
				className="icon-button ml-1 h-8 w-8 min-h-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
				onClick={() => setMenuOpen((open) => !open)}
			>
				⋯
			</button>

			{menuOpen ? (
				<div className="absolute right-2 top-11 z-20 w-44 rounded-lg border border-line bg-surface p-1 shadow-lg">
					<button
						type="button"
						className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-raised"
						onClick={() => {
							setMenuOpen(false);
							onTogglePref(group.id, { isMuted: !group.isMuted });
						}}
					>
						{group.isMuted ? "Unmute (get buzzes)" : "Mute (no buzzes)"}
					</button>
					<button
						type="button"
						className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-raised"
						onClick={() => {
							setMenuOpen(false);
							onTogglePref(group.id, { isArchived: !group.isArchived });
						}}
					>
						{group.isArchived ? "Unarchive" : "Archive"}
					</button>
					{canManage ? (
						<>
							<button
								type="button"
								className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-raised"
								onClick={() => {
									setMenuOpen(false);
									setRenaming(true);
								}}
							>
								Rename group
							</button>
							<button
								type="button"
								className="block w-full rounded px-3 py-2 text-left text-sm text-danger hover:bg-raised"
								onClick={() => {
									setMenuOpen(false);
									onDelete(group);
								}}
							>
								Delete group
							</button>
						</>
					) : null}
				</div>
			) : null}
		</div>
	);
}

export default function GroupSidebar({
	groups,
	selectedId,
	onSelect,
	me,
	onRefresh,
	onNewGroup,
	onNewChat,
	onRename,
	onDelete,
}) {
	// Which "Class N" headers are open. The class containing the selected
	// group starts open; others start closed (16 classes is a long list).
	const [openClasses, setOpenClasses] = useState(() => {
		const selected = groups.find((group) => group.id === selectedId);
		return selected?.classNumber ? new Set([selected.classNumber]) : new Set();
	});
	const [archivedOpen, setArchivedOpen] = useState(false);

	function toggleClass(classNumber) {
		setOpenClasses((current) => {
			const next = new Set(current);
			if (next.has(classNumber)) next.delete(classNumber);
			else next.add(classNumber);
			return next;
		});
	}

	async function togglePref(groupId, prefs) {
		await fetch(`/api/groups/${groupId}/prefs`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(prefs),
		});
		onRefresh();
	}

	const active = groups.filter((group) => !group.isArchived);
	const archived = groups.filter((group) => group.isArchived);

	const classGroups = active.filter((group) => group.type === "class");
	const staffGroups = active.filter((group) => group.type === "staff");
	const directGroups = active.filter((group) => group.type === "direct");

	// Class number -> its sections' groups.
	const byClassNumber = new Map();
	for (const group of classGroups) {
		const key = group.classNumber ?? 0;
		if (!byClassNumber.has(key)) byClassNumber.set(key, []);
		byClassNumber.get(key).push(group);
	}

	return (
		<div className="flex h-full flex-col">
			<div className="flex items-center justify-between border-b border-line px-3 py-3">
				<p className="label-micro text-muted">GROUPS</p>
				<span className="flex gap-1">
					{["admin", "teacher"].includes(me.role) ? (
						<button
							type="button"
							className="label-micro text-muted underline"
							onClick={onNewChat}
						>
							New chat
						</button>
					) : null}
					{me.role === "admin" ? (
						<button
							type="button"
							className="label-micro text-muted underline"
							onClick={onNewGroup}
						>
							New group
						</button>
					) : null}
				</span>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{[...byClassNumber.entries()].map(([classNumber, classGroupList]) => (
					<div key={classNumber} className="mb-1">
						<button
							type="button"
							className="label-micro flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left text-muted"
							onClick={() => toggleClass(classNumber)}
						>
							<span aria-hidden="true">{openClasses.has(classNumber) ? "▾" : "▸"}</span>
							CLASS {classNumber}
							{classGroupList.some((group) => group.unreadCount > 0) ? (
								<span className="h-2 w-2 rounded-full bg-danger" />
							) : null}
						</button>
						{openClasses.has(classNumber) ? (
							<div className="ml-4">
								{classGroupList.map((group) => (
									<GroupRow
										key={group.id}
										group={group}
										selected={group.id === selectedId}
										onSelect={onSelect}
										onTogglePref={togglePref}
										me={me}
										onRename={onRename}
										onDelete={onDelete}
									/>
								))}
							</div>
						) : null}
					</div>
				))}

				{staffGroups.length > 0 ? (
					<div className="mb-1 mt-3">
						<p className="label-micro px-2 py-1 text-muted">STAFF</p>
						{staffGroups.map((group) => (
							<GroupRow
								key={group.id}
								group={group}
								selected={group.id === selectedId}
								onSelect={onSelect}
								onTogglePref={togglePref}
										me={me}
										onRename={onRename}
										onDelete={onDelete}
							/>
						))}
					</div>
				) : null}

				{directGroups.length > 0 ? (
					<div className="mb-1 mt-3">
						<p className="label-micro px-2 py-1 text-muted">DIRECT</p>
						{directGroups.map((group) => (
							<GroupRow
								key={group.id}
								group={group}
								selected={group.id === selectedId}
								onSelect={onSelect}
								onTogglePref={togglePref}
										me={me}
										onRename={onRename}
										onDelete={onDelete}
							/>
						))}
					</div>
				) : null}

				{archived.length > 0 ? (
					<div className="mt-3 border-t border-soft pt-2">
						<button
							type="button"
							className="label-micro flex min-h-11 w-full items-center gap-2 px-2 py-1 text-left text-muted"
							onClick={() => setArchivedOpen((open) => !open)}
						>
							<span aria-hidden="true">{archivedOpen ? "▾" : "▸"}</span>
							ARCHIVED ({archived.length})
						</button>
						{archivedOpen ? (
							<div className="ml-4">
								{archived.map((group) => (
									<GroupRow
										key={group.id}
										group={group}
										selected={group.id === selectedId}
										onSelect={onSelect}
										onTogglePref={togglePref}
										me={me}
										onRename={onRename}
										onDelete={onDelete}
									/>
								))}
							</div>
						) : null}
					</div>
				) : null}

				{groups.length === 0 ? (
					<p className="px-3 py-6 text-sm text-muted">
						You are not a member of any group yet.
					</p>
				) : null}
			</div>
		</div>
	);
}
