import { describe, expect, it } from "vitest";
import { nextAfterVerify } from "../src/pipeline.js";

describe("nextAfterVerify: only cleanly reviewed code reaches a PR", () => {
  it("sends unreviewed code to review", () => {
    expect(nextAfterVerify(undefined, "abc")).toBe("review");
  });
  it("sends code changed since the review back to review", () => {
    expect(nextAfterVerify({ reviewedCommit: "abc", blocking: 0 }, "def")).toBe("review");
  });
  it("sends unchanged code back to review when the last review had blockers (the coder disputed them)", () => {
    expect(nextAfterVerify({ reviewedCommit: "abc", blocking: 2 }, "abc")).toBe("review");
  });
  it("treats a review recorded before blocker counts existed as not clean", () => {
    expect(nextAfterVerify({ reviewedCommit: "abc" }, "abc")).toBe("review");
  });
  it("lets a clean review of the current commit through", () => {
    expect(nextAfterVerify({ reviewedCommit: "abc", blocking: 0 }, "abc")).toBe("pr");
  });
});
