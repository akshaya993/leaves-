// The per-exam scorecard for one child: every subject with its marks, then
// totals, percentage and GPA, and the Download Report (PDF) link.
//
// Cell states follow the locked rule: a missing row shows "Not updated yet"
// (never 0, never Absent); an absent row shows "Absent"; otherwise the real
// score - a genuine 0 included.
//
// Ownership is checked on the server BEFORE any data is read; a parent
// tapping a link meant for another child is bounced to their own overview.

import { redirect } from "next/navigation";

import BackLink from "@/components/BackLink";
import { requireActiveSession } from "@/lib/guard";
import { formatScore } from "@/lib/marksConstants";
import { getExamScorecard, parentOwnsStudent } from "@/lib/repos/marksRepo";

export const metadata = { title: "Scorecard | Greenwood School" };

export default async function ParentExamPage({ params, searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: both params and searchParams arrive as Promises.
	const { examId: examIdRaw } = await params;
	const sp = await searchParams;
	const examId = Number(examIdRaw);
	const studentId = Number(sp?.studentId);

	if (!Number.isInteger(examId) || examId <= 0 || !Number.isInteger(studentId) || studentId <= 0) {
		redirect("/marks/parent");
	}

	if (!(await parentOwnsStudent(session.profileId, studentId))) {
		redirect("/marks/parent");
	}

	const scorecard = await getExamScorecard(studentId, examId);

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href={`/marks/parent?studentId=${studentId}`} />
			<p className="label-micro mt-2 text-muted">PORTAL / MARKS / EXAM</p>
			<h1 className="mt-3 text-3xl">{scorecard.exam.examName}</h1>
			<p className="mt-1 text-sm text-muted">
				{scorecard.exam.academicYear}
				{scorecard.exam.isMainExam ? " · Main exam" : ""}
			</p>

			<div className="card mt-6 overflow-x-auto">
				<table className="w-full text-sm">
					<thead>
						<tr className="border-b border-soft text-left">
							<th className="label-micro py-2 pr-3">Subject</th>
							<th className="label-micro py-2 pr-3">Marks</th>
							<th className="label-micro py-2 pr-3">Out of</th>
							<th className="label-micro py-2">Result</th>
						</tr>
					</thead>
					<tbody>
						{scorecard.subjects.map((subject) => (
							<tr key={subject.subjectName} className="border-b border-soft">
								<td className="py-3 pr-3">{subject.subjectName}</td>
								<td className="py-3 pr-3">
									{!subject.entered ? (
										<span className="text-muted">Not updated yet</span>
									) : subject.isAbsent ? (
										<span className="pill bg-warn-soft text-warn">Absent</span>
									) : (
										formatScore(subject.score)
									)}
								</td>
								<td className="py-3 pr-3 text-muted">{formatScore(subject.maxMarks)}</td>
								<td className="py-3">
									{!subject.entered ? (
										<span className="text-muted">-</span>
									) : subject.score < subject.passMarks || subject.isAbsent ? (
										<span className="pill bg-danger-soft text-danger">Fail</span>
									) : (
										<span className="pill bg-ok-soft text-ok">Pass</span>
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>

				<div className="mt-4 flex flex-wrap gap-6 border-t border-soft pt-4">
					<div>
						<p className="label-micro text-muted">Total</p>
						<p className="font-serif text-2xl">
							{formatScore(scorecard.totalScore)} / {formatScore(scorecard.totalMax)}
						</p>
					</div>
					<div>
						<p className="label-micro text-muted">Percentage</p>
						<p className="font-serif text-2xl">
							{scorecard.percentage === null ? "n/a" : `${scorecard.percentage}%`}
						</p>
					</div>
					<div>
						<p className="label-micro text-muted">GPA (10-point)</p>
						<p className="font-serif text-2xl">
							{scorecard.gpa === null ? "n/a" : scorecard.gpa}
						</p>
					</div>
				</div>
			</div>

			<a
				href={`/api/marks/report-pdf?studentId=${studentId}&examId=${examId}`}
				className="cta mt-6 inline-flex"
			>
				Download report card (PDF)
			</a>
			<p className="mt-2 text-xs text-muted">
				The file downloads to the device; the phone&apos;s own share sheet can send it
				to WhatsApp or Drive from there.
			</p>
		</div>
	);
}
