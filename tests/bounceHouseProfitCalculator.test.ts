import test from "node:test";
import assert from "node:assert/strict";
import { calculateProfit, calculateScenarios, defaults, validateInputs, fieldKeys, calculatorFields, type Inputs } from "../lib/bounceHouseProfitCalculator";

const near = (actual: number | null, expected: number) => {
  assert.notEqual(actual, null);
  assert.ok(Math.abs(actual! - expected) < 1e-7, `${actual} != ${expected}`);
};
const zero = Object.fromEntries(fieldKeys.map(k => [k, 0])) as Inputs;
const run = (overrides: Partial<Inputs>) => {
  const result = calculateProfit({ ...defaults, ...overrides });
  assert.ok(result);
  return result;
};

test("independent default fixture", () => {
  const r = run({});
  near(r.revenuePerRental, 220); near(r.variablePerRental, 71.9); near(r.contribution, 148.1);
  near(r.fixed, 205); near(r.annualFixed, 2460); near(r.annualRentals, 72);
  near(r.active!.revenue, 1760); near(r.active!.expenses, 780.2); near(r.active!.profit, 979.8);
  near(r.average.revenue, 1320); near(r.average.expenses, 636.4); near(r.average.profit, 683.6);
  near(r.annual.revenue, 15840); near(r.annual.expenses, 7636.8); near(r.annual.profit, 8203.2);
  near(r.margin, 8203.2 / 15840 * 100); assert.equal(r.operatingBreakEven, 17);
  assert.equal(r.investmentBreakEven, 34); near(r.paybackMonths, 30000 / 8203.2);
  near(r.firstYear, 5703.2); near(r.roi, 228.128); near(r.threeYear, 22109.6);
  near(r.recovered, 2500); near(r.unrecovered, 0);
});
test("scenarios reuse contribution, including fractional and above input limit", () => {
  const scenarios = calculateScenarios(defaults);
  [5537.4, 8203.2, 10869].forEach((v, i) => near(scenarios[i].annualProfit, v));
  const high = calculateScenarios({ ...defaults, rentals: 10000 });
  assert.equal(high[2].rentals, 12500);
  near(high[2].annualProfit, 12500 * 9 * 148.1 - 2460);
  near(run({ rentals: 2.5 }).annualRentals, 22.5);
});
test("seasonal fixed costs continue for twelve months", () => {
  const r = run({ months: 0 });
  assert.equal(r.active, null); near(r.annual.revenue, 0); near(r.annual.profit, -2460);
  assert.equal(r.operatingBreakEven, 17); assert.equal(r.paybackMonths, null);
  near(run({ rentals: 0 }).annual.profit, -2460);
});
test("zero investment, revenue, contribution and fixed costs", () => {
  const noInvestment = run({ equipment: 0 });
  assert.equal(noInvestment.roi, null); assert.equal(noInvestment.paybackMonths, null);
  assert.equal(noInvestment.investmentBreakEven, noInvestment.operatingBreakEven);
  const empty = calculateProfit(zero)!;
  assert.equal(empty.margin, null); assert.equal(empty.operatingBreakEven, 0); assert.equal(empty.investmentBreakEven, 0);
  const noContribution = calculateProfit({ ...zero, equipment: 10, insurance: 1, price: 5, labor: 5, rentals: 1, months: 1 })!;
  assert.equal(noContribution.operatingBreakEven, null); assert.equal(noContribution.investmentBreakEven, null);
  assert.equal(noContribution.paybackMonths, null); near(noContribution.recovered, 0); near(noContribution.unrecovered, 10);
  const loss = calculateProfit({ ...zero, price: 2, labor: 3, rentals: 2, months: 3 })!;
  assert.equal(loss.operatingBreakEven, 0); near(loss.annual.profit, -6); assert.equal(loss.investmentBreakEven, 0);
  const noRevenue = run({ price: 0, additional: 0 });
  assert.equal(noRevenue.margin, null); assert.ok(noRevenue.annual.profit < 0);
});
test("exact break-even tolerates floating-point noise", () => {
  const r = calculateProfit({ ...zero, price: 0.1, insurance: 0.025, months: 12, rentals: 0.25 })!;
  assert.equal(r.operatingBreakEven, 3); near(r.annual.profit, 0);
  const fee = calculateProfit({ ...zero, price: 100, additional: 20, percent: 3, fee: 0.3, rentals: 1, months: 1 })!;
  near(fee.variablePerRental, 3.9); near(fee.contribution, 116.1);
});
test("partial recovery and negative cumulative profit never produce negative recovery", () => {
  const r = run({ equipment: 10000 });
  near(r.recovered, 8203.2); near(r.unrecovered, 1796.8);
  const loss = run({ rentals: 0 });
  near(loss.recovered, 0); near(loss.unrecovered, 2500); near(loss.threeYear, -9880);
});
test("reject invalid values and bounds", () => {
  for (const key of fieldKeys) {
    for (const value of [NaN, Infinity, -1, calculatorFields[key].max + 1]) {
      const input = { ...defaults, [key]: value };
      assert.ok(validateInputs(input)[key]); assert.equal(calculateProfit(input), null);
    }
  }
  assert.equal(calculateProfit({ ...defaults, months: 1.5 }), null);
  assert.ok(calculateProfit({ ...defaults, rentals: 1.25, months: 12 }));
});

test("nonfinite financial ratios are unavailable", () => {
  const tinyRevenue = run({ price: 1e-310, additional: 0, rentals: 1, months: 1 });
  assert.equal(tinyRevenue.margin, null);
  assert.ok(tinyRevenue.annual.profit < 0);
  assert.equal(tinyRevenue.operatingBreakEven, null);

  const tinyInvestment = run({ equipment: 1e-310 });
  assert.equal(tinyInvestment.roi, null);
  assert.ok(Number.isFinite(tinyInvestment.paybackMonths));

  const tinyProfit = calculateProfit({ ...zero, price: 1e-310, rentals: 1, months: 1, equipment: 1 })!;
  assert.equal(tinyProfit.paybackMonths, null);
});
