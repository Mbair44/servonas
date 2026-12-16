import { calculateBookingTax, type BookingTaxLine, type BookingTaxProvider } from "./bookingTax.ts";
import { bookingTaxProvider } from "./bookingTaxProvider.ts";
import type { BusinessTaxSettings } from "./financial/tax.ts";
import {resolveStripeTaxClassification,TaxClassificationConfigurationError} from "./stripeTaxCodes.ts";

type TaxSettingsRow = {
  tax_enabled: boolean | null;
  tax_calculation_method: string | null;
  tax_display_mode: string | null;
  default_tax_rate_basis_points: number | null;
  default_invoice_item_taxable: boolean | null;
  default_stripe_tax_code?: string | null;
  default_addon_stripe_tax_code?:string|null;
  default_service_stripe_tax_code?:string|null;
  default_delivery_stripe_tax_code?:string|null;
  taxable?:boolean|null;
  tax_code?:string|null;
};
type PaymentAccountRow = { provider_account_id: string | null };

/** The narrow query surface used by preview code; callers must provide their tenant-scoped database client. */
export type AutomaticTaxPreviewDb = {
  from(table: "business_billing_settings" | "business_payment_accounts" | "rental_setup_service_settings"): {
    select(columns: string): {
      eq(column: string, value: string): {
        eq(column: string, value: string): { maybeSingle(): Promise<{ data: PaymentAccountRow | null; error: unknown }> };
        maybeSingle(): Promise<{ data: TaxSettingsRow | null; error: unknown }>;
      };
    };
  };
};

export type AutomaticTaxPreviewAddress = { line1: string; city: string; state: string; postal_code: string; country: string };
export type AutomaticTaxPreviewErrorCode = "TAX_CONFIGURATION_UNAVAILABLE" | "TAX_ADDRESS_INVALID" | "TAX_PROVIDER_UNAVAILABLE";

export class AutomaticTaxPreviewError extends Error {
  readonly code: AutomaticTaxPreviewErrorCode;
  readonly cause: unknown;
  constructor(code: AutomaticTaxPreviewErrorCode, message: string, cause?: unknown) { super(message); this.code = code; this.cause = cause; }
}

export type AutomaticTaxPreviewInput = {
  businessId: string;
  lines: BookingTaxLine[];
  delivery: BookingTaxLine;
  discountCents: number;
  discountIncludesDelivery?: boolean;
  address: AutomaticTaxPreviewAddress;
  customerTaxExempt?: boolean;
  depositPercent: number;
};

export type AutomaticTaxPreviewDependencies = {
  /** Injectable only for server tests; production continues to use Stripe Tax. */
  createProvider?: (accountId: string, address: AutomaticTaxPreviewAddress, displayMode: "exclusive" | "inclusive") => BookingTaxProvider;
};
export type AutomaticTaxPreviewConfiguration = { settings: BusinessTaxSettings; provider: BookingTaxProvider; defaultTaxCode: string | null;defaultAddonTaxCode:string|null;defaultServiceTaxCode:string|null;defaultDeliveryTaxCode:string|null; setupClassification:{taxable:boolean|null;taxCode:string|null} };

function settingsFromRow(row: TaxSettingsRow | null): BusinessTaxSettings {
  if (!row) throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax settings are unavailable for this business.");
  if (row.tax_calculation_method !== "manual" && row.tax_calculation_method !== "automatic") throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax calculation settings are invalid.");
  if (row.tax_display_mode !== "exclusive" && row.tax_display_mode !== "inclusive") throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax display settings are invalid.");
  const rate = row.default_tax_rate_basis_points;
  if (typeof rate !== "number" || !Number.isSafeInteger(rate) || rate < 0 || rate > 10_000) throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax rate settings are invalid.");
  if (typeof row.tax_enabled !== "boolean" || typeof row.default_invoice_item_taxable !== "boolean") throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax settings are incomplete.");
  return { taxEnabled: row.tax_enabled, calculationMethod: row.tax_calculation_method, displayMode: row.tax_display_mode, manualTaxRateBasisPoints: rate, defaultInvoiceItemTaxable: row.default_invoice_item_taxable };
}

function assertAddress(address: AutomaticTaxPreviewAddress) {
  if (![address.line1, address.city, address.state, address.postal_code, address.country].every(value => typeof value === "string" && value.trim())) throw new AutomaticTaxPreviewError("TAX_ADDRESS_INVALID", "Automatic tax requires a complete delivery address.");
}

/**
 * Calculates a booking tax preview from the same persisted tenant settings and Stripe Tax provider used by checkout.
 * It performs SELECTs and a provider calculation only: no booking, payment, tax transaction, or local record is written.
 */
