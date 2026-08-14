// The admin's marks analytics dashboard. Strictly viewing - no marks editing
// here, by locked decision (admin overrides, if ever needed, happen at the
// data level and are audited as marks.override).
//
// Filters are a plain GET form (the URL carries examId/classId) - no client
// JS for filtering, and the filtered view is shareable as a link.
//
// Sections: summary cards -> per-class table (tap through to the class
// drill-down) -> failures list (per class, expandable) -> subject analysis
// (when a class is picked) -> a disabled "Ask AI" placeholder (wired to
// lib/ai.js when feature 03 builds it).

import Link from "next/link";

import BackLink from "@/components/BackLink";
import SubjectBarChart from "@/components/marks/SubjectBarChart";
import { requireActiveSession } from "@/lib/guard";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import {
	getFailureLists,
	getSchoolAnalytics,
	getSubjectAnalysis,
	listExams,
} from "@/lib/repos/marksRepo";

export const metadata = { title: "Marks Analytics | Greenwood School" };

export default async function AdminMarksPage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const examId = Number(sp?.examId);
	const classId = Number(sp?.classId);
	const hasExam = Number.isInteger(examId) && examId > 0;
	const hasClass = Number.isInteger(classId) && classId > 0;

	const [exams, classes] = await Promise.all([
		listExams(session.branchId),
		listClassesByBranch(session.branchId),
	]);

	const [summary, failures, subjects] = hasExam
		? await Promise.all([
				getSchoolAnalytics(session.branchId, examId),
				getFailureLists(session.branchId, examId),
				hasClass ? getSubjectAnalysis(classId, examId) : Promise.resolve(null),
			])
		: [null, null, null];

	const selectedExam = exams.find((exam) => exam.examId === examId);

	return (
		<div className="mx-auto w-full max-w-5xl px-4 py-8">
			<BackLink href="/admin" />
			<p className="label-micro mt-2 text-muted">PORTAL / MARKS / ADMIN</p>
			<div className="mt-3 flex flex-wrap items-center justify-between gap-3">
				<h1 className="text-3xl">Marks Analytics</h1>
				<Link
					href="/marks/admin/exams"
					className="pill min-h-11 bg-raised px-4 py-2 text-muted"
				>
					Manage exams
				</Link>
			</div>

			{/* ---------- filters (plain GET form) ---------- */}
			<div className="card mt-6">
				<form method="GET" className="flex flex-wrap items-end gap-3">
					<div>
						<label htmlFor="examId" className="label-micro mb-1 block text-muted">Exam</label>
						<select id="examId" name="examId" className="field" defaultValue={hasExam ? String(examId) : ""}>
							<option value="" disabled>
								Select exam
							</option>
							{exams.map((exam) => (
								<option key={exam.examId} value={exam.examId}>
									{exam.examName} ({exam.academicYear})
								</option>
							))}
						</select>
					</div>
					<div>
						<label htmlFor="classId" className="label-micro mb-1 block text-muted">Class (for subject analysis)</label>
						<select id="classId" name="classId" className="field" defaultValue={hasClass ? String(classId) : ""}>
							<option value="">None</option>
							{classes.map((c) => (
								<option key={c.id} value={c.id}>
									{c.class_number} {c.section}
								</option>
							))}
						</select>
					</div>
					<button type="submit" className="cta">Apply</button>
				</form>
			</div>

			{!hasExam ? (
				<div className="card mt-6">
					<p className="text-sm text-muted">Pick an exam above to see its analytics.</p>
				</div>
			) : (
				<>
					{/* ---------- summary cards ---------- */}
					<div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div className="card border-l-[3px] border-l-ok">
							<p className="label-micro text-muted">Overall school percentage</p>
							<p className="mt-2 font-serif text-4xl">
								{summary.overallPercentage === null ? "n/a" : `${summary.overallPercentage}%`}
							</p>
							<p className="mt-1 text-xs text-muted">
								{summary.studentsWithMarks} student(s) with marks
							</p>
						</div>
						<div className="card border-l-[3px] border-l-warn">
							<p className="label-micro text-muted">Failed students</p>
							<p className="mt-2 font-serif text-4xl">
								{failures.reduce((sum, row) => sum + row.failedCount, 0)}
							</p>
							<p className="mt-1 text-xs text-muted">Below pass marks in at least one subject</p>
						</div>
						<div className="card">
							<p className="label-micro text-muted">Exam</p>
							<p className="mt-2 font-serif text-2xl">{selectedExam?.examName}</p>
							<p className="mt-1 text-xs text-muted">
								{selectedExam?.classCount} class(es) · {selectedExam?.hasMarks ? "marks entered" : "no marks yet"}
							</p>
						</div>
					</div>

					{/* ---------- per-class table ---------- */}
					<div className="card mt-6 overflow-x-auto">
						<p className="label-micro text-muted">CLASS-WISE AVERAGE</p>
						<table className="mt-3 w-full text-sm">
							<thead>
								<tr className="border-b border-soft text-left">
									<th className="label-micro py-2 pr-3">Class</th>
									<th className="label-micro py-2 pr-3">Strength</th>
									<th className="label-micro py-2 pr-3">With marks</th>
									<th className="label-micro py-2 pr-3">Average</th>
									<th className="label-micro py-2" />
								</tr>
							</thead>
							<tbody>
								{summary.classes.map((row) => (
									<tr key={row.classId} className="border-b border-soft">
										<td className="py-3 pr-3">{row.className}</td>
										<td className="py-3 pr-3 text-muted">{row.strength}</td>
										<td className="py-3 pr-3 text-muted">{row.studentsWithMarks}</td>
										<td className="py-3 pr-3">{row.percentage === null ? "n/a" : `${row.percentage}%`}</td>
										<td className="py-3 text-right">
											<Link href={`/marks/admin/class/${row.classId}?examId=${examId}`} className="label-micro text-muted underline">
												Students
											</Link>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>

					{/* ---------- failures list ---------- */}
					<div className="card mt-6">
						<p className="label-micro text-muted">FAILURES BY CLASS (10TH TO 1ST)</p>
						<div className="mt-3 flex flex-col gap-2">
							{failures.map((row) => (
								<details key={row.classId} className="rounded-lg border border-line">
									<summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 py-2 text-sm">
										<span>{row.className}</span>
										<span className={row.failedCount > 0 ? "text-danger" : "text-muted"}>
											{row.failedCount} ({row.failurePercentage}%)
										</span>
									</summary>
									{row.failedStudents.length > 0 ? (
										<ul className="border-t border-soft px-4 py-2">
											{row.failedStudents.map((student) => (
												<li key={student.studentId} className="flex items-center justify-between py-1 text-xs">
													<span>{student.rollNumber}. {student.fullName}</span>
													<span className="text-danger">{student.failedSubjects.join(", ")}</span>
												</li>
											))}
										</ul>
									) : null}
								</details>
							))}
						</div>
					</div>

					{/* ---------- subject analysis ---------- */}
					<div className="mt-6">
						{subjects === null ? (
							<div className="card">
								<p className="text-sm text-muted">
									Pick a class in the filter above to see the subject-wise average chart.
								</p>
							</div>
						) : (
							<SubjectBarChart
								title={`SUBJECT-WISE AVERAGE - CLASS ${classes.find((c) => Number(c.id) === classId)?.class_number ?? ""} ${classes.find((c) => Number(c.id) === classId)?.section ?? ""}`}
								rows={subjects.map((subject) => ({
									label: subject.subjectName,
									value: subject.percentage,
								}))}
							/>
						)}
					</div>

					{/* ---------- Ask AI placeholder (feature 03 wires lib/ai.js) ---------- */}
					<div className="card mt-6">
						<p className="label-micro text-muted">ASK AI</p>
						<input
							type="text"
							className="field mt-3"
							placeholder="Coming soon - ask questions about these results"
							disabled
							title="Coming soon"
						/>
					</div>
				</>
			)}
		</div>
	);
}
