import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {notifyCheckoutTaxReview} from '../lib/checkoutTaxNotification.ts';
import {createBusinessNotification} from '../lib/businessNotifications.ts';

test('notification scopes tenant and deduplicates by kind and hour, errors do not break checkout',async()=>{
 const seen=new Map<string,any>();
 const create=async(input:Parameters<typeof createBusinessNotification>[0])=>{
  const key=input.businessId+'|'+input.dedupeKey;
  if(!seen.has(key))seen.set(key,input);
  return null;
 };
 const a={businessId:'tenant-a',businessSlug:'a',kind:'failure' as const};
 await notifyCheckoutTaxReview(a,create);await notifyCheckoutTaxReview(a,create);
 await notifyCheckoutTaxReview({...a,businessId:'tenant-b',businessSlug:'b'},create);
 await notifyCheckoutTaxReview({...a,kind:'exemption',warnings:[{reference:'setup',taxCode:'txcd_20020018',reason:'product_exempt'}]},create);
 assert.equal(seen.size,3);
 assert.equal([...seen.values()][2].metadata.warnings[0].reason,'product_exempt');
 assert.deepEqual(await notifyCheckoutTaxReview(a,async()=>{throw Error('database unavailable');}),{status:'failed'});
});
test('existing notification writer surfaces database errors',async()=>{
 const db={from:()=>({upsert:()=>({select:()=>({maybeSingle:async()=>({data:null,error:{code:'42P01'}})})})})};
 await assert.rejects(createBusinessNotification({businessId:'tenant',type:'test',category:'system',title:'test',dedupeKey:'test'},db as never),/could not be saved/);
});
test('existing inbox migration enforces tenant reads and dedupe',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role authenticated; create schema auth; create table auth.users(id uuid primary key);
   create table public.businesses(id uuid primary key);
   create function public.is_business_member(id uuid) returns boolean language sql as $$select id::text = current_setting('test.tenant',true)$$;
   create function public.has_business_role(id uuid, roles text[]) returns boolean language sql as $$select false$$;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20260902000300_business_notifications.sql',import.meta.url),'utf8'));
  await db.exec(`insert into businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
   insert into business_notifications(business_id,type,category,title,dedupe_key) values
    ('00000000-0000-0000-0000-000000000001','test','system','A','key'),
    ('00000000-0000-0000-0000-000000000002','test','system','B','key');
   insert into business_notifications(business_id,type,category,title,dedupe_key) values
    ('00000000-0000-0000-0000-000000000001','test','system','duplicate','key') on conflict(business_id,dedupe_key) do nothing;
   grant select on business_notifications to authenticated;
   set role authenticated; set test.tenant='00000000-0000-0000-0000-000000000001';`);
  const rows=await db.query<{title:string}>('select title from business_notifications');
  assert.deepEqual(rows.rows,[{title:'A'}]);
 }finally{await db.close();}
});
