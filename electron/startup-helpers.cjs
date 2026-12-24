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

// Environment for the internal server child process. The server entry
// MUST be a Nitro node-server build: the default cloudflare-module
// preset only exports a fetch handler and never listens, so importing
// or running it leaves the app waiting on a port forever (v1.0.3,
// 2026-12-24). ELECTRON_RUN_AS_NODE makes the Electron binary run the
// entry as plain Node in a child process we can log and kill.
function serverChildEnv(baseEnv, port) {
  return {
    ...baseEnv,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOST: "127.0.0.1",
    NITRO_PORT: String(port),
    NITRO_HOST: "127.0.0.1",
  };
}

module.exports = { candidateServerEntries, portCandidates, serverChildEnv };
