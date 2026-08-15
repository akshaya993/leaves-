"use client";

// The admin's post composer: image uploader (drag-and-drop + picker, client
// preview, 8 MB reject), description with counter, folder dropdown with an
// inline "+ New folder" creator, and a real upload progress bar (uploads go
// through XMLHttpRequest because fetch reports no upload progress - the bar
// is the reason XHR is here at all).

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { DESCRIPTION_MAX, IMAGE_MAX_BYTES } from "@/lib/postConstants";

export default function PostComposer({ folders, onPosted }) {
	const router = useRouter();
	const [description, setDescription] = useState("");
	const [folderId, setFolderId] = useState("");
	const [newFolderMode, setNewFolderMode] = useState(false);
	const [newFolderName, setNewFolderName] = useState("");
	const [localFolders, setLocalFolders] = useState(folders);
	const [file, setFile] = useState(null);
	const [previewUrl, setPreviewUrl] = useState(null);
	const [progress, setProgress] = useState(null); // 0..100 while uploading
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");
	const fileInputRef = useRef(null);

	function pickFile(picked) {
		setError("");
		if (!picked) return;
		const okTypes = ["image/jpeg", "image/png", "image/webp"];
		if (!okTypes.includes(picked.type)) {
			setError("Only JPEG, PNG or WebP images are allowed.");
			return;
		}
		if (picked.size > IMAGE_MAX_BYTES) {
			setError(`That image is too large (8 MB maximum).`);
			return;
		}
		setFile(picked);
		setPreviewUrl((old) => {
			if (old) URL.revokeObjectURL(old);
			return URL.createObjectURL(picked);
		});
	}

	function removeFile() {
		setFile(null);
		if (previewUrl) URL.revokeObjectURL(previewUrl);
		setPreviewUrl(null);
		if (fileInputRef.current) fileInputRef.current.value = "";
	}

	async function handleNewFolder() {
		const name = newFolderName.trim();
		if (!name || busy) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/posts/folders", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ name }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not create the folder.");
				return;
			}
			const created = { id: result.data.id, name, postCount: 0 };
			setLocalFolders((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
			setFolderId(String(created.id));
			setNewFolderMode(false);
			setNewFolderName("");
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	function handlePublish() {
		if (busy) return;
		setError("");
		setSuccess("");
		if (!description.trim() && !file) {
			setError("A post needs a description or an image.");
			return;
		}

		const form = new FormData();
		form.set("description", description.trim());
		if (folderId) form.set("folderId", folderId);
		if (file) form.set("image", file);

		setBusy(true);
		setProgress(0);

		// XHR, not fetch: only XHR reports UPLOAD progress (fetch can't).
		const xhr = new XMLHttpRequest();
		xhr.open("POST", "/api/posts");
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
		};
		xhr.onload = () => {
			setBusy(false);
			setProgress(null);
			try {
				const result = JSON.parse(xhr.responseText);
				if (xhr.status >= 200 && xhr.status < 300 && result.ok) {
					setSuccess("Published to the feed.");
					setDescription("");
					setFolderId("");
					removeFile();
					onPosted?.();
					router.refresh();
				} else {
					setError(result.error || "Could not publish. Please try again.");
				}
			} catch {
				setError("Could not read the server's answer.");
			}
		};
		xhr.onerror = () => {
			setBusy(false);
			setProgress(null);
			setError("Could not reach the server. Nothing was posted.");
		};
		xhr.send(form);
	}

	return (
		<div className="card">
			<p className="label-micro text-muted">NEW POST</p>

			{/* image uploader */}
			<div
				className="mt-4 rounded-lg border border-dashed border-line p-4 text-center"
				onDragOver={(event) => event.preventDefault()}
				onDrop={(event) => {
					event.preventDefault();
					pickFile(event.dataTransfer.files?.[0] ?? null);
				}}
			>
				{previewUrl ? (
					<div className="flex flex-col items-center gap-2">
						{/* eslint-disable-next-line @next/next/no-img-element */}
						<img src={previewUrl} alt="Preview" className="max-h-56 rounded-lg" />
						<p className="text-xs text-muted">
							{file?.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
						</p>
						<button type="button" className="pill bg-danger-soft px-3 py-1 text-danger" onClick={removeFile}>
							Remove image
						</button>
					</div>
				) : (
					<button
						type="button"
						className="w-full py-6 text-sm text-muted"
						onClick={() => fileInputRef.current?.click()}
					>
						Drag a photo here, or tap to pick one (JPEG / PNG / WebP, up to 8 MB)
					</button>
				)}
				<input
					ref={fileInputRef}
					type="file"
					accept="image/jpeg,image/png,image/webp"
					className="hidden"
					onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
				/>
			</div>

			{/* description */}
			<div className="mt-4">
				<label htmlFor="post-desc" className="label-micro mb-1 block text-muted">Description</label>
				<textarea
					id="post-desc"
					className="field resize-y"
					rows={3}
					maxLength={DESCRIPTION_MAX}
					placeholder="What's happening at school?"
					value={description}
					onChange={(event) => setDescription(event.target.value)}
				/>
				<span className={`label-micro mt-1 block text-right ${description.length > DESCRIPTION_MAX - 100 ? "text-warn" : ""}`}>
					{description.length} / {DESCRIPTION_MAX}
				</span>
			</div>

			{/* folder */}
			<div className="mt-2">
				<label htmlFor="post-folder" className="label-micro mb-1 block text-muted">Folder</label>
				<div className="flex gap-2">
					<select
						id="post-folder"
						className="field min-w-0 flex-1"
						value={folderId}
						onChange={(event) => setFolderId(event.target.value)}
					>
						<option value="">Uncategorized</option>
						{localFolders.map((folder) => (
							<option key={folder.id} value={folder.id}>
								{folder.name}
							</option>
						))}
					</select>
					<button
						type="button"
						className="pill shrink-0 bg-raised px-3 py-2 text-muted"
						onClick={() => setNewFolderMode((current) => !current)}
					>
						+ New folder
					</button>
				</div>
				{newFolderMode ? (
					<div className="mt-2 flex gap-2">
						<input
							type="text"
							className="field min-w-0 flex-1"
							placeholder="Folder name (e.g. Sports Day 2026)"
							maxLength={60}
							value={newFolderName}
							onChange={(event) => setNewFolderName(event.target.value)}
						/>
						<button type="button" className="cta shrink-0" onClick={handleNewFolder} disabled={busy || !newFolderName.trim()}>
							Create
						</button>
					</div>
				) : null}
			</div>

			{/* progress + publish */}
			{progress !== null ? (
				<div className="mt-4">
					<div className="h-2 w-full rounded-full bg-raised">
						<div className="h-2 rounded-full bg-cta transition-all duration-150" style={{ width: `${progress}%` }} />
					</div>
					<p className="label-micro mt-1 text-muted">Uploading... {progress}%</p>
				</div>
			) : null}

			{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
			{success ? <p className="mt-3 text-sm text-ok">{success}</p> : null}

			<button
				type="button"
				className="cta mt-4 w-full"
				onClick={handlePublish}
				disabled={busy || (!description.trim() && !file)}
			>
				{busy ? "Publishing..." : "Publish post"}
			</button>
		</div>
	);
}
