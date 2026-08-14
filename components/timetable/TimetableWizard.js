"use client";

// The 4-step Advanced Timetable Builder wizard. ALL wizard state lives in
// this one component and flows down as props (the master file's rule: no
// external state library). The page shell (app/timetable/admin/page.js) is a
// server component that fetches the classes, the all-teacher roster and the
// saved templates, and hands them here.
//
// Steps: 1 Setup (class + quotas) -> 2 Template (structure) -> 3 Build
// (drag & drop) -> the publish bar lives inside the builder (step 4 of the
// design). A successful publish resets the wizard to step 1 (owner: every
// class starts from an empty grid).

import { useState } from "react";

import BuilderGrid from "@/components/timetable/BuilderGrid";
import SetupStep from "@/components/timetable/SetupStep";
import TemplateStep from "@/components/timetable/TemplateStep";
import { gridCapacity } from "@/lib/timetableConstants";

const STEPS = ["Setup", "Template", "Build & Publish"];

export default function TimetableWizard({ classes, roster, templates }) {
	const [step, setStep] = useState(1);
	const [classId, setClassId] = useState(null);
	const [quotas, setQuotas] = useState({}); // { [teacherId]: number }
	const [structure, setStructure] = useState(null); // normalized template
	const [templateId, setTemplateId] = useState(null);

	const capacity = structure ? gridCapacity(structure.periodsPerDay, structure.dayCount) : null;

	const step1Ready =
		classId !== null &&
		Object.keys(quotas).length > 0 &&
		Object.values(quotas).every((value) => Number(value) >= 1);
	const step2Ready = structure !== null;
	const step3Ready = step1Ready && step2Ready;

	function toggleTeacher(teacherId) {
		setQuotas((current) => {
			const next = { ...current };
			if (next[teacherId] === undefined) {
				next[teacherId] = 1;
			} else {
				delete next[teacherId];
			}
			return next;
		});
	}

	function setQuota(teacherId, value) {
		const parsed = Number(value);
		setQuotas((current) => ({
			...current,
			[teacherId]: Number.isNaN(parsed) ? 0 : parsed,
		}));
	}

	function applyStructure(nextStructure, fromTemplateId) {
		setStructure(nextStructure);
		setTemplateId(fromTemplateId);
	}

	function resetWizard() {
		setStep(1);
		setClassId(null);
		setQuotas({});
		setStructure(null);
		setTemplateId(null);
	}

	const selectedTeachers = roster.filter(
		(teacher) => quotas[teacher.teacherId] !== undefined
	);
	const targetClass = classes.find((row) => Number(row.id) === classId);

	return (
		<div className="flex flex-col gap-5">
			{/* progress indicator */}
			<div className="flex flex-wrap items-center gap-2">
				{STEPS.map((label, index) => {
					const number = index + 1;
					const state =
						number < step ? "done" : number === step ? "current" : "todo";
					return (
						<button
							key={label}
							type="button"
							disabled={number > step}
							onClick={() => setStep(number)}
							className={`pill min-h-11 px-4 py-2 ${
								state === "current"
									? "bg-cta text-cta-text"
									: state === "done"
										? "bg-raised text-body"
										: "bg-raised text-muted opacity-60"
							}`}
						>
							{number}. {label}
						</button>
					);
				})}
			</div>

			{step === 1 ? (
				<div className="card">
					<p className="label-micro text-muted">STEP 1 - CLASS & TEACHER QUOTAS</p>
					<div className="mt-4">
						<SetupStep
							classes={classes}
							roster={roster}
							classId={classId}
							onClassChange={setClassId}
							quotas={quotas}
							onToggleTeacher={toggleTeacher}
							onQuotaChange={setQuota}
							capacity={capacity}
						/>
					</div>
					<div className="mt-4 flex justify-end">
						<button
							type="button"
							className="cta"
							disabled={!step1Ready}
							onClick={() => setStep(2)}
						>
							Next: template
						</button>
					</div>
				</div>
			) : null}

			{step === 2 ? (
				<div className="card">
					<p className="label-micro text-muted">STEP 2 - GRID STRUCTURE</p>
					<div className="mt-4">
						<TemplateStep
							templates={templates}
							value={structure}
							onApply={applyStructure}
						/>
					</div>
					<div className="mt-4 flex justify-between">
						<button
							type="button"
							className="pill min-h-11 bg-raised px-4 py-2 text-muted"
							onClick={() => setStep(1)}
						>
							Back
						</button>
						<button
							type="button"
							className="cta"
							disabled={!step2Ready}
							onClick={() => setStep(3)}
						>
							Next: build the grid
						</button>
					</div>
				</div>
			) : null}

			{step === 3 ? (
				<div>
					<p className="label-micro mb-3 text-muted">
						STEP 3 - BUILD {targetClass ? `· CLASS ${targetClass.class_number} ${targetClass.section}` : ""}
						{templateId ? " · FROM A SAVED TEMPLATE" : " · CUSTOM STRUCTURE"}
					</p>
					<BuilderGrid
						key={`${classId}-${structure?.periodsPerDay}-${structure?.dayCount}-${templateId ?? "custom"}`}
						classId={classId}
						roster={selectedTeachers}
						quotas={quotas}
						structure={structure}
						templateId={templateId}
						onPublished={resetWizard}
					/>
				</div>
			) : null}
		</div>
	);
}
