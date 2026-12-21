import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,webkit} from 'playwright-core';

test('photo preparation in desktop and mobile browser layouts',async(t)=>{
 const bundle=await build({entryPoints:['lib/customerMessages/preparePhoto.ts'],bundle:true,platform:'browser',format:'iife',globalName:'PhotoTools',write:false});
 let tested=0;
 for(const [name,engine,options] of [['Chrome',chromium,{channel:'chrome'}],['WebKit',webkit,{}]]){
  let browser;try{browser=await engine.launch({headless:true,...options});}catch(error){if(process.env.CHECKOUT_REQUIRE_BROWSERS==='1')throw error;continue;}
  try{for(const width of [375,1280]){
   const page=await browser.newPage({viewport:{width,height:850}});
   try{
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(async()=>{
     const canvas=document.createElement('canvas');canvas.width=2300;canvas.height=2300;
     const context=canvas.getContext('2d'),pixels=context.createImageData(2300,2300);
     for(let i=0;i<pixels.data.length;i+=4){pixels.data[i]=Math.random()*255;pixels.data[i+1]=Math.random()*255;pixels.data[i+2]=Math.random()*255;pixels.data[i+3]=255;}
     context.putImageData(pixels,0,0);
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     const large=new File([blob],'duplicate.png',{type:'image/png'});
     const first=await PhotoTools.prepareOutboundPhoto(large),second=await PhotoTools.prepareOutboundPhoto(large);
     let rejected=false;try{await PhotoTools.prepareOutboundPhoto(new File(['bad'],'bad.txt',{type:'text/plain'}));}catch{rejected=true;}
     return {source:large.size,first:first.size,second:second.size,type:first.type,rejected};
    });
    assert.ok(result.source>5*1024*1024,`${name} source`);assert.ok(result.first<=5*1024*1024&&result.second<=5*1024*1024);assert.equal(result.type,'image/jpeg');assert.equal(result.rejected,true);tested++;
   }finally{await page.close();}
  }}finally{await browser.close();}
 }
 assert.ok(tested>0,'At least one local browser is required');
});
