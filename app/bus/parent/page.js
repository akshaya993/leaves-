// The parent's live tracker: pick a bus (plain list - the owner's choice),
// watch its live position, set the arrival alarm. Server shell reads the bus
// list; ParentTracker owns the polling and the alarm.

import BackLink from "@/components/BackLink";
import ParentTracker from "@/components/bus/ParentTracker";
import { requireActiveSession } from "@/lib/guard";
import { listBusesForParent } from "@/lib/repos/busRepo";

export const metadata = { title: "Bus Tracking | Greenwood School" };

export default async function BusParentPage() {
	const { session } = await requireActiveSession();

	const buses = await listBusesForParent(session.branchId);

	return (
		<div className="mx-auto w-full max-w-2xl px-4 py-8">
			<BackLink href="/parent" />
			<p className="label-micro mt-2 text-muted">PORTAL / BUS</p>
			<h1 className="mt-3 text-3xl">Bus Tracking</h1>
			<p className="mt-1 text-sm text-muted">
				Live position of the school buses, plus an alarm that buzzes your phone
				before the bus reaches you.
			</p>

			<div className="mt-6">
				<ParentTracker buses={buses} />
			</div>
		</div>
	);
}
