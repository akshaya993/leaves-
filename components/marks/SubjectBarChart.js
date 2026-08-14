// components/marks/SubjectBarChart.js
// Pure-CSS horizontal bar chart. NO chart library (recharts was considered
// and deliberately NOT installed - see the feature 07 decisions doc for the
// full reasoning and how to introduce one safely in the future).
//
// Server component, presentational: an array of { label, value } in, bars
// out. Null values render an empty track with "n/a" - a subject with no marks
// yet must never draw a misleading zero-height bar that looks like "scored 0".

export default function SubjectBarChart({ title, rows }) {
	return (
		<div className="card">
			<p className="label-micro text-muted">{title}</p>
			{rows.length === 0 ? (
				<p className="mt-4 text-sm text-muted">Nothing to show yet.</p>
			) : (
				<div className="mt-4 flex flex-col gap-3">
					{rows.map((row) => (
						<div key={row.label}>
							<div className="flex items-center justify-between text-xs">
								<span className="text-body">{row.label}</span>
								<span className="text-muted">
									{row.value === null ? "n/a" : `${row.value}%`}
								</span>
							</div>
							<div className="mt-1 h-2 w-full rounded-full bg-raised">
								{row.value === null ? null : (
									<div
										className="h-2 rounded-full bg-cta transition-all duration-200"
										style={{ width: `${Math.min(100, Math.max(0, row.value))}%` }}
									/>
								)}
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
