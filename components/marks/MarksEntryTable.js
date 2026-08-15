"use client";

// The marks entry grid - the heart of the teacher flow.
//
// THE ANTI-DATA-LOSS RULE: every keystroke is mirrored into localStorage
// (keyed by exam+class), so a half-entered sheet survives a dead battery or a
// closed tab. localStorage is read ONLY after mount (useEffect) - reading it
// during render would make the server's HTML and the client's first paint
// disagree (hydration mismatch). On successful submit the draft is cleared.
//
// Rows left blank are "not entered yet" - they are skipped on submit and never
// become absent or zero. Absent is an explicit toggle per row (stored as score
// 0 + a flag, so Absent and a genuine 0 stay distinguishable forever).
// Validation rules come from lib/marksConstants.js - the same module the
// server enforces, so the red border can never disagree with the backend.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { formatScore, scoreError } from "@/lib/marksConstants";

export default function MarksEntryTable({
	examId,
	classId,
	subjectId,
	examName,
	className,
	subjectName,
	maxMarks,
	passMarks,
	students,
}) {
	const router = useRouter();
	// The draft key includes the subject: a teacher may have half-entered
	// sheets for two subjects of the same exam and class at once.
	const storageKey = `marks-draft-${examId}-${classId}-${subjectId}`;

	// rows: { [studentId]: { score: string, isAbsent: boolean } }
	const [rows, setRows] = useState(() => {
		const initial = {};
		for (const student of students) {
			initial[student.studentId] = {
				score: student.entered && !student.isAbsent ? String(student.score) : "",
				isAbsent: student.entered ? student.isAbsent : false,
			};
		}
		return initial;
	});
	const [draftRestored, setDraftRestored] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");

	// After mount only: restore the on-device draft, if one exists.
	// The zero-timeout defers the restore out of the effect's synchronous body -
	// React's lint rules forbid calling setState directly inside an effect.
	useEffect(() => {
		const timer = setTimeout(() => {
			try {
				const raw = window.localStorage.getItem(storageKey);
				if (!raw) return;
				const draft = JSON.parse(raw);
				setRows((current) => {
					const merged = { ...current };
					for (const student of students) {
						const saved = draft[student.studentId];
						if (saved && (saved.score !== "" || saved.isAbsent)) {
							merged[student.studentId] = saved;
						}
					}
					return merged;
				});
				setDraftRestored(true);
			} catch {
				// A corrupt draft is thrown away, never trusted.
			}
		}, 0);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [storageKey]);

	// Mirror every change into localStorage as it is typed.
	useEffect(() => {
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(rows));
		} catch {
			// Storage full or unavailable: the sheet still works, the draft just
			// does not persist. Never block a teacher over a convenience.
		}
	}, [rows, storageKey]);

	function setScore(studentId, value) {
		setRows((current) => ({
			...current,
			[studentId]: { ...current[studentId], score: value, isAbsent: false },
		}));
	}

	function toggleAbsent(studentId) {
		setRows((current) => ({
			...current,
			[studentId]: {
				score: current[studentId].isAbsent ? "" : current[studentId].score,
				isAbsent: !current[studentId].isAbsent,
			},
		}));
	}

	// Live validation: rowId -> error message, for red inputs and the submit gate.
	const rowErrors = useMemo(() => {
		const errors = {};
		for (const student of students) {
			const row = rows[student.studentId];
			if (!row || row.isAbsent || row.score.trim() === "") continue;
			const problem = scoreError(row.score, maxMarks);
			if (problem) errors[student.studentId] = problem;
		}
		return errors;
	}, [rows, students, maxMarks]);

	const stats = useMemo(() => {
		let entered = 0;
		let absent = 0;
		for (const student of students) {
			const row = rows[student.studentId];
			if (!row) continue;
			if (row.isAbsent) absent += 1;
			else if (row.score.trim() !== "") entered += 1;
		}
		return { entered, absent, total: students.length };
	}, [rows, students]);

	const hasErrors = Object.keys(rowErrors).length > 0;
	const nothingToSave = stats.entered === 0 && stats.absent === 0;

	async function handleSubmit() {
		if (busy || hasErrors || nothingToSave) return;
		const sure = window.confirm(
			`Save ${subjectName} marks for ${className} (${examName})?\n\n` +
				`${stats.entered} score(s) and ${stats.absent} absent. ` +
				`Parents of this class are notified immediately.`
		);
		if (!sure) return;

		setBusy(true);
		setError("");
		setSuccess("");

		const payloadRows = students
			.map((student) => {
				const row = rows[student.studentId];
				if (!row) return null;
				if (row.isAbsent) return { studentId: student.studentId, isAbsent: true };
				if (row.score.trim() === "") return null; // blank = not entered = skip
				return { studentId: student.studentId, score: Number(row.score), isAbsent: false };
			})
			.filter(Boolean);

		try {
			const response = await fetch("/api/marks/submit", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ examId, classId, subjectId, rows: payloadRows }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			try {
				window.localStorage.removeItem(storageKey);
			} catch {
				// Clearing the draft is housekeeping, never an error worth showing.
			}
			setDraftRestored(false);
			setSuccess(
				`Saved ${result.data.savedCount} row(s). Parents have been notified.`
			);
			router.refresh();
		} catch {
			setError("Could not reach the server. Your entries are still saved on this device.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="card">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="label-micro text-muted">
					{subjectName} · out of {formatScore(maxMarks)} · pass {formatScore(passMarks)}
				</p>
				<p className="label-micro text-muted">
					Entered {stats.entered + stats.absent}/{stats.total}
					{stats.absent > 0 ? ` · ${stats.absent} absent` : ""}
				</p>
			</div>

			{draftRestored ? (
				<p className="mt-2 text-xs text-warn">
					Unsaved entries restored from this device. Submit to save them for everyone.
				</p>
			) : null}

			<div className="mt-4 overflow-x-auto">
				<table className="w-full text-sm">
					<thead>
						<tr className="border-b border-soft text-left">
							<th className="label-micro py-2 pr-3">Roll</th>
							<th className="label-micro py-2 pr-3">Student</th>
							<th className="label-micro py-2 pr-3">Marks (max {formatScore(maxMarks)})</th>
							<th className="label-micro py-2">Absent</th>
						</tr>
					</thead>
					<tbody>
						{students.map((student) => {
							const row = rows[student.studentId] ?? { score: "", isAbsent: false };
							const rowError = rowErrors[student.studentId];
							const dirty =
								(!student.entered && (row.score !== "" || row.isAbsent)) ||
								(student.entered &&
									(row.isAbsent !== student.isAbsent ||
										(!row.isAbsent && row.score !== String(student.score))));
							return (
								<tr key={student.studentId} className="border-b border-soft">
									<td className="py-2 pr-3 text-muted">{student.rollNumber}</td>
									<td className="py-2 pr-3">{student.fullName}</td>
									<td className="py-2 pr-3">
										{row.isAbsent ? (
											<span className="pill bg-warn-soft text-warn">Absent</span>
										) : (
											<input
												type="text"
												inputMode="decimal"
												className={`field max-w-28 ${rowError ? "border-danger" : ""}`}
												value={row.score}
												placeholder="0"
												onChange={(event) => setScore(student.studentId, event.target.value)}
											/>
										)}
										{rowError ? (
											<span className="mt-1 block text-xs text-danger">{rowError}</span>
										) : null}
										{!rowError && dirty ? (
											<span className="mt-1 block text-xs text-ok">Saved temporarily ✓</span>
										) : null}
									</td>
									<td className="py-2">
										<button
											type="button"
											onClick={() => toggleAbsent(student.studentId)}
											className={`pill min-h-11 px-4 py-2 ${
												row.isAbsent
													? "bg-warn-soft text-warn"
													: "bg-raised text-muted"
											}`}
										>
											{row.isAbsent ? "Undo absent" : "Mark absent"}
										</button>
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>

			{hasErrors ? (
				<p className="mt-3 text-sm text-danger">
					Fix the red fields before submitting - marks must be 0 to {formatScore(maxMarks)}.
				</p>
			) : null}
			{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
			{success ? <p className="mt-3 text-sm text-ok">{success}</p> : null}

			<div className="sticky bottom-0 -mx-2 mt-4 bg-surface px-2 py-3">
				<button
					type="button"
					onClick={handleSubmit}
					disabled={busy || hasErrors || nothingToSave}
					className="cta w-full"
				>
					{busy
						? "Saving..."
						: students.some((student) => student.entered)
							? "Update marks"
							: "Submit marks"}
				</button>
			</div>
		</div>
	);
}
