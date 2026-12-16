/**
 * What a spoken deploy can honestly claim.
 *
 * The trigger dispatches the repo's explicit publish workflow and then watches
 * that one run. Seeing a run finish tells us what GitHub recorded for the run.
 * It does not tell us the live site serves the commit, and a run that the
 * production gate refused is not a publish. Each outcome gets one evidence
 * class and one sentence that says what was and was not checked.
 *
 * The classes are:
 *   dispatch-accepted             GitHub accepted the dispatch. Nothing is published yet.
 *   run-not-identified            Dispatch accepted but the run could not be matched.
 *   run-succeeded-live-unverified The run concluded success. The live site was not checked.
 *   run-failed                    The run failed. The production gate refusing a commit lands here.
 *   run-not-published             The run was cancelled, skipped or timed out at GitHub.
 *   run-unfinished                No completion within the watch window.
 *
 * No class here is "deployed" or "live". Only a separate check of the live
 * surface can say that.
 */

export const EVIDENCE_CLASSES = Object.freeze([
  "dispatch-accepted",
  "run-not-identified",
  "run-succeeded-live-unverified",
  "run-failed",
  "run-not-published",
  "run-unfinished",
]);

const NOT_CHECKED = "The live site was not checked.";

export function dispatchEvidence() {
  return {
    evidence_class: "dispatch-accepted",
    live_verified: false,
    sentence: "Dispatch accepted. Nothing is published yet.",
  };
}

export function unidentifiedRunEvidence() {
  return {
    evidence_class: "run-not-identified",
    live_verified: false,
    sentence: "Dispatch accepted but I could not match the run, so I cannot say what happened.",
  };
}

export function unfinishedRunEvidence(timeoutSeconds) {
  return {
    evidence_class: "run-unfinished",
    live_verified: false,
    sentence: `The run had not finished after ${timeoutSeconds} seconds. Nothing is confirmed.`,
  };
}

/**
 * Classify a completed run.
 * @param {{status: string, conclusion: string|null}} state
 */
export function completedRunEvidence(state) {
  if (!state || state.status !== "completed") {
    return unfinishedRunEvidence(0);
  }
  switch (state.conclusion) {
    case "success":
      return {
        evidence_class: "run-succeeded-live-unverified",
        live_verified: false,
        sentence: `The workflow run succeeded. ${NOT_CHECKED}`,
      };
    case "failure":
    case "timed_out":
    case "startup_failure":
      return {
        evidence_class: "run-failed",
        live_verified: false,
        sentence: "The workflow run failed. Nothing is claimed as published.",
      };
    default:
      return {
        evidence_class: "run-not-published",
        live_verified: false,
        sentence: `The run ended as ${state.conclusion || "unknown"}. Nothing is claimed as published.`,
      };
  }
}
