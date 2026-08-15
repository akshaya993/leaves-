// The administrator's home screen. Deliberately EMPTY for now.
//
// DO NOT CREATE ANOTHER ADMIN HOME PAGE. This is it. Every feature that needs
// admin UI adds its section to THIS file, or links out to its own sub-route
// under /admin/... which proxy.js already restricts to admins.
//
// WHAT GOES HERE, BY FEATURE (add your row when you build it):
//   09 Notifications - NOTHING HERE. Its entry point is the "+" icon in the
//                      top bar (components/notifications/ComposeButton.js),
//                      reachable from every page, not just this one.
//   01 Attendance    - school-wide attendance summary
//   04 Fees          - collection totals and overdue count
//   07 Marks         - exam and result status
//   08 Admissions    - pending applications count
//   14 Promotions    - year-end run controls
//
// The full editorial layout - sidebar on desktop, bottom tabs on mobile, per
// the UI context doc - is NOT built yet. It is scheduled as its own feature after
// Feature 09. Until then this is a plain centred column.

import Link from "next/link";

import { requireActiveSession } from "@/lib/guard";
import LogoutButton from "@/components/auth/LogoutButton";

export const metadata = { title: "Admin | Greenwood School" };

export default async function AdminHomePage() {
  // Session validity and the session_epoch kill switch. The ROLE check is done
  // by proxy.js (ROLE_PREFIXES), which runs before this page is ever reached.
  const { profile } = await requireActiveSession();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <p className="label-micro text-muted">PORTAL / ADMIN</p>

      <h1 className="mt-3 text-3xl">{profile.fullName}</h1>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="pill">Administrator</span>
        <span className="text-muted text-sm">{profile.phoneNumber}</span>
      </div>

      <div className="card mt-8 p-6">
        <p className="label-micro text-muted">ADMIN TOOLS</p>
        <p className="mt-3 text-sm">
          Nothing here yet. Each feature adds its section to this page as it is
          built. To send a notification, use the + in the top bar.
        </p>
      </div>

      {/* Feature entry points - one row-card per built feature */}
      <Link href="/attendance/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">ATTENDANCE</span>
          <span className="mt-1 block text-sm">Today&apos;s school-wide attendance, class by class, with corrections</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/fees/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">FEES</span>
          <span className="mt-1 block text-sm">Collect payments, chase dues, print receipts</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/complaints/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">COMPLAINTS</span>
          <span className="mt-1 block text-sm">The parent complaint inbox - read, reply, resolve</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/leaves/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">LEAVES</span>
          <span className="mt-1 block text-sm">Review requests, on-leave today, balances</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/marks/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">MARKS</span>
          <span className="mt-1 block text-sm">Analytics, failures, exam management</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/timetable/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">TIMETABLE</span>
          <span className="mt-1 block text-sm">Build, publish and sync class timetables</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/groups" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">GROUPS</span>
          <span className="mt-1 block text-sm">Chat rooms, notices, and member management</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/bus/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">BUS</span>
          <span className="mt-1 block text-sm">Fleet manager, live status, student assignments</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <Link href="/posts/admin" className="card mt-4 flex items-center justify-between p-6 transition-colors duration-150 hover:bg-raised">
        <span>
          <span className="label-micro text-muted">POSTS</span>
          <span className="mt-1 block text-sm">Publish photos and announcements, manage the archive</span>
        </span>
        <span className="label-micro text-muted">OPEN -&gt;</span>
      </Link>

      <div className="mt-8">
        <LogoutButton />
      </div>
    </div>
  );
}