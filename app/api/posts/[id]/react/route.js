import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { REACTIONS } from "@/lib/postConstants";
import { clearReaction, getPostInBranch, setReaction } from "@/lib/repos/postRepo";

export const dynamic = "force-dynamic";

/**
 * PUT /api/posts/[id]/react   { reaction: "like"|"celebrate"|"heart"|null }
 * Any signed-in role. One reaction per person per post (the PK): a value
 * UPSERTS (switching is free), null clears. The post must belong to the
 * caller's branch - a foreign id is a 404, never a hint.
 */
export async function PUT(request, { params }) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent", "bus"]);

		// Next.js 16: params arrives as a Promise - always await it.
		const { id } = await params;
		const postId = Number(id);
		if (!Number.isInteger(postId) || postId <= 0) {
			return Response.json({ ok: false, error: "Invalid post id" }, { status: 400 });
		}

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
		}

		const reaction = body?.reaction ?? null;
		if (reaction !== null && !REACTIONS.includes(reaction)) {
			return Response.json({ ok: false, error: "Unknown reaction" }, { status: 400 });
		}

		await getPostInBranch(postId, user.branchId);

		const result = reaction === null
			? await clearReaction(postId, user.profileId)
			: await setReaction(postId, user.profileId, reaction);

		return Response.json({ ok: true, data: result });
	} catch (err) {
		if (err.name === "AuthError" || err.name === "PostError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/posts/[id]/react] PUT failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
