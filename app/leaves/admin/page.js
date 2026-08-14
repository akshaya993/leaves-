// The admin's leave management screen.
//
// Sections, top to bottom:
//   1. ON LEAVE TODAY     - approved leaves covering today
//   2. PENDING REQUESTS   - the review queue, per-row approve/reject + bulk
//   3. FILTER BY DATES    - custom date-range history, any status (a plain
//                           GET form: the URL carries the filter, the server
//                           does the query - no client JS needed)
//   4. ADMIN TOOLS        - assign leaves (credit) + the year reset
//   5. MY LEAVE ACCOUNT   - the admin's own balances/apply/history, rendered
//                           by the same shared component teachers and bus
//                           drivers use (an admin's own request lands in this
//                           same queue; a dedicated super-admin approver is
//                           planned future work - see the feature decisions)
//
// All data arrives via repo reads (server components may read; writes happen
// only in /api/leaves/*). The role gate (/leaves/admin -> admin) is proxy.js.

import BackLink from "@/components/BackLink";
import ApproveAllButton from "@/components/leaves/ApproveAllButton";
import AssignLeavesModal from "@/components/leaves/AssignLeavesModal";
import LeaveActionButtons from "@/components/leaves/LeaveActionButtons";
import MyLeaves from "@/components/leaves/MyLeaves";
import ResetYearButton from "@/components/leaves/ResetYearButton";
import { requireActiveSession } from "@/lib/guard";
import {
	LEAVE_STATUS_STYLES,
	formatDateRange,
	formatDays,
	isDateString,
	todayIst,
} from "@/lib/leaveConstants";
import {
	getLeavesInRange,
	getMyLeaveAccount,
	getOnLeaveToday,
	getPendingQueue,
	listMyLeaves,
} from "@/lib/repos/leaveRepo";

export const metadata = { title: "Leave Management | Greenwood School" };

function typeLabel(row) {
	const base = row.leaveType === "earned" ? "Earned" : "Casual";
	return row.halfDay ? `${base} · ${row.halfDay} half` : base;
}

