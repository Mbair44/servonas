/** Prepared contract. No completion endpoint is enabled in this phase. */
export type RentalReturnItem = { key: string; name: string; quantity: number };
export type RentalReturnContext = {
  bookingId: string;
  manifest: RentalReturnItem[];
  fingerprint: string;
  returned: boolean;
  hasException: boolean;
};
export type RentalReturnItemReport = {
  key: string;
  returned: number;
  damaged: number;
  missing: number;
};
export type RentalReturnSubmission = {
  requestId: string;
  fingerprint: string;
} & (
  | { outcome: "returned"; items?: never }
  | { outcome: "exception"; items: RentalReturnItemReport[] }
);
