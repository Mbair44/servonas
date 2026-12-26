import {collectInvoiceDirectory,invoiceDirectoryBatchSize,invoiceMatchesSearch} from "@/lib/financial/invoiceDirectory";
import {invoiceDisplayStatus} from "@/lib/financial/invoiceDisplayStatus";
import {isOutstandingInvoice,isOverdueInvoice} from "@/lib/financial/invoiceReceivables";
import {dateInTimeZone} from "@/lib/bookingTime";
import Link from "next/link";
import { canManageFinancials } from "@/lib/access";
import { formatCents } from "@/lib/financial/priceBook";
import { requireFinancialWorkspace } from "@/lib/workspace";
import { WorkspaceNav } from "../WorkspaceNav";

const statuses = [
  "draft",
  "sent",
  "viewed",
  "partially_paid",
  "paid",
  "overdue",
  "void",
  "uncollectible",
  "refunded",
  "partially_refunded",
] as const;
const pageSize = 25;
const sortKeys = [
  "invoice",
  "customer",
  "issue_date",
  "due_date",
  "status",
  "total",
  "balance",
] as const;
type InvoiceSort = (typeof sortKeys)[number];

const formatDate = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`))
    : "—";

export default async function InvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { businessSlug } = await params;
  const q = await searchParams;
  const { supabase, business, role } = await requireFinancialWorkspace(businessSlug);
  if (!canManageFinancials(role)) return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Financial access is restricted to authorized administrators.</div></section></main>;
  const {data:invoices,error}=await collectInvoiceDirectory(async after=>{
    let query=supabase.from("invoices").select(
      "id,invoice_number,title,status,grand_total_cents,amount_paid_cents,amount_refunded_cents,balance_due_cents,currency,issue_date,due_date,created_at,customers!invoices_customer_fk(first_name,last_name,company_name,email)"
    ).eq("business_id",business.id).eq("is_deleted",false)
      .order("id",{ascending:true}).limit(invoiceDirectoryBatchSize);
    if(after)query=query.gt("id",after);
    return await query;
  });

  if (error) {
    console.error("Invoice directory could not be loaded", {businessId:business.id,code:error.code});
    return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/>
      <section className="epic3-content"><p role="alert">Invoices could not be loaded. Please try again.</p></section></main>;
  }

  const search = (q.q ?? "").trim().toLowerCase();
  const status = [...statuses, "open"].includes(q.status ?? "")
    ? q.status!
    : "all";
  const sort = (sortKeys as readonly string[]).includes(q.sort ?? "")
    ? (q.sort as InvoiceSort)
    : "invoice";
  const direction = q.direction === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(q.page) || 1);
  const base = `/app/${businessSlug}/invoices`;

  const directory = (invoices ?? []).map((invoice) => {
    const customer = Array.isArray(invoice.customers)
      ? invoice.customers[0]
      : invoice.customers;
    return {
      ...invoice,
      status: invoiceDisplayStatus(invoice.status,Number(invoice.amount_paid_cents),Number(invoice.amount_refunded_cents)),
      customer,
      customerName:
        customer?.company_name ||
        `${customer?.first_name ?? ""} ${customer?.last_name ?? ""}`.trim() ||
        "No customer",
    };
  });

  const today=dateInTimeZone(new Date(),business.timezone||"America/Phoenix");
  const rows = directory
    .filter(
      (invoice) =>
        (status === "overdue" ? isOverdueInvoice(invoice,today) :
          status === "open" ? isOutstandingInvoice(invoice) :
          status === "all" || invoice.status === status) &&
        invoiceMatchesSearch(invoice,search),
    )
    .sort((left, right) => {
      const value = (invoice: (typeof directory)[number]): string | number => {
        if (sort === "customer") return invoice.customerName;
        if (sort === "issue_date") return invoice.issue_date ?? "";
        if (sort === "due_date") return invoice.due_date ?? "";
        if (sort === "status") return invoice.status;
        if (sort === "total") return Number(invoice.grand_total_cents);
        if (sort === "balance") return Number(invoice.balance_due_cents);
        return invoice.invoice_number;
      };
      const a = value(left);
      const b = value(right);
      const comparison =
        typeof a === "string" && typeof b === "string"
          ? a.localeCompare(b, undefined, {
              numeric: true,
              sensitivity: "base",
            })
          : Number(a) - Number(b);
      return (
        (direction === "asc" ? comparison : -comparison) ||
        left.invoice_number.localeCompare(right.invoice_number, undefined, {
          numeric: true,
        })
      );
    });

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = rows.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const openCount = directory.filter(isOutstandingInvoice).length;
  const overdueCount = directory.filter(invoice=>isOverdueInvoice(invoice,today)).length;
  const paidCount = directory.filter(
    (invoice) => invoice.status === "paid",
  ).length;

  const href = (overrides: Record<string, string | undefined>) => {
    const values = {
      q: q.q,
      status,
      sort,
      direction,
      page: String(currentPage),
      ...overrides,
    };
    const query = new URLSearchParams(
      Object.entries(values).filter(
        (entry): entry is [string, string] =>
          Boolean(entry[1]) && entry[1] !== "all",
      ),
    );
    return `${base}${query.size ? `?${query}` : ""}#invoice-directory`;
  };
  const sortHref = (column: InvoiceSort) =>
    href({
      sort: column,
      direction:
        sort === column && direction === "asc" ? "desc" : "asc",
      page: "1",
    });
  const sortHeader = (column: InvoiceSort, label: string) => (
    <span
      role="columnheader"
      aria-sort={
        sort === column
          ? direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
    >
      <Link className={sort === column ? "active" : ""} href={sortHref(column)}>
        {label}
        <i aria-hidden="true">
          {sort === column ? (direction === "asc" ? "↑" : "↓") : "↕"}
        </i>
      </Link>
    </span>
  );

  return (
    <main className="epic3-shell">
      <WorkspaceNav slug={businessSlug} name={business.name} industry={business.industry_profile} />
      <section className="epic3-content employee-directory-page invoice-directory-page">
        <header className="employee-page-header">
          <div>
            <nav aria-label="Breadcrumb">
              <span>Billing</span>
              <b aria-hidden="true">›</b>
              <span>Invoices</span>
            </nav>
            <h1>Invoices</h1>
            <p>Track billing, payments, due dates, and customer balances.</p>
          </div>
          {canManageFinancials(role) && (
            <nav className="employee-primary-actions" aria-label="Invoice actions">
              <Link className="sv-button sv-secondary" href={`${base}/receivables`}>Outstanding payments</Link>
              <Link className="sv-button sv-secondary" href={`/app/${businessSlug}/financials/scheduled-payments`}>Scheduled payments</Link>
              <Link className="sv-button" href={`${base}/new`}>
                <span aria-hidden="true">＋</span>
                New invoice
              </Link>
            </nav>
          )}
        </header>

        {q.error && <div className="workspace-notice error">{q.error}</div>}
        {q.success && <div className="workspace-notice success">{q.success}</div>}
        {error && (
          <div className="workspace-notice error">
            Invoices could not be loaded. Please try again.
          </div>
        )}

        <section className="employee-stat-row invoice-stat-row" aria-label="Invoice summary">
          <Link href={`${base}#invoice-directory`}>
            <span>Total invoices</span>
            <strong>{directory.length.toLocaleString()}</strong>
            <small className="new">● All records</small>
            <i aria-hidden="true">▤</i>
          </Link>
          <Link href={href({ status: "open", page: "1" })}>
            <span>Open balances</span>
            <strong>{openCount.toLocaleString()}</strong>
            <small className="warning">● Needs payment</small>
            <i aria-hidden="true">$</i>
          </Link>
          <Link href={href({ status: "overdue", page: "1" })}>
            <span>Overdue</span>
            <strong>{overdueCount.toLocaleString()}</strong>
            <small className={overdueCount ? "warning" : "healthy"}>
              ● {overdueCount ? "Needs attention" : "Current"}
            </small>
            <i aria-hidden="true">!</i>
          </Link>
          <Link href={href({ status: "paid", page: "1" })}>
            <span>Paid</span>
            <strong>{paidCount.toLocaleString()}</strong>
            <small className="healthy">● Collected</small>
            <i aria-hidden="true">✓</i>
          </Link>
        </section>

        <section
          className="employee-directory-shell invoice-directory-shell"
          id="invoice-directory"
        >
          <div className="employee-directory-main">
            <div className="employee-directory-toolbar invoice-directory-toolbar">
              <form className="invoice-search-form">
                <input type="hidden" name="sort" value={sort}/>
                <input type="hidden" name="direction" value={direction}/>
                <label className="employee-search">
                  <span className="sr-only">Search all invoices</span>
                  <input name="q" defaultValue={q.q??""} placeholder="Search all invoices, title, customer, or email..."/>
                  <b aria-hidden="true">⌕</b>
                </label>
                <button className="sv-button sv-secondary" type="submit">Search</button>
              </form>
              <form className="invoice-status-form">
                <input type="hidden" name="q" value={q.q??""}/>
                <input type="hidden" name="sort" value={sort}/>
                <input type="hidden" name="direction" value={direction}/>
                <label><span>Status</span><select name="status" defaultValue={status}>
                  <option value="all">All statuses</option><option value="open">Open balances</option>
                  {statuses.map(item=><option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}
                </select></label>
                <button className="sv-button sv-secondary" type="submit">Apply status</button>
              </form>
              {(search||status!=="all")&&<Link className="jobs-clear-filters" href={`${base}#invoice-directory`}>Clear</Link>}
            </div>

            <div className="invoice-table" role="table" aria-label="Invoices">
              <div className="invoice-table-head" role="row">
                {sortHeader("invoice", "Invoice")}
                {sortHeader("customer", "Customer")}
                {sortHeader("issue_date", "Issued")}
                {sortHeader("due_date", "Due")}
                {sortHeader("status", "Status")}
                {sortHeader("total", "Total")}
                {sortHeader("balance", "Balance")}
              </div>
              {visible.length ? (
                visible.map((invoice) => (
                  <Link
                    role="row"
                    href={`${base}/${invoice.id}`}
                    key={invoice.id}
                  >
                    <span className="invoice-table-identity" role="cell">
                      <span className="invoice-table-icon" aria-hidden="true">
                        ▤
                      </span>
                      <span>
                        <strong>{invoice.invoice_number}</strong>
                        <small>{invoice.title || "Invoice"}</small>
                      </span>
                    </span>
                    <span className="invoice-customer" role="cell">
                      <strong>{invoice.customerName}</strong>
                      <small>{invoice.customer?.email || "No email"}</small>
                    </span>
                    <span role="cell">{formatDate(invoice.issue_date)}</span>
                    <span role="cell">{formatDate(invoice.due_date)}</span>
                    <span role="cell">
                      <b className={`estimate-status ${invoice.status}`}>
                        {invoice.status.replaceAll("_", " ")}
                      </b>
                    </span>
                    <span className="invoice-money" role="cell">
                      {formatCents(
                        invoice.grand_total_cents,
                        invoice.currency,
                      )}
                    </span>
                    <span
                      className={`invoice-money${Number(invoice.balance_due_cents) > 0 ? " due" : ""}`}
                      role="cell"
                    >
                      {formatCents(
                        invoice.balance_due_cents,
                        invoice.currency,
                      )}
                    </span>
                  </Link>
                ))
              ) : (
                <div className="dashboard-empty">
                  <strong>No matching invoices.</strong>
                  <p>Adjust the filters or create an invoice.</p>
                </div>
              )}
            </div>

            <footer className="customer-table-footer">
              <span>
                Showing{" "}
                {visible.length
                  ? `${(currentPage - 1) * pageSize + 1} to ${(currentPage - 1) * pageSize + visible.length}`
                  : "0"}{" "}
                of {rows.length} invoices
              </span>
              {totalPages > 1 && (
                <nav aria-label="Invoice pages">
                  {currentPage > 1 && (
                    <Link href={href({ page: String(currentPage - 1) })}>←</Link>
                  )}
                  <b>{currentPage}</b>
                  <span>of {totalPages}</span>
                  {currentPage < totalPages && (
                    <Link href={href({ page: String(currentPage + 1) })}>→</Link>
                  )}
                </nav>
              )}
            </footer>
          </div>
        </section>
      </section>
    </main>
  );
}
