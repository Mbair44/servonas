const values=new Map<string,string>();
export async function getItemAsync(k:string){return values.get(k)??null;}
export async function setItemAsync(k:string,v:string){values.set(k,v);}
export async function deleteItemAsync(k:string){values.delete(k);}
