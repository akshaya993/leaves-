"use client";

// The admin's history manager: a thumbnail grid of every post, newest first.
// Modify opens a modal (description + folder only - the image itself is
// delete-and-repost in v1, per the feature's locked decision). Delete is a
// HARD delete with an exact-wording confirm; the tile fades out on success.

import { useState } from "react";
import { useRouter } from "next/navigation";

import { relativeTime } from "@/lib/postConstants";

function EditModal({ post, folders, onClose, onSaved, busy, setBusy }) {
	const [description, setDescription] = useState(post.description ?? "");
	const [folderId, setFolderId] = useState(post.folderId === null ? "" : String(post.folderId));
	const [error, setError] = useState("");

	async function handleSave() {
		if (busy) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch(`/api/posts/${post.id}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					description: description.trim(),
					folderId: folderId === "" ? null : Number(folderId),
				}),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not save.");
				return;
			}
			onSaved();
			onClose();
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4" onClick={onClose}>
			<div className="card w-full max-w-md" onClick={(event) => event.stopPropagation()}>
				<p className="label-micro text-muted">EDIT POST</p>
				<textarea
					className="field mt-3 resize-y"
					rows={4}
					maxLength={2000}
					value={description}
					onChange={(event) => setDescription(event.target.value)}
				/>
				<select
					className="field mt-3"
					value={folderId}
					onChange={(event) => setFolderId(event.target.value)}
				>
					<option value="">Uncategorized</option>
					{folders.map((folder) => (
						<option key={folder.id} value={folder.id}>
							{folder.name}
						</option>
					))}
				</select>
				{error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
				<div className="mt-4 flex gap-2">
					<button type="button" className="cta flex-1" onClick={handleSave} disabled={busy}>
						{busy ? "Saving..." : "Save changes"}
					</button>
					<button type="button" className="pill bg-raised px-4 py-2 text-muted" onClick={onClose}>
						Cancel
					</button>
				</div>
			</div>
		</div>
	);
}

export default function HistoryGrid({ posts, folders }) {
	const router = useRouter();
	const [editing, setEditing] = useState(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [goneIds, setGoneIds] = useState([]);

	async function handleDelete(post) {
		if (busy) return;
		const sure = window.confirm(
			"This permanently deletes the post and its image. Continue?"
		);
		if (!sure) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch(`/api/posts/${post.id}`, { method: "DELETE" });
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not delete the post.");
				return;
			}
			setGoneIds((current) => [...current, post.id]);
			router.refresh();
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	const visible = posts.filter((post) => !goneIds.includes(post.id));

	return (
		<div>
			{error ? <p className="mb-3 text-sm text-danger">{error}</p> : null}

			{visible.length === 0 ? (
				<div className="card">
					<p className="text-sm text-muted">No posts yet. Create the first one in the Create tab.</p>
				</div>
			) : (
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{visible.map((post) => {
						const reactionTotal = Object.values(post.reactions ?? {}).reduce((sum, n) => sum + n, 0);
						return (
							<div key={post.id} className="card flex flex-col gap-2 p-3 transition-opacity duration-200">
								{post.imagePath ? (
									// eslint-disable-next-line @next/next/no-img-element
									<img
										src={`/api/posts/image?path=${encodeURIComponent(post.imagePath)}`}
										alt=""
										className="h-36 w-full rounded-lg object-cover"
										loading="lazy"
									/>
								) : (
									<p className="h-36 overflow-hidden rounded-lg bg-raised p-3 text-xs text-muted">
										{(post.description ?? "").slice(0, 140) || "(no text)"}
									</p>
								)}
								<div className="flex items-center justify-between gap-2">
									<span className="text-xs text-muted">
										{post.folderName ?? "Uncategorized"} · {relativeTime(post.createdAt)}
										{post.updatedAt ? " · edited" : ""}
									</span>
									<span className="text-xs text-muted">👍🎉❤️ {reactionTotal}</span>
								</div>
								<div className="mt-1 flex gap-2">
									<button
										type="button"
										className="pill min-h-11 flex-1 bg-raised px-3 py-2 text-muted"
										onClick={() => setEditing(post)}
									>
										Modify
									</button>
									<button
										type="button"
										className="pill min-h-11 flex-1 bg-danger-soft px-3 py-2 text-danger"
										onClick={() => handleDelete(post)}
										disabled={busy}
									>
										Delete
									</button>
								</div>
							</div>
						);
					})}
				</div>
			)}

			{editing ? (
				<EditModal
					post={editing}
					folders={folders}
					busy={busy}
					setBusy={setBusy}
					onClose={() => setEditing(null)}
					onSaved={() => router.refresh()}
				/>
			) : null}
		</div>
	);
}
