const FURNITURE_CATEGORIES=new Set(["furniture","tables & chairs","tables and chairs"]);

export function isStandaloneFurnitureCategory(category:unknown){
 return FURNITURE_CATEGORIES.has(String(category??"").trim().toLowerCase());
}

export function isStandaloneFurnitureQuote(lines:unknown){
 if(!Array.isArray(lines)||lines.length===0)return false;
 return lines.every(raw=>{
  if(!raw||typeof raw!=="object")return false;
  const line=raw as Record<string,unknown>;
  if(line.kind==="package"){
   const components=line.components;
   return Array.isArray(components)&&components.length>0&&components.every(component=>
    component&&typeof component==="object"&&isStandaloneFurnitureCategory((component as Record<string,unknown>).category));
  }
  return line.kind==="rental"&&isStandaloneFurnitureCategory(line.category);
 });
}
