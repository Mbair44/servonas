export type MobileNotificationEvent="incoming_customer_message";
export type MobileNotificationPreferenceRow={receive_incoming_text_notifications?:boolean|null};

/** The only mobile push event currently implemented. Future event types belong to #88. */
export function mobileNotificationPreferenceKey(event:MobileNotificationEvent){
 if(event==="incoming_customer_message")return "receive_incoming_text_notifications" as const;
}

export function shouldDispatchMobileNotification(event:MobileNotificationEvent,preference:MobileNotificationPreferenceRow|null|undefined){
 const key=mobileNotificationPreferenceKey(event);
 return key?preference?.[key]===true:false;
}
