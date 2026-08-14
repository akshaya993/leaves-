// components/leaves/MyLeaves.js
// The complete "My Leaves" screen: balance cards, the apply form, and the
// request history. Shared by THREE pages - /leaves/teacher, /leaves/bus and
// the admin's own account section - so the apply flow exists in exactly one
// place. A server component: all data arrives as props from the page.

import BackLink from "@/components/BackLink";
import ApplyLeaveForm from "@/components/leaves/ApplyLeaveForm";
import CancelLeaveButton from "@/components/leaves/CancelLeaveButton";
import LeaveSummaryCards from "@/components/leaves/LeaveSummaryCards";
import {
	LEAVE_STATUS_STYLES,
	formatDateRange,
	formatDays,
} from "@/lib/leaveConstants";

// Whole-row tint, per the feature prompt: green for approved, red for
// rejected, neutral for pending. Cancelled rows simply go quiet.
const ROW_STYLES = {
	approved: "bg-ok-soft",
	rejected: "bg-danger-soft",
	pending: "",
	cancelled: "opacity-60",
};

function typeLabel(row) {
	const base = row.leaveType === "earned" ? "Earned" : "Casual";
	return row.halfDay ? `${base} · ${row.halfDay} half` : base;
}

export default function MyLeaves({ account, history, homeHref, today, embedded = false }) {
	return (
		<div className={embedded ? "w-full" : "mx-auto w-full max-w-3xl px-4 py-8"}>
			{embedded ? null : <BackLink href={homeHref} />}

			{embedded ? (
				<h2 className="text-2xl">My Leave Account</h2>
			) : (
				<>
					<p className="label-micro mt-2 text-muted">PORTAL / LEAVES</p>
					<h1 className="mt-3 text-3xl">My Leaves</h1>
					<p className="mt-1 text-sm text-muted">
						Check your balance, apply for leave, and track every request.
					</p>
				</>
			)}

			{!account ? (
				<div className="card mt-8">
					<p className="text-sm">
						No leave account is set up for this profile yet. Please contact the
						school office.
					</p>
				</div>
			) : (
				<>
					<div className="mt-8">
						<LeaveSummaryCards account={account} />
					</div>

					<div className="card mt-6">
						<p className="label-micro text-muted">APPLY FOR LEAVE</p>
						<div className="mt-4">
							<ApplyLeaveForm
								casualBalance={account.casualBalance}
								earnedBalance={account.earnedBalance}
								minDate={today}
							/>
						</div>
					</div>

					<div className="card mt-6">
						<p className="label-micro text-muted">LEAVE HISTORY</p>
						{history.length === 0 ? (
							<p className="mt-4 text-sm text-muted">
								No leave requests yet. Your applications will appear here.
							</p>
						) : (
							<div className="mt-4 overflow-x-auto">
								<table className="w-full text-sm">
									<thead>
										<tr className="border-b border-soft text-left">
											<th className="label-micro py-2 pr-3">Dates</th>
											<th className="label-micro py-2 pr-3">Days</th>
											<th className="label-micro py-2 pr-3">Type</th>
											<th className="label-micro py-2 pr-3">Reason</th>
											<th className="label-micro py-2 pr-3">Description</th>
											<th className="label-micro py-2 pr-3">Status</th>
											<th className="label-micro py-2" />
										</tr>
									</thead>
									<tbody>
										{history.map((row) => {
											const cancellable =
												row.status === "pending" && row.startDate > today;
											return (
												<tr
													key={row.id}
													className={`border-b border-soft ${ROW_STYLES[row.status] ?? ""}`}
												>
													<td className="py-3 pr-3 whitespace-nowrap">
														{formatDateRange(row.startDate, row.endDate)}
													</td>
													<td className="py-3 pr-3">{formatDays(row.totalDays)}</td>
													<td className="py-3 pr-3">{typeLabel(row)}</td>
													<td className="py-3 pr-3 capitalize">{row.reasonType}</td>
													<td className="max-w-40 py-3 pr-3 text-xs text-muted">
														{row.description || "-"}
													</td>
													<td className="py-3 pr-3">
														<span className={`pill ${LEAVE_STATUS_STYLES[row.status] ?? ""}`}>
															{row.status}
														</span>
													</td>
													<td className="py-3">
														{cancellable ? <CancelLeaveButton leaveId={row.id} /> : null}
													</td>
												</tr>
											);
										})}
									</tbody>
								</table>
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
