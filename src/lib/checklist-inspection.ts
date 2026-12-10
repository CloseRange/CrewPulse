export type ChecklistEvidenceCondition = "never" | "always" | "yes" | "no" | "unexpected";

export type InspectionQuestion = {
  expectedAnswer: boolean | null;
  answer: boolean | null;
};

export function isInspectionIssue({ expectedAnswer, answer }: InspectionQuestion): boolean {
  return expectedAnswer !== null && answer !== null && answer !== expectedAnswer;
}

export function requiresChecklistEvidence(
  condition: ChecklistEvidenceCondition,
  question: InspectionQuestion,
): boolean {
  switch (condition) {
    case "never": return false;
    case "always": return true;
    case "yes": return question.answer === true;
    case "no": return question.answer === false;
    case "unexpected": return isInspectionIssue(question);
  }
}

export function inspectionResults(questions: InspectionQuestion[]) {
  const answered = questions.filter((question) => question.answer !== null);
  const scored = answered.filter((question) => question.expectedAnswer !== null);
  const issues = scored.filter(isInspectionIssue).length;
  const passed = scored.length - issues;
  return {
    answered: answered.length,
    passed,
    issues,
    scored: scored.length,
    score: scored.length === 0 ? null : Math.round(passed * 100 / scored.length),
  };
}
