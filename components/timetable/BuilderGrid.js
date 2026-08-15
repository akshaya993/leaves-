"use client";

// Wizard Step 3+4 - the drag-and-drop workspace and the publish bar.
//
// THE RULES ON THIS SCREEN (the server re-checks every one of them):
//   - dropping on an OCCUPIED cell never overwrites - the cell flashes red
//   - a teacher card greys out when its quota is spent
//   - a filled chip can be dragged to another empty cell (move), or removed
//     with its x button (counter refunded)
//   - Publish stays disabled until the grid is full AND every counter is 0
//   - a 409 from the server lists the cross-class conflicts and can paint
//     those cells red on the grid
//
// Touch works: TouchSensor with a small press delay, so phones can drag too.

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
	DndContext,
	DragOverlay,
	PointerSensor,
	TouchSensor,
	useSensor,
	useSensors,
	useDroppable,
	useDraggable,
} from "@dnd-kit/core";

import TeacherCard from "@/components/timetable/TeacherCard";
import { DAY_NAMES_SHORT, gridCapacity } from "@/lib/timetableConstants";

function cellKey(day, period) {
	return `${day}:${period}`;
}

// One empty/occupied grid cell. Filled chips are themselves draggable so a
// placement can be MOVED to another empty cell without touching the counter.
// (Hooks are never conditional: useDraggable is always called, disabled when
// the cell is empty.)
function GridCell({ day, period, teacher, onRemove, rejected, conflicted }) {
	const key = cellKey(day, period);
	const { setNodeRef, isOver } = useDroppable({ id: key, data: { cellKey: key } });

	const chip = useDraggable({
		id: `chip-${key}`,
		data: { type: "chip", fromCell: key, teacherId: teacher?.teacherId },
		disabled: !teacher,
	});
	// Destructure once, up front: the react-hooks/refs lint rule reads the
	// chip.xxx member accesses in JSX as ref access during render. Plain local
	// constants carry the exact same values with no member access.
	const {
		setNodeRef: setChipNodeRef,
		listeners: chipListeners,
		attributes: chipAttributes,
		isDragging: chipIsDragging,
	} = chip;

	return (
		<div
			ref={setNodeRef}
			className={`min-h-16 rounded-lg border p-1 text-xs transition-colors duration-150 ${
				conflicted
					? "border-danger bg-danger-soft"
					: rejected
						? "border-danger bg-danger-soft"
						: isOver
							? "border-cta bg-raised"
							: "border-line bg-page"
			}`}
		>
			{teacher ? (
				<div
					ref={setChipNodeRef}
					{...chipListeners}
					{...chipAttributes}
					className={`flex h-full cursor-grab flex-col justify-between rounded-md bg-surface p-1.5 ${chipIsDragging ? "opacity-40" : ""}`}
					style={{ touchAction: "none" }}
				>
					<span className="font-medium leading-tight">{teacher.fullName}</span>
					<span className="mt-0.5 flex items-center justify-between gap-1">
						<span className="text-[10px] text-muted">{teacher.subjectName}</span>
						<button
							type="button"
							onClick={() => onRemove(key)}
							className="flex h-6 w-6 items-center justify-center rounded text-muted hover:text-danger"
							aria-label={`Remove ${teacher.fullName}`}
						>
							x
						</button>
					</span>
				</div>
			) : null}
		</div>
	);
}

