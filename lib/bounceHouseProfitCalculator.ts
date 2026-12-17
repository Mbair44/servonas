export const calculatorFields = {
  equipment: { label: "Equipment purchase price", value: 2500, max: 1_000_000 },
  price: { label: "Average rental price", value: 195, max: 100_000 },
  rentals: { label: "Rentals per active month", value: 8, max: 10_000 },
  additional: { label: "Additional revenue per rental", value: 25, max: 100_000 },
  months: { label: "Active months per year", value: 9, max: 12, integer: true },
  delivery: { label: "Delivery and fuel per rental", value: 25, max: 100_000 },
  labor: { label: "Labor per rental", value: 25, max: 100_000 },
  cleaning: { label: "Cleaning per rental", value: 5, max: 100_000 },
  maintenance: { label: "Maintenance reserve per rental", value: 10, max: 100_000 },
  percent: { label: "Payment processing (%)", value: 3, max: 100 },
  fee: { label: "Fixed processing fee per rental", value: 0.30, max: 1000 },
  insurance: { label: "Monthly insurance", value: 60, max: 100_000 },
  advertising: { label: "Monthly advertising", value: 75, max: 100_000 },
  storage: { label: "Monthly storage", value: 50, max: 100_000 },
  software: { label: "Monthly software", value: 0, max: 100_000 },
  other: { label: "Other monthly expenses", value: 20, max: 100_000 },
} as const;
export type Field = keyof typeof calculatorFields;
export type Inputs = Record<Field, number>;
export const fieldKeys = Object.keys(calculatorFields) as Field[];
export const defaults = Object.fromEntries(fieldKeys.map(k => [k, calculatorFields[k].value])) as Inputs;
export function validateInputs(values: Inputs): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  for (const key of fieldKeys) {
    const value = values[key], field = calculatorFields[key];
    if (!Number.isFinite(value) || value < 0 || value > field.max || ("integer" in field && !Number.isInteger(value))) {
      errors[key] = `Enter ${"integer" in field ? "a whole number" : "a number"} from 0 to ${field.max.toLocaleString("en-US")}.`;
    }
  }
  return errors;
}
// Treat numerical noise at an integer boundary as exact equality.
function ceilRentals(value: number) {
  const nearest = Math.round(value);
  if (!Number.isFinite(value) || value > Number.MAX_SAFE_INTEGER) return null;
  return nearest >= 1 && Math.abs(value - nearest) <= Number.EPSILON * Math.max(1, Math.abs(value)) * 8
    ? nearest : Math.ceil(value);
}
export function calculateProfit(input: Inputs) {
  if (Object.keys(validateInputs(input)).length) return null;
  const u = input.price + input.additional;
  const fixed = input.insurance + input.advertising + input.storage + input.software + input.other;
  const variable = input.delivery + input.labor + input.cleaning + input.maintenance + u * input.percent / 100 + input.fee;
  const difference = u - variable;
  const contribution = Math.abs(difference) <= Number.EPSILON * Math.max(u, variable) * 4 ? 0 : difference;
  const annualRentals = input.rentals * input.months;
  const annualFixed = 12 * fixed;
  const annualRevenue = annualRentals * u;
  const annualExpenses = annualRentals * variable + annualFixed;
  const annualProfit = annualRentals * contribution - annualFixed;
  const breakEven = (cost: number) => cost === 0 ? 0 : contribution > 0 ? ceilRentals(cost / contribution) : null;
  const finite = (value: number) => Number.isFinite(value) ? value : null;
  const recovered = (years: number) => Math.min(input.equipment, Math.max(0, years * annualProfit));
  return {
    revenuePerRental: u, variablePerRental: variable, contribution, fixed, annualFixed, annualRentals,
    active: input.months > 0 ? {
      revenue: input.rentals * u, expenses: input.rentals * variable + fixed,
      profit: input.rentals * contribution - fixed,
    } : null,
    annual: { revenue: annualRevenue, expenses: annualExpenses, profit: annualProfit },
    average: { revenue: annualRevenue / 12, expenses: annualExpenses / 12, profit: annualProfit / 12 },
    margin: annualRevenue > 0 ? finite(annualProfit / annualRevenue * 100) : null,
    operatingBreakEven: breakEven(annualFixed),
    investmentBreakEven: breakEven(annualFixed + input.equipment),
    paybackMonths: input.equipment > 0 && annualProfit > 0 ? finite(12 * input.equipment / annualProfit) : null,
    firstYear: annualProfit - input.equipment,
    roi: input.equipment > 0 ? finite((annualProfit - input.equipment) / input.equipment * 100) : null,
    threeYear: 3 * annualProfit - input.equipment,
    recovered: recovered(1), unrecovered: input.equipment - recovered(1),
  };
}
export function calculateScenarios(input: Inputs) {
  // Scenario volume may exceed the user input limit. Scale the model's monthly
  // and annual variable contribution directly using the same base calculation.
  const base = calculateProfit(input);
  if (!base) return [];
  return [0.75, 1, 1.25].map(multiplier => ({
    multiplier, rentals: input.rentals * multiplier,
    annualProfit: base.annualRentals * multiplier * base.contribution - base.annualFixed,
  }));
}
