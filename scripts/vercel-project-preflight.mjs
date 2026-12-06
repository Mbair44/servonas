import fs from "node:fs";
import path from "node:path";

const expected = { projectId: "prj_Iay9xZaB9y5l4RyRVXT3pacNUy8v", orgId: "team_h6tBLYS9az73ZitVlucvVyFI", projectName: "servonas" };
const file = path.resolve(process.cwd(), ".vercel/project.json");
let actual;
try { actual = JSON.parse(fs.readFileSync(file, "utf8")); }
catch (error) { console.error(`Vercel deployment preflight failed: cannot read ${file}`); console.error(error instanceof Error ? error.message : error); process.exit(1); }
const errors = Object.entries(expected).filter(([key, value]) => actual?.[key] !== value).map(([key, value]) => `${key} must equal ${value}; found ${actual?.[key] ?? "missing"}`);
if (errors.length) { console.error("Vercel deployment preflight failed:\n- " + errors.join("\n- ")); process.exit(1); }
console.log("Vercel deployment preflight passed: servonas is linked to the approved project.");
