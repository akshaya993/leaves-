import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { readPostImage } from "@/lib/uploads";

export const dynamic = "force-dynamic";

/**
 * GET /api/posts/image?path=<year>/<month>/<file>.webp
 * Serves ONE post image. The files live OUTSIDE public/ on purpose (the
 * owner's locked choice): nothing reaches the disk bytes without a signed-in
 * session. Any role may view - this is the school's shared board - but a
 * signed-out stranger with the link gets a 401, not a photo of a child.
 */
export async function GET(request) {
	try {
		await requireActiveApiSession(request);

		const storedPath = new URL(request.url).searchParams.get("path") ?? "";
		const { buffer, contentType } = await readPostImage(storedPath);

		return new Response(new Uint8Array(buffer), {
			headers: {
				"Content-Type": contentType,
				// Private to signed-in browsers; a shared cache must never hold it.
				"Cache-Control": "private, max-age=86400",
			},
		});
	} catch (err) {
		if (err.name === "AuthError" || err.name === "UploadError") {
			return Response.json({ ok: false, error: err.message }, { status: err.status });
		}
		console.error("[api/posts/image] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
