const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ts=require(process.env.TYPESCRIPT_PATH||'typescript');
const source=fs.readFileSync(__dirname+'/../../lib/releaseDrain.ts','utf8');
function load(rpc,authorized=true){
 const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.equal(output.diagnostics.length,0);
 const exports={};
 const mock=(name)=> name==='node:crypto'?require(name):
 name==='next/server'?{NextResponse:{json:(body,init)=>new Response(JSON.stringify(body),init)}}:
 name==='@/lib/cronAuth'?{isAuthorizedCronRequest:()=>authorized}:
 name==='@/lib/supabaseAdmin'?{getSupabaseAdmin:()=>({rpc})}:require(name);
 vm.runInNewContext(output.outputText,{exports,require:mock,Response});
 return exports.withReleaseDrain;
}
test('unauthorized and denied claims never execute the worker',async()=>{
 for(const authorized of [false,true]){
  let called=false;const wrap=load(async()=>({data:false}),authorized);
  const r=await wrap(new Request('http://localhost'),'fixture',async()=>{called=true;return new Response()});
  assert.equal(r.status,authorized?503:401);assert.equal(called,false);
 }
});
test('successful and failed handlers persist the correct worker outcome',async()=>{
 for(const ok of [true,false]){
  const calls=[];const wrap=load(async(name,args)=>{calls.push([name,args]);return {data:true}});
  const r=await wrap(new Request('http://localhost'),'fixture',async()=>new Response('',{status:ok?200:500}));
  assert.equal(r.status,ok?200:500);assert.equal(calls[1][1].p_state,ok?'settled':'unknown');
 }
});
test('exceptions and failed finish are surfaced for review',async()=>{
 const states=[];const wrap=load(async(n,a)=>{if(a.p_state)states.push(a.p_state);return {data:true}});
 assert.equal((await wrap(new Request('http://localhost'),'fixture',async()=>{throw Error('fixture')})).status,503);
 assert.deepEqual(states,['unknown']);
 const fail=load(async n=>n==='release_drain_claim'?{data:true}:{error:'fixture'});
 assert.equal((await fail(new Request('http://localhost'),'fixture',async()=>new Response())).status,503);
});
