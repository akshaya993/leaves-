import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { COMMENT_MAX, COMMENTS_PAGE } from "@/lib/postConstants";
import {
	addComment,
	deleteComment,
	getPostInBranch,
	listComments,
} from "@/lib/repos/postRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/posts/[id]/comments           - the post's comments, oldest first,
 *                                          keyset by id (?after= loads more)
 * POST /api/posts/[id]/comments          { body } - write one (any signed-in role)
 * DELETE /api/posts/[id]/comments?commentId= - the author or any admin removes it
 *
 * The post must live in the caller's branch; the comment must live under that
 * post. A mismatch anywhere is a 404 - we never confirm what we can't touch.
 */
export async function GET(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}
		await getPostInBranch(postId, user.branchId);

		const rawAfter = new URL(request.url).searchParams.get("after");
		if (rawAfter !== null && !/^\d+$/.test(rawAfter)) {
			return Response.json({ ok: false, error: "Invalid cursor" }, { status: 400 });
		}

		const comments = await listComments(postId, {
			after: rawAfter === null ? null : Number(rawAfter),
			limit: COMMENTS_PAGE,
		});
		const nextCursor = comments.length === COMMENTS_PAGE ? comments[comments.length - 1].id : null;
		return Response.json({ ok: true, data: { comments, nextCursor } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

export async function POST(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}
		await getPostInBranch(postId, user.branchId);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const text = String(body?.body ?? "").trim();
		if (!text || text.length > COMMENT_MAX) {
			return Response.json(
				{ ok: false, error: `Write a comment (up to ${COMMENT_MAX} characters)` },
				{ status: 400 }
			);
		}

		const created = await addComment({ postId, profileId: user.profileId, body: text });
		return Response.json({ ok: true, data: created });
	} catch (err) {
		return handleError(err, "POST");
	}
}

export async function DELETE(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}

		const commentId = Number(new URL(request.url).searchParams.get("commentId"));
		if (!Number.isInteger(commentId) || commentId <= 0) {
			return Response.json({ ok: false, error: "A valid commentId is required" }, { status: 400 });
		}

		const result = await deleteComment({
			commentId,
			postId,
			profileId: user.profileId,
			role: user.role,
			branchId: user.branchId,
		});
		return Response.json({ ok: true, data: result });
	} catch (err) {
		return handleError(err, "DELETE");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "PostError") {
		return Response.json({ ok: false, error: err.message }, { status: err.status });
	}
	console.error(`[api/posts/[id]/comments] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
