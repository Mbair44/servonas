import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

test("booking request IDs compile for Hermes and work without browser globals", async () => {
  const mobileRequire = createRequire(path.resolve("apps/mobile/package.json"));
  const nativeRequire = createRequire(mobileRequire.resolve("react-native/package.json"));
  const compilerRoot = path.dirname(nativeRequire.resolve("hermes-compiler/package.json"));
  const platform = process.platform === "darwin" ? "osx-bin" : process.platform === "win32" ? "win64-bin" : "linux64-bin";
  const hermes = path.join(compilerRoot, "hermesc", platform, process.platform === "win32" ? "hermesc.exe" : "hermesc");
  const bundle = await build({
    stdin: {
      contents: `import { createBookingSubmissionState } from './apps/mobile/lib/bookingSubmission';
        Object.defineProperty(globalThis, 'crypto', { get() { throw Error('Browser crypto unavailable'); } });
        let calls = 0;
        globalThis.nativeUUID = () => { calls++; return '123e4567-e89b-42d3-a456-426614174000'; };
        function check(ok) { if (!ok) throw Error('Assertion failed'); }
        const state = createBookingSubmissionState(null, null);
        check(state.begin()); check(!state.begin());
        const first = state.requestKey('rental'); check(calls === 1);
        state.end(); check(state.begin()); check(state.requestKey('rental') === first); check(calls === 1);
        state.end();
        const restored = createBookingSubmissionState(first, null);
        check(restored.requestKey('rental') === first); check(calls === 1);
        globalThis.nativeUUID = () => { calls++; return '123e4567-e89b-42d3-a456-426614174001'; };
        const service = state.requestKey('service'); check(service !== first); check(calls === 2);
        check(state.requestKey('service') === service); check(calls === 2);
        globalThis.nativeUUID = () => { throw Error('Native random unavailable'); };
        let failed = false; try { restored.requestKey('service'); } catch { failed = true; }
        check(failed); print('Hermes booking checks passed');`,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: "iife", platform: "neutral",
    plugins: [{ name: "native-crypto-test-double", setup(plugin) {
      plugin.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: "expo-crypto", namespace: "native-test" }));
      plugin.onLoad({ filter: /.*/, namespace: "native-test" }, () => ({ contents: "export function randomUUID() { return globalThis.nativeUUID(); }" }));
    } }],
  });
  const directory = mkdtempSync(path.join(tmpdir(), "servonas-hermes-"));
  try {
    const file = path.join(directory, "booking.js");
    writeFileSync(file, bundle.outputFiles[0].contents);
    // React Native ships hermesc, which compiles bytecode but cannot execute it.
    // Exercise the same bundle in an isolated mobile-like environment as well.
    execFileSync(hermes, ["-emit-binary", "-out", path.join(directory, "booking.hbc"), file]);
    let output = "";
    runInNewContext(bundle.outputFiles[0].text, { print: (value) => { output = value; } });
    assert.equal(output, "Hermes booking checks passed");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
