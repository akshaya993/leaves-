"use client";

// The client root of the groups feature. Owns: the group list, the selected
// group, the members panel, and the mobile drawer. Everything else is props
// and callbacks - the same single-state-owner pattern as the timetable
// wizard.
//
// Two polling rhythms, both visibility-gated (the BellMenu pattern):
//   - the group list refreshes every 30 s (badges + last-message previews)
//   - the OPEN chat polls every 5 s inside ChatWindow (new messages only,
//     keyset ?after= - never a full reload)

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import ChatWindow from "@/components/groups/ChatWindow";
import GroupSidebar from "@/components/groups/GroupSidebar";
import MembersPanel from "@/components/groups/MembersPanel";
import NewChatModal from "@/components/groups/NewChatModal";
import NewGroupModal from "@/components/groups/NewGroupModal";

const LIST_POLL_MS = 30000;

export default function GroupsApp({ me, initialGroups, initialSelectedId, staffDirectory }) {
	const router = useRouter();
	const [groups, setGroups] = useState(initialGroups);
	const [selectedId, setSelectedId] = useState(initialSelectedId);
	const [membersOpen, setMembersOpen] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [newGroupOpen, setNewGroupOpen] = useState(false);
	const [newChatOpen, setNewChatOpen] = useState(false);

	// Follow the ?g= deep link at runtime too: a push click reuses an open tab
	// (sw.js's client.navigate), and the bell navigates in-app. Without this,
	// changing ?g= would leave the old group open.
	const searchParams = useSearchParams();
	useEffect(() => {
		const linked = Number(searchParams.get("g"));
		if (!Number.isInteger(linked) || linked <= 0) return;
		// The zero-timeout defers the selection out of the effect's synchronous
		// body - React's lint rules forbid calling setState directly in one.
		const apply = setTimeout(() => setSelectedId(linked), 0);
		return () => clearTimeout(apply);
	}, [searchParams]);

	const refreshGroups = useCallback(async () => {
		try {
			const response = await fetch("/api/groups");
			const result = await response.json();
			if (response.ok && result.ok) {
				setGroups(result.data.groups);
			}
		} catch {
			// A failed background refresh is silent - the next tick retries.
		}
	}, []);

	useEffect(() => {
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") refreshGroups();
		}, LIST_POLL_MS);
		return () => clearInterval(timer);
	}, [refreshGroups]);

	function selectGroup(groupId) {
		setSelectedId(groupId);
		setDrawerOpen(false);
		// Keep the URL deep-linkable: push notifications land on /groups?g=<id>.
		router.replace(`/groups?g=${groupId}`, { scroll: false });
	}

	const selectedGroup = groups.find((group) => group.id === selectedId) ?? null;

	// Rename / delete a staff group (admin only; the server enforces the type
	// rule). After a delete, the open chat closes and the URL resets.
	async function handleRename(groupId, name) {
		const response = await fetch(`/api/groups/${groupId}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ name }),
		});
		const result = await response.json();
		if (response.ok && result.ok) {
			refreshGroups();
		} else {
			window.alert(result.error || "Could not rename the group.");
		}
	}

	async function handleDelete(group) {
		const sure = window.confirm(
			`Delete "${group.name}" permanently? All its messages and its member list are removed. There is NO undo.`
		);
		if (!sure) return;
		const response = await fetch(`/api/groups/${group.id}`, { method: "DELETE" });
		const result = await response.json();
		if (response.ok && result.ok) {
			if (selectedId === group.id) {
				setSelectedId(null);
				setMembersOpen(false);
				router.replace("/groups", { scroll: false });
			}
			refreshGroups();
		} else {
			window.alert(result.error || "Could not delete the group.");
		}
	}

	return (
		<div className="flex h-[calc(100vh-65px)]">
			{/* sidebar: a drawer on mobile, a fixed pane on desktop */}
			<div
				className={`${
					drawerOpen ? "translate-x-0" : "-translate-x-full"
				} fixed inset-y-0 left-0 z-40 w-72 transform bg-surface transition-transform duration-200 md:static md:z-0 md:w-80 md:translate-x-0 border-r border-line`}
			>
				<GroupSidebar
					groups={groups}
					selectedId={selectedId}
					onSelect={selectGroup}
					me={me}
					onRefresh={refreshGroups}
					onNewGroup={() => setNewGroupOpen(true)}
					onNewChat={() => setNewChatOpen(true)}
					onRename={handleRename}
					onDelete={handleDelete}
				/>
			</div>
			{drawerOpen ? (
				<button
					type="button"
					aria-label="Close"
					className="fixed inset-0 z-30 bg-page/60 md:hidden"
					onClick={() => setDrawerOpen(false)}
				/>
			) : null}

			{/* chat pane */}
			<div className="min-w-0 flex-1">
				{selectedGroup ? (
					<ChatWindow
						key={selectedGroup.id}
						group={selectedGroup}
						me={me}
						onOpenMembers={() => setMembersOpen(true)}
						onOpenDrawer={() => setDrawerOpen(true)}
						onActivity={refreshGroups}
					/>
				) : (
					<div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
						<button
							type="button"
							className="pill min-h-11 bg-raised px-4 py-2 text-muted md:hidden"
							onClick={() => setDrawerOpen(true)}
						>
							Open groups
						</button>
						<p className="text-sm text-muted">
							Pick a group on the left to start reading.
						</p>
					</div>
				)}
			</div>

			{membersOpen && selectedGroup ? (
				<MembersPanel
					group={selectedGroup}
					me={me}
					staffDirectory={staffDirectory}
					onClose={() => setMembersOpen(false)}
					onOpenDirect={(groupId) => {
						setMembersOpen(false);
						refreshGroups();
						selectGroup(groupId);
					}}
					onDeleted={() => {
						setMembersOpen(false);
						setSelectedId(null);
						refreshGroups();
						router.replace("/groups", { scroll: false });
					}}
				/>
			) : null}

			{newGroupOpen ? (
				<NewGroupModal
					staffDirectory={staffDirectory}
					onClose={() => setNewGroupOpen(false)}
					onCreated={(groupId) => {
						setNewGroupOpen(false);
						refreshGroups();
						selectGroup(groupId);
					}}
				/>
			) : null}

			{newChatOpen ? (
				<NewChatModal
					staffDirectory={staffDirectory}
					onClose={() => setNewChatOpen(false)}
					onOpen={(groupId) => {
						setNewChatOpen(false);
						refreshGroups();
						selectGroup(groupId);
					}}
				/>
			) : null}
		</div>
	);
}
