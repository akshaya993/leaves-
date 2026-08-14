"use client";

// Wizard Step 1 - target class + teacher quotas.
//
// The roster is EVERY teacher of the branch (owner's rule: no relational
// lock between teachers and classes). The admin ticks the teachers who will
// teach this class and gives each a "Total classes required" quota. The live
// footer compares the quota sum against the grid's capacity once a template
// exists - amber when they disagree, because publish demands exact equality.

import { QUOTA_MAX, QUOTA_MIN } from "@/lib/timetableConstants";

export default function SetupStep({
	classes,
	roster,
	classId,
	onClassChange,
	quotas, // { [teacherId]: number } - only selected teachers have an entry
	onToggleTeacher,
	onQuotaChange,
	capacity, // null until a template exists
}) {
	const allocated = Object.values(quotas).reduce((sum, value) => sum + (Number(value) || 0), 0);
	const selectedCount = Object.keys(quotas).length;

	return (
		<div className="flex flex-col gap-5">
			<div>
				<label htmlFor="target-class" className="label-micro mb-1 block text-muted">
					Target class
				</label>
				<select
					id="target-class"
					className="field"
					value={classId ?? ""}
					onChange={(event) => onClassChange(Number(event.target.value) || null)}
				>
					<option value="" disabled>
						Select class
					</option>
					{classes.map((row) => (
						<option key={row.id} value={row.id}>
							Class {row.class_number} {row.section}
						</option>
					))}
				</select>
			</div>

			<div>
				<p className="label-micro mb-2 text-muted">
					Assign teachers ({selectedCount} selected)
				</p>
				<div className="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-lg border border-line p-2">
					{roster.map((teacher) => {
						const selected = quotas[teacher.teacherId] !== undefined;
						return (
							<div
								key={teacher.teacherId}
								className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded px-2 py-1 text-sm hover:bg-raised"
							>
								<label className="flex min-h-11 items-center gap-3">
									<input
										type="checkbox"
										checked={selected}
										onChange={() => onToggleTeacher(teacher.teacherId)}
										className="h-4 w-4"
									/>
									<span>
										{teacher.fullName}
										<span className="ml-2 text-xs text-muted">{teacher.subjectName}</span>
									</span>
								</label>
								{selected ? (
									<span className="flex items-center gap-2">
										<span className="label-micro text-muted">Classes required</span>
										<input
											type="number"
											inputMode="numeric"
											min={QUOTA_MIN}
											max={QUOTA_MAX}
											className="field w-24"
											value={quotas[teacher.teacherId]}
											onChange={(event) =>
												onQuotaChange(teacher.teacherId, event.target.value)
											}
										/>
									</span>
								) : null}
							</div>
						);
					})}
				</div>
			</div>

			<p className={`text-sm ${capacity !== null && allocated !== capacity ? "text-warn" : "text-muted"}`}>
				Total periods allocated: {allocated}
				{capacity !== null ? ` / grid capacity: ${capacity}` : " (pick a template next to see the grid capacity)"}
				{capacity !== null && allocated !== capacity
					? " - they must match exactly before publishing"
					: ""}
			</p>
		</div>
	);
}
