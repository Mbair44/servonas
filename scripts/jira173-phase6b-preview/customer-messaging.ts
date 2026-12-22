const now=Date.now();
const screen=new URLSearchParams(location.search).get("screen");
const items=["Morgan Family","Alex Rivera","Parker Events","Jordan Lee","Taylor Brooks"].map((displayName,i)=>({
 key:"customer:00000000-0000-0000-0000-00000000000"+(i+1),displayName,latestPreview:["Thanks! The gate will be open.","Can we confirm the delivery time?","The venue address is updated.","Perfect, see you then.","Is a photo needed?"][i],
 latestAt:new Date(now-(i+1)*1800000).toISOString(),unreadCount:i<2?1:0
}));
export async function messageInbox(_id:string,q:string,unread:boolean){return {items:items.filter(x=>(!unread||x.unreadCount)&&x.displayName.toLowerCase().includes(q.toLowerCase())),nextCursor:null};}
export async function messageHistory(){return {items:[
 {id:"3",direction:"inbound",body:"Thanks! The gate will be open.",occurredAt:new Date(now-1800000).toISOString(),status:"received",attachments:screen==="attachment"?[{id:"photo",processingStatus:"ready"}]:[]},
 {id:"2",direction:"outbound",body:"We’ll arrive between 2 and 4 PM. Is the gate accessible?",occurredAt:new Date(now-3600000).toISOString(),status:screen==="failed"?"undelivered":"delivered",attachments:[]},
 {id:"1",direction:"inbound",body:"Hi! Looking forward to the rental.",occurredAt:new Date(now-7200000).toISOString(),status:"received",attachments:[]}
 ],nextCursor:null};}
export async function relatedBookings(){return {items:[{id:"booking",number:185}]};}
export async function readConversation(){return {markedCount:1};}
export async function sendOfficeMessage(){return {};}
export async function sendNewMessage(){return {};}
export async function sendJobCustomerMessage(){return {};}
export async function messageMediaSource(){return {uri:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#d9e6f5"/><path d="M0 140L80 65 150 130 220 45 300 120V180H0" fill="#7997b3"/><text x="15" y="165" font-size="16" fill="#20364d">Sample attachment</text></svg>')};}
export async function prepareMessagePhoto(){return {};}
