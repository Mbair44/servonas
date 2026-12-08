const FURNITURE_CATEGORIES=new Set(["furniture","tables & chairs","tables and chairs"]);

export function isStandaloneFurnitureCategory(category:unknown){
 return FURNITURE_CATEGORIES.has(String(category??"").trim().toLowerCase());
}