export async function loadAutomaticTaxPreviewConfiguration(db: AutomaticTaxPreviewDb, businessId: string, address: AutomaticTaxPreviewAddress | (() => Promise<AutomaticTaxPreviewAddress>), dependencies: AutomaticTaxPreviewDependencies = {}): Promise<AutomaticTaxPreviewConfiguration> {
  const [{ data: settingsRow, error: settingsError },{data:setupRow,error:setupError}] = await Promise.all([db.from("business_billing_settings")
    .select("tax_enabled,tax_calculation_method,tax_display_mode,default_tax_rate_basis_points,default_invoice_item_taxable,default_stripe_tax_code,default_addon_stripe_tax_code,default_service_stripe_tax_code,default_delivery_stripe_tax_code")
    .eq("business_id", businessId).maybeSingle(),db.from("rental_setup_service_settings").select("taxable,tax_code").eq("business_id",businessId).maybeSingle()]);
  if (settingsError) throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Tax settings could not be loaded.", settingsError);
  if(setupError)throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE","Setup and teardown tax settings could not be loaded.",setupError);
  const settings = settingsFromRow(settingsRow);

  let provider: BookingTaxProvider = async () => ({ calculationId: "not-required", lines: [] });
  if (settings.taxEnabled && settings.calculationMethod === "automatic") {
    provider = async lines => {
      const resolvedAddress = typeof address === "function" ? await address() : address;
      assertAddress(resolvedAddress);
      const { data: account, error: accountError } = await db.from("business_payment_accounts")
        .select("provider_account_id").eq("business_id", businessId).eq("provider", "stripe").maybeSingle();
      if (accountError || !account?.provider_account_id) throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE", "Automatic tax is not configured for this business.", accountError);
      return (dependencies.createProvider ?? bookingTaxProvider)(account.provider_account_id, resolvedAddress, settings.displayMode)(lines);
    };
  }
  return { settings, provider, defaultTaxCode: settingsRow?.default_stripe_tax_code ?? null,defaultAddonTaxCode:settingsRow?.default_addon_stripe_tax_code??null,defaultServiceTaxCode:settingsRow?.default_service_stripe_tax_code??null,defaultDeliveryTaxCode:settingsRow?.default_delivery_stripe_tax_code??null,setupClassification:{taxable:setupRow?.taxable??null,taxCode:setupRow?.tax_code??null} };
}

export async function previewBookingTax(db: AutomaticTaxPreviewDb, input: AutomaticTaxPreviewInput, dependencies: AutomaticTaxPreviewDependencies = {}) {
  const { settings, provider,defaultTaxCode,defaultAddonTaxCode,defaultServiceTaxCode,defaultDeliveryTaxCode,setupClassification } = await loadAutomaticTaxPreviewConfiguration(db, input.businessId, input.address, dependencies);
  const automatic=settings.taxEnabled&&settings.calculationMethod==="automatic"&&!input.customerTaxExempt;
  try {
    const lines=input.lines.map(line=>{const setup=line.id.startsWith("rental_setup_service");const addon=line.id.startsWith("addon:")||line.id.startsWith("banner:")||line.id.startsWith("customer_addon:")||line.id.startsWith("themed_banner:");const classification=resolveStripeTaxClassification({component:setup?"Setup and teardown":line.id,taxable:setup?setupClassification.taxable:line.taxable,defaultTaxable:settings.defaultInvoiceItemTaxable,itemTaxCode:addon?line.taxCode:null,serviceTaxCode:setup?setupClassification.taxCode:null,addonDefaultTaxCode:addon?defaultAddonTaxCode:null,serviceDefaultTaxCode:setup?defaultServiceTaxCode:null,businessDefaultTaxCode:setup||addon?null:defaultTaxCode,automaticTax:automatic,requireServiceCode:setup});return {...line,taxable:classification.taxable,taxCode:classification.taxCode};});
    const deliveryClass=resolveStripeTaxClassification({component:"Delivery",taxable:input.delivery.taxable,defaultTaxable:settings.defaultInvoiceItemTaxable,deliveryDefaultTaxCode:defaultDeliveryTaxCode,automaticTax:automatic&&input.delivery.amountCents>0});
    return await calculateBookingTax({
      lines,
      discountCents: input.discountCents,
      discountIncludesDelivery: input.discountIncludesDelivery,
      delivery: {...input.delivery,taxable:deliveryClass.taxable,taxCode:deliveryClass.taxCode},
      settings,
      exempt: input.customerTaxExempt === true,
      depositPercent: input.depositPercent,
    }, provider);
  } catch (error) {
    if (error instanceof AutomaticTaxPreviewError) throw error;
    if(error instanceof TaxClassificationConfigurationError)throw new AutomaticTaxPreviewError("TAX_CONFIGURATION_UNAVAILABLE",error.message,error);
    if (settings.taxEnabled && settings.calculationMethod === "automatic") throw new AutomaticTaxPreviewError("TAX_PROVIDER_UNAVAILABLE", "Automatic tax could not be calculated.", error);
    throw error;
  }
}
