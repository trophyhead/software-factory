// JSON Schemas for every machine-read agent output. The harness validates the
// model's final answer against these, so the orchestrator never parses prose.

const str = { type: "string" };
const strArr = { type: "array", items: str };

export const designDocSchema = {
  type: "object",
  properties: {
    summary: str,
    approach: str,
    acceptanceCriteria: {
      type: "array",
      items: {
        type: "object",
        properties: { id: str, statement: str, testType: { type: "string", enum: ["unit", "e2e"] } },
        required: ["id", "statement", "testType"],
      },
    },
    filesToChange: {
      type: "array",
      items: { type: "object", properties: { path: str, change: str }, required: ["path", "change"] },
    },
    scope: {
      type: "object",
      properties: {
        writePaths: strArr,
        protectedPathsRequested: {
          type: "array",
          items: { type: "object", properties: { path: str, reason: str }, required: ["path", "reason"] },
        },
        newDependencies: strArr,
        schemaChanges: { type: "boolean" },
      },
      required: ["writePaths", "protectedPathsRequested", "newDependencies", "schemaChanges"],
    },
    uiImpact: { type: "boolean" },
    risks: strArr,
    outOfScope: strArr,
    refactoringSuggestions: strArr,
    testPlan: str,
  },
  required: [
    "summary", "approach", "acceptanceCriteria", "filesToChange", "scope",
    "uiImpact", "risks", "outOfScope", "refactoringSuggestions", "testPlan",
  ],
};

export const designTurnSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["questions", "proposal", "agreed", "blocked"] },
    message: str,
    questions: strArr,
    design: designDocSchema,
  },
  required: ["status", "message"],
};

export const testsSchema = {
  type: "object",
  properties: {
    tests: {
      type: "array",
      items: {
        type: "object",
        properties: { file: str, name: str, criterion: str },
        required: ["file", "name", "criterion"],
      },
    },
    modifiedExistingTests: strArr,
    notes: str,
  },
  required: ["tests", "notes"],
};

export const coderSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["done", "blocked"] },
    summary: str,
    concerns: strArr,
    blockedReason: str,
  },
  required: ["status", "summary"],
};

export const reviewSchema = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["approve", "request_changes"] },
    summary: str,
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["blocker", "major", "minor", "nit"] },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          category: str,
          file: str,
          line: { type: "integer" },
          title: str,
          detail: str,
          suggestedFix: str,
        },
        required: ["severity", "confidence", "category", "file", "title", "detail", "suggestedFix"],
      },
    },
  },
  required: ["verdict", "summary", "findings"],
};

export const prSchema = {
  type: "object",
  properties: { title: str, body: str, ticketComment: str },
  required: ["title", "body", "ticketComment"],
};
