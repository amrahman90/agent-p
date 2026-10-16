import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { EvidenceCheckConfig } from "../../src/evidence/index.js";

export interface SampleProject {
  readonly root: string;
  write(file: string, text: string): void;
  remove(): void;
}

export const CORRECT_SOURCE =
  "exports.max = (a, b) => {\n  if (a > b) {\n    return a;\n  }\n  return b;\n};\n";
export const DEFECTIVE_SOURCE = CORRECT_SOURCE.replace("a > b", "a < b");

const TESTS = `const assert = require("node:assert");
const { test } = require("node:test");
const { max } = require("./max.js");
test("first is larger", () => assert.equal(max(2, 1), 2));
test("second is larger", () => assert.equal(max(1, 2), 2));
`;

export const NODE_TEST_CHECK: EvidenceCheckConfig = {
  name: "unit",
  kind: "test",
  command: "node",
  args: [
    "--test",
    "--experimental-test-coverage",
    "--test-reporter=tap",
    "--test-reporter-destination=stdout",
    "--test-reporter=lcov",
    "--test-reporter-destination=coverage/lcov.info",
    "max.test.js",
  ],
  parser: "tap",
  required: true,
};

/** A project of one function and two tests, in a temporary folder. */
export const createSampleProject = (source: string): SampleProject => {
  const root = mkdtempSync(join(tmpdir(), "sample-project-"));
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text, "utf8");
  };
  mkdirSync(join(root, "coverage"));
  write("max.js", source);
  write("max.test.js", TESTS);
  return {
    root,
    write,
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
};
