// The teacher's timetable: today first (a clean card list, free periods
// included), one tap to the full week. Read-only - timetable changes come
// from the admin's builder, and a fresh publish notifies this teacher.

import BackLink from "@/components/BackLink";
import TimetableView from "@/components/timetable/TimetableView";
import { requireActiveSession } from "@/lib/guard";
import { getTeacherWeek } from "@/lib/repos/timetableRepo";

export const metadata = { title: "My Timetable | Greenwood School" };

export default async function TeacherTimetablePage() {
	const { session } = await requireActiveSession();

	// Server components may READ via repos; this is a read.
	const slots = await getTeacherWeek(session.profileId);

	return (
		<div className="mx-auto w-full max-w-4xl px-4 py-8">
			<BackLink href="/teacher" />
			<p className="label-micro mt-2 text-muted">PORTAL / TIMETABLE</p>
			<h1 className="mt-3 text-3xl">My Timetable</h1>
			<p className="mt-1 text-sm text-muted">
				Your week across every class you teach. Updates arrive by notification
				when the office publishes a change.
			</p>

			<div className="mt-6">
				<TimetableView mode="teacher" slots={slots} />
			</div>
		</div>
	);
}
