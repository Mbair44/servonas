export type MessageTarget={businessId:string;conversationKey:string;recipientUserId:string};
export function parseMessageTarget(data:unknown):MessageTarget|null{
 if(!data||typeof data!=="object")return null;
 const value=data as Record<string,unknown>;
 if(value.type==="booking_confirmed"||typeof value.businessId!=="string"||typeof value.recipientUserId!=="string"||typeof value.conversationKey!=="string"||!/^customer:[0-9a-fA-F-]{36}$/.test(value.conversationKey))return null;
 return {businessId:value.businessId,conversationKey:value.conversationKey,recipientUserId:value.recipientUserId};
}

export function isMessageRecipient(target:MessageTarget,userId:string|null){return !!userId&&target.recipientUserId===userId;}
