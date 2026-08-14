// The parent's marks home. One child -> straight to their overview. Several
// children -> a simple card selector first (the future Feature 11 global
// child switcher can replace this selector without touching the data layer -
// both read the same repo functions).
//
// Exams appear as soon as the admin creates them for the child's class (no
// publish step); each shows its percentage once marks exist, or "Not updated
// yet" until then. All reads are server-side via the repo.

import Link from "next/link";

import BackLink from "@/components/BackLink";
import PerformanceCards from "@/components/marks/PerformanceCards";
import { requireActiveSession } from "@/lib/guard";
import { getStudentOverview, listMyChildren } from "@/lib/repos/marksRepo";

export const metadata = { title: "Marks | Greenwood School" };

export default async function ParentMarksPage({ searchParams }) {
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
	// (the same ownership rule the API enforces).
	const selected =
		children.find((child) => child.studentId === requestedStudentId) ?? children[0];

	const overview = await getStudentOverview(selected.studentId);

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href="/parent" />
			<p className="label-micro mt-2 text-muted">PORTAL / MARKS</p>
			<h1 className="mt-3 text-3xl">{overview.student.fullName}</h1>
			<p className="mt-1 text-sm text-muted">
				Class {overview.student.className} · Roll {overview.student.rollNumber}
			</p>

			{children.length > 1 ? (
				<div className="mt-4 flex flex-wrap gap-2">
					{children.map((child) => (
						<Link
							key={child.studentId}
							href={`/marks/parent?studentId=${child.studentId}`}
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
				<PerformanceCards
					overallPercentage={overview.overallPercentage}
					subjectAverages={overview.subjectAverages}
				/>
			</div>

			<div className="card mt-6">
				<p className="label-micro text-muted">EXAMS</p>
				{overview.exams.length === 0 ? (
					<p className="mt-4 text-sm text-muted">
						No exams have been created for this class yet.
					</p>
				) : (
					<div className="mt-3 flex flex-col gap-2">
						{overview.exams.map((exam) => (
							<Link
								key={exam.examId}
								href={`/marks/parent/exam/${exam.examId}?studentId=${selected.studentId}`}
								className="flex min-h-11 items-center justify-between rounded-lg border border-line px-4 py-3 transition-colors duration-150 hover:bg-raised"
							>
								<span>
									<span className="text-sm">{exam.examName}</span>
									{exam.isMainExam ? (
										<span className="ml-2 pill bg-raised text-muted">Main</span>
									) : null}
								</span>
								<span className="text-sm text-muted">
									{exam.percentage === null
										? "Not updated yet"
										: `${exam.percentage}% (${exam.enteredCount}/${exam.subjectCount} subjects)`}
								</span>
							</Link>
						))}
					</div>
				)}
			</div>
		</div>
	);
}
