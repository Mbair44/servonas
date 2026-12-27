// Application integration adapter. db implements claim, finish, ack using
// trusted, restricted database RPCs. The caller supplies a stable operation ID.
export class DrainWorker {
 constructor(db,worker){this.db=db;this.worker=worker;this.accepting=true;this.running=new Set()}
 async run(claimId,operation){
  if(!this.accepting)return {accepted:false};
  const task=this.execute(claimId,operation);this.running.add(task);
  try{return await task}finally{this.running.delete(task)}
 }
 async execute(id,operation){
  if(!await this.db.claim(this.worker,id))return {accepted:false};
  try{
   // The operation must explicitly attest a settled external outcome.
   const result=await operation();
   const state=result?.authoritativelySettled===true?'settled':'unknown';
   if(!await this.db.finish(id,state))throw Error('Claim completion not recorded');
   return {accepted:true,state,result};
  }catch(error){
   // A crash or failed finish leaves a durable active/unknown claim for review.
   await this.db.finish(id,'unknown').catch(()=>{});
   throw error;
  }
 }
 async pauseAndAcknowledge(generation){
  this.accepting=false;
  await Promise.allSettled([...this.running]);
  return this.db.ack(this.worker,generation);
 }
}
