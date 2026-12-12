import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [buildId, channel, ...updateArgs] = process.argv.slice(2);
if (!buildId || !channel || !["production", "preview"].includes(channel)) {
  throw new Error("Usage: node scripts/publish-compatible-update.mjs <installed-build-id> <production|preview> [--publish] [EAS update args]");
}
const publish = updateArgs.includes("--publish");
const args = updateArgs.filter((arg) => arg !== "--publish");
if (args.length && (args.length !== 2 || args[0] !== "--message" || !args[1]?.trim())) {
  throw new Error("Only --message <text> is accepted. Channel and runtime overrides are forbidden.");
}
const eas = (...command) => {
  const result = spawnSync("npx", ["eas-cli@latest", ...command], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  if (result.status !== 0) throw new Error(`EAS command failed: ${command.join(" ")}`);
  return result.stdout;
};
const json = (value) => JSON.parse(value.slice(value.indexOf("{")));
const config = JSON.parse(readFileSync(new URL("../eas.json", import.meta.url), "utf8"));
const profile = config.build[channel];
if (profile?.channel !== channel || profile?.environment !== channel) throw new Error(`Build profile ${channel} does not target its own channel/environment`);
const build = json(eas("build:view", buildId, "--json"));
if (build.platform !== "IOS" || build.status !== "FINISHED" || build.updateChannel?.name !== channel || build.buildProfile !== channel) {
  throw new Error("Installed iOS build profile or channel does not match the requested update target");
}
const mapped = json(eas("channel:view", channel, "--json"));
if (mapped.currentPage?.name !== channel || mapped.currentPage?.isPaused || !mapped.currentPage?.updateBranches?.some((branch) => branch.name === channel)) {
  throw new Error(`Channel ${channel} is paused or does not point to its matching branch`);
}
const fingerprint = json(eas("fingerprint:generate", "--platform", "ios", "--build-profile", channel, "--json"));
const currentRuntime = fingerprint.hash ?? fingerprint.fingerprint?.hash;
const installedRuntime = build.runtime?.version;
if (!currentRuntime || !installedRuntime || currentRuntime !== installedRuntime) {
  throw new Error(`Native runtime mismatch: source ${currentRuntime ?? "unknown"}, installed build ${installedRuntime ?? "unknown"}. Create a native build; do not override the runtime.`);
}
console.log(`Compatible: ${channel}, runtime ${currentRuntime}, installed build ${build.appBuildVersion} (${build.id})`);
if (publish) {
  const result = spawnSync("npx", ["eas-cli@latest", "update", "--channel", channel, "--environment", channel, ...args], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
} else {
  console.log("Dry run only. Add --publish to publish after review.");
}
