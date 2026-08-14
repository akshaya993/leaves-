// Admin exam management: list every exam, create new ones, edit existing
// ones. Exams are NEVER deletable (locked decision) - the list deliberately
// has no delete control. Analytics live on /marks/admin; this page is only
// the exam registry.

import BackLink from "@/components/BackLink";
import ExamForm from "@/components/marks/ExamForm";
import { requireActiveSession } from "@/lib/guard";
import { listClassesByBranch } from "@/lib/repos/coreRepo";
import { listExams } from "@/lib/repos/marksRepo";

export const metadata = { title: "Exams | Greenwood School" };

export default async function AdminExamsPage() {
	const { session } = await requireActiveSession();

	const [exams, classes] = await Promise.all([
		listExams(session.branchId),
		listClassesByBranch(session.branchId),
	]);

	return (
		<div className="mx-auto w-full max-w-3xl px-4 py-8">
			<BackLink href="/marks/admin" />
			<p className="label-micro mt-2 text-muted">PORTAL / MARKS / EXAMS</p>
			<h1 className="mt-3 text-3xl">Exams</h1>
			<p className="mt-1 text-sm text-muted">
				Create an exam and choose the classes it covers. Exams are permanent -
				they can be edited but never deleted.
			</p>

			<div className="mt-6">
				<ExamForm mode="create" classes={classes} />
			</div>

			<div className="card mt-6">
				<p className="label-micro text-muted">ALL EXAMS ({exams.length})</p>
				{exams.length === 0 ? (
					<p className="mt-4 text-sm text-muted">
						No exams yet. Create the first one above.
					</p>
				) : (
					<div className="mt-3 flex flex-col gap-2">
						{exams.map((exam) => (
							<div
								key={exam.examId}
								className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-4 py-3"
							>
								<span>
									<span className="text-sm">{exam.examName}</span>
									<span className="ml-2 text-xs text-muted">
										{exam.academicYear}
										{exam.isMainExam ? " · main" : ""} · {exam.classCount} class(es)
										{exam.hasMarks ? " · marks entered" : " · no marks yet"}
									</span>
								</span>
								<ExamForm mode="edit" examId={exam.examId} classes={classes} />
							</div>
						))}
					</div>
				)}
			</div>
		</div>
	);
}
