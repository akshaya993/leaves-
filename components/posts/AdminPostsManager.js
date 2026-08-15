"use client";

// The admin posts manager's two tabs (Create / History). The single-state
// house pattern (same as GroupsApp and the timetable wizard): the server
// page hands in the data, this client root owns which tab is showing.

import { useState } from "react";

import HistoryGrid from "@/components/posts/HistoryGrid";
import PostComposer from "@/components/posts/PostComposer";

export default function AdminPostsManager({ posts, folders }) {
	const [tab, setTab] = useState("create");
	const [refreshKey, setRefreshKey] = useState(0);

	return (
		<div>
			<div className="flex gap-2">
				<button
					type="button"
					className={`pill min-h-11 px-4 py-2 ${tab === "create" ? "bg-cta text-cta-text" : "bg-raised text-muted"}`}
					onClick={() => setTab("create")}
				>
					Create
				</button>
				<button
					type="button"
					className={`pill min-h-11 px-4 py-2 ${tab === "history" ? "bg-cta text-cta-text" : "bg-raised text-muted"}`}
					onClick={() => setTab("history")}
				>
					History ({posts.length})
				</button>
			</div>

			<div className="mt-4">
				{tab === "create" ? (
					<PostComposer
						key={refreshKey}
						folders={folders}
						onPosted={() => setRefreshKey((k) => k + 1)}
					/>
				) : (
					<HistoryGrid key={refreshKey} posts={posts} folders={folders} />
				)}
			</div>
		</div>
	);
}
