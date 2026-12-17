/** Duration-only diagnostics. Never include customer, address, or payment data. */
export class CheckoutTiming {
 private readonly start=performance.now();
 private last=this.start;
 private stages:Array<{name:string;ms:number}>=[];
 constructor(private readonly operation:string){}
 duration(name:string,ms:number){this.stages.push({name,ms});}
 mark(name:string){const now=performance.now();this.stages.push({name,ms:now-this.last});this.last=now;}
 async measure<T>(name:string,run:()=>PromiseLike<T>):Promise<T>{
  const start=performance.now();
  try{return await run();}finally{this.stages.push({name,ms:performance.now()-start});}
 }
 headers():Record<string,string>{
  const total=performance.now()-this.start;
  if(process.env.CHECKOUT_PERFORMANCE_LOGS==="1")console.info("checkout_performance",{operation:this.operation,totalMs:Math.round(total),stages:this.stages.map(s=>({name:s.name,ms:Math.round(s.ms)}))});
  return {"Server-Timing":[...this.stages.map(s=>`${s.name};dur=${s.ms.toFixed(1)}`),`total;dur=${total.toFixed(1)}`].join(", ")};
 }
}
