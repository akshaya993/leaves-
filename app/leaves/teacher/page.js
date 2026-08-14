// The teacher's leave screen: balance, apply, history.
// Data comes straight from the repo (a server component may READ via repos;
// all writes still go through /api/leaves/*). The session and the kill switch
// are enforced by requireActiveSession; the role gate is proxy.js.

import { requireActiveSession } from "@/lib/guard";
import { todayIst } from "@/lib/leaveConstants";
import { getMyLeaveAccount, listMyLeaves } from "@/lib/repos/leaveRepo";
import MyLeaves from "@/components/leaves/MyLeaves";

export const metadata = { title: "My Leaves | Greenwood School" };

export default async function TeacherLeavesPage() {
	const { session } = await requireActiveSession();

	const account = await getMyLeaveAccount(session.profileId);
	const history = account ? await listMyLeaves(session.profileId) : [];

	return (
		<MyLeaves
			account={account}
			history={history}
			homeHref="/teacher"
			today={todayIst()}
		/>
	);
}
