// The parent's timetable screen: the selected child's class grid, today
// first. The child selector is the same simple pattern as the marks page -
// listMyChildren is shared from the marks repo, and the Feature 11 global
// child switcher can replace the selector later without touching the data.

import Link from "next/link";

import BackLink from "@/components/BackLink";
import TimetableView from "@/components/timetable/TimetableView";
import { requireActiveSession } from "@/lib/guard";
import { listMyChildren } from "@/lib/repos/marksRepo";
import { getClassTimetable } from "@/lib/repos/timetableRepo";

export const metadata = { title: "Timetable | Greenwood School" };

export default async function ParentTimetablePage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const requestedStudentId = Number(sp?.studentId);

	const children = await listMyChildren(session.profileId);

	if (children.length === 0) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/parent" />
				<div className="card mt-8">
					<p className="text-sm text-muted">
						No active students are linked to this account. Please contact the office.
					</p>
				</div>
			</div>
		);
	}

	// Default to the first child; a requested id must be one of THEIR children
	// (the API enforces the same ownership rule).
	const selected =
		children.find((child) => child.studentId === requestedStudentId) ?? children[0];

	const timetable = await getClassTimetable(selected.classId, session.branchId);

	return (
		<div className="mx-auto w-full max-w-4xl px-4 py-8">
			<BackLink href="/parent" />
			<p className="label-micro mt-2 text-muted">PORTAL / TIMETABLE</p>
			<h1 className="mt-3 text-3xl">{selected.fullName}</h1>
			<p className="mt-1 text-sm text-muted">
				Class {selected.className} · this week&apos;s schedule
			</p>

			{children.length > 1 ? (
				<div className="mt-4 flex flex-wrap gap-2">
					{children.map((child) => (
						<Link
							key={child.studentId}
							href={`/timetable/parent?studentId=${child.studentId}`}
							className={`pill min-h-11 px-4 py-2 ${
								child.studentId === selected.studentId
									? "bg-cta text-cta-text"
									: "bg-raised text-muted"
							}`}
						>
							{child.fullName} ({child.className})
						</Link>
					))}
				</div>
			) : null}

			<div className="mt-6">
				{timetable ? (
					<TimetableView
						mode="class"
						slots={timetable.slots}
						timeLabels={timetable.timeLabels}
					/>
				) : (
					<div className="card">
						<p className="text-sm text-muted">No timetable published yet.</p>
					</div>
				)}
			</div>
		</div>
	);
}
