// The bus driver's leave screen. Identical to the teacher's by design - the
// shared MyLeaves component renders the whole thing, only the back-link
// target differs. The role gate (/leaves/bus -> bus) lives in proxy.js.

import { requireActiveSession } from "@/lib/guard";
import { todayIst } from "@/lib/leaveConstants";
import { getMyLeaveAccount, listMyLeaves } from "@/lib/repos/leaveRepo";
import MyLeaves from "@/components/leaves/MyLeaves";

export const metadata = { title: "My Leaves | Greenwood School" };

export default async function BusLeavesPage() {
	const { session } = await requireActiveSession();

	const account = await getMyLeaveAccount(session.profileId);
	const history = account ? await listMyLeaves(session.profileId) : [];

	return (
		<MyLeaves
			account={account}
			history={history}
			homeHref="/bus"
			today={todayIst()}
		/>
	);
}
