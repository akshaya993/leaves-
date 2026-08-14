// The teacher's marks screen: a three-step, URL-driven flow.
//   /marks/teacher                      -> your classes (with your subject)
//   /marks/teacher?classId=56           -> exams that apply to that class
//   /marks/teacher?classId=56&examId=2  -> the entry grid + a read-only
//                                          all-subjects overview
//
// URL-driven on purpose: the back button works, a step can be bookmarked, and
// the lists render on the server (cheap phones). Only the entry grid is a
// client component - it needs keystroke-level interactivity.
//
// The subject is resolved from teacher_class_assignments on the SERVER at
// every step (never from the URL), so "read all subjects, write only your
// own" is enforced by construction.

import Link from "next/link";

import BackLink from "@/components/BackLink";
import MarksEntryTable from "@/components/marks/MarksEntryTable";
import { requireActiveSession } from "@/lib/guard";
import { formatScore } from "@/lib/marksConstants";
import {
	getClassSheet,
	getExamsForClass,
	getMarksSheet,
	getTeacherClasses,
	getTeacherSubjectInClass,
} from "@/lib/repos/marksRepo";

export const metadata = { title: "Marks | Greenwood School" };

export default async function TeacherMarksPage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const classId = Number(sp?.classId);
	const examId = Number(sp?.examId);
	const hasClass = Number.isInteger(classId) && classId > 0;
	const hasExam = Number.isInteger(examId) && examId > 0;

	// ---------- STEP 1: the teacher's classes ----------
	if (!hasClass) {
		const classes = await getTeacherClasses(session.profileId);
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/teacher" />
				<p className="label-micro mt-2 text-muted">PORTAL / MARKS</p>
				<h1 className="mt-3 text-3xl">Marks Entry</h1>
				<p className="mt-1 text-sm text-muted">
					Pick a class. Your subject for that class is locked in automatically.
				</p>

				{classes.length === 0 ? (
					<div className="card mt-8">
						<p className="text-sm text-muted">
							No class assignments yet. The office assigns subjects to teachers.
						</p>
					</div>
				) : (
					<div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
						{classes.map((row) => (
							<Link
								key={row.classId}
								href={`/marks/teacher?classId=${row.classId}`}
								className="card flex items-center justify-between transition-colors duration-150 hover:bg-raised"
							>
								<span>
									<span className="font-serif text-xl">
										Class {row.classNumber} {row.section}
									</span>
									<span className="mt-1 block text-xs text-muted">
										{row.subjectName}
										{row.isClassTeacher ? " · class teacher" : ""}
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

	// Every class-scoped step verifies the assignment on the server.
	const subjectId = await getTeacherSubjectInClass(session.profileId, classId);
	if (subjectId === null) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/marks/teacher" />
				<div className="card mt-8">
					<p className="text-sm">You are not assigned to this class.</p>
				</div>
			</div>
		);
	}

	// ---------- STEP 2: exams that apply to the class ----------
	if (!hasExam) {
		const exams = await getExamsForClass(session.branchId, classId);
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href="/marks/teacher" />
				<p className="label-micro mt-2 text-muted">PORTAL / MARKS</p>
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

	// ---------- STEP 3: the entry grid + read-only class overview ----------
	const [sheet, classSheet, classes] = await Promise.all([
		getMarksSheet(examId, classId, subjectId),
		getClassSheet(examId, classId),
		getTeacherClasses(session.profileId),
	]);
	const thisClass = classes.find((row) => row.classId === classId);
	const exams = await getExamsForClass(session.branchId, classId);
	const thisExam = exams.find((exam) => exam.examId === examId);
	if (!thisExam) {
		return (
			<div className="mx-auto w-full max-w-3xl px-4 py-8">
				<BackLink href={`/marks/teacher?classId=${classId}`} />
				<div className="card mt-8">
					<p className="text-sm">That exam does not apply to this class.</p>
				</div>
			</div>
		);
	}

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href={`/marks/teacher?classId=${classId}`} />
			<p className="label-micro mt-2 text-muted">
				PORTAL / MARKS / CLASS {thisClass ? `${thisClass.classNumber} ${thisClass.section}` : ""}
			</p>
			<h1 className="mt-3 text-3xl">{thisExam.examName}</h1>
			<p className="mt-1 text-sm text-muted">
				You are entering <span className="text-body">{thisClass?.subjectName}</span>.
				Blank rows stay "not entered" - they are never saved as zero or absent.
			</p>

			<div className="mt-6">
				<MarksEntryTable
					examId={examId}
					classId={classId}
					examName={thisExam.examName}
					className={thisClass ? `Class ${thisClass.classNumber} ${thisClass.section}` : ""}
					subjectName={thisClass?.subjectName ?? ""}
					maxMarks={sheet.maxMarks}
					passMarks={sheet.passMarks}
					students={sheet.students}
				/>
			</div>

			{/* Read-only full-class view (decision: teachers view every subject,
			    enter only their own). A native <details> element - zero client JS. */}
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
