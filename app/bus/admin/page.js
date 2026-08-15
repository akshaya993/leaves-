// The admin's fleet manager: create buses (with their driver logins), see the
// live fleet table, and assign students to buses. Server shell: data comes
// from the repo; writes happen in /api/bus/*.

import BackLink from "@/components/BackLink";
import BusAssignPanel from "@/components/bus/BusAssignPanel";
import CreateBusForm from "@/components/bus/CreateBusForm";
import { requireActiveSession } from "@/lib/guard";
import { listBuses, listStudentsWithBus } from "@/lib/repos/busRepo";

export const metadata = { title: "Buses | Greenwood School" };

export default async function BusAdminPage() {
	const { session } = await requireActiveSession();

	const [buses, students] = await Promise.all([
		listBuses(session.branchId),
		listStudentsWithBus(session.branchId),
	]);

	return (
		<div className="mx-auto w-full max-w-4xl px-4 py-8">
			<BackLink href="/admin" />
			<p className="label-micro mt-2 text-muted">PORTAL / BUS / ADMIN</p>
			<h1 className="mt-3 text-3xl">Fleet Manager</h1>
			<p className="mt-1 text-sm text-muted">
				Create buses, watch which are live, and assign students to routes.
			</p>

			<div className="mt-6">
				<CreateBusForm />
			</div>

			<div className="card mt-6 overflow-x-auto">
				<p className="label-micro text-muted">FLEET ({buses.length})</p>
				{buses.length === 0 ? (
					<p className="mt-4 text-sm text-muted">No buses yet. Create the first one above.</p>
				) : (
					<table className="mt-3 w-full text-sm">
						<thead>
							<tr className="border-b border-soft text-left">
								<th className="label-micro py-2 pr-3">Bus</th>
								<th className="label-micro py-2 pr-3">Route</th>
								<th className="label-micro py-2 pr-3">Driver login</th>
								<th className="label-micro py-2 pr-3">Live</th>
								<th className="label-micro py-2 pr-3">Last ping</th>
								<th className="label-micro py-2" />
							</tr>
						</thead>
						<tbody>
							{buses.map((bus) => (
								<tr key={bus.id} className="border-b border-soft align-top">
									<td className="py-3 pr-3 font-medium">{bus.busName}</td>
									<td className="py-3 pr-3 text-muted">{bus.routeName || "-"}</td>
									<td className="py-3 pr-3 font-mono text-xs">{bus.driverPhone}</td>
									<td className="py-3 pr-3">
										<span className={`pill ${bus.isLive ? "bg-ok-soft text-ok" : "bg-raised text-muted"}`}>
											{bus.isLive ? "Live" : "Off"}
										</span>
									</td>
									<td className="py-3 pr-3 text-xs text-muted">
										{bus.lastPingAt
											? new Date(bus.lastPingAt).toLocaleString("en-IN")
											: "never"}
									</td>
									<td className="py-3">
										<BusAssignPanel bus={bus} students={students} />
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>
		</div>
	);
}
