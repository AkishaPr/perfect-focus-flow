// Pure startup helpers for electron/main.cjs, kept separate so they can
// be unit-tested without launching Electron. CommonJS (.cjs) because
// package.json has "type": "module".
const path = require("node:path");

// .output is asarUnpack-ed (see build config in package.json) because
// Node's ESM loader cannot import() from inside app.asar. Prefer the
// unpacked copy; fall back to the plain path for unpackaged runs.
function candidateServerEntries(appPath) {
  const unpacked = appPath.replace(/app\.asar$/, "app.asar.unpacked");
  const candidates = [
    path.join(unpacked, ".output", "server", "index.mjs"),
    path.join(appPath, ".output", "server", "index.mjs"),
  ];
  return [...new Set(candidates)];
}

// Ports to try for the internal production server, in order. A fixed
// single port meant a leftover instance holding 4317 killed startup
// invisibly (v1.0.2 hang, 2026-12-24).
function portCandidates(start = 4317, count = 20) {
  return Array.from({ length: count }, (_, i) => start + i);
}

module.exports = { candidateServerEntries, portCandidates };
