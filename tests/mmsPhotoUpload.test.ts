import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadDraftFiles,type DraftUploadState} from '../lib/customerMessages/uploadDraftFiles';
import {uploadValidationError,maxOutboundMediaBytes} from '../lib/customerMessages/uploadPolicy';
const photo=(name='same.jpg',size=100,type='image/jpeg')=>new File([new Uint8Array(size)],name,{type});
function fixture(failAt=-1){
 const ordinals:number[]=[],added:string[]=[],uploads:string[]=[];
 const state:DraftUploadState={nextOrdinal:0,bytes:0,count:0};
 const deps={prepare:async(file:File)=>file,authorize:async(input:{ordinal:number})=>{
  ordinals.push(input.ordinal);return {target:{id:String(input.ordinal),bucket:'private',path:String(input.ordinal),token:'test'}};
 },upload:async(target:{id:string})=>{uploads.push(target.id);if(Number(target.id)===failAt)throw Error('Upload failed');},
 added:(target:{id:string})=>{added.push(target.id);}};
 return {state,deps,ordinals,added,uploads};
}
test('one, multiple, sequential and duplicate filenames use unique draft ordinals',async()=>{
 const f=fixture();await uploadDraftFiles([photo()],f.state,f.deps);
 await uploadDraftFiles([photo(),photo(),photo('other.jpg')],f.state,f.deps);
 assert.deepEqual(f.ordinals,[0,1,2,3]);assert.deepEqual(f.added,['0','1','2','3']);assert.equal(f.state.bytes,400);
});
test('partial upload failure retains successful drafts and never reuses the failed ordinal',async()=>{
 const f=fixture(1);await assert.rejects(uploadDraftFiles([photo(),photo(),photo()],f.state,f.deps),/upload failed/i);
 assert.deepEqual(f.added,['0']);assert.equal(f.state.count,1);
 await uploadDraftFiles([photo()],f.state,f.deps);assert.deepEqual(f.ordinals,[0,1,2]);assert.deepEqual(f.added,['0','2']);
});
test('validation rejects unsupported, oversized, and out-of-range uploads without authorization',async()=>{
 const f=fixture();await assert.rejects(uploadDraftFiles([photo('bad.txt',2,'text/plain')],f.state,f.deps),/Choose a JPG/);
 await assert.rejects(uploadDraftFiles([photo('big.jpg',maxOutboundMediaBytes+1)],f.state,f.deps),/5 MB/);
 assert.equal(f.ordinals.length,0);assert.ok(uploadValidationError({type:'image/jpeg',size:1,ordinal:10}));
});
test('combined attachment size is enforced before upload',async()=>{
 const f=fixture();await uploadDraftFiles([photo('one.jpg',maxOutboundMediaBytes-1)],f.state,f.deps);
 await assert.rejects(uploadDraftFiles([photo('two.jpg',2)],f.state,f.deps),/5 MB/);assert.deepEqual(f.ordinals,[0]);
});
