"use client";

// One feed card: author line, time, folder chip, the image (lazy, through the
// session-checked route), the description (3-line clamp + "more"), the
// reaction bar, and the expandable comments section.

import { useState } from "react";

import ReactionBar from "@/components/posts/ReactionBar";
import { COMMENT_MAX, relativeTime } from "@/lib/postConstants";

function CommentSection({ postId, me, onCountChange }) {
	const [open, setOpen] = useState(false);
	const [comments, setComments] = useState(null);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function loadComments() {
		try {
			const response = await fetch(`/api/posts/${postId}/comments`);
			const result = await response.json();
			if (response.ok && result.ok) setComments(result.data.comments);
		} catch {
			setError("Could not load comments.");
		}
	}

	function toggleOpen() {
		const next = !open;
		setOpen(next);
		if (next && comments === null) loadComments();
	}

	async function handleAdd(event) {
		event.preventDefault();
		const text = draft.trim();
		if (!text || busy) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch(`/api/posts/${postId}/comments`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ body: text }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not post the comment.");
				return;
			}
			setDraft("");
			await loadComments();
			onCountChange(1);
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	async function handleDelete(commentId) {
		if (busy) return;
		const sure = window.confirm("Delete this comment?");
		if (!sure) return;
		setBusy(true);
		try {
			const response = await fetch(`/api/posts/${postId}/comments?commentId=${commentId}`, {
				method: "DELETE",
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not delete it.");
				return;
			}
			await loadComments();
			onCountChange(-1);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="mt-3 border-t border-soft pt-2">
			<button
				type="button"
				className="label-micro text-muted underline"
				onClick={toggleOpen}
			>
				{open ? "Hide comments" : "Comments"}
			</button>

			{open ? (
				<div className="mt-2 flex flex-col gap-2">
					{comments === null ? (
						<p className="text-xs text-muted">Loading...</p>
					) : comments.length === 0 ? (
						<p className="text-xs text-muted">No comments yet. Start the conversation.</p>
					) : (
						comments.map((comment) => (
							<div key={comment.id} className="rounded-lg bg-raised px-3 py-2 text-sm">
								<span className="label-micro text-muted">
									{comment.authorName} · {comment.authorRole} · {relativeTime(comment.createdAt)}
								</span>
								<p className="mt-0.5 whitespace-pre-wrap">{comment.body}</p>
								{(comment.profileId === me.profileId || me.role === "admin") ? (
									<button
										type="button"
										className="label-micro mt-1 text-danger underline"
										onClick={() => handleDelete(comment.id)}
										disabled={busy}
									>
										Delete
									</button>
								) : null}
							</div>
						))
					)}

					{error ? <p className="text-xs text-danger">{error}</p> : null}

					<form onSubmit={handleAdd} className="flex items-end gap-2">
						<textarea
							className="field min-h-11 flex-1 resize-none"
							rows={1}
							maxLength={COMMENT_MAX}
							placeholder="Write a comment..."
							value={draft}
							onChange={(event) => setDraft(event.target.value)}
						/>
						<button type="submit" className="cta shrink-0" disabled={busy || !draft.trim()}>
							Post
						</button>
					</form>
				</div>
			) : null}
		</div>
	);
}

export default function PostCard({ post, me }) {
	const [expanded, setExpanded] = useState(false);
	const [myReaction, setMyReaction] = useState(post.myReaction ?? null);
	const [reactions, setReactions] = useState(post.reactions ?? {});
	const [commentCount, setCommentCount] = useState(post.commentCount ?? 0);

	function handleReactionChange(nextReaction) {
		setReactions((current) => {
			const next = { ...current };
			if (myReaction && next[myReaction]) {
				next[myReaction] -= 1;
				if (next[myReaction] <= 0) delete next[myReaction];
			}
			if (nextReaction) next[nextReaction] = (next[nextReaction] ?? 0) + 1;
			return next;
		});
		setMyReaction(nextReaction);
	}

	const needsClamp = (post.description ?? "").length > 220;

	return (
		<article className="card">
			{/* author line */}
			<div className="flex items-center gap-3">
				<span className="flex h-10 w-10 items-center justify-center rounded-full bg-raised font-mono text-xs text-muted">
					{post.authorPhoto ? (
						// eslint-disable-next-line @next/next/no-img-element
						<img src={post.authorPhoto} alt="" className="h-10 w-10 rounded-full object-cover" />
					) : (
						(post.authorName ?? "?").slice(0, 2).toUpperCase()
					)}
				</span>
				<div className="min-w-0 flex-1">
					<p className="truncate text-sm font-medium">{post.authorName}</p>
					<p className="text-xs text-muted">
						{relativeTime(post.createdAt)}
						{post.updatedAt ? " · edited" : ""}
					</p>
				</div>
				{post.folderName ? (
					<span className="pill bg-raised text-muted">{post.folderName}</span>
				) : null}
			</div>

			{/* the image (session-checked route, lazy) */}
			{post.imagePath ? (
				<div className="mt-3 overflow-hidden rounded-lg border border-line bg-raised">
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={`/api/posts/image?path=${encodeURIComponent(post.imagePath)}`}
						alt={post.description ? post.description.slice(0, 80) : "Post image"}
						className="max-h-96 w-full object-cover"
						loading="lazy"
					/>
				</div>
			) : null}

			{/* the description */}
			{post.description ? (
				<p className={`mt-3 whitespace-pre-wrap text-sm ${!expanded && needsClamp ? "line-clamp-3" : ""}`}>
					{post.description}
				</p>
			) : null}
			{needsClamp ? (
				<button
					type="button"
					className="label-micro mt-1 text-muted underline"
					onClick={() => setExpanded((current) => !current)}
				>
					{expanded ? "less" : "more"}
				</button>
			) : null}

			{/* reactions + comments */}
			<div className="mt-3 border-t border-soft pt-3">
				<div className="flex items-center justify-between">
					<ReactionBar
						postId={post.id}
						reactions={reactions}
						myReaction={myReaction}
						onChanged={handleReactionChange}
					/>
					<span className="text-xs text-muted">
						{commentCount} comment{commentCount === 1 ? "" : "s"}
					</span>
				</div>
				<CommentSection postId={post.id} me={me} onCountChange={(delta) => setCommentCount((c) => c + delta)} />
			</div>
		</article>
	);
}
