import test from 'node:test';
import assert from 'node:assert/strict';
import {DrainWorker} from './worker-adapter.mjs';
test('pause waits for in-flight work and prevents new operations',async()=>{
 const calls=[];let release;const pending=new Promise(r=>release=r);
 const db={claim:async()=>{calls.push('claim');return true},finish:async(_,s)=>{calls.push(s);return true},ack:async()=>{calls.push('ack');return true}};
 const w=new DrainWorker(db,'worker');
 const work=w.run('id',async()=>{await pending;return {authoritativelySettled:true}});
 const pause=w.pauseAndAcknowledge(3);
 assert.deepEqual(await w.run('other',async()=>{}),{accepted:false});
 release();await work;await pause;assert.deepEqual(calls,['claim','settled','ack']);
});
test('uncertain provider results and exceptions remain unknown',async()=>{
 for(const operation of [async()=>({}),async()=>{throw Error('network')}]){
  const states=[];const w=new DrainWorker({claim:async()=>true,finish:async(_,s)=>{states.push(s);return true}},'worker');
  await w.run('id',operation).catch(()=>{});assert.deepEqual(states,['unknown']);
 }
});
test('failed or duplicate claim cannot execute side effects',async()=>{
 let ran=false;const w=new DrainWorker({claim:async()=>false},'worker');
 assert.deepEqual(await w.run('id',async()=>{ran=true}),{accepted:false});assert.equal(ran,false);
});
