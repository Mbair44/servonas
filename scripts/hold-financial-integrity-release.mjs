import {pathToFileURL} from "node:url";

// Vercel ignores a Git build on exit 0. Keep the existing legacy hold.
export function holdFinancialIntegrityBuild(env) {
 const branch=env.VERCEL_GIT_COMMIT_REF;
 if(branch==="codex/final-127-183-acceptance")return true;
 if(branch==="codex/financial-integrity-infrastructure")return true;
 if(branch==="main"&&(env.VERCEL_GIT_COMMIT_MESSAGE??"").includes("[hold-legacy-manage-release]"))return true;
 if(!branch)return true;
 if(branch!=="main")return env.VERCEL_ENV!=="preview"&&env.VERCEL_ENV!=="development";
 // A main build must be explicitly approved for this exact SHA after the
 // target catalog has been verified. Missing system variables fail closed.
 return !env.VERCEL_GIT_COMMIT_SHA ||
  env.FINANCIAL_INTEGRITY_APPROVED_COMMIT!==env.VERCEL_GIT_COMMIT_SHA ||
  env.FINANCIAL_INTEGRITY_SCHEMA_READY!=="20261226172117";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 process.exit(holdFinancialIntegrityBuild(process.env)?0:1);
