export function invalidateSelectionsOnContextChange(previousKey:string,nextKey:string,selectedIds:string[],invalidated:Iterable<string>):Set<string>{
 const result=new Set(invalidated);
 if(previousKey!==nextKey)for(const id of selectedIds)result.add(id);
 return result;
}

export function resolveAccessorySelection(invalidated:Iterable<string>,id:string):Set<string>{
 const result=new Set(invalidated);
 result.delete(id);
 return result;
}
