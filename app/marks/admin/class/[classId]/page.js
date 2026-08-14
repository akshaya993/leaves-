// Per-class drill-down: every student's total, percentage and pass/fail chip
// for one exam, with an All | Passed | Failed toggle. The toggle is a set of
// links (the URL carries the filter), so the server does the filtering and no
// client JS is needed.
//
// Read-only by locked decision: admins analyse here; marks are edited by
// teachers in their own flow, and any exceptional admin fix happens at the
// data level with an audit trail - never through a UI.

import BackLink from "@/components/BackLink";
import Link from "next/link";

import { requireActiveSession } from "@/lib/guard";
import { formatScore } from "@/lib/marksConstants";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import { getClassStudents, listExams } from "@/lib/repos/marksRepo";

export const metadata = { title: "Class Results | Greenwood School" };

const FILTERS = [
	{ value: "all", label: "All" },
	{ value: "passed", label: "Passed" },
	{ value: "failed", label: "Failed" },
];

const CHIP_STYLES = {
	passed: "bg-ok-soft text-ok",
	failed: "bg-danger-soft text-danger",
	not_entered: "bg-raised text-muted",
};

export default async function AdminClassMarksPage({ params, searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: params and searchParams arrive as Promises.
	const { classId: classIdRaw } = await params;
	const sp = await searchParams;
	const classId = Number(classIdRaw);
	const examId = Number(sp?.examId);
	const filter = FILTERS.some((f) => f.value === sp?.status) ? sp.status : "all";

	if (!Number.isInteger(classId) || classId <= 0 || !Number.isInteger(examId) || examId <= 0) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/marks/admin" />
				<div className="card mt-8">
					<p className="text-sm">Pick a class from the analytics dashboard first.</p>
				</div>
			</div>
		);
	}

	const [students, classes, exams] = await Promise.all([
		getClassStudents(classId, examId),
		listClassesByBranch(session.branchId),
		listExams(session.branchId),
	]);
	const thisClass = classes.find((c) => Number(c.id) === classId);
	const thisExam = exams.find((exam) => exam.examId === examId);

	const visible =
		filter === "all" ? students : students.filter((row) => row.status === filter);

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href={`/marks/admin?examId=${examId}`} />
			<p className="label-micro mt-2 text-muted">PORTAL / MARKS / CLASS</p>
			<h1 className="mt-3 text-3xl">
				Class {thisClass?.class_number} {thisClass?.section}
			</h1>
			<p className="mt-1 text-sm text-muted">{thisExam?.examName}</p>

			<div className="mt-4 flex gap-2">
				{FILTERS.map((f) => (
					<Link
						key={f.value}
						href={`/marks/admin/class/${classId}?examId=${examId}&status=${f.value}`}
						className={`pill min-h-11 px-4 py-2 ${
							filter === f.value ? "bg-cta text-cta-text" : "bg-raised text-muted"
						}`}
					>
						{f.label}
					</Link>
				))}
			</div>

			<div className="card mt-4 overflow-x-auto">
				{visible.length === 0 ? (
					<p className="text-sm text-muted">No students in this view.</p>
				) : (
					<table className="w-full text-sm">
						<thead>
							<tr className="border-b border-soft text-left">
								<th className="label-micro py-2 pr-3">Roll</th>
								<th className="label-micro py-2 pr-3">Student</th>
								<th className="label-micro py-2 pr-3">Total</th>
								<th className="label-micro py-2 pr-3">%</th>
								<th className="label-micro py-2">Status</th>
							</tr>
						</thead>
						<tbody>
							{visible.map((row) => (
								<tr key={row.studentId} className="border-b border-soft">
									<td className="py-3 pr-3 text-muted">{row.rollNumber}</td>
									<td className="py-3 pr-3">{row.fullName}</td>
									<td className="py-3 pr-3">
										{row.enteredCount === 0 ? (
											<span className="text-muted">Not updated yet</span>
										) : (
											`${formatScore(row.totalScore)} / ${formatScore(row.totalMax)}`
										)}
									</td>
									<td className="py-3 pr-3">
										{row.percentage === null ? "-" : `${row.percentage}%`}
									</td>
									<td className="py-3">
										<span className={`pill ${CHIP_STYLES[row.status]}`}>
											{row.status === "not_entered" ? "No marks" : row.status}
										</span>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>
		</div>
	);
}
