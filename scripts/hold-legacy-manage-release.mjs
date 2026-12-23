// Hold the production build for this merge until the owner approves release.
// Other commits continue through the normal build path.
const hold = process.env.VERCEL_GIT_COMMIT_REF === "main" &&
  (process.env.VERCEL_GIT_COMMIT_MESSAGE ?? "").includes("[hold-legacy-manage-release]");
process.exit(hold ? 0 : 1);
