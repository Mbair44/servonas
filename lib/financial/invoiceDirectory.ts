export const invoiceDirectoryBatchSize=500;

export async function collectInvoiceDirectory<T extends {id:string}>(
 fetchPage:(after:string|null)=>PromiseLike<{data:T[]|null;error:{code?:string;message?:string}|null}>
):Promise<{data:T[];error:{code?:string;message?:string}|null}>{
 const rows:T[]=[];
 let cursor:string|null=null;
 for(;;){
  const page=await fetchPage(cursor);
  if(page.error)return {data:[],error:page.error};
  const batch=page.data??[];
  if(!batch.length)return {data:rows,error:null};
  for(const row of batch){
   if(!row.id||(cursor!==null&&row.id<=cursor))return {data:[],error:{message:"Invoice pagination did not advance."}};
   rows.push(row);cursor=row.id;
  }
 }
}

export function invoiceMatchesSearch(invoice:{invoice_number:string;title:string|null;customerName:string;customer?:{email?:string|null}|null},query:string){
 const search=query.trim().toLowerCase();
 if(!search)return true;
 const numberKey=(value:string)=>value.toLowerCase().replace(/[\s-]+/g,"");
 const numberSearch=numberKey(search);
 return (numberSearch.length>0&&numberKey(invoice.invoice_number).includes(numberSearch))||
  [invoice.title,invoice.customerName,invoice.customer?.email].some(value=>String(value??"").toLowerCase().includes(search));
}
