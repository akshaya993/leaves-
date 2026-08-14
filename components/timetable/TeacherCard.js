"use client";

// One draggable teacher card in the builder's roster. Shows the teacher's
// name, their core subject, and the live "Classes Remaining" counter. When
// the counter hits 0 the card greys out and stops being draggable - the
// counter IS the rule on this side of the screen (the server recounts anyway).

import { useDraggable } from "@dnd-kit/core";

export default function TeacherCard({ teacher, remaining }) {
	const exhausted = remaining <= 0;
	const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
		id: `teacher-${teacher.teacherId}`,
		data: { type: "roster", teacherId: teacher.teacherId },
		disabled: exhausted,
	});

	return (
		<div
			ref={setNodeRef}
			{...listeners}
			{...attributes}
			className={`rounded-lg border px-3 py-2 text-sm transition-colors duration-150 ${
				exhausted
					? "border-line bg-raised text-muted opacity-60"
					: "border-line bg-surface cursor-grab hover:bg-raised"
			} ${isDragging ? "opacity-40" : ""}`}
			style={{ touchAction: "none" }}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="font-medium">{teacher.fullName}</span>
				<span className={`pill ${exhausted ? "bg-raised text-muted" : "bg-ok-soft text-ok"}`}>
					{remaining} left
				</span>
			</div>
			<p className="mt-0.5 text-xs text-muted">{teacher.subjectName}</p>
		</div>
	);
}
