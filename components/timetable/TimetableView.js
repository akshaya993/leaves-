"use client";

// components/timetable/TimetableView.js
// THE ONE read-only timetable grid - the teacher page and the parent page
// share it (props differ, code doesn't). Client component only for the
// today/week toggle; all data arrives as props from server pages.
//
// TODAY-FIRST (mobile-first design rule): the default view is a clean
// vertical card list of TODAY's periods (free gaps labelled "Free").
// "Expand week" switches to the full grid, which scrolls horizontally on
// small screens.
//
// modes:
//   "teacher" - slots: [{dayOfWeek, periodIndex, className, subjectName,
//                timeLabels}] (each slot carries its OWN class's labels)
//   "class"   - slots: [{dayOfWeek, periodIndex, teacherName, subjectName,
//                teacherId}], plus uniform timeLabels and optional
//                highlightTeacherId (Feature 11 will use it for "my slots")

import { useState } from "react";

import { DAY_NAMES_SHORT, todayDayOfWeek } from "@/lib/timetableConstants";

export default function TimetableView({
	mode,
	slots,
	timeLabels = [],
	highlightTeacherId = null,
	emptyText = "No timetable published yet.",
}) {
	const [expanded, setExpanded] = useState(false);
	const today = todayDayOfWeek();

	if (!slots || slots.length === 0) {
		return (
			<div className="card">
				<p className="text-sm text-muted">{emptyText}</p>
			</div>
		);
	}

	const dayCount = Math.max(...slots.map((slot) => slot.dayOfWeek));
	const maxPeriod = Math.max(...slots.map((slot) => slot.periodIndex));

	// The label for a period: class mode has uniform labels; teacher mode
	// takes them from that day's first slot (each class labels its own grid).
	function labelFor(period, daySlots = null) {
		if (mode === "class") return timeLabels[period - 1] ?? `Period ${period}`;
		const carrier = (daySlots ?? slots).find(
			(slot) => slot.periodIndex === period && slot.timeLabels?.length >= period
		);
		return carrier?.timeLabels?.[period - 1] ?? `Period ${period}`;
	}

	// ---- today list ----
	const todaySlots = slots
		.filter((slot) => slot.dayOfWeek === today)
		.sort((a, b) => a.periodIndex - b.periodIndex);

	const todayRows = [];
	if (today <= dayCount) {
		for (let period = 1; period <= maxPeriod; period += 1) {
			const slot = todaySlots.find((s) => s.periodIndex === period);
			todayRows.push({ period, slot });
		}
	}

	// ---- week grid ----
	const slotAt = (day, period) =>
		slots.find((slot) => slot.dayOfWeek === day && slot.periodIndex === period);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center justify-between">
				<p className="label-micro text-muted">
					{expanded ? "THIS WEEK" : `TODAY - ${DAY_NAMES_SHORT[today - 1] ?? ""}`}
				</p>
				<button
					type="button"
					onClick={() => setExpanded((current) => !current)}
					className="pill min-h-11 bg-raised px-4 py-2 text-muted"
				>
					{expanded ? "Today only" : "Expand week"}
				</button>
			</div>

			{!expanded ? (
				<div className="flex flex-col gap-2">
					{today > dayCount || todaySlots.length === 0 && todayRows.length === 0 ? (
						<div className="card">
							<p className="text-sm text-muted">
								{today > dayCount ? "No classes today." : "No periods today."}
							</p>
						</div>
					) : (
						todayRows.map(({ period, slot }) => (
							<div
								key={period}
								className={`card flex items-center justify-between border-l-[3px] ${
									slot ? "border-l-ok" : "border-l-line"
								}`}
							>
								<div>
									<p className="label-micro text-muted">
										P{period} · {labelFor(period, todaySlots)}
									</p>
									{slot ? (
										<p className="mt-1 text-sm">
											{slot.subjectName}
											<span className="ml-2 text-xs text-muted">
												{mode === "teacher" ? slot.className : slot.teacherName}
											</span>
										</p>
									) : (
										<p className="mt-1 text-sm text-muted">Free</p>
									)}
								</div>
							</div>
						))
					)}
				</div>
			) : (
				<div className="card overflow-x-auto p-2">
					<div
						className="grid gap-1"
						style={{ gridTemplateColumns: `76px repeat(${dayCount}, minmax(110px, 1fr))` }}
					>
						<div className="label-micro sticky top-0 bg-surface py-2 text-muted" />
						{DAY_NAMES_SHORT.slice(0, dayCount).map((day, index) => (
							<div
								key={day}
								className={`label-micro sticky top-0 bg-surface py-2 text-center ${
									index + 1 === today ? "text-body" : "text-muted"
								}`}
							>
								{day}
							</div>
						))}

						{Array.from({ length: maxPeriod }, (_, index) => index + 1).map((period) => (
							<div key={`row-${period}`} className="contents">
								<div className="py-1 pr-1">
									<p className="label-micro text-muted">P{period}</p>
									<p className="text-[10px] text-muted">{labelFor(period)}</p>
								</div>
								{Array.from({ length: dayCount }, (_, dayIndex) => {
									const day = dayIndex + 1;
									const slot = slotAt(day, period);
									const highlighted =
										slot && highlightTeacherId !== null && slot.teacherId === highlightTeacherId;
									return (
										<div
											key={`${day}-${period}`}
											className={`min-h-14 rounded-lg border p-1.5 text-xs ${
												highlighted
													? "border-ok bg-ok-soft"
													: slot
														? "border-line bg-raised"
														: "border-soft bg-page"
											}`}
										>
											{slot ? (
												<>
													<p className="font-medium leading-tight">{slot.subjectName}</p>
													<p className="mt-0.5 text-[10px] text-muted">
														{mode === "teacher" ? slot.className : slot.teacherName}
													</p>
												</>
											) : null}
										</div>
									);
								})}
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
