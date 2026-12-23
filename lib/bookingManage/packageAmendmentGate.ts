/** Default-off, tenant-scoped rollout for the controlled package amendment path. */
export function packageAmendmentEnabled(
 businessId:string, action:"preview"|"commit", env:Record<string,string|undefined>=process.env,
){
 return Boolean(businessId && (env.JIRA136_PACKAGE_BUSINESS_ID===businessId || env.JIRA136_PACKAGE_BUSINESS_ID==="*") &&
  env.JIRA136_PACKAGE_PREVIEW_ENABLED==="true" &&
  (action==="preview" || env.JIRA136_PACKAGE_COMMIT_ENABLED==="true"));
}

/** Web editor is independently enabled after migration and application rollout. */
export function packageWebEditorEnabled(businessId:string,env:Record<string,string|undefined>=process.env) {
 return env.JIRA136_WEB_EDITOR_ENABLED==="true" && packageAmendmentEnabled(businessId,"commit",env);
}
