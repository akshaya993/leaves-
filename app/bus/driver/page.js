// The bus driver's screen - one giant foolproof toggle, nothing else. This is
// what a role='bus' login lands on (app/page.js sends them straight here).
// The page is a server shell that finds the driver's own bus; the console is
// the client component with the GPS watch.

import DriverConsole from "@/components/bus/DriverConsole";
import { requireActiveSession } from "@/lib/guard";
import { getBusByProfileId } from "@/lib/repos/busRepo";

export const metadata = { title: "Drive | Greenwood School" };

export default async function BusDriverPage() {
	const { session } = await requireActiveSession();

	const bus = await getBusByProfileId(session.profileId);

	return (
		<div className="mx-auto w-full max-w-xl px-4 py-8">
			<p className="label-micro text-muted">PORTAL / BUS / DRIVER</p>
			<h1 className="mt-3 text-3xl">{bus ? bus.busName : "No bus assigned"}</h1>
			<p className="mt-1 text-sm text-muted">
				{bus ? (bus.routeName || "No route name") : "The office has not linked a bus to this account yet."}
			</p>

			<div className="mt-6">
				{bus ? (
					<DriverConsole bus={bus} />
				) : (
					<div className="card">
						<p className="text-sm text-muted">
							Ask the office to create your bus from the Fleet Manager page.
						</p>
					</div>
				)}
			</div>
		</div>
	);
}
