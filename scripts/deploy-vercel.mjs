import { spawnSync } from "node:child_process";
const preflight = spawnSync(process.execPath, ["scripts/vercel-project-preflight.mjs"], { stdio: "inherit" });
if (preflight.status !== 0) process.exit(preflight.status ?? 1);
const result = spawnSync("npx", ["vercel", ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(result.status ?? 1);
