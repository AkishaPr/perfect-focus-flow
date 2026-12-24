import { describe, expect, it } from "vitest";
import path from "node:path";
// Pure CommonJS helpers used by electron/main.cjs; imported here so the
// startup path/port logic is covered without launching Electron.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { candidateServerEntries, portCandidates } = require("../../electron/startup-helpers.cjs");

describe("candidateServerEntries", () => {
  it("prefers app.asar.unpacked for a packaged app path", () => {
    const appPath = path.join("C:", "Apps", "Mission UCSC", "resources", "app.asar");
    const [first, second] = candidateServerEntries(appPath);
    expect(first).toBe(
      path.join(
        "C:",
        "Apps",
        "Mission UCSC",
        "resources",
        "app.asar.unpacked",
        ".output",
        "server",
        "index.mjs",
      ),
    );
    expect(second).toBe(path.join(appPath, ".output", "server", "index.mjs"));
  });

  it("dedupes when the app path is not an asar", () => {
    const appPath = path.join("D:", "PFF", "pff");
    expect(candidateServerEntries(appPath)).toEqual([
      path.join(appPath, ".output", "server", "index.mjs"),
    ]);
  });
});

describe("portCandidates", () => {
  it("starts at 4317 and walks upward so a busy port falls back", () => {
    expect(portCandidates()).toEqual(
      Array.from({ length: 20 }, (_, i) => 4317 + i),
    );
    expect(portCandidates(5000, 3)).toEqual([5000, 5001, 5002]);
  });
});
