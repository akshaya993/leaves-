import path from "node:path";
import { Readable } from "node:stream";

import PDFDocumentImport from "pdfkit";

import { requireRole } from "@/lib/auth";
import { requireActiveApiSession } from "@/lib/guard";
import { formatScore } from "@/lib/marksConstants";
import { getReportCardData, parentOwnsStudent } from "@/lib/repos/marksRepo";

// pdfkit is an older CommonJS package - accept both interop shapes, exactly
// like the web-push import in lib/push.js.
const PDFDocument = PDFDocumentImport?.default ?? PDFDocumentImport;

export const dynamic = "force-dynamic";

/**
 * GET /api/marks/report-pdf?studentId=&examId=
 * Parent only, ownership-checked exactly like the summary route. Streams a
 * one-page report card PDF built with pdfkit (the approved PDF package).
 * The phone's own download/share sheet takes it from there.
 */
export async function GET(request) {
	try {
		const { session: user } = await requireActiveApiSession(request);
		requireRole(user, ["parent"]);

		const { searchParams } = new URL(request.url);
		const studentId = Number(searchParams.get("studentId"));
		const examId = Number(searchParams.get("examId"));
		if (
			!Number.isInteger(studentId) || studentId <= 0 ||
			!Number.isInteger(examId) || examId <= 0
		) {
			return Response.json(
				{ ok: false, error: "A valid studentId and examId are required" },
				{ status: 400 }
			);
		}

		if (!(await parentOwnsStudent(user.profileId, studentId))) {
			return Response.json(
				{ ok: false, error: "You can only view your own child's marks" },
				{ status: 403 }
			);
		}

		const { student, scorecard } = await getReportCardData(studentId, examId);

		const doc = new PDFDocument({ margin: 50, size: "A4" });

		// ---- header ----
		try {
			// The app icon doubles as the school logo placeholder (feature 09's
			// icon; the final logo replaces it everywhere at once).
			doc.image(path.join(process.cwd(), "public", "icon-512.png"), 50, 45, { width: 48 });
		} catch {
			// A missing logo file must never break a report card.
		}
		doc.fontSize(18).text(student.branchName, 110, 50);
		if (student.branchAddress) {
			doc.fontSize(9).fillColor("#555555").text(student.branchAddress, 110, 72);
		}
		doc.moveDown(3);

		doc.fillColor("#000000").fontSize(14).text(`${scorecard.exam.examName} - Report Card`, { align: "center" });
		doc.fontSize(10).fillColor("#555555")
			.text(`Academic Year: ${scorecard.exam.academicYear}`, { align: "center" });
		doc.moveDown(1.5);

		// ---- student line ----
		doc.fillColor("#000000").fontSize(11)
			.text(`Student: ${student.fullName}`)
			.text(`Class: ${student.className}    Roll No: ${student.rollNumber}`);
		doc.moveDown(1);

		// ---- marks table ----
		const col = { subject: 50, marks: 300, outOf: 380, status: 450 };
		let y = doc.y;
		doc.fontSize(10).fillColor("#555555");
		doc.text("SUBJECT", col.subject, y);
		doc.text("MARKS", col.marks, y);
		doc.text("OUT OF", col.outOf, y);
		doc.text("STATUS", col.status, y);
		y += 6;
		doc.moveTo(50, y).lineTo(545, y).strokeColor("#999999").stroke();
		y += 8;

		doc.fillColor("#000000").fontSize(10);
		for (const subject of scorecard.subjects) {
			const status = !subject.entered
				? "Not updated yet"
				: subject.isAbsent
					? "Absent"
					: subject.score < subject.passMarks
						? "Fail"
						: "Pass";
			const marksText = !subject.entered
				? "-"
				: subject.isAbsent
					? "Absent"
					: formatScore(subject.score);

			doc.text(subject.subjectName, col.subject, y, { width: 240 });
			doc.text(marksText, col.marks, y);
			doc.text(formatScore(subject.maxMarks), col.outOf, y);
			doc.text(status, col.status, y);
			y += 20;
		}

		y += 6;
		doc.moveTo(50, y).lineTo(545, y).strokeColor("#999999").stroke();
		y += 10;

		// ---- totals ----
		doc.fontSize(11).fillColor("#000000");
		doc.text(`Total: ${formatScore(scorecard.totalScore)} / ${formatScore(scorecard.totalMax)}`, 50, y);
		y += 18;
		doc.text(`Percentage: ${scorecard.percentage === null ? "Not updated yet" : `${scorecard.percentage}%`}`, 50, y);
		y += 18;
		doc.text(`GPA (10-point scale): ${scorecard.gpa === null ? "Not updated yet" : scorecard.gpa}`, 50, y);

		doc.end();

		// Node stream -> web stream, so the route can answer with a real
		// download response.
		const webStream = Readable.toWeb(doc);
		const safeName = student.fullName.replace(/[^a-z0-9]+/gi, "_");
		return new Response(webStream, {
			headers: {
				"Content-Type": "application/pdf",
				"Content-Disposition": `attachment; filename="report-card-${safeName}.pdf"`,
			},
		});
	} catch (err) {
		if (err.name === "AuthError" || err.name === "MarksError") {
			return Response.json(
				{ ok: false, error: err.message },
				{ status: err.status }
			);
		}
		console.error("[api/marks/report-pdf] GET failed:", err);
		return Response.json(
			{ ok: false, error: "Something went wrong. Please try again." },
			{ status: 500 }
		);
	}
}
