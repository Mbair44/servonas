export const bookingCommunicationKinds = ["customer_email","business_email","receipt","sms"] as const;
export type BookingCommunicationKind = typeof bookingCommunicationKinds[number];
