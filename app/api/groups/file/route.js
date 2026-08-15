import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { readChatAttachment } from "@/lib/chatUploads";
import { getGroupIfMember } from "@/lib/repos/groupRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/groups/file?path=<groupId>/<uuid>.<ext>
 * Serves ONE chat attachment. The files live outside public/ on purpose:
 * nothing reaches the disk bytes without (a) a signed-in session and (b)
 * membership in the group that owns the file. A forwarded link is useless to
 * a non-member.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin", "teacher", "parent"]);

		const storedPath = new URL(request.url).searchParams.get("path") ?? "";
		const groupId = Number(storedPath.split("/")[0]);
		if (!Number.isInteger(groupId) || groupId <= 0) {
			return Response.json({ ok: false, error: "Invalid file reference" }, { status: 400 });
		}

		// Membership first - never confirm a file exists to a non-member.
		await getGroupIfMember(groupId, user.profileId);

		const { buffer, contentType } = await readChatAttachment(storedPath);

		return new Response(new Uint8Array(buffer), {
			headers: {
				"Content-Type": contentType,
				// Private to the member's browser; shared caches must never hold it.
				"Cache-Control": "private, max-age=3600",
			},
		});
	} catch (err) {
		if (err.name === "AuthError" || err.name === "GroupError" || err.name === "UploadError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/groups/file] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
