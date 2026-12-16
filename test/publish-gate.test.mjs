import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The production job is allowed to start only for the explicit publish step.
// Expectations below are the current workflow, not a second copy of its if.

const DEV_PUSH_IS_ALLOWED = true;
const DISPATCH_OFF_MAIN_IS_ALLOWED = true;

const source = readFileSync(
  new URL("../.github/workflows/deploy.yml", import.meta.url),
  "utf8",
);

const CONDITIONS = {
  "github.event_name == 'workflow_dispatch' || github.ref_name != 'main'": (event, ref) =>
    event === "workflow_dispatch" || ref !== "main",
  "always() && (needs.checks-passed.result == 'success' || needs.checks-passed.result == 'skipped') && (github.event_name == 'workflow_dispatch' || github.ref_name != 'main')":
    (event, ref) => event === "workflow_dispatch" || ref !== "main",
  "github.event_name == 'workflow_dispatch'": (event) => event === "workflow_dispatch",
  "github.event_name == 'workflow_dispatch' && github.ref_name == 'main'": (event, ref) =>
    event === "workflow_dispatch" && ref === "main",
};

function jobBlock(text, name) {
  const jobsAt = text.indexOf("\njobs:\n");
  if (jobsAt < 0) {
    throw new Error("deploy workflow has no jobs block");
  }
  const jobs = text.slice(jobsAt);
  const start = jobs.search(new RegExp("^ {2}" + name + ":", "m"));
  if (start < 0) {
    return "";
  }
  const rest = jobs.slice(start);
  const boundary = rest.slice(1).search(/\n {2}[A-Za-z0-9-]/);
  return boundary < 0 ? rest : rest.slice(0, boundary + 1);
}

function triggerIncludes(text, event, ref) {
  const jobsAt = text.indexOf("\njobs:\n");
  if (jobsAt < 0) {
    throw new Error("deploy workflow has no jobs block");
  }
  const trigger = text.slice(0, jobsAt);
  if (!new RegExp("^ {2}" + event + ":", "m").test(trigger)) {
    return false;
  }
  if (event !== "push") {
    return true;
  }
  const start = trigger.search(/^ {2}push:/m);
  const rest = trigger.slice(start);
  const boundary = rest.slice(1).search(/\n {2}[a-z]/);
  const block = boundary < 0 ? rest : rest.slice(0, boundary + 1);
  const bracket = block.match(/branches:\s*\[([^\]]+)\]/);
  if (!bracket) {
    throw new Error("push trigger has no branch list");
  }
  const names = bracket[1].split(",").map((name) => name.trim().replace(/['"]/g, ""));
  return names.includes(ref);
}

function conditionOf(block) {
  const conditionMatch = block.match(/\n {4}if: \$\{\{([^}]+)\}\}/);
  if (!conditionMatch) {
    return null;
  }
  return conditionMatch[1].replace(/\s+/g, " ").trim().replaceAll('"', "'");
}

function conditionAllows(condition, event, ref) {
  if (condition === null) {
    return true;
  }
  const rule = CONDITIONS[condition];
  if (!rule) {
    throw new Error(`unrecognised publish condition: ${condition}`);
  }
  return rule(event, ref);
}

function starts(text, event, ref) {
  if (!triggerIncludes(text, event, ref)) {
    return false;
  }
  const deploy = jobBlock(text, "deploy");
  const jobsAt = text.indexOf("\njobs:\n");
  return conditionAllows(conditionOf(deploy || text.slice(jobsAt)), event, ref);
}

function gateAllows(text, event, ref) {
  const block = jobBlock(text, "checks-passed");
  if (!block || !triggerIncludes(text, event, ref)) {
    return false;
  }
  return conditionAllows(conditionOf(block), event, ref);
}

function hasExplicitPublishWait(text) {
  const block = jobBlock(text, "checks-passed");
  return (
    block.includes("d1b1b308301c1413788a201bbcc128e117495f8d") &&
    block.includes('ATLAS_PUBLISH_WAIT_SECONDS: "1800"') &&
    block.includes("timeout-minutes: 35") &&
    block.includes("require_publish_checks.py") &&
    block.includes("steps.decide.outputs.decision != 'publish'") &&
    block.includes("exit 1") &&
    gateAllows(text, "workflow_dispatch", "main") &&
    !gateAllows(text, "push", "dev") &&
    !gateAllows(text, "push", "main")
  );
}

function usesPublishGate(text) {
  return (
    text.includes("require_publish_checks.py") ||
    text.includes("/.github/workflows/deploy-worker.yml@") ||
    text.includes("/.github/workflows/validate-static.yml@")
  );
}

test("a valid production publish is allowed", () => {
  assert.equal(starts(source, "workflow_dispatch", "main"), true);
  assert.equal(gateAllows(source, "workflow_dispatch", "main"), true);
  assert.equal(usesPublishGate(source), true);
  assert.equal(hasExplicitPublishWait(source), true);
  assert.match(source, /caller_event: \$\{\{ github\.event_name \}\}/);
});

test("a push to main is refused", () => {
  assert.equal(starts(source, "push", "main"), false);
  assert.equal(gateAllows(source, "push", "main"), false);
});

test("an invalid publish is refused", () => {
  const invalid = source
    .replaceAll(
      "d1b1b308301c1413788a201bbcc128e117495f8d",
      "c129326d68fcec0481eb475c4b101d6a3ffe7eb7",
    )
    .replace('ATLAS_PUBLISH_WAIT_SECONDS: "1800"', 'ATLAS_PUBLISH_WAIT_SECONDS: "0"')
    .replace("timeout-minutes: 35", "timeout-minutes: 10")
    .replace(
      "steps.decide.outputs.decision != 'publish'",
      "steps.decide.outputs.decision == 'publish'",
    );
  assert.equal(hasExplicitPublishWait(source), true);
  assert.equal(hasExplicitPublishWait(invalid), false);
  assert.equal(starts(invalid, "push", "main"), false);
  assert.equal(gateAllows(invalid, "push", "dev"), false);
});

test("any other main event is refused", () => {
  for (const event of ["pull_request", "workflow_run", "schedule"]) {
    assert.equal(starts(source, event, "main"), false, event);
  }
});

test("a dev push still publishes dev", () => {
  assert.equal(starts(source, "push", "dev"), DEV_PUSH_IS_ALLOWED);
});

test("a dispatch off main still starts the deploy job", () => {
  assert.equal(starts(source, "workflow_dispatch", "dev"), DISPATCH_OFF_MAIN_IS_ALLOWED);
});

test("a push-to-main workflow is detected", () => {
  const invalid = [
    "on:",
    "  push:",
    "    branches: [main]",
    "jobs:",
    "  deploy:",
    "    uses: AtlasReaper311/atlas-infra/.github/workflows/deploy-worker.yml@example",
    "",
  ].join("\n");
  assert.equal(starts(invalid, "push", "main"), true);
  assert.equal(starts(source, "push", "main"), false);
});
