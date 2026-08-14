import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { currentAcademicYear } from "@/lib/marksConstants";
import { createNotification } from "@/lib/notify";
import { findAudienceProfileIds } from "@/lib/repos/notificationRepo";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import {
	gridCapacity,
	DAY_COUNT_OPTIONS,
} from "@/lib/timetableConstants";
import {
	findTeacherConflicts,
	getCoreSubjectIds,
	publishTimetable,
} from "@/lib/repos/timetableRepo";

export const dynamic = "force-dynamic";

/**
 * POST /api/timetable/publish
 * Admin only. The strict, server-side gatekeeper for the drag-and-drop
 * builder - the browser's counters are conveniences, never evidence.
 *
 * Body: { classId, timeLabels: string[], slots: [{dayOfWeek, periodIndex,
 *         teacherId}], quotas: [{teacherId, required}],
 *         structure: { periodsPerDay, dayCount } }
 *
 * In this exact order (cheap failures first, the write absolutely last):
 *   a. shape: valid class of this branch, slots non-empty, days and periods
 *      inside the structure, no duplicate (day, period) cells
 *   b. FULL GRID (owner's rule): every cell of the grid must be filled -
 *      slots.length must equal periodsPerDay x dayCount
 *   c. quota recount: each teacher's grid placements must equal their
 *      submitted "Total Classes Required", exactly
 *   d. subject derivation: every slot's subject is the teacher's CORE subject
 *      (staff_details), derived here - never trusted from the client
 *   e. cross-class conflict check: 409 with a human-readable list when any
 *      teacher is already published in another class at that day+period
 *   f. atomic publish (archive-and-replace) + notifications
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

		// ---- a. shape ----
		const classId = Number(body.classId);
		if (!Number.isInteger(classId) || classId <= 0) {
			return Response.json({ ok: false, error: "A valid classId is required" }, { status: 400 });
		}
		const classes = await listClassesByBranch(user.branchId);
		const thisClass = classes.find((row) => Number(row.id) === classId);
		if (!thisClass) {
			return Response.json({ ok: false, error: "That class is not in this branch" }, { status: 404 });
		}

		const structure = body.structure ?? {};
		const periodsPerDay = Number(structure.periodsPerDay);
		const dayCount = Number(structure.dayCount);
		if (!Number.isInteger(periodsPerDay) || periodsPerDay < 1 || periodsPerDay > 12) {
			return Response.json({ ok: false, error: "Invalid periodsPerDay in the structure" }, { status: 400 });
		}
		if (!DAY_COUNT_OPTIONS.includes(dayCount)) {
			return Response.json({ ok: false, error: "Invalid dayCount in the structure" }, { status: 400 });
		}
		const timeLabels = Array.isArray(body.timeLabels) ? body.timeLabels.map(String) : [];
		if (timeLabels.length !== periodsPerDay) {
			return Response.json(
				{ ok: false, error: `Exactly ${periodsPerDay} time labels are required` },
				{ status: 400 }
			);
		}

		const slots = Array.isArray(body.slots) ? body.slots : [];
		const seenCells = new Set();
		const cleanSlots = [];
		for (const raw of slots) {
			const dayOfWeek = Number(raw?.dayOfWeek);
			const periodIndex = Number(raw?.periodIndex);
			const teacherId = Number(raw?.teacherId);
			if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > dayCount) {
				return Response.json({ ok: false, error: "A slot has an invalid day" }, { status: 400 });
			}
			if (!Number.isInteger(periodIndex) || periodIndex < 1 || periodIndex > periodsPerDay) {
				return Response.json({ ok: false, error: "A slot has an invalid period" }, { status: 400 });
			}
			if (!Number.isInteger(teacherId) || teacherId <= 0) {
				return Response.json({ ok: false, error: "A slot has an invalid teacher" }, { status: 400 });
			}
			const cellKey = `${dayOfWeek}:${periodIndex}`;
			if (seenCells.has(cellKey)) {
				return Response.json(
					{ ok: false, error: "Two entries in the same cell - refresh and rebuild the grid" },
					{ status: 400 }
				);
			}
			seenCells.add(cellKey);
			cleanSlots.push({ dayOfWeek, periodIndex, teacherId });
		}

		// ---- b. full grid (strict rule) ----
		const capacity = gridCapacity(periodsPerDay, dayCount);
		if (cleanSlots.length !== capacity) {
			return Response.json(
				{ ok: false, error: `The grid is incomplete - ${cleanSlots.length} of ${capacity} slots filled` },
				{ status: 400 }
			);
		}

		// ---- c. quota recount (never trust the builder's counters) ----
		const quotas = Array.isArray(body.quotas) ? body.quotas : [];
		const quotaByTeacher = new Map();
		for (const raw of quotas) {
			const teacherId = Number(raw?.teacherId);
			const required = Number(raw?.required);
			if (!Number.isInteger(teacherId) || teacherId <= 0 || !Number.isInteger(required) || required < 1) {
				return Response.json({ ok: false, error: "Invalid quota list" }, { status: 400 });
			}
			quotaByTeacher.set(teacherId, required);
		}
		const placedByTeacher = new Map();
		for (const slot of cleanSlots) {
			placedByTeacher.set(slot.teacherId, (placedByTeacher.get(slot.teacherId) ?? 0) + 1);
		}
		for (const [teacherId, required] of quotaByTeacher) {
			const placed = placedByTeacher.get(teacherId) ?? 0;
			if (placed !== required) {
				return Response.json(
					{ ok: false, error: `Quota mismatch: a teacher was promised ${required} classes but the grid places them ${placed} time(s)` },
					{ status: 400 }
				);
			}
		}
		for (const teacherId of placedByTeacher.keys()) {
			if (!quotaByTeacher.has(teacherId)) {
				return Response.json(
					{ ok: false, error: "A teacher was placed who has no quota in this timetable" },
					{ status: 400 }
				);
			}
		}

		// ---- d. subject derivation (teacher's core subject, server-side) ----
		const coreSubjects = await getCoreSubjectIds([...placedByTeacher.keys()]);
		const slotsWithSubjects = [];
		for (const slot of cleanSlots) {
			const subjectId = coreSubjects.get(slot.teacherId);
			if (!subjectId) {
				return Response.json(
					{ ok: false, error: "A placed teacher has no core subject on their staff record - the office must set it first" },
					{ status: 400 }
				);
			}
			slotsWithSubjects.push({ ...slot, subjectId });
		}

		// ---- e. cross-class conflict check ----
		const academicYear = currentAcademicYear();
		const conflicts = await findTeacherConflicts({
			branchId: user.branchId,
			academicYear,
			excludeClassId: classId,
			slots: cleanSlots,
		});
		if (conflicts.length > 0) {
			return Response.json(
				{ ok: false, error: "Teacher conflicts found", conflicts },
				{ status: 409 }
			);
		}

		// ---- f. atomic publish ----
		const result = await publishTimetable({
			branchId: user.branchId,
			classId,
			academicYear,
			timeLabels,
			slots: slotsWithSubjects,
			publishedBy: user.profileId,
		});

		// ---- g. notify (bell + phone push, priority important) ----
		const classLabel = `Class ${thisClass.class_number} ${thisClass.section}`;
		const parentIds = await findAudienceProfileIds({
			branchId: user.branchId,
			audience: "classes",
			classIds: [classId],
			classAudience: "parents",
		});
		if (parentIds.length > 0) {
			await createNotification({
				branchId: user.branchId,
				title: "New timetable published",
				body: `${classLabel} timetable was updated. Tap to see the new schedule.`,
				priority: "important",
				kind: "notice",
				source: "timetable",
				linkUrl: "/timetable/parent",
				createdBy: user.profileId,
				recipientProfileIds: parentIds,
			});
		}
		const teacherIds = [...placedByTeacher.keys()];
		if (teacherIds.length > 0) {
			await createNotification({
				branchId: user.branchId,
				title: "New timetable published",
				body: `${classLabel} timetable was updated and you are on it. Tap to see your week.`,
				priority: "important",
				kind: "notice",
				source: "timetable",
				linkUrl: "/timetable/teacher",
				createdBy: user.profileId,
				recipientProfileIds: teacherIds,
			});
		}

		return Response.json({
			ok: true,
			data: {
				...result,
				notifiedParents: parentIds.length,
				notifiedTeachers: teacherIds.length,
			},
		});
	} catch (err) {
		if (err.name === "AuthError" || err.name === "TimetableError" || err.name === "NotifyError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/timetable/publish] POST failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
