// The admin's timetable builder: a server shell that loads the classes, the
// all-teacher roster (with core subjects) and the saved templates, and hands
// them to the client wizard. All writes happen through /api/timetable/*.
//
// Owner decisions baked in: the roster is EVERY teacher (no assignment
// relation), templates are named and reusable but always produce an EMPTY
// grid, and publishing is strict (full grid + exact quotas + no cross-class
// teacher conflict) with archive-and-replace history.

import BackLink from "@/components/BackLink";
import TimetableWizard from "@/components/timetable/TimetableWizard";
import { requireActiveSession } from "@/lib/guard";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import { listTeacherRoster, listTemplates } from "@/lib/repos/timetableRepo";

export const metadata = { title: "Timetable Builder | Greenwood School" };

export default async function AdminTimetablePage() {
	const { session } = await requireActiveSession();

	const [classes, roster, templates] = await Promise.all([
		listClassesByBranch(session.branchId),
		listTeacherRoster(session.branchId),
		listTemplates(session.branchId),
	]);

	return (
		<div className="mx-auto w-full max-w-6xl px-4 py-8">
			<BackLink href="/admin" />
			<p className="label-micro mt-2 text-muted">PORTAL / TIMETABLE / ADMIN</p>
			<h1 className="mt-3 text-3xl">Timetable Builder</h1>
			<p className="mt-1 text-sm text-muted">
				Build a class&apos;s week: pick the class, set each teacher&apos;s required
				classes, choose or create a grid, then drag teachers into slots.
				Publishing notifies the class&apos;s parents and every teacher on the grid,
				and archives the previous timetable.
			</p>

			<div className="mt-6">
				<TimetableWizard
					classes={classes}
					roster={roster}
					templates={templates}
				/>
			</div>
		</div>
	);
}
