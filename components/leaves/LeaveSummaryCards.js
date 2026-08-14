import { formatDays } from "@/lib/leaveConstants";

/**
 * The two balance cards at the top of every "My Leaves" screen.
 *
 * Two buckets, one card each, because the two behave differently at year end:
 * casual resets to zero, earned carries forward - the caption under each
 * number says so, so nobody is surprised in April.
 *
 * The big number is the BALANCE (total - used), which is the only number a
 * teacher actually needs before applying. Purely presentational.
 */
export default function LeaveSummaryCards({ account }) {
	const cards = [
		{
			label: "Casual leaves",
			balance: account.casualBalance,
			caption: `${formatDays(account.casualUsed)} used of ${formatDays(account.casualTotal)} · resets every year`,
		},
		{
			label: "Earned leaves",
			balance: account.earnedBalance,
			caption: `${formatDays(account.earnedUsed)} used of ${formatDays(account.earnedTotal)} · carries forward`,
		},
	];

	return (
		<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
			{cards.map((card) => (
				<div
					key={card.label}
					className="card border-l-[3px] border-l-ok"
				>
					<p className="label-micro text-muted">{card.label}</p>
					<p className="mt-2 font-serif text-4xl">{formatDays(card.balance)}</p>
					<p className="mt-1 text-xs text-muted">{card.caption}</p>
				</div>
			))}
		</div>
	);
}
