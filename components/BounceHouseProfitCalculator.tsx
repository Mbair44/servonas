"use client";

import { useState } from "react";
import { calculateProfit, calculateScenarios, calculatorFields, defaults, fieldKeys, validateInputs, type Field, type Inputs } from "@/lib/bounceHouseProfitCalculator";

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const number = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n);
const initial = () => Object.fromEntries(fieldKeys.map(k => [k, String(defaults[k])])) as Record<Field, string>;
const basic: Field[] = ["equipment", "price", "rentals", "additional", "months"];
const advanced: Field[] = ["delivery", "labor", "cleaning", "maintenance", "percent", "fee", "insurance", "advertising", "storage", "software", "other"];

export default function BounceHouseProfitCalculator() {
  const [draft, setDraft] = useState(initial);
  const values = Object.fromEntries(fieldKeys.map(k => [k, draft[k].trim() === "" ? NaN : Number(draft[k])])) as Inputs;
  const errors = validateInputs(values);
  const result = calculateProfit(values);
  const scenarios = calculateScenarios(values);
  const field = (key: Field) => {
    const config = calculatorFields[key];
    return <div className="bh-field" key={key}>
      <label htmlFor={`bh-${key}`}>{config.label}</label>
      <input id={`bh-${key}`} type="number" min="0" max={config.max}
        step={"integer" in config ? "1" : "any"} inputMode={"integer" in config ? "numeric" : "decimal"}
        value={draft[key]} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `bh-error-${key}` : undefined}
        onChange={event => setDraft(old => ({ ...old, [key]: event.target.value }))} />
      {errors[key] && <small id={`bh-error-${key}`} className="bh-error">{errors[key]}</small>}
    </div>;
  };
  const metric = (label: string, value: string) => <div className="bh-metric"><span>{label}</span><strong>{value}</strong></div>;
  const be = (n: number | null) => n === null ? "No finite break-even" : `${number(n)} rentals`;
  return <section className="bh-calculator" aria-label="Bounce house profit calculator">
    <div className="bh-panel bh-inputs">
      <h2>Rental assumptions</h2>
      <p>Editable examples in USD. Adjust these illustrative values to your operation.</p>
      <div className="bh-fields">{basic.map(field)}</div>
      <details className="bh-advanced">
        <summary>Advanced expenses</summary>
        <p>These expenses always apply, even when this section is closed. Monthly expenses apply all year.</p>
        <div className="bh-fields">{advanced.map(field)}</div>
      </details>
      <button type="button" className="sv-button sv-secondary" onClick={() => setDraft(initial())}>Reset to defaults</button>
    </div>
    <div className="bh-panel bh-results">
      <h2>Estimated results</h2>
      {result ? <>
        <div className={`bh-hero-result ${result.annual.profit < 0 ? "bh-loss" : ""}`}>
          <span>Annual operating profit</span><strong>{money(result.annual.profit)}</strong>
          <small>Before equipment purchase and income tax</small>
        </div>
        <div className="bh-metrics">
          {metric("Annual revenue", money(result.annual.revenue))}
          {metric("Annual expenses", money(result.annual.expenses))}
          {metric("Operating margin", result.margin === null ? "Unavailable" : `${result.margin.toFixed(2)}%`)}
          {metric("First-year ROI", result.roi === null ? (values.equipment === 0 ? "No equipment investment" : "Unavailable at this precision") : `${result.roi.toFixed(2)}%`)}
        </div>
        <section className="bh-result-section">
          <h3>Revenue and expenses</h3>
          <div className="bh-bars" aria-label="Annual revenue and expenses">
            {([["Revenue", result.annual.revenue, "revenue"], ["Expenses", result.annual.expenses, "expenses"]] as const).map(([label, amount, kind]) =>
              <div key={kind}><div className="bh-bar-label"><span>{label}</span><strong>{money(amount)}</strong></div>
                <div className="bh-track" aria-hidden="true"><i className={kind} style={{ width: `${Math.max(result.annual.revenue, result.annual.expenses) > 0 ? amount / Math.max(result.annual.revenue, result.annual.expenses) * 100 : 0}%` }} /></div>
              </div>)}
          </div>
          <p>Bars share the larger annual amount as their scale.</p>
        </section>
        <section className="bh-result-section">
          <h3>Monthly results</h3>
          {result.active ? <p><strong>Active month</strong> · Revenue {money(result.active.revenue)} · Expenses {money(result.active.expenses)} · Profit {money(result.active.profit)}</p> : <p>No active months selected.</p>}
          <p><strong>Calendar month average</strong> · Revenue {money(result.average.revenue)} · Expenses {money(result.average.expenses)} · Profit {money(result.average.profit)}</p>
        </section>
        <section className="bh-result-section">
          <h3>Equipment recovery</h3>
          {values.equipment > 0 ? <>
            <p>{money(result.recovered)} of {money(values.equipment)} recovered in year one</p>
            <div className="bh-track" aria-hidden="true"><i className="revenue" style={{ width: `${result.recovered / values.equipment * 100}%` }} /></div>
            <p>Unrecovered: {money(result.unrecovered)}. {result.paybackMonths === null ? "Payback unavailable for these values." : `Annualized payback: ${result.paybackMonths.toFixed(2)} months.`}</p>
          </> : <p>No equipment investment.</p>}
          <div className="bh-metrics">
            {metric("First-year profit after equipment", money(result.firstYear))}
            {metric("Three-year profit after equipment", money(result.threeYear))}
            {metric("Annual operating break-even", be(result.operatingBreakEven))}
            {metric("First-year investment break-even", be(result.investmentBreakEven))}
          </div>
          {values.months === 0 && <p>No rentals can occur on this schedule. Break-even counts are theoretical.</p>}
          {result.contribution <= 0 && <p>{result.contribution < 0 ? "Each additional rental increases operating losses. With zero fixed expenses, zero rentals avoids operating losses." : "Each rental contributes nothing toward fixed expenses or equipment."}</p>}
          <p>Payback assumes the same annual results each year. Actual timing depends on the season.</p>
        </section>
        <section className="bh-result-section">
          <h3>Illustrative volume scenarios</h3>
          <p>Only rental frequency changes. These are estimates, not forecasts.</p>
          <div className="bh-scenarios">{scenarios.map((scenario, index) => <div key={scenario.multiplier}>
            <span>{["Conservative · 75%", "Expected · 100%", "Optimistic · 125%"][index]}</span>
            <small>{number(scenario.rentals)} per active month</small><strong>{money(scenario.annualProfit)}</strong><small>Annual operating profit</small>
          </div>)}</div>
        </section>
      </> : <p role="status">Enter valid values in all fields to see results. Check advanced expenses if needed.</p>}
    </div>
  </section>;
}
