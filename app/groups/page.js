// The groups & chat home - ONE page for every role (the owner's rules drive
// what each role sees inside):
//   parent: class groups of their children - read + post + react (no DMs)
//   teacher/admin: those + Staff Room + staff-created groups + 1-on-1 chats
//   admin additionally sees every class/staff group in the branch (management)
// Bus drivers are excluded by the /groups gate in proxy.js (no memberships).
//
// The page is a server shell: it reads the initial group list and (for staff)
// the staff directory straight from the repo, and hands them to the client
// app. Polls and writes then go through /api/groups/*.

import GroupsApp from "@/components/groups/GroupsApp";
import { requireActiveSession } from "@/lib/guard";
import { getUserGroups, listStaffDirectory } from "@/lib/repos/groupRepo";

export const metadata = { title: "Groups | Greenwood School" };

export default async function GroupsPage({ searchParams }) {
	const { session } = await requireActiveSession();

	// Next.js 16: searchParams arrives as a Promise.
	const sp = await searchParams;
	const deepLink = Number(sp?.g);
	const initialSelectedId =
		Number.isInteger(deepLink) && deepLink > 0 ? deepLink : null;

	// Membership-only for EVERY role, the owner's rule: nobody sees a group
	// they are not in - including the admin (who is seeded into every class
	// group + the Staff Room, so nothing is lost).
	const groups = await getUserGroups(session.profileId);

	// The DM picker and the new-group checklist share this one list.
	const staffDirectory = ["admin", "teacher"].includes(session.role)
		? await listStaffDirectory(session.branchId, session.profileId)
		: [];

	return (
		<GroupsApp
			me={{ profileId: session.profileId, role: session.role }}
			initialGroups={groups}
			initialSelectedId={initialSelectedId}
			staffDirectory={staffDirectory}
		/>
	);
}
