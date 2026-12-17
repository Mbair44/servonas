import type { Metadata } from "next";
import Link from "next/link";
import BounceHouseProfitCalculator from "@/components/BounceHouseProfitCalculator";
import "./calculator.css";

const url = "https://servonas.com/bounce-house-profit-calculator";
const title = "Free Bounce House Profit & ROI Calculator | Servonas";
const description = "Estimate bounce house rental profit, operating costs, break-even rentals and equipment ROI with a free calculator that accounts for seasonal demand.";
export const metadata: Metadata = {
  title: { absolute: title }, description, alternates: { canonical: url },
  openGraph: { title, description, url, type: "website" },
};

const breadcrumb = {
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://servonas.com/" },
    { "@type": "ListItem", position: 2, name: "Bounce House Profit Calculator", item: url },
  ],
};
const faqs = [
  ["What counts as operating profit?", "Operating profit is rental revenue less variable and fixed operating expenses. The equipment purchase is deducted separately to show profit after investment."],
  ["Why do fixed costs continue outside the season?", "Insurance, storage and other recurring costs may continue when rentals stop. This model charges the monthly amounts for all twelve months. Adjust each amount to its calendar-month average."],
  ["How many rentals do I need to break even?", "Operating break-even covers annual fixed expenses using the contribution from each rental. First-year investment break-even also covers the equipment purchase. Both require a positive contribution when costs remain."],
  ["When will my equipment pay for itself?", "The annualized estimate divides equipment cost by annual operating profit and converts years to months. Actual recovery depends on when rentals and expenses occur."],
];
export default function Page() {
  return <main className="bh-page">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
    <div className="bh-intro"><div className="sv-container">
      <nav aria-label="Breadcrumb" className="party-rental-breadcrumb"><Link href="/">Home</Link><span aria-hidden="true"> / </span><span aria-current="page">Bounce House Profit Calculator</span></nav>
      <span className="sv-kicker">Free rental planning tool</span>
      <h1>Free Bounce House Profit &amp; ROI Calculator</h1>
      <p>Estimate rental income, year-round expenses and equipment recovery using your own assumptions.</p>
    </div></div>
    <div className="sv-container bh-body">
      <BounceHouseProfitCalculator />
      <section className="bh-copy">
        <h2>How to estimate bounce house rental profit</h2>
        <p>Start with the purchase price of your equipment and the amount you expect to collect per rental. Include delivery charges or other add-ons in additional revenue. Initial equipment costs are deducted once when calculating profit after investment.</p>
        <h3>Account for operating expenses</h3>
        <p>Delivery, labor, cleaning and maintenance reserves rise with rental volume. Processing fees apply to rental revenue including add-ons, with one fixed fee per rental assumed. Insurance, advertising, storage and software are treated as monthly costs throughout the year.</p>
        <h3>Plan for a seasonal schedule</h3>
        <p>Active-month results describe a month with your expected rental frequency. Calendar-month averages spread annual totals across twelve months. Fewer active months reduce revenue while fixed expenses continue.</p>
        <h3>Understand break-even and equipment payback</h3>
        <p>Contribution is the amount left per rental after variable expenses. Operating break-even covers fixed costs. Investment break-even also covers the initial equipment purchase. The calculator rounds required rentals up to a whole rental. ROI compares first-year profit after equipment with its purchase price.</p>
        <p>These illustrative estimates exclude financing, depreciation, income tax and resale value. Actual results depend on bookings and costs.</p>
        <h2>Frequently asked questions</h2>
        {faqs.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      </section>
      <section className="bh-cta">
        <div><h2>Explore Servonas for rental operations</h2><p>Connect rental bookings, inventory, payment details and delivery coordination. Online payment collection depends on your configuration.</p></div>
        <Link className="sv-button" href="/early-access?source=bounce-house-profit-calculator">Join Servonas Early Access</Link>
      </section>
    </div>
  </main>;
}