export default function BuilderGrid({
	classId,
	roster, // selected teachers: [{teacherId, fullName, subjectName}]
	quotas, // { [teacherId]: number }
	structure, // { periodsPerDay, dayCount, breaks }
	templateId,
	onPublished,
}) {
	const router = useRouter();
	const [slots, setSlots] = useState({}); // { "day:period": {teacherId, fullName, subjectName} }
	const [timeLabels, setTimeLabels] = useState(structure.timeLabels);
	const [rejectedCell, setRejectedCell] = useState(null);
	const [conflictCells, setConflictCells] = useState([]);
	const [conflicts, setConflicts] = useState(null);
	const [templateName, setTemplateName] = useState("");
	const [message, setMessage] = useState({ error: "", success: "" });
	const [busy, setBusy] = useState(false);
	const [activeTeacher, setActiveTeacher] = useState(null);
	const flashTimer = useRef(null);

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
		useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } })
	);

	const capacity = gridCapacity(structure.periodsPerDay, structure.dayCount);

	const placedCount = useMemo(() => {
		const counts = {};
		for (const slot of Object.values(slots)) {
			counts[slot.teacherId] = (counts[slot.teacherId] ?? 0) + 1;
		}
		return counts;
	}, [slots]);

	const remainingFor = (teacherId) => (quotas[teacherId] ?? 0) - (placedCount[teacherId] ?? 0);

	const emptyCount = capacity - Object.keys(slots).length;
	const allQuotasUsed = roster.every(
		(teacher) => remainingFor(teacher.teacherId) === 0
	);
	const publishReady = emptyCount === 0 && allQuotasUsed;

	const missingText = publishReady
		? "Ready to publish"
		: [
				emptyCount > 0 ? `${emptyCount} slot(s) empty` : null,
				...roster
					.filter((teacher) => remainingFor(teacher.teacherId) > 0)
					.map((teacher) => `${teacher.fullName} has ${remainingFor(teacher.teacherId)} left`),
			]
				.filter(Boolean)
				.join(" · ");

	function flashReject(key) {
		setRejectedCell(key);
		clearTimeout(flashTimer.current);
		flashTimer.current = setTimeout(() => setRejectedCell(null), 500);
	}

	function handleDragStart(event) {
		const data = event.active.data.current;
		if (data?.type === "roster") {
			setActiveTeacher(roster.find((t) => t.teacherId === data.teacherId) ?? null);
		} else if (data?.type === 'chip') {
			setActiveTeacher(roster.find((t) => t.teacherId === data.teacherId) ?? null);
		}
	}

	function handleDragEnd(event) {
		setActiveTeacher(null);
		const { active, over } = event;
		if (!over) return;
		const targetKey = over.id;
		const data = active.data.current;
		if (!data) return;

		const [day, period] = targetKey.split(":").map(Number);
		if (!day || !period) return;

		const occupied = slots[targetKey] !== undefined;

		if (data.type === "roster") {
			if (occupied) return flashReject(targetKey);
			if (remainingFor(data.teacherId) <= 0) return; // greyed out anyway
			setSlots((current) => ({
				...current,
				[targetKey]: roster.find((t) => t.teacherId === data.teacherId),
			}));
		} else if (data.type === "chip") {
			if (data.fromCell === targetKey) return;
			if (occupied) return flashReject(targetKey);
			setSlots((current) => {
				const next = { ...current };
				next[targetKey] = next[data.fromCell];
				delete next[data.fromCell];
				return next;
			});
		}
		setConflicts(null);
		setConflictCells([]);
	}

	function removeSlot(key) {
		setSlots((current) => {
			const next = { ...current };
			delete next[key];
			return next;
		});
		setConflicts(null);
		setConflictCells([]);
	}

	async function handleSaveTemplate() {
		const name = templateName.trim();
		if (!name) {
			setMessage({ error: "Name the template first", success: "" });
			return;
		}
		setBusy(true);
		setMessage({ error: "", success: "" });
		try {
			const response = await fetch("/api/timetable/templates", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					name,
					structure: { ...structure, timeLabels },
				}),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setMessage({ error: result.error || "Could not save the template.", success: "" });
				return;
			}
			setMessage({ error: "", success: `Template "${name}" saved - every class can start from it.` });
		} catch {
			setMessage({ error: "Could not reach the server.", success: "" });
		} finally {
			setBusy(false);
		}
	}

	async function handlePublish() {
		if (!publishReady || busy) return;
		const sure = window.confirm(
			`Publish this timetable? The class, its parents and the teachers on it are notified immediately, and the previous timetable is archived.`
		);
		if (!sure) return;

		setBusy(true);
		setMessage({ error: "", success: "" });
		setConflicts(null);
		setConflictCells([]);

		const slotList = Object.entries(slots).map(([key, slot]) => {
			const [day, period] = key.split(":").map(Number);
			return { dayOfWeek: day, periodIndex: period, teacherId: slot.teacherId };
		});

		try {
			const response = await fetch("/api/timetable/publish", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					classId,
					timeLabels,
					structure: {
						periodsPerDay: structure.periodsPerDay,
						dayCount: structure.dayCount,
					},
					slots: slotList,
					quotas: roster.map((teacher) => ({
						teacherId: teacher.teacherId,
						required: quotas[teacher.teacherId],
					})),
				}),
			});
			const result = await response.json();

			if (response.status === 409 && result.conflicts) {
				setConflicts(result.conflicts);
				return;
			}
			if (!response.ok || !result.ok) {
				setMessage({ error: result.error || "Something went wrong. Please try again.", success: "" });
				return;
			}

			setMessage({
				error: "",
				success: `Timetable published - ${result.data.notifiedParents} parents and ${result.data.notifiedTeachers} teachers notified.`,
			});
			router.refresh();
			setTimeout(() => onPublished(), 1800);
		} catch {
			setMessage({ error: "Could not reach the server. Please try again.", success: "" });
		} finally {
			setBusy(false);
		}
	}

	// Period rows, with a full-width break bar after any break's period.
	const rows = [];
	for (let period = 1; period <= structure.periodsPerDay; period += 1) {
		rows.push({ type: "period", period });
		for (const brk of structure.breaks) {
			if (Number(brk.afterPeriod) === period) {
				rows.push({ type: "break", afterPeriod: period, label: brk.label });
			}
		}
	}

	return (
		<DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
			<div className="flex flex-col gap-4 lg:flex-row">
				{/* ---- roster ---- */}
				<div className="card w-full shrink-0 lg:w-64">
					<p className="label-micro text-muted">TEACHER ROSTER</p>
					<p className="mt-1 text-xs text-muted">Drag a card into an empty slot.</p>
					<div className="mt-3 flex flex-col gap-2">
						{roster.map((teacher) => (
							<TeacherCard
								key={teacher.teacherId}
								teacher={teacher}
								remaining={remainingFor(teacher.teacherId)}
							/>
						))}
					</div>
				</div>

				{/* ---- the grid ---- */}
				<div className="min-w-0 flex-1 overflow-x-auto">
					<div
						className="grid gap-1"
						style={{ gridTemplateColumns: `90px repeat(${structure.dayCount}, minmax(120px, 1fr))` }}
					>
						{/* header row: day names */}
						<div className="label-micro sticky left-0 bg-page py-2 text-muted" />
						{DAY_NAMES_SHORT.slice(0, structure.dayCount).map((day) => (
							<div key={day} className="label-micro py-2 text-center text-muted">
								{day}
							</div>
						))}

						{rows.map((row) =>
							row.type === "break" ? (
								<div
									key={`break-${row.afterPeriod}`}
									className="label-micro rounded-lg bg-raised py-2 text-center text-muted"
									style={{ gridColumn: "1 / -1" }}
								>
									{row.label}
								</div>
							) : (
								<div key={`period-${row.period}`} className="contents">
									<div className="sticky left-0 bg-page py-1 pr-1">
										<p className="label-micro text-muted">P{row.period}</p>
										<input
											type="text"
											className="mt-0.5 w-full border-0 bg-transparent p-0 text-[10px] text-muted focus:outline-none"
											value={timeLabels[row.period - 1] ?? ""}
											onChange={(event) =>
												setTimeLabels((current) =>
													current.map((label, index) =>
														index === row.period - 1 ? event.target.value : label
													)
												)
											}
										/>
									</div>
									{Array.from({ length: structure.dayCount }, (_, index) => {
										const day = index + 1;
										const key = cellKey(day, row.period);
										return (
											<GridCell
												key={key}
												day={day}
												period={row.period}
												teacher={slots[key] ?? null}
												onRemove={removeSlot}
												rejected={rejectedCell === key}
												conflicted={conflictCells.includes(key)}
											/>
										);
									})}
								</div>
							)
						)}
					</div>
				</div>
			</div>

			{/* ---- publish bar ---- */}
			<div className="card sticky bottom-0 mt-4 flex flex-col gap-3 border-line">
				<p className={`text-sm ${publishReady ? "text-ok" : "text-warn"}`}>{missingText}</p>

				<div className="flex flex-wrap items-center gap-2">
					<input
						type="text"
						className="field max-w-56"
						placeholder="Name this template"
						maxLength={60}
						value={templateName}
						onChange={(event) => setTemplateName(event.target.value)}
					/>
					<button
						type="button"
						onClick={handleSaveTemplate}
						disabled={busy}
						className="pill min-h-11 bg-raised px-4 py-2 text-muted"
					>
						Save as template
					</button>
					<button
						type="button"
						onClick={handlePublish}
						disabled={!publishReady || busy}
						className="cta"
					>
						{busy ? "Publishing..." : "Publish & sync timetable"}
					</button>
				</div>

				{message.error ? <p className="text-sm text-danger">{message.error}</p> : null}
				{message.success ? <p className="text-sm text-ok">{message.success}</p> : null}
			</div>

			{/* ---- conflict modal ---- */}
			{conflicts ? (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4">
					<div className="card max-h-[80vh] w-full max-w-md overflow-y-auto">
						<p className="label-micro text-danger">TEACHER CONFLICTS ({conflicts.length})</p>
						<p className="mt-2 text-sm text-muted">
							These teachers are already scheduled in another class at the same time.
							Move them in the grid, then publish again.
						</p>
						<ul className="mt-3 flex flex-col gap-2 text-sm">
							{conflicts.map((conflict, index) => (
								<li key={index} className="rounded-lg border border-danger-soft bg-danger-soft px-3 py-2">
									{conflict.teacherName} already teaches {conflict.otherClassName} on{" "}
									{DAY_NAMES_SHORT[conflict.dayOfWeek - 1]}, period {conflict.periodIndex}.
								</li>
							))}
						</ul>
						<div className="mt-4 flex gap-2">
							<button
								type="button"
								className="cta"
								onClick={() => {
									setConflictCells(
										conflicts.map((c) => cellKey(c.dayOfWeek, c.periodIndex))
									);
									setConflicts(null);
								}}
							>
								Highlight on grid
							</button>
							<button
								type="button"
								className="pill min-h-11 bg-raised px-4 py-2 text-muted"
								onClick={() => setConflicts(null)}
							>
								Close
							</button>
						</div>
					</div>
				</div>
			) : null}

			{/* What the pointer is carrying */}
			<DragOverlay>
				{activeTeacher ? (
					<div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
						{activeTeacher.fullName}
						<span className="ml-2 text-xs text-muted">{activeTeacher.subjectName}</span>
					</div>
				) : null}
			</DragOverlay>
		</DndContext>
	);
}
