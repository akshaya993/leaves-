"use client";

// The chat window: message bubbles, the pinned strip, reactions, attachments,
// the input bar, history paging and the 5-second poll.
//
// POLLING RULES (the BellMenu pattern): only while the tab is visible, only
// the OPEN group, keyset forward (?after=<lastId>) - a quiet tab costs the
// server nothing. Every GET also marks the group read server-side, which is
// what keeps the sidebar badge honest.
//
// SENDER LABELS (owner's rule): under each message you see WHO wrote it -
// name plus role, and for teachers their subject (Teacher · Mathematics).
//
// NO IN-CHAT NOTICES (owner's rule, 2026-08-15): announcements are pins from
// the broadcast composer. Old is_notice rows render as plain messages.

import { useEffect, useRef, useState } from "react";

import {
	EMOJI_OPTIONS,
	MESSAGE_MAX,
	POLL_MS,
	senderRoleLabel,
} from "@/lib/groupConstants";

function formatTime(isoString) {
	try {
		return new Date(isoString).toLocaleTimeString("en-IN", {
			hour: "numeric",
			minute: "2-digit",
		});
	} catch {
		return "";
	}
}

function Attachment({ imageUrl }) {
	const href = `/api/groups/file?path=${encodeURIComponent(imageUrl)}`;
	const isPdf = imageUrl.endsWith(".pdf");
	if (isPdf) {
		return (
			<a
				href={href}
				target="_blank"
				rel="noreferrer"
				className="mt-1 flex items-center gap-2 rounded-lg border border-line bg-page px-3 py-2 text-sm transition-colors duration-150 hover:bg-raised"
			>
				<span aria-hidden="true">📄</span>
				<span className="label-micro text-muted">PDF attachment - open</span>
			</a>
		);
	}
	return (
		<a href={href} target="_blank" rel="noreferrer" className="mt-1 block">
			{/* eslint-disable-next-line @next/next/no-img-element */}
			<img
				src={href}
				alt="Attachment"
				className="max-h-64 max-w-full rounded-lg border border-line"
				loading="lazy"
			/>
		</a>
	);
}

