/** Financial and tax alerts may include amounts, customer references and provider details. */
export const restrictedNotificationTypes = [
 "booking_payment_authorized","booking_payment_received","booking_authorization_outstanding",
 "payment_failed","payment_failure","paid_booking_job_creation_failed",
 "tax_alert","tax_due","checkout_tax_failure","checkout_tax_exemption_review",
] as const;

export function financialNotificationFilter<T extends {category:string|null;type:string|null}>(rows:T[],authorized:boolean):T[]{
 if(authorized)return rows;
 return rows.filter(row=>row.category!=="payments" && !restrictedNotificationTypes.includes(row.type as typeof restrictedNotificationTypes[number]));
}
