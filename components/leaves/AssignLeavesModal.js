"use client";

// The Assign Leaves modal: credit N days to the casual OR earned bucket of
// selected staff (or everyone at once). Additive - it never resets anything.
//
// The staff list is fetched only when the modal opens (one small GET), then
// the search box filters it in the browser. Whole numbers only, 1-30, per the
// locked rules. Everyone actually credited gets a bell notification.

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
	ASSIGN_MAX,
	ASSIGN_MIN,
	LEAVE_TYPE_OPTIONS,
	formatDays,
} from "@/lib/leaveConstants";

export default function AssignLeavesModal() {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [loading, setLoading] = useState(false);
	const [staff, setStaff] = useState([]);
	const [loadError, setLoadError] = useState("");
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState([]);
	const [leaveType, setLeaveType] = useState("casual");
	const [amount, setAmount] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");

	async function openModal() {
		setOpen(true);
		setError("");
		setSuccess("");
		if (staff.length > 0) return; // fetched once per page load

		setLoading(true);
		setLoadError("");
		try {
			const response = await fetch("/api/leaves/assign");
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setLoadError(result.error || "Could not load the staff list.");
				return;
			}
			setStaff(result.data.staff);
		} catch {
			setLoadError("Could not reach the server. Please try again.");
		} finally {
			setLoading(false);
		}
	}

	const needle = search.trim().toLowerCase();
	const visible = needle
		? staff.filter((person) => person.fullName.toLowerCase().includes(needle))
		: staff;
	const allVisibleSelected =
		visible.length > 0 && visible.every((person) => selected.includes(person.id));

	function toggleOne(id) {
		setSelected((current) =>
			current.includes(id)
				? current.filter((existing) => existing !== id)
				: [...current, id]
		);
	}

	function toggleAllVisible() {
		setSelected((current) =>
			allVisibleSelected
				? current.filter((id) => !visible.some((person) => person.id === id))
				: [...new Set([...current, ...visible.map((person) => person.id)])]
		);
	}

	async function handleAssign() {
		if (busy) return;
		setError("");
		setSuccess("");

		const parsedAmount = Number(amount);
		if (selected.length === 0) {
			setError("Select at least one person.");
			return;
		}
		if (!Number.isInteger(parsedAmount) || parsedAmount < ASSIGN_MIN || parsedAmount > ASSIGN_MAX) {
			setError(`Enter a whole number of days between ${ASSIGN_MIN} and ${ASSIGN_MAX}.`);
			return;
		}

		const sure = window.confirm(
			`Add ${parsedAmount} ${leaveType} leave(s) to ${selected.length} selected people? This ADDS to their current ${leaveType} total.`
		);
		if (!sure) return;

		setBusy(true);
		try {
			const response = await fetch("/api/leaves/assign", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ profileIds: selected, amount: parsedAmount, leaveType }),
			});
			const result = await response.json();
			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}
			setSuccess(`Credited ${parsedAmount} ${leaveType} leave(s) to ${result.data.updatedCount} people.`);
			setSelected([]);
			setAmount("");
			router.refresh();
		} catch {
			setError("Could not reach the server. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	if (!open) {
		return (
			<button type="button" onClick={openModal} className="cta">
				Assign leaves
			</button>
		);
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-page/80 p-4">
			<div className="card max-h-[90vh] w-full max-w-lg overflow-y-auto">
				<div className="flex items-center justify-between">
					<p className="label-micro text-muted">ASSIGN LEAVES</p>
					<button
						type="button"
						onClick={() => setOpen(false)}
						className="icon-button"
						aria-label="Close"
					>
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
							<path d="M18 6 6 18M6 6l12 12" />
						</svg>
					</button>
				</div>

				{loading ? (
					<p className="mt-6 text-sm text-muted">Loading the staff list...</p>
				) : loadError ? (
					<p className="mt-6 text-sm text-danger">{loadError}</p>
				) : (
					<>
						<input
							type="text"
							className="field mt-4"
							placeholder="Search by name..."
							value={search}
							onChange={(event) => setSearch(event.target.value)}
						/>

						<label className="mt-3 flex min-h-11 items-center gap-3 border-b border-soft text-sm">
							<input
								type="checkbox"
								checked={allVisibleSelected}
								onChange={toggleAllVisible}
								className="h-4 w-4"
							/>
							<span className="label-micro text-muted">Select all ({visible.length})</span>
						</label>

						<div className="max-h-56 overflow-y-auto">
							{visible.map((person) => (
								<label
									key={person.id}
									className="flex min-h-11 items-center justify-between gap-3 border-b border-soft text-sm"
								>
									<span className="flex items-center gap-3">
										<input
											type="checkbox"
											checked={selected.includes(person.id)}
											onChange={() => toggleOne(person.id)}
											className="h-4 w-4"
										/>
										<span>
											{person.fullName}
											<span className="ml-2 text-xs uppercase text-muted">{person.role}</span>
										</span>
									</span>
									<span className="text-xs text-muted">
										C {formatDays(person.casualTotal)} · E {formatDays(person.earnedTotal)}
									</span>
								</label>
							))}
						</div>

						<div className="mt-4">
							<span className="label-micro mb-1 block text-muted">Add to which bucket</span>
							<div className="flex gap-2">
								{LEAVE_TYPE_OPTIONS.map((option) => (
									<button
										key={option.value}
										type="button"
										onClick={() => setLeaveType(option.value)}
										className={`pill min-h-11 px-4 py-2 ${
											leaveType === option.value
												? "bg-cta text-cta-text"
												: "bg-raised text-muted"
										}`}
									>
										{option.label}
									</button>
								))}
							</div>
						</div>

						<div className="mt-4">
							<label htmlFor="assign-amount" className="label-micro mb-1 block text-muted">
								Number of leaves to add
							</label>
							<input
								id="assign-amount"
								type="number"
								inputMode="numeric"
								min={ASSIGN_MIN}
								max={ASSIGN_MAX}
								step="1"
								className="field"
								placeholder={`${ASSIGN_MIN}-${ASSIGN_MAX}, whole days`}
								value={amount}
								onChange={(event) => setAmount(event.target.value)}
							/>
						</div>

						{error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
						{success ? <p className="mt-3 text-sm text-ok">{success}</p> : null}

						<button
							type="button"
							onClick={handleAssign}
							disabled={busy}
							className="cta mt-4 w-full"
						>
							{busy ? "Updating..." : `Update leave balances (${selected.length} selected)`}
						</button>
					</>
				)}
			</div>
		</div>
	);
}
