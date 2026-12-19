// Keep a trailing separator while typing so the next character can follow it.
export function workspaceSlugInput(value:string):string {
 return value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+/,"");
}
export function finalizeWorkspaceSlug(value:string):string {
 return workspaceSlugInput(value.trim()).replace(/-+$/,"");
}
export function isWorkspaceSlug(value:string):boolean {
 return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
