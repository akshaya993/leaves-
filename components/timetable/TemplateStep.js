"use client";

// Wizard Step 2 - pick a saved template or build a new structure.
//
// Existing templates arrive NORMALIZED from the server (the one seeded
// template in the older shape works too). A template sets the structure and
// the default time labels - never teacher placements, so the same named
// template can seed an empty grid for every class (owner's rule).
//
// "Create new" generates suggested time labels from a day-start time; every
// label stays editable later, on the grid itself.

import { useState } from "react";

import {
	DAY_COUNT_OPTIONS,
	DAY_NAMES_SHORT,
	DEFAULT_DAY_START,
	DEFAULT_PERIOD_MINUTES,
	PERIODS_MAX,
	PERIODS_MIN,
	BREAK_MINUTES_MAX,
	BREAK_MINUTES_MIN,
	generateTimeLabels,
	validateStructure,
} from "@/lib/timetableConstants";

export default function TemplateStep({ templates, value, onApply }) {
	// value = the structure currently in the wizard (null until chosen/built)
	const [mode, setMode] = useState("existing");
	const [selectedId, setSelectedId] = useState(null);

	// new-template form state
	const [periodsPerDay, setPeriodsPerDay] = useState(8);
	const [dayCount, setDayCount] = useState(6);
	const [dayStart, setDayStart] = useState(DEFAULT_DAY_START);
	const [duration, setDuration] = useState(DEFAULT_PERIOD_MINUTES);
	const [breaks, setBreaks] = useState([{ afterPeriod: 4, label: "Lunch", minutes: 45 }]);
	const [formError, setFormError] = useState("");

	const selectedTemplate = templates.find((t) => t.id === selectedId) ?? null;

	function addBreak() {
		setBreaks((current) => [
			...current,
			{ afterPeriod: 1, label: "Break", minutes: 15 },
		]);
	}

	function updateBreak(index, field, value) {
		setBreaks((current) =>
			current.map((brk, i) => (i === index ? { ...brk, [field]: value } : brk))
		);
	}

	function removeBreak(index) {
		setBreaks((current) => current.filter((_, i) => i !== index));
	}

	function handleGenerate() {
		const structure = {
			periodsPerDay: Number(periodsPerDay),
			dayCount: Number(dayCount),
			breaks: breaks.map((brk) => ({
				afterPeriod: Number(brk.afterPeriod),
				label: String(brk.label).trim() || "Break",
				minutes: Number(brk.minutes),
			})),
			defaultDurationMins: Number(duration),
			timeLabels: generateTimeLabels({
				dayStart,
				periodsPerDay: Number(periodsPerDay),
				durationMins: Number(duration),
				breaks,
			}),
		};
		const problem = validateStructure(structure);
		if (problem) {
			setFormError(problem);
			return;
		}
		setFormError("");
		onApply(structure, null);
	}

	function handleUseExisting() {
		if (!selectedTemplate) return;
		onApply(selectedTemplate.structure, selectedTemplate.id);
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex gap-2">
				<button
					type="button"
					onClick={() => setMode("existing")}
					className={`pill min-h-11 px-4 py-2 ${mode === "existing" ? "bg-cta text-cta-text" : "bg-raised text-muted"}`}
				>
					Use existing template
				</button>
				<button
					type="button"
					onClick={() => setMode("new")}
					className={`pill min-h-11 px-4 py-2 ${mode === "new" ? "bg-cta text-cta-text" : "bg-raised text-muted"}`}
				>
					Create new template
				</button>
			</div>

			{mode === "existing" ? (
				<div className="flex flex-col gap-2">
					{templates.length === 0 ? (
						<p className="text-sm text-muted">
							No saved templates yet. Create a new one - it can be saved at publish time.
						</p>
					) : (
						templates.map((template) => (
							<button
								key={template.id}
								type="button"
								onClick={() => {
									setSelectedId(template.id);
									onApply(template.structure, template.id);
								}}
								className={`card text-left transition-colors duration-150 ${
									selectedId === template.id ? "border-cta" : "hover:bg-raised"
								}`}
							>
								<div className="flex items-center justify-between">
									<span className="text-sm font-medium">{template.name}</span>
									<span className="label-micro text-muted">
										{template.structure.periodsPerDay} periods · {template.structure.dayCount} days
										({DAY_NAMES_SHORT.slice(0, template.structure.dayCount).join("-")})
									</span>
								</div>
								<p className="mt-1 text-xs text-muted">
									{template.structure.breaks.length > 0
										? `Breaks: ${template.structure.breaks.map((b) => `${b.label} after P${b.afterPeriod}`).join(", ")}`
										: "No breaks"}
									{" · "}{template.structure.timeLabels[0]} onwards
								</p>
							</button>
						))
					)}
				</div>
			) : (
				<div className="flex flex-col gap-4">
					<div className="grid grid-cols-2 gap-3">
						<div>
							<label className="label-micro mb-1 block text-muted" htmlFor="tt-periods">Periods per day</label>
							<input
								id="tt-periods" type="number" inputMode="numeric" className="field"
								min={PERIODS_MIN} max={PERIODS_MAX} value={periodsPerDay}
								onChange={(event) => setPeriodsPerDay(event.target.value)}
							/>
						</div>
						<div>
							<label className="label-micro mb-1 block text-muted" htmlFor="tt-days">Days per week</label>
							<select
								id="tt-days" className="field" value={dayCount}
								onChange={(event) => setDayCount(Number(event.target.value))}
							>
								{DAY_COUNT_OPTIONS.map((count) => (
									<option key={count} value={count}>
										{count} days ({DAY_NAMES_SHORT[0]}-{DAY_NAMES_SHORT[count - 1]})
									</option>
								))}
							</select>
						</div>
						<div>
							<label className="label-micro mb-1 block text-muted" htmlFor="tt-start">Day starts at</label>
							<input
								id="tt-start" type="time" className="field" value={dayStart}
								onChange={(event) => setDayStart(event.target.value)}
							/>
						</div>
						<div>
							<label className="label-micro mb-1 block text-muted" htmlFor="tt-duration">Period length (minutes)</label>
							<input
								id="tt-duration" type="number" inputMode="numeric" className="field"
								min={20} max={90} value={duration}
								onChange={(event) => setDuration(event.target.value)}
							/>
						</div>
					</div>

					<div>
						<div className="flex items-center justify-between">
							<span className="label-micro text-muted">Breaks ({breaks.length})</span>
							<button type="button" onClick={addBreak} className="label-micro text-muted underline">
								+ Add break
							</button>
						</div>
						{breaks.map((brk, index) => (
							<div key={index} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
								<span className="text-xs text-muted">after period</span>
								<input
									type="number" inputMode="numeric" className="field w-20"
									min={1} max={Math.max(1, Number(periodsPerDay) - 1)} value={brk.afterPeriod}
									onChange={(event) => updateBreak(index, "afterPeriod", event.target.value)}
								/>
								<input
									type="text" className="field w-28" placeholder="Label" value={brk.label}
									onChange={(event) => updateBreak(index, "label", event.target.value)}
								/>
								<input
									type="number" inputMode="numeric" className="field w-20"
									min={BREAK_MINUTES_MIN} max={BREAK_MINUTES_MAX} value={brk.minutes}
									onChange={(event) => updateBreak(index, "minutes", event.target.value)}
								/>
								<span className="text-xs text-muted">min</span>
								<button
									type="button" onClick={() => removeBreak(index)}
									className="pill min-h-11 bg-danger-soft px-3 py-2 text-danger"
								>
									Remove
								</button>
							</div>
						))}
					</div>

					{formError ? <p className="text-sm text-danger">{formError}</p> : null}

					<button type="button" onClick={handleGenerate} className="cta">
						Generate grid structure
					</button>
				</div>
			)}

			{mode === "existing" && selectedTemplate ? (
				<button type="button" onClick={handleUseExisting} className="cta">
					Use &quot;{selectedTemplate.name}&quot;
				</button>
			) : null}

			{value ? (
				<p className="text-sm text-ok">
					Grid ready: {value.periodsPerDay} periods x {value.dayCount} days = {value.periodsPerDay * value.dayCount} slots.
				</p>
			) : null}
		</div>
	);
}
