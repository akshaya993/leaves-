import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import {
	ASSIGN_MAX,
	ASSIGN_MIN,
	LEAVE_TYPES,
} from "@/lib/leaveConstants";
import { createNotification } from "@/lib/notify";
import { assignLeaves, listStaffAccounts } from "@/lib/repos/leaveRepo";

export const dynamic = "force-dynamic";

/**
 * GET /api/leaves/assign
 * Admin only. The staff checklist behind the Assign Leaves modal: everyone in
 * the branch who holds a leave account, with current balances.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		const staff = await listStaffAccounts(user.branchId);
		return Response.json({ ok: true, data: { staff } });
	} catch (err) {
		return handleError(err, "GET");
	}
}

/**
 * POST /api/leaves/assign
 * Body: { profileIds: number[], amount: integer, leaveType: "casual"|"earned" }
 *
 * Admin only. ADDS amount days to the chosen bucket of every selected person
 * (a credit, never a reset). Branch scoping lives in the repo, so an id from
 * another branch is silently ignored rather than credited. Every person
 * actually updated gets a bell notification.
 */
export async function POST(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["admin"]);

		let body;
		try {
			body = await request.json();
		} catch {
			return Response.json(
				{ ok: false, error: "Invalid request body" },
				{ status: 400 }
			);
		}

		// De-duplicate and keep only positive whole numbers - anything else the
		// browser sent is dropped, not trusted.
		const profileIds = [
			...new Set(
				(Array.isArray(body.profileIds) ? body.profileIds : [])
					.map((value) => Number(value))
					.filter((value) => Number.isInteger(value) && value > 0)
			),
		];
		if (profileIds.length === 0) {
			return Response.json(
				{ ok: false, error: "Select at least one person" },
				{ status: 400 }
			);
		}

		const amount = Number(body.amount);
		if (!Number.isInteger(amount) || amount < ASSIGN_MIN || amount > ASSIGN_MAX) {
			return Response.json(
				{ ok: false, error: `Amount must be a whole number between ${ASSIGN_MIN} and ${ASSIGN_MAX}` },
				{ status: 400 }
			);
		}

		if (!LEAVE_TYPES.includes(body.leaveType)) {
			return Response.json(
				{ ok: false, error: "Pick a leave type (casual or earned)" },
				{ status: 400 }
			);
		}

		const updatedIds = await assignLeaves({
			branchId: user.branchId,
			profileIds,
			amount,
			leaveType: body.leaveType,
		});

		for (const profileId of updatedIds) {
			// priority "important": standard stays inside the bell; important is
			// what makes phones buzz. EVERY leaves event buzzes (owner's rule).
			await createNotification({
				branchId: user.branchId,
				title: "Leaves credited",
				body: `${amount} ${body.leaveType} leave(s) have been credited to your account.`,
				priority: "important",
				kind: "notice",
				source: "leaves",
				linkUrl: null,
				recipientProfileIds: [profileId],
			});
		}

		return Response.json({ ok: true, data: { updatedCount: updatedIds.length } });
	} catch (err) {
		return handleError(err, "POST");
	}
}

function handleError(err, where) {
	if (err.name === "AuthError" || err.name === "LeaveError" || err.name === "NotifyError") {
		return Response.json(
			{ ok: false, error: err.message },
			{ status: err.status }
		);
	}
	console.error(`[api/leaves/assign] ${where} failed:`, err);
	return Response.json(
		{ ok: false, error: "Something went wrong. Please try again." },
		{ status: 500 }
	);
}
