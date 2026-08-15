// The admin's post manager: Create (the composer) + History (the grid).
// Server shell - data comes from the repo; every write goes through
// /api/posts/*. Only admins reach this page (the proxy gate), and the routes
// re-check the role anyway.

import BackLink from "@/components/BackLink";
import AdminPostsManager from "@/components/posts/AdminPostsManager";
import { requireActiveSession } from "@/lib/guard";
import { listFeed, listFolders } from "@/lib/repos/postRepo";

export const metadata = { title: "Manage Posts | Greenwood School" };

export default async function AdminPostsPage() {
	const { session } = await requireActiveSession();

	const [posts, folders] = await Promise.all([
		listFeed(session.branchId, { limit: 50, profileId: session.profileId }),
		listFolders(session.branchId),
	]);

	return (
		<div className="mx-auto w-full max-w-4xl px-4 py-8">
			<BackLink href="/admin" />
			<p className="label-micro mt-2 text-muted">PORTAL / POSTS / ADMIN</p>
			<h1 className="mt-3 text-3xl">Manage Posts</h1>
			<p className="mt-1 text-sm text-muted">
				Publish photos and announcements to the school feed, and manage the
				archive. Deleting is permanent.
			</p>

			<div className="mt-6">
				<AdminPostsManager posts={posts} folders={folders} />
			</div>
		</div>
	);
}
