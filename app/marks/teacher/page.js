// The teacher's marks screen: a four-step, URL-driven flow.
//   /marks/teacher                                -> all classes
//   /marks/teacher?classId=56                     -> exams covering that class
//   /marks/teacher?classId=56&examId=2            -> subject picker (the scheme)
//   /marks/teacher?classId=56&examId=2&subjectId=22 -> the entry grid +
//                                                      read-only class overview
//
// OWNER DECISION (2026-08-13, feature 10 planning): marks entry has NO
// teacher-class-subject lock - any teacher may enter marks for any class and
// any subject in the exam's scheme. The audit trail records who saved what.
//
// URL-driven on purpose: the back button works, a step can be bookmarked, and
// the lists render on the server (cheap phones). Only the entry grid is a
// client component - it needs keystroke-level interactivity.

import Link from "next/link";

import BackLink from "@/components/BackLink";
import MarksEntryTable from "@/components/marks/MarksEntryTable";
import { requireActiveSession } from "@/lib/guard";
import { formatScore } from "@/lib/marksConstants";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import {
	getClassSheet,
	getExamSubjectsForClass,
	getExamsForClass,
	getMarksSheet,
} from "@/lib/repos/marksRepo";

export const metadata = { title: "Marks | Greenwood School" };

export default async function TeacherMarksPage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const classId = Number(sp?.classId);
	const examId = Number(sp?.examId);
	const subjectId = Number(sp?.subjectId);
	const hasClass = Number.isInteger(classId) && classId > 0;
	const hasExam = Number.isInteger(examId) && examId > 0;
	const hasSubject = Number.isInteger(subjectId) && subjectId > 0;

	const classes = await listClassesByBranch(session.branchId);

	// ---------- STEP 1: every class of the branch ----------
	if (!hasClass) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/teacher" />
				<p className="label-micro mt-2 text-muted">PORTAL / MARKS</p>
				<h1 className="mt-3 text-3xl">Marks Entry</h1>
				<p className="mt-1 text-sm text-muted">
					Pick a class, then the exam, then the subject.
				</p>

				<div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
					{classes.map((row) => (
						<Link
							key={row.id}
							href={`/marks/teacher?classId=${row.id}`}
							className="card transition-colors duration-150 hover:bg-raised"
						>
							<span className="font-serif text-xl">
								{row.class_number} {row.section}
							</span>
							<span className="label-micro mt-1 block text-muted">OPEN -&gt;</span>
						</Link>
					))}
				</div>
			</div>
		);
	}

	const thisClass = classes.find((row) => Number(row.id) === classId);
	if (!thisClass) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/marks/teacher" />
				<div className="card mt-8">
					<p className="text-sm">That class does not exist in this branch.</p>
				</div>
			</div>
		);
	}

	// ---------- STEP 2: exams that apply to the class ----------
	if (!hasExam) {
		const exams = await getExamsForClass(thisClass.branch_id, classId);
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/marks/teacher" />
				<p className="label-micro mt-2 text-muted">
					PORTAL / MARKS / CLASS {thisClass.class_number} {thisClass.section}
				</p>
				<h1 className="mt-3 text-3xl">Choose exam</h1>
				<p className="mt-1 text-sm text-muted">
					Only exams that include this class appear here.
				</p>

				{exams.length === 0 ? (
					<div className="card mt-8">
						<p className="text-sm text-muted">
							No exams cover this class yet. The office creates exams.
						</p>
					</div>
				) : (
					<div className="mt-6 flex flex-col gap-3">
						{exams.map((exam) => (
							<Link
								key={exam.examId}
								href={`/marks/teacher?classId=${classId}&examId=${exam.examId}`}
								className="card flex items-center justify-between transition-colors duration-150 hover:bg-raised"
							>
								<span>
									<span className="font-serif text-xl">{exam.examName}</span>
									<span className="mt-1 block text-xs text-muted">
										{exam.academicYear}
										{exam.isMainExam ? " · main exam" : ""}
									</span>
								</span>
								<span className="label-micro text-muted">ENTER MARKS -&gt;</span>
							</Link>
						))}
					</div>
				)}
			</div>
		);
	}

	// ---------- STEP 3: the subject picker (the exam's scheme) ----------
	if (!hasSubject) {
		const subjects = await getExamSubjectsForClass(examId, classId);
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href={`/marks/teacher?classId=${classId}`} />
				<p className="label-micro mt-2 text-muted">
					PORTAL / MARKS / CLASS {thisClass.class_number} {thisClass.section}
				</p>
				<h1 className="mt-3 text-3xl">Choose subject</h1>
				<p className="mt-1 text-sm text-muted">
					Every save is recorded against your account in the audit trail.
				</p>

				{subjects.length === 0 ? (
					<div className="card mt-8">
						<p className="text-sm text-muted">
							That exam does not apply to this class.
						</p>
					</div>
				) : (
					<div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
						{subjects.map((subject) => (
							<Link
								key={subject.subjectId}
								href={`/marks/teacher?classId=${classId}&examId=${examId}&subjectId=${subject.subjectId}`}
								className="card flex items-center justify-between transition-colors duration-150 hover:bg-raised"
							>
								<span>
									<span className="font-serif text-xl">{subject.subjectName}</span>
									<span className="mt-1 block text-xs text-muted">
										out of {formatScore(subject.maxMarks)} · pass {formatScore(subject.passMarks)}
										{subject.hasMarks ? " · marks entered" : ""}
									</span>
								</span>
								<span className="label-micro text-muted">OPEN -&gt;</span>
							</Link>
						))}
					</div>
				)}
			</div>
		);
	}

	// ---------- STEP 4: the entry grid + read-only class overview ----------
	const subjects = await getExamSubjectsForClass(examId, classId);
	const thisSubject = subjects.find((row) => row.subjectId === subjectId);
	if (!thisSubject) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href={`/marks/teacher?classId=${classId}&examId=${examId}`} />
				<div className="card mt-8">
					<p className="text-sm">That subject is not in this exam&apos;s scheme for this class.</p>
				</div>
			</div>
		);
	}

	const exams = await getExamsForClass(thisClass.branch_id, classId);
	const thisExam = exams.find((exam) => exam.examId === examId);
	const [sheet, classSheet] = await Promise.all([
		getMarksSheet(examId, classId, subjectId),
		getClassSheet(examId, classId),
	]);

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href={`/marks/teacher?classId=${classId}&examId=${examId}`} />
			<p className="label-micro mt-2 text-muted">
				PORTAL / MARKS / CLASS {thisClass.class_number} {thisClass.section}
			</p>
			<h1 className="mt-3 text-3xl">{thisExam?.examName}</h1>
			<p className="mt-1 text-sm text-muted">
				You are entering <span className="text-body">{thisSubject.subjectName}</span>.
				Blank rows stay &quot;not entered&quot; - they are never saved as zero or absent.
			</p>

			<div className="mt-6">
				<MarksEntryTable
					examId={examId}
					classId={classId}
					subjectId={subjectId}
					examName={thisExam?.examName ?? ""}
					className={`Class ${thisClass.class_number} ${thisClass.section}`}
					subjectName={thisSubject.subjectName}
					maxMarks={sheet.maxMarks}
					passMarks={sheet.passMarks}
					students={sheet.students}
				/>
			</div>

			{/* Read-only full-class view - any teacher may view every subject.
			    A native <details> element - zero client JS. */}
			<details className="card mt-6">
				<summary className="min-h-11 cursor-pointer text-sm">
					Class overview - all subjects (read-only)
				</summary>
				<div className="mt-4 overflow-x-auto">
					<table className="w-full text-xs">
						<thead>
							<tr className="border-b border-soft text-left">
								<th className="label-micro py-2 pr-3">Student</th>
								{classSheet[0]?.subjects.map((subject) => (
									<th key={subject.subjectName} className="label-micro py-2 pr-3">
										{subject.subjectName}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{classSheet.map((student) => (
								<tr key={student.studentId} className="border-b border-soft">
									<td className="py-2 pr-3 whitespace-nowrap">
										{student.rollNumber}. {student.fullName}
									</td>
									{student.subjects.map((subject) => (
										<td key={subject.subjectName} className="py-2 pr-3">
											{subject.score === null
												? "-"
												: subject.isAbsent
													? "Absent"
													: formatScore(subject.score)}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</details>
		</div>
	);
}
