"use client";

// The feed's client wrapper: owns the post list, the folder filter, and
// infinite scroll (a "Load more" button - reliable on every phone, no
// fragile intersection-observer gymnastics). The page shell (server) hands
// the first page + the folders, so the feed renders instantly.

import { useState } from "react";

import FolderBar from "@/components/posts/FolderBar";
import PostCard from "@/components/posts/PostCard";

export default function PostsFeed({ initialPosts, initialCursor, folders, me }) {
	const [posts, setPosts] = useState(initialPosts);
	const [cursor, setCursor] = useState(initialCursor);
	const [activeFolderId, setActiveFolderId] = useState(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");

	async function fetchFeed(folderId, before) {
		const params = new URLSearchParams();
		if (folderId !== null) params.set("folder_id", String(folderId));
		if (before !== null) params.set("before", String(before));
		const response = await fetch(`/api/posts?${params}`);
		const result = await response.json();
		if (!response.ok || !result.ok) {
			throw new Error(result.error || "Could not load the feed.");
		}
		return result.data;
	}

	async function handleSelectFolder(folderId) {
		setActiveFolderId(folderId);
		setLoading(true);
		setError("");
		try {
			const data = await fetchFeed(folderId, null);
			setPosts(data.posts);
			setCursor(data.nextCursor);
		} catch (err) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	}

	async function handleLoadMore() {
		if (cursor === null || loading) return;
		setLoading(true);
		setError("");
		try {
			const data = await fetchFeed(activeFolderId, cursor);
			setPosts((current) => [...current, ...data.posts]);
			setCursor(data.nextCursor);
		} catch (err) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	}

	async function handleRefresh() {
		setLoading(true);
		setError("");
		try {
			const data = await fetchFeed(activeFolderId, null);
			setPosts(data.posts);
			setCursor(data.nextCursor);
		} catch (err) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0 flex-1">
					<FolderBar folders={folders} activeFolderId={activeFolderId} onSelect={handleSelectFolder} />
				</div>
				<button
					type="button"
					className="icon-button shrink-0"
					onClick={handleRefresh}
					disabled={loading}
					aria-label="Refresh"
					title="Refresh"
				>
					⟳
				</button>
			</div>

			{error ? <p className="text-sm text-danger">{error}</p> : null}

			{loading && posts.length === 0 ? (
				<div className="card">
					<p className="text-sm text-muted">Loading posts...</p>
				</div>
			) : posts.length === 0 ? (
				<div className="card">
					<p className="text-sm text-muted">No posts yet.</p>
				</div>
			) : (
				posts.map((post) => <PostCard key={post.id} post={post} me={me} />)
			)}

			{cursor !== null ? (
				<button
					type="button"
					className="pill mx-auto min-h-11 bg-raised px-6 py-2 text-muted"
					onClick={handleLoadMore}
					disabled={loading}
				>
					{loading ? "Loading..." : "Load older posts"}
				</button>
			) : null}
		</div>
	);
}
