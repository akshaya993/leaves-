"use client";

// The horizontally scrollable folder chip bar at the top of the feed.
// [All] first, then the branch's folders. Pure presentation - the feed
// wrapper owns the selection.

export default function FolderBar({ folders, activeFolderId, onSelect }) {
	const chip = (active) =>
		`pill min-h-11 shrink-0 px-4 py-2 ${active ? "bg-cta text-cta-text" : "bg-raised text-muted"}`;

	return (
		<div className="flex gap-2 overflow-x-auto pb-1">
			<button
				type="button"
				className={chip(activeFolderId === null)}
				onClick={() => onSelect(null)}
			>
				All
			</button>
			{folders.map((folder) => (
				<button
					key={folder.id}
					type="button"
					className={chip(activeFolderId === folder.id)}
					onClick={() => onSelect(folder.id)}
				>
					{folder.name} ({folder.postCount})
				</button>
			))}
		</div>
	);
}
