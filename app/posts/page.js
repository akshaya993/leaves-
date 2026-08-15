// The posts feed - one identical board for every signed-in role (parents,
// teachers, bus staff all read + react + comment; only admins write posts,
// from /posts/admin). Server shell: the first page + the folders come from
// the repo, so the feed renders instantly; the client wrapper owns the rest.

import BackLink from "@/components/BackLink";
import PostsFeed from "@/components/posts/PostsFeed";
import { requireActiveSession } from "@/lib/guard";
import { FEED_PAGE } from "@/lib/postConstants";
import { listFeed, listFolders } from "@/lib/repos/postRepo";

export const metadata = { title: "Posts | Greenwood School" };

// Where "back" lands per role (the feed lives outside any role prefix).
const ROLE_HOME = {
	admin: "/admin",
	teacher: "/teacher",
	parent: "/parent",
	bus: "/bus",
};

export default async function PostsPage() {
	const { session } = await requireActiveSession();

	const [posts, folders] = await Promise.all([
		listFeed(session.branchId, { limit: FEED_PAGE, profileId: session.profileId }),
		listFolders(session.branchId),
	]);
	const nextCursor = posts.length === FEED_PAGE ? posts[posts.length - 1].id : null;

	return (
		<div className="mx-auto w-full max-w-2xl px-4 py-8">
			<BackLink href={ROLE_HOME[session.role] ?? "/"} />
			<p className="label-micro mt-2 text-muted">PORTAL / POSTS</p>
			<h1 className="mt-3 text-3xl">School Posts</h1>
			<p className="mt-1 text-sm text-muted">
				Photos and announcements from the school office.
			</p>

			<div className="mt-6">
				<PostsFeed
					initialPosts={posts}
					initialCursor={nextCursor}
					folders={folders}
					me={{ profileId: session.profileId, role: session.role }}
				/>
			</div>
		</div>
	);
}