export default async function AdminLeavesPage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const from = typeof sp?.from === "string" ? sp.from : "";
	const to = typeof sp?.to === "string" ? sp.to : "";
	const rangeValid = isDateString(from) && isDateString(to) && to >= from;

	const [account, history, pending, onLeaveToday, rangeItems] = await Promise.all([
		getMyLeaveAccount(session.profileId),
		listMyLeaves(session.profileId),
		getPendingQueue(session.branchId),
		getOnLeaveToday(session.branchId),
		rangeValid ? getLeavesInRange(session.branchId, from, to) : Promise.resolve(null),
	]);

	return (
		<div className="mx-auto w-full max-w-5xl px-4 py-8">
			<BackLink href="/admin" />

			<p className="label-micro mt-2 text-muted">PORTAL / LEAVES / ADMIN</p>
			<h1 className="mt-3 text-3xl">Leave Management</h1>
			<p className="mt-1 text-sm text-muted">
				Review requests, see who is away, and manage yearly balances.
			</p>

			{/* ---------- ON LEAVE TODAY ---------- */}
			<div className="card mt-8 border-l-[3px] border-l-warn">
				<p className="label-micro text-muted">ON LEAVE TODAY</p>
				<p className="mt-2 font-serif text-4xl">{onLeaveToday.length}</p>
				{onLeaveToday.length === 0 ? (
					<p className="mt-1 text-xs text-muted">Nobody is on approved leave today.</p>
				) : (
					<ul className="mt-3 flex flex-col gap-2">
						{onLeaveToday.map((row) => (
							<li key={row.id} className="flex items-center justify-between text-sm">
								<span>
									{row.fullName}
									<span className="ml-2 text-xs uppercase text-muted">{row.role}</span>
								</span>
								<span className="text-xs text-muted">
									{formatDateRange(row.startDate, row.endDate)}
									{row.halfDay ? ` · ${row.halfDay} half` : ""}
								</span>
							</li>
						))}
					</ul>
				)}
			</div>

			{/* ---------- PENDING QUEUE ---------- */}
			<div className="card mt-6">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<p className="label-micro text-muted">PENDING REQUESTS ({pending.length})</p>
					<ApproveAllButton pendingCount={pending.length} />
				</div>

				{pending.length === 0 ? (
					<p className="mt-4 text-sm text-muted">
						No requests waiting. New applications appear here and in your bell.
					</p>
				) : (
					<div className="mt-4 overflow-x-auto">
						<table className="w-full text-sm">
							<thead>
								<tr className="border-b border-soft text-left">
									<th className="label-micro py-2 pr-3">Staff</th>
									<th className="label-micro py-2 pr-3">Dates</th>
									<th className="label-micro py-2 pr-3">Days</th>
									<th className="label-micro py-2 pr-3">Type</th>
									<th className="label-micro py-2 pr-3">Reason</th>
									<th className="label-micro py-2 pr-3">Description</th>
									<th className="label-micro py-2">Actions</th>
								</tr>
							</thead>
							<tbody>
								{pending.map((row) => (
									<tr key={row.id} className="border-b border-soft">
										<td className="py-3 pr-3 whitespace-nowrap">
											{row.fullName}
											<span className="ml-2 text-xs uppercase text-muted">{row.role}</span>
										</td>
										<td className="py-3 pr-3 whitespace-nowrap">
											{formatDateRange(row.startDate, row.endDate)}
										</td>
										<td className="py-3 pr-3">{formatDays(row.totalDays)}</td>
										<td className="py-3 pr-3">{typeLabel(row)}</td>
										<td className="py-3 pr-3 capitalize">{row.reasonType}</td>
										<td className="max-w-48 py-3 pr-3 text-xs text-muted">
											{row.description || "-"}
										</td>
										<td className="py-3">
											<LeaveActionButtons
												leaveId={row.id}
												teacherName={row.fullName}
												dateRange={formatDateRange(row.startDate, row.endDate)}
											/>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>

			{/* ---------- CUSTOM DATE RANGE FILTER ---------- */}
			<div className="card mt-6">
				<p className="label-micro text-muted">FILTER BY DATES</p>
				<form method="GET" className="mt-4 flex flex-wrap items-end gap-3">
					<div>
						<label htmlFor="range-from" className="label-micro mb-1 block text-muted">
							From
						</label>
						<input
							id="range-from"
							name="from"
							type="date"
							className="field"
							defaultValue={from}
						/>
					</div>
					<div>
						<label htmlFor="range-to" className="label-micro mb-1 block text-muted">
							To
						</label>
						<input
							id="range-to"
							name="to"
							type="date"
							className="field"
							defaultValue={to}
						/>
					</div>
					<button type="submit" className="cta">
						Apply filter
					</button>
				</form>

				{rangeItems !== null ? (
					rangeItems.length === 0 ? (
						<p className="mt-4 text-sm text-muted">
							No leave requests touch this window.
						</p>
					) : (
						<div className="mt-4 overflow-x-auto">
							<table className="w-full text-sm">
								<thead>
									<tr className="border-b border-soft text-left">
										<th className="label-micro py-2 pr-3">Staff</th>
										<th className="label-micro py-2 pr-3">Dates</th>
										<th className="label-micro py-2 pr-3">Days</th>
										<th className="label-micro py-2 pr-3">Type</th>
										<th className="label-micro py-2 pr-3">Reason</th>
										<th className="label-micro py-2">Status</th>
									</tr>
								</thead>
								<tbody>
									{rangeItems.map((row) => (
										<tr key={row.id} className="border-b border-soft">
											<td className="py-3 pr-3 whitespace-nowrap">
												{row.fullName}
												<span className="ml-2 text-xs uppercase text-muted">{row.role}</span>
											</td>
											<td className="py-3 pr-3 whitespace-nowrap">
												{formatDateRange(row.startDate, row.endDate)}
											</td>
											<td className="py-3 pr-3">{formatDays(row.totalDays)}</td>
											<td className="py-3 pr-3">{typeLabel(row)}</td>
											<td className="py-3 pr-3 capitalize">{row.reasonType}</td>
											<td className="py-3">
												<span className={`pill ${LEAVE_STATUS_STYLES[row.status] ?? ""}`}>
													{row.status}
												</span>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					)
				) : null}
			</div>

			{/* ---------- ADMIN TOOLS ---------- */}
			<div className="card mt-6">
				<p className="label-micro text-muted">ADMIN TOOLS</p>
				<p className="mt-2 text-sm text-muted">
					Credit leaves to selected staff or everyone, and reset the leave year
					(casual buckets only - earned balances carry forward).
				</p>
				<div className="mt-4 flex flex-wrap items-start gap-3">
					<AssignLeavesModal />
					<ResetYearButton />
				</div>
			</div>

			{/* ---------- MY LEAVE ACCOUNT ---------- */}
			<div className="card mt-6">
				<MyLeaves
					embedded
					account={account}
					history={history}
					homeHref="/admin"
					today={todayIst()}
				/>
			</div>
		</div>
	);
}
