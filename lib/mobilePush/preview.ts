type Attachment={content_type?:string|null};

const maxPreviewLength=240;

function attachmentLabel(contentType:string|null|undefined){
 const type=(contentType??"").toLowerCase();
 if(type.startsWith("image/"))return "photo";
 if(type.startsWith("video/"))return "video";
 if(type.startsWith("audio/"))return "audio";
 return "attachment";
}

function formatSenderPhone(phone:string){
 const digits=phone.replace(/\D/g,"");
 if(digits.length===11&&digits.startsWith("1"))return `(${digits.slice(1,4)}) ${digits.slice(4,7)}-${digits.slice(7)}`;
 if(digits.length===10)return `(${digits.slice(0,3)}) ${digits.slice(3,6)}-${digits.slice(6)}`;
 return phone.trim();
}

function pluralize(count:number,label:string){return `${count} ${label}${count===1?"":"s"}`;}

export function trimNotificationPreview(value:string){
 const normalized=value.replace(/\s+/g," ").trim();
 if(normalized.length<=maxPreviewLength)return normalized;
 return `${normalized.slice(0,maxPreviewLength-1).trimEnd()}…`;
}

export function buildIncomingMessagePreview(input:{
 customer?:{first_name?:string|null;last_name?:string|null;company_name?:string|null}|null;
 phone:string;
 body:string|null|undefined;
 attachments?:Attachment[]|null;
 businessName:string;
}){
 const customerName=input.customer?.company_name?.trim()||[input.customer?.first_name,input.customer?.last_name].filter(Boolean).join(" ").trim();
 const sender=customerName||formatSenderPhone(input.phone);
 const labels=(input.attachments??[]).map(attachment=>attachmentLabel(attachment.content_type));
 const media=labels.length?Object.entries(labels.reduce<Record<string,number>>((counts,label)=>(counts[label]=(counts[label]??0)+1,counts),{})).map(([label,count])=>pluralize(count,label)).join(", "):"";
 const text=trimNotificationPreview(input.body??"");
 const body=trimNotificationPreview([text,media].filter(Boolean).join(text&&media?" · ":""))||"New customer message";
 return {title:`${sender} · ${input.businessName}`,body};
}
