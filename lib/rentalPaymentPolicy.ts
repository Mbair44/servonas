import {stripePaymentsReady} from "./stripeConnect.ts";

type PaymentAccount={
  onboarding_status?:string|null;
  charges_enabled?:boolean|null;
  payouts_enabled?:boolean|null;
}|null|undefined;

export type RentalPaymentMode={kind:"invoice_later"}|{kind:"percentage_deposit";percent:number}|{kind:"full_payment"};

/** Derives the supported public payment mode from the existing tenant setting. */
export function rentalPaymentModeFromDepositPercent(depositPercent:number):RentalPaymentMode{
 const percent=Math.min(100,Math.max(0,Number.isFinite(depositPercent)?depositPercent:25));
 return percent===0?{kind:"invoice_later"}:percent===100?{kind:"full_payment"}:{kind:"percentage_deposit",percent};
}

/**
 * Party-rental payment policy is intentionally derived from the existing
 * tenant deposit setting: 0% means invoice later; any positive percentage
 * requires a ready connected Stripe account before an online reservation may
 * be created.
 */
export function rentalPublicPaymentPolicy(input:{
  depositPercent:number;
  stripeSecretConfigured:boolean;
  paymentAccount:PaymentAccount;
}){
  const depositPercent=Math.min(100,Math.max(0,Number.isFinite(input.depositPercent)?input.depositPercent:25));
  const requiresOnlineDeposit=depositPercent>0;
  const stripeReady=input.stripeSecretConfigured&&stripePaymentsReady(input.paymentAccount??{});
  return {
    depositPercent,
    paymentMode:rentalPaymentModeFromDepositPercent(depositPercent),
    requiresOnlineDeposit,
    allowsInvoiceLater:!requiresOnlineDeposit,
    onlinePaymentsReady:requiresOnlineDeposit&&stripeReady,
  };
}
