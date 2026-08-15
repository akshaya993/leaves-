"use client";

// Admin's per-bus student assignment panel: who rides this bus, add one,
// remove one. A student has exactly ONE bus (the DB's primary key), so
// assigning a child who already rides elsewhere MOVES them - the confirm
// text says so.

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function BusAssignPanel({ bus, students }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [pickId, setPickId] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	const assigned = students.filter((student) => student.busId === bus.id);
	const needle = search.trim().toLowerCase();
	const candidates = students.filter((student) => student.busId !== bus.id)
		.filter((student) =>
			needle
				? student.fullName.toLowerCase().includes(needle) ||
					student.className.toLowerCase().includes(needle)
				: true
		);

	async function handleAssign() {
		const studentId = Number(pickId);
		if (!studentId || busy) return;
		const student = students.find((s) => s.studentId === studentId);
		const moves = student?.busId != null;
		const sure = window.confirm(
			moves
				? `${student?.fullName} already rides another bus. Move them to ${bus.busName}?`
				: `Assign ${student?.fullName} to ${bus.busName}?`
		);
		if (!sure) return;

		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/bus/assign", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ studentId, busId: bus.id }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not assign.");
				return;
			}
			setPickId("");
			setSearch("");
			router.refresh();
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	async function handleRemove(student) {
		if (busy) return;
		const sure = window.confirm(`Remove ${student.fullName} from ${bus.busName}?`);
		if (!sure) return;
		setBusy(true);
		setError("");
		try {
			const response = await fetch("/api/bus/assign", {
				method: "DELETE",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ studentId: student.studentId }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Could not remove.");
				return;
			}
			router.refresh();
		} catch {
			setError("Could not reach the server.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div>
			<button
				type="button"
				className="label-micro text-muted underline"
				onClick={() => setOpen((current) => !current)}
			>
				{open ? "Hide students" : `Students (${assigned.length})`}
			</button>

			{open ? (
				<div className="mt-3 rounded-lg border border-line p-3">
					<p className="label-micro text-muted">RIDING THIS BUS ({assigned.length})</p>
					{assigned.length === 0 ? (
						<p className="mt-2 text-xs text-muted">No students assigned yet.</p>
					) : (
						<ul className="mt-2 flex flex-col divide-y divide-soft">
							{assigned.map((student) => (
								<li key={student.studentId} className="flex items-center justify-between gap-2 py-2 text-sm">
									<span>
										{student.rollNumber}. {student.fullName}
										<span className="ml-2 text-xs text-muted">{student.className}</span>
									</span>
									<button
										type="button"
										className="pill min-h-9 bg-danger-soft px-3 py-1 text-danger"
										onClick={() => handleRemove(student)}
										disabled={busy}
									>
										Remove
									</button>
								</li>
							))}
						</ul>
					)}

					<p className="label-micro mt-3 text-muted">ADD A STUDENT</p>
					<input
						type="text"
						className="field mt-2"
						placeholder="Search name or class..."
						value={search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<div className="mt-2 flex gap-2">
						<select
							className="field min-w-0 flex-1"
							value={pickId}
							onChange={(event) => setPickId(event.target.value)}
						>
							<option value="">Pick a student...</option>
							{candidates.slice(0, 60).map((student) => (
								<option key={student.studentId} value={student.studentId}>
									{student.className} · {student.rollNumber}. {student.fullName}
									{student.busId ? " (on another bus)" : ""}
								</option>
							))}
						</select>
						<button
							type="button"
							className="cta shrink-0"
							onClick={handleAssign}
							disabled={!pickId || busy}
						>
							Assign
						</button>
					</div>
					{error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
				</div>
			) : null}
		</div>
	);
}
