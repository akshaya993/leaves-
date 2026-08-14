"use client";

// The admin's Create/Edit Exam modal.
//
// Locked rules reflected in the UI (and re-enforced by the server):
//   - exams are never deletable - there is no delete button anywhere
//   - max/pass are uniform for every subject of the selected classes
//   - while editing: a class that already has marks cannot be unchecked
//     (the server rejects it anyway), and max marks can never go below the
//     highest score already entered (the input's min shows the floor)
//   - the academic year is derived on the server, never typed

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ExamForm({ mode, examId, classes }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [loading, setLoading] = useState(false);
	const [examName, setExamName] = useState("");
	const [isMainExam, setIsMainExam] = useState(false);
	const [selected, setSelected] = useState([]);
	const [maxMarks, setMaxMarks] = useState("");
	const [passMarks, setPassMarks] = useState("");
	const [lockedClassIds, setLockedClassIds] = useState([]); // has marks - cannot remove
	const [maxFloor, setMaxFloor] = useState(0); // highest score entered
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	const isEdit = mode === "edit";

	async function openModal() {
		setOpen(true);
		setError("");
		if (!isEdit) {
			setExamName("");
			setIsMainExam(false);
			setSelected([]);
			setMaxMarks("");
			setPassMarks("");
			setLockedClassIds([]);
			setMaxFloor(0);
			return;
		}

		// Edit mode: load the exam's current shape.
		setLoading(true);
		try {
			const response = await fetch(`/api/marks/exams/${examId}`);
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not load the exam.");
				return;
			}
			const exam = result.data.exam;
			setExamName(exam.examName);
			setIsMainExam(exam.isMainExam);
			setSelected(exam.classes.map((row) => row.classId));
			setMaxMarks(String(exam.classes[0]?.maxMarks ?? ""));
			setPassMarks(String(exam.classes[0]?.passMarks ?? ""));
			setLockedClassIds(
				exam.classes.filter((row) => row.classHasMarks).map((row) => row.classId)
			);
			setMaxFloor(
				Math.max(0, ...exam.classes.map((row) => row.highestScore))
			);
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setLoading(false);
		}
	}

	function toggleClass(id) {
		if (lockedClassIds.includes(id)) return; // has marks - removal is blocked
		setSelected((current) =>
			current.includes(id)
				? current.filter((existing) => existing !== id)
				: [...current, id]
		);
	}

	const allSelected = classes.length > 0 && classes.every((c) => selected.includes(Number(c.id)) || lockedClassIds.includes(Number(c.id)));

	function toggleAll() {
		if (allSelected) {
			// Keep the locked ones; they may not be removed.
			setSelected([...lockedClassIds]);
		} else {
			setSelected(classes.map((c) => Number(c.id)));
		}
	}

	async function handleSave() {
		if (busy) return;
		setError("");

		const name = examName.trim();
		const max = Number(maxMarks);
		const pass = Number(passMarks);
		if (!name) return setError("Enter an exam name.");
		if (selected.length === 0) return setError("Select at least one class.");
		if (!Number.isFinite(max) || max <= 0) return setError("Max marks must be greater than 0.");
		if (isEdit && max < maxFloor) return setError(`Max marks cannot go below ${maxFloor} - a student already has that score.`);
		if (!Number.isFinite(pass) || pass < 0) return setError("Pass marks cannot be negative.");
		if (pass > max) return setError("Pass marks cannot exceed max marks.");

		const sure = window.confirm(
			isEdit
				? `Save changes to "${name}"? Teachers and parents see the update immediately.`
				: `Create "${name}" for ${selected.length} class(es)? Teachers of those classes can enter marks immediately.`
		);
		if (!sure) return;

		setBusy(true);
		try {
			let response;
			if (isEdit) {
				const original = await fetch(`/api/marks/exams/${examId}`).then((r) => r.json());
				const originalIds = original.data.exam.classes.map((row) => row.classId);
				response = await fetch(`/api/marks/exams/${examId}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						examName: name,
						isMainExam,
						maxMarks: max,
						passMarks: pass,
						addClassIds: selected.filter((id) => !originalIds.includes(id)),
						removeClassIds: originalIds.filter((id) => !selected.includes(id)),
					}),
				});
			} else {
				response = await fetch("/api/marks/exams", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						examName: name,
						isMainExam,
						classIds: selected,
						maxMarks: max,
						passMarks: pass,
					}),
				});
			}
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			setOpen(false);
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	if (!open) {
		return (
			<button type="button" onClick={openModal} className={isEdit ? "pill min-h-11 bg-raised px-4 py-2 text-muted" : "cta"}>
				{isEdit ? "Edit" : "Create exam"}
			</button>
		);
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4">
			<div className="card max-h-[90vh] w-full max-w-lg overflow-y-auto">
				<div className="flex items-center justify-between">
					<p className="label-micro text-muted">{isEdit ? "EDIT EXAM" : "CREATE EXAM"}</p>
					<button type="button" onClick={() => setOpen(false)} className="icon-button" aria-label="Close">
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
							<path d="M18 6 6 18M6 6l12 12" />
						</svg>
					</button>
				</div>

				{loading ? (
					<p className="mt-6 text-sm text-muted">Loading the exam...</p>
				) : (
					<div className="mt-4 flex flex-col gap-4">
						<div>
							<label htmlFor="exam-name" className="label-micro mb-1 block text-muted">Exam name</label>
							<input
								id="exam-name"
								type="text"
								className="field"
								maxLength={100}
								placeholder="e.g. Formative Assessment 2"
								value={examName}
								onChange={(event) => setExamName(event.target.value)}
							/>
						</div>

						<label className="flex min-h-11 items-center gap-3 text-sm">
							<input
								type="checkbox"
								checked={isMainExam}
								onChange={(event) => setIsMainExam(event.target.checked)}
								className="h-4 w-4"
							/>
							Main exam (term-level)
						</label>

						<div>
							<div className="flex items-center justify-between">
								<span className="label-micro text-muted">Applicable classes</span>
								<button type="button" onClick={toggleAll} className="label-micro text-muted underline">
									{allSelected ? "Clear all" : "All classes"}
								</button>
							</div>
							<div className="mt-2 grid max-h-44 grid-cols-3 gap-1 overflow-y-auto rounded-lg border border-line p-2">
								{classes.map((c) => {
									const id = Number(c.id);
									const locked = lockedClassIds.includes(id);
									return (
										<label
											key={id}
											className={`flex min-h-11 items-center gap-2 rounded px-2 text-sm ${locked ? "text-muted" : ""}`}
											title={locked ? "This class already has marks - it cannot be removed" : ""}
										>
											<input
												type="checkbox"
												checked={selected.includes(id)}
												disabled={locked}
												onChange={() => toggleClass(id)}
												className="h-4 w-4"
											/>
											{c.class_number} {c.section}
										</label>
									);
								})}
							</div>
							{lockedClassIds.length > 0 ? (
								<p className="mt-1 text-xs text-muted">
									Greyed classes already have marks entered and cannot be removed.
								</p>
							) : null}
						</div>

						<div className="grid grid-cols-2 gap-3">
							<div>
								<label htmlFor="max-marks" className="label-micro mb-1 block text-muted">Max marks</label>
								<input
									id="max-marks"
									type="number"
									inputMode="numeric"
									min={isEdit ? maxFloor : 1}
									className="field"
									placeholder="100"
									value={maxMarks}
									onChange={(event) => setMaxMarks(event.target.value)}
								/>
								{isEdit && maxFloor > 0 ? (
									<p className="mt-1 text-xs text-muted">Cannot go below {maxFloor} (highest score entered).</p>
								) : null}
							</div>
							<div>
								<label htmlFor="pass-marks" className="label-micro mb-1 block text-muted">Pass marks</label>
								<input
									id="pass-marks"
									type="number"
									inputMode="numeric"
									min={0}
									className="field"
									placeholder="35"
									value={passMarks}
									onChange={(event) => setPassMarks(event.target.value)}
								/>
							</div>
						</div>

						{error ? <p className="text-sm text-danger">{error}</p> : null}

						<button type="button" onClick={handleSave} disabled={busy} className="cta w-full">
							{busy ? "Saving..." : isEdit ? "Save changes" : `Create exam (${selected.length} classes)`}
						</button>
					</div>
				)}
			</div>
		</div>
	);
}
