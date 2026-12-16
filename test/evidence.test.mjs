import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  EVIDENCE_CLASSES,
  completedRunEvidence,
  dispatchEvidence,
  unfinishedRunEvidence,
  unidentifiedRunEvidence,
} from "../worker/src/evidence.js";

test("a successful run is reported as a run, not as live", () => {
  const evidence = completedRunEvidence({ status: "completed", conclusion: "success" });
  assert.equal(evidence.evidence_class, "run-succeeded-live-unverified");
  assert.equal(evidence.live_verified, false);
  assert.match(evidence.sentence, /live site was not checked/i);
  assert.doesNotMatch(evidence.sentence, /deployed|is live|went live/i);
});

test("failure, timeout and startup failure are failed runs", () => {
  for (const conclusion of ["failure", "timed_out", "startup_failure"]) {
    const evidence = completedRunEvidence({ status: "completed", conclusion });
    assert.equal(evidence.evidence_class, "run-failed", conclusion);
    assert.equal(evidence.live_verified, false, conclusion);
  }
});

test("cancelled, skipped and unknown conclusions are not a publish", () => {
  for (const conclusion of ["cancelled", "skipped", "neutral", null]) {
    const evidence = completedRunEvidence({ status: "completed", conclusion });
    assert.equal(evidence.evidence_class, "run-not-published", String(conclusion));
    assert.equal(evidence.live_verified, false, String(conclusion));
  }
});

test("a run that has not completed is unfinished, never successful", () => {
  const evidence = completedRunEvidence({ status: "in_progress", conclusion: null });
  assert.equal(evidence.evidence_class, "run-unfinished");
});

test("dispatch, unidentified and unfinished states claim nothing is published", () => {
  assert.equal(dispatchEvidence().evidence_class, "dispatch-accepted");
  assert.match(dispatchEvidence().sentence, /nothing is published yet/i);
  assert.equal(unidentifiedRunEvidence().evidence_class, "run-not-identified");
  assert.equal(unfinishedRunEvidence(120).evidence_class, "run-unfinished");
  assert.match(unfinishedRunEvidence(120).sentence, /120 seconds/);
});

test("every class is declared and none claims deployed or live", () => {
  const produced = new Set([
    dispatchEvidence().evidence_class,
    unidentifiedRunEvidence().evidence_class,
    unfinishedRunEvidence(1).evidence_class,
    completedRunEvidence({ status: "completed", conclusion: "success" }).evidence_class,
    completedRunEvidence({ status: "completed", conclusion: "failure" }).evidence_class,
    completedRunEvidence({ status: "completed", conclusion: "cancelled" }).evidence_class,
  ]);
  assert.deepEqual([...produced].sort(), [...EVIDENCE_CLASSES].sort());
  for (const name of EVIDENCE_CLASSES) {
    assert.doesNotMatch(name, /^(deployed|live)/);
  }
});

test("the worker reports through the evidence module and never marks success as a deploy", () => {
  const source = readFileSync(new URL("../worker/src/index.js", import.meta.url), "utf8");
  assert.match(source, /completedRunEvidence\(state\)/);
  assert.doesNotMatch(source, /level: ok \? "success"/);
  assert.doesNotMatch(source, /finished: \$\{state\.conclusion\}`/);
  assert.match(source, /live_verified: false/);
});
