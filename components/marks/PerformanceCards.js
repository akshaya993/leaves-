// components/marks/PerformanceCards.js
// The parent-facing summary: the big overall-percentage stat card plus the
// per-subject CSS bar chart. Presentational; all maths were done by the repo
// and the shared marks constants.

import SubjectBarChart from "@/components/marks/SubjectBarChart";

export default function PerformanceCards({ overallPercentage, subjectAverages }) {
	return (
		<div className="flex flex-col gap-4">
			<div className="card border-l-[3px] border-l-ok">
				<p className="label-micro text-muted">Overall percentage</p>
				<p className="mt-2 font-serif text-4xl">
					{overallPercentage === null ? "n/a" : `${overallPercentage}%`}
				</p>
				<p className="mt-1 text-xs text-muted">
					Across all subjects with marks entered, in every exam so far.
				</p>
			</div>

			<SubjectBarChart
				title="SUBJECT-WISE PERFORMANCE"
				rows={subjectAverages.map((subject) => ({
					label: subject.subjectName,
					value: subject.percentage,
				}))}
			/>
		</div>
	);
}