export default function ChatWindow({ group, me, onOpenMembers, onOpenDrawer, onActivity }) {
	const [messages, setMessages] = useState([]);
	const [pins, setPins] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [hasMore, setHasMore] = useState(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [text, setText] = useState("");
	const [file, setFile] = useState(null);
	const [sending, setSending] = useState(false);
	const [pickerFor, setPickerFor] = useState(null); // message id with an open emoji picker

	const lastIdRef = useRef(0);
	const bottomRef = useRef(null);
	const fileInputRef = useRef(null);

	// ---- initial load + the poll ----
	useEffect(() => {
		let cancelled = false;

		async function loadInitial() {
			try {
				const response = await fetch(`/api/groups/${group.id}/messages`);
				const result = await response.json();
				if (cancelled) return;
				if (!response.ok || !result.ok) {
					setError(result.error || "Could not load this group.");
					setLoading(false);
					return;
				}
				setMessages(result.data.messages);
				setHasMore(result.data.hasMore);
				setPins(result.data.pins ?? []);
				if (result.data.messages.length > 0) {
					lastIdRef.current = result.data.messages[result.data.messages.length - 1].id;
				}
				setLoading(false);
				setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "instant" }), 0);
			} catch {
				if (!cancelled) {
					setError("Could not reach the server.");
					setLoading(false);
				}
			}
		}

		async function poll() {
			if (document.visibilityState !== "visible") return;
			if (lastIdRef.current === 0) return;
			try {
				const response = await fetch(
					`/api/groups/${group.id}/messages?after=${lastIdRef.current}`
				);
				const result = await response.json();
				if (!response.ok || !result.ok || cancelled) return;
				const fresh = result.data.messages;
				if (fresh.length > 0) {
					lastIdRef.current = fresh[fresh.length - 1].id;
					setMessages((current) => [...current, ...fresh]);
					setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 0);
					onActivity(); // keep the sidebar's badges/previews honest
				}
			} catch {
				// A failed poll is silent - the next tick retries.
			}
		}

		// The zero-timeout defers the state reset + first load out of the
		// effect's synchronous body - React's lint rules forbid calling setState
		// directly inside an effect. The interval itself is a subscription and
		// is allowed in the body.
		const boot = setTimeout(() => {
			setLoading(true);
			setError("");
			setMessages([]);
			lastIdRef.current = 0;
			loadInitial();
		}, 0);
		const timer = setInterval(poll, POLL_MS);
		return () => {
			cancelled = true;
			clearTimeout(boot);
			clearInterval(timer);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [group.id]);

	async function loadOlder() {
		if (loadingOlder || messages.length === 0) return;
		setLoadingOlder(true);
		try {
			const response = await fetch(
				`/api/groups/${group.id}/messages?before=${messages[0].id}`
			);
			const result = await response.json();
			if (response.ok && result.ok) {
				setMessages((current) => [...result.data.messages, ...current]);
				setHasMore(result.data.hasMore);
			}
		} finally {
			setLoadingOlder(false);
		}
	}

	async function handleSend(event) {
		event?.preventDefault();
		const content = text.trim();
		if ((!content && !file) || sending) return;

		setSending(true);
		setError("");
		try {
			let response;
			if (file) {
				const form = new FormData();
				form.set("content", content);
				form.set("attachment", file);
				response = await fetch(`/api/groups/${group.id}/messages`, {
					method: "POST",
					body: form,
				});
			} else {
				response = await fetch(`/api/groups/${group.id}/messages`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ content }),
				});
			}
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not send. Please try again.");
				return;
			}
			setText("");
			setFile(null);
			if (fileInputRef.current) fileInputRef.current.value = "";

			// Pull the just-sent message (and anything racing) into view now.
			const freshResponse = await fetch(
				`/api/groups/${group.id}/messages?after=${lastIdRef.current}`
			);
			const freshResult = await freshResponse.json();
			if (freshResponse.ok && freshResult.ok && freshResult.data.messages.length > 0) {
				const fresh = freshResult.data.messages;
				lastIdRef.current = fresh[fresh.length - 1].id;
				setMessages((current) => [...current, ...fresh]);
				setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 0);
			}
			onActivity();
		} catch {
			setError("Could not reach the server. Your message was not sent.");
		} finally {
			setSending(false);
		}
	}

	async function handleReact(messageId, emoji) {
		setPickerFor(null);
		const response = await fetch(`/api/groups/${group.id}/react`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ messageId, emoji }),
		});
		const result = await response.json();
		if (!response.ok || !result.ok) return;

		// Update the bubble in place - the toggle's outcome plus my own id is
		// enough to redraw my reaction without a refetch.
		setMessages((current) =>
			current.map((message) => {
				if (message.id !== messageId) return message;
				const mine = message.reactions.filter(
					(reaction) => reaction.profileId !== me.profileId
				);
				if (result.data.reacted) {
					return {
						...message,
						reactions: [...mine, { emoji, profileId: me.profileId, fullName: "You" }],
					};
				}
				return { ...message, reactions: mine };
			})
		);
	}

	async function handleUnpin(messageId) {
		const sure = window.confirm("Remove this pin? The message stays in the chat.");
		if (!sure) return;
		const response = await fetch(`/api/groups/${group.id}/pin?messageId=${messageId}`, {
			method: "DELETE",
		});
		const result = await response.json();
		if (response.ok && result.ok) {
			setPins((current) => current.filter((pin) => pin.id !== messageId));
		} else {
			setError(result.error || "Could not remove the pin.");
		}
	}

	return (
		<div className="flex h-full flex-col">
			{/* header */}
			<div className="flex items-center justify-between border-b border-line px-3 py-3">
				<span className="flex min-w-0 items-center gap-2">
					<button
						type="button"
						className="icon-button md:hidden"
						onClick={onOpenDrawer}
						aria-label="Open groups"
					>
						☰
					</button>
					<span className="min-w-0">
						<span className="block truncate font-medium">{group.name}</span>
						<span className="label-micro text-muted">
							{group.type === "direct" ? "direct chat" : group.type === "staff" ? "staff group" : "class group"}
						</span>
					</span>
				</span>
				<button
					type="button"
					className="pill min-h-11 bg-raised px-4 py-2 text-muted"
					onClick={onOpenMembers}
				>
					Members
				</button>
			</div>

			{/* messages */}
			<div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
				{/* the pinned strip - announcements from the broadcast composer live
				    here until they expire or the creator/admin removes them */}
				{pins.length > 0 ? (
					<div className="mb-4 flex flex-col gap-2">
						{pins.map((pin) => (
							<div
								key={pin.id}
								className="rounded-lg border border-warn bg-warn-soft px-4 py-3"
							>
								<div className="flex items-start justify-between gap-2">
									<p className="label-micro text-warn">📌 PINNED</p>
									{(me.role === "admin" || pin.senderId === me.profileId) ? (
										<button
											type="button"
											className="label-micro text-muted underline"
											onClick={() => handleUnpin(pin.id)}
										>
											Remove pin
										</button>
									) : null}
								</div>
								<p className="mt-1 text-sm whitespace-pre-wrap">{pin.content}</p>
								<p className="mt-1 text-xs text-muted">
									{pin.senderName} · pinned until{" "}
									{new Date(pin.pinnedUntil).toLocaleDateString("en-IN", {
										day: "numeric",
										month: "short",
										year: "numeric",
									})}
								</p>
							</div>
						))}
					</div>
				) : null}

				{hasMore ? (
					<button
						type="button"
						onClick={loadOlder}
						disabled={loadingOlder}
						className="label-micro mx-auto mb-3 block text-muted underline"
					>
						{loadingOlder ? "Loading..." : "Load earlier messages"}
					</button>
				) : null}

				{loading ? (
					<p className="py-8 text-center text-sm text-muted">Loading...</p>
				) : error && messages.length === 0 ? (
					<p className="py-8 text-center text-sm text-danger">{error}</p>
				) : messages.length === 0 ? (
					<p className="py-8 text-center text-sm text-muted">
						No messages yet. Say hello.
					</p>
				) : (
					messages.map((message) => {
						const mine = message.senderId === me.profileId;

						return (
							<div key={message.id} className={`mb-3 flex ${mine ? "justify-end" : "justify-start"}`}>
								<div className={`max-w-[80%] rounded-xl border border-line px-3 py-2 ${
									mine ? "bg-raised" : "bg-surface"
								}`}>
									{!mine ? (
										<p className="label-micro text-muted">
											{message.senderName} · {senderRoleLabel(message.senderRole, message.senderSubject)}
										</p>
									) : null}
									{message.content ? (
										<p className="mt-0.5 text-sm whitespace-pre-wrap">{message.content}</p>
									) : null}
									{message.imageUrl ? <Attachment imageUrl={message.imageUrl} /> : null}

									<div className="mt-1 flex items-center justify-between gap-2">
										<span className="text-[10px] text-muted">{formatTime(message.createdAt)}</span>
										{/* A plain text trigger - an emoji icon here read as if a
										    reaction was attached to the message (owner bug report). */}
										<button
											type="button"
											className="label-micro text-muted underline"
											onClick={() => setPickerFor(pickerFor === message.id ? null : message.id)}
										>
											React
										</button>
									</div>

									{message.reactions.length > 0 ? (
										<div className="mt-1 flex flex-wrap gap-1">
											{Object.entries(
												message.reactions.reduce((acc, reaction) => {
													acc[reaction.emoji] = (acc[reaction.emoji] ?? 0) + 1;
													return acc;
												}, {})
											).map(([emoji, count]) => (
												<button
													key={emoji}
													type="button"
													onClick={() => handleReact(message.id, emoji)}
													className={`pill px-2 py-0.5 text-xs ${
														message.reactions.some(
															(reaction) => reaction.emoji === emoji && reaction.profileId === me.profileId
														)
															? "bg-ok-soft text-ok"
															: "bg-raised text-muted"
													}`}
												>
													{emoji} {count}
												</button>
											))}
										</div>
									) : null}

									{pickerFor === message.id ? (
										<div className="mt-1 flex gap-1 rounded-lg border border-line bg-page p-1">
											{EMOJI_OPTIONS.map((emoji) => (
												<button
													key={emoji}
													type="button"
													className="rounded px-2 py-1 text-lg hover:bg-raised"
													onClick={() => handleReact(message.id, emoji)}
												>
													{emoji}
												</button>
											))}
										</div>
									) : null}
								</div>
							</div>
						);
					})
				)}
				<div ref={bottomRef} />
			</div>

			{/* input bar - only where the member may post */}
			{group.canMessage ? (
				<form onSubmit={handleSend} className="border-t border-line p-3">
					{file ? (
						<p className="mb-2 flex items-center gap-2 text-xs text-muted">
							📎 {file.name}
							<button
								type="button"
								className="text-danger underline"
								onClick={() => {
									setFile(null);
									if (fileInputRef.current) fileInputRef.current.value = "";
								}}
							>
								remove
							</button>
						</p>
					) : null}
					{error ? <p className="mb-2 text-xs text-danger">{error}</p> : null}
					<div className="flex items-end gap-2">
						<button
							type="button"
							className="icon-button shrink-0"
							aria-label="Attach a file"
							onClick={() => fileInputRef.current?.click()}
						>
							📎
						</button>
						<input
							ref={fileInputRef}
							type="file"
							accept="image/jpeg,image/png,image/webp,application/pdf"
							className="hidden"
							onChange={(event) => setFile(event.target.files?.[0] ?? null)}
						/>
						<textarea
							className="field min-h-11 flex-1 resize-none"
							rows={1}
							maxLength={MESSAGE_MAX}
							placeholder={group.type === "direct" ? "Message..." : `Message ${group.name}...`}
							value={text}
							onChange={(event) => setText(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && !event.shiftKey) {
									event.preventDefault();
									handleSend();
								}
							}}
						/>
						<button type="submit" className="cta shrink-0" disabled={sending || (!text.trim() && !file)}>
							{sending ? "..." : "Send"}
						</button>
					</div>
				</form>
			) : (
				<p className="border-t border-line px-3 py-3 text-center text-xs text-muted">
					You can read this group, but only staff can post here.
				</p>
			)}
		</div>
	);
}
