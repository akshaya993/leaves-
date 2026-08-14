"use client";

// The apply-for-leave form. One card, one primary action.
//
// Field order was chosen with the product owner: leave type -> reason ->
// description -> dates. The day-count preview and the balance guard run on
// the SAME counter the server uses (lib/leaveConstants.js is shared), so the
// number the teacher sees before submitting is the number that gets charged.
// The server re-validates everything - this form is convenience, not security.

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
	DESCRIPTION_MAX,
	HALF_DAY_OPTIONS,
	LEAVE_TYPE_OPTIONS,
	REASON_TYPE_OPTIONS,
	countLeaveDays,
	formatDays,
} from "@/lib/leaveConstants";

export default function ApplyLeaveForm({ casualBalance, earnedBalance, minDate }) {
	const router = useRouter();

	const [leaveType, setLeaveType] = useState("casual");
	const [reasonType, setReasonType] = useState("casual");
	const [description, setDescription] = useState("");
	const [startDate, setStartDate] = useState("");
	const [endDate, setEndDate] = useState("");
	const [dayPart, setDayPart] = useState("full");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");

	// The half-day choice only makes sense for a single-day request.
	const singleDay = startDate !== "" && startDate === endDate;
	const halfDay = singleDay && dayPart !== "full" ? dayPart : null;

	const datesReady = startDate !== "" && endDate !== "";
	const totalDays = datesReady ? countLeaveDays(startDate, endDate, halfDay) : 0;
	const balance = leaveType === "earned" ? earnedBalance : casualBalance;
	const insufficient = datesReady && totalDays > balance;
	const nothingChargeable = datesReady && totalDays === 0;

	const canSubmit =
		!busy && datesReady && !insufficient && !nothingChargeable && endDate >= startDate;

	async function handleSubmit(event) {
		event.preventDefault();
		if (!canSubmit) return;

		setBusy(true);
		setError("");
		setSuccess("");

		try {
			const response = await fetch("/api/leaves/apply", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					startDate,
					endDate,
					halfDay,
					leaveType,
					reasonType,
					description,
				}),
			});
			const result = await response.json();

			if (!response.ok || !result.ok) {
				setError(result.error || "Something went wrong. Please try again.");
				return;
			}

			setSuccess(
				`Leave request submitted - ${formatDays(result.data.totalDays)} day(s), pending review.`
			);
			setStartDate("");
			setEndDate("");
			setDayPart("full");
			setDescription("");
			setReasonType("casual");
			setLeaveType("casual");
			router.refresh();
		} catch {
			setError("Could not reach the server. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<form onSubmit={handleSubmit} className="flex flex-col gap-4">
			<div>
				<label htmlFor="leave-type" className="label-micro mb-1 block text-muted">
					Leave type
				</label>
				<select
					id="leave-type"
					className="field"
					value={leaveType}
					onChange={(event) => setLeaveType(event.target.value)}
				>
					{LEAVE_TYPE_OPTIONS.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label} - {option.hint}
						</option>
					))}
				</select>
			</div>

			<div>
				<label htmlFor="leave-reason" className="label-micro mb-1 block text-muted">
					Reason
				</label>
				<select
					id="leave-reason"
					className="field"
					value={reasonType}
					onChange={(event) => setReasonType(event.target.value)}
				>
					{REASON_TYPE_OPTIONS.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
			</div>

			<div>
				<label htmlFor="leave-description" className="label-micro mb-1 block text-muted">
					Description (optional)
				</label>
				<textarea
					id="leave-description"
					className="field"
					rows={3}
					maxLength={DESCRIPTION_MAX}
					placeholder="A short note for the office..."
					value={description}
					onChange={(event) => setDescription(event.target.value)}
				/>
			</div>

			<div className="grid grid-cols-2 gap-3">
				<div>
					<label htmlFor="leave-start" className="label-micro mb-1 block text-muted">
						Start date
					</label>
					<input
						id="leave-start"
						type="date"
						className="field"
						min={minDate}
						value={startDate}
						onChange={(event) => {
							setStartDate(event.target.value);
							// Keep the range sane: an end date before the start is
							// meaningless, so pull it forward automatically.
							if (endDate && event.target.value > endDate) {
								setEndDate(event.target.value);
							}
						}}
					/>
				</div>
				<div>
					<label htmlFor="leave-end" className="label-micro mb-1 block text-muted">
						End date
					</label>
					<input
						id="leave-end"
						type="date"
						className="field"
						min={startDate || minDate}
						value={endDate}
						onChange={(event) => setEndDate(event.target.value)}
					/>
				</div>
			</div>

			{singleDay ? (
				<div>
					<span className="label-micro mb-1 block text-muted">Full day or half day</span>
					<div className="flex gap-2">
						{[{ value: "full", label: "Full day" }, ...HALF_DAY_OPTIONS].map((option) => (
							<button
								key={option.value}
								type="button"
								onClick={() => setDayPart(option.value)}
								className={`pill min-h-11 px-4 py-2 ${
									dayPart === option.value
										? "bg-cta text-cta-text"
										: "bg-raised text-muted"
								}`}
							>
								{option.label}
							</button>
						))}
					</div>
				</div>
			) : null}

			{datesReady ? (
				<p className="text-sm text-muted">
					Total days:{" "}
					<span className="text-body">{formatDays(totalDays)}</span>
					<span className="text-xs"> (Sundays are not counted)</span>
				</p>
			) : null}

			{insufficient ? (
				<p className="text-sm text-danger">
					Not enough {leaveType} leave balance - you have {formatDays(balance)} day(s) left.
				</p>
			) : null}
			{nothingChargeable ? (
				<p className="text-sm text-danger">
					That range has no leave days - Sundays are not counted.
				</p>
			) : null}
			{error ? <p className="text-sm text-danger">{error}</p> : null}
			{success ? <p className="text-sm text-ok">{success}</p> : null}

			<button type="submit" className="cta w-full" disabled={!canSubmit}>
				{busy ? "Submitting..." : "Apply for leave"}
			</button>
		</form>
	);
}
