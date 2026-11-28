type Rate={id:string;compensation_type:"hourly"|"annual_salary";amount_cents:number;currency:string;effective_start_date:string;effective_end_date:string|null;created_at:string};
type Onboarding={status:string;profile_completed:boolean;workspace_role_assigned:boolean;compensation_configured:boolean;invitation_sent:boolean;invitation_accepted:boolean;field_worker_access_configured:boolean;external_payroll_onboarding_completed:boolean;training_completed:boolean}|null;
type Hire={hired_at:string;hired_by:string|null;start_date:string;employment_type:string;invitation_status:string;job_applications?:{job_postings?:{title:string}|{title:string}[]|null}|{job_postings?:{title:string}|{title:string}[]|null}[]|null}|null;

const money=(cents:number,currency:string)=>new Intl.NumberFormat("en-US",{style:"currency",currency}).format(cents/100);
const label=(value:string)=>value.replaceAll("_"," ");

export function EmployeeHiringPanel({rates,onboarding,hire,canEdit,saveCompensation}:{rates:Rate[];onboarding:Onboarding;hire:Hire;canEdit:boolean;saveCompensation:(formData:FormData)=>void}){
 const current=rates.find(rate=>rate.effective_end_date===null)||rates[0];
 const checklist=[
  ["Employee profile",onboarding?.profile_completed??true,"Automatic"],
  ["Workspace access",Boolean(onboarding?.workspace_role_assigned),"Automatic"],
  ["Compensation",Boolean(onboarding?.compensation_configured||rates.length),"Automatic"],
  ["Invitation acceptance",Boolean(onboarding?.invitation_accepted),"Automatic"],
  ["Field-worker access",Boolean(onboarding?.field_worker_access_configured),"Manual"],
  ["External payroll onboarding",Boolean(onboarding?.external_payroll_onboarding_completed),"Manual"],
  ["Training completion",Boolean(onboarding?.training_completed),"Manual"],
 ] as const;
 const application=Array.isArray(hire?.job_applications)?hire?.job_applications[0]:hire?.job_applications;const source=application?.job_postings;const job=Array.isArray(source)?source[0]:source;
 return <section className="workspace-panel customer-side-card"><div className="panel-title"><h2>Hiring &amp; onboarding</h2><span>{onboarding?label(onboarding.status):"Not started"}</span></div>
  <dl className="employee-record-facts"><div><dt>Employment start</dt><dd>{hire?.start_date||"Not provided"}</dd></div><div><dt>Current compensation</dt><dd>{current?`${money(current.amount_cents,current.currency)} ${current.compensation_type==="hourly"?"/ hour":"/ year"}`:"Not configured"}</dd></div>{hire&&<><div><dt>Recruiting source</dt><dd>{job?.title||"Recruiting application"}</dd></div><div><dt>Hired</dt><dd>{new Date(hire.hired_at).toLocaleDateString()} · {hire.hired_by?"Recorded":"System record"}</dd></div><div><dt>Invitation</dt><dd>{label(hire.invitation_status)}</dd></div></>}</dl>
  {canEdit&&<details><summary><strong>Set compensation</strong></summary><form action={saveCompensation} className="employee-access-invite"><label>Type<select name="compensationType" defaultValue={current?.compensation_type||"hourly"}><option value="hourly">Hourly</option><option value="annual_salary">Annual salary</option></select></label><label>Amount (USD)<input required name="compensationAmount" type="number" min="0.01" step="0.01" defaultValue={current?(current.amount_cents/100).toFixed(2):""}/></label><label>Effective date<input required name="effectiveStartDate" type="date" defaultValue={new Date().toISOString().slice(0,10)}/></label><button className="sv-button">Save compensation</button></form></details>}
  <details><summary><strong>Compensation history</strong></summary>{rates.length?<ul>{rates.map(rate=><li key={rate.id}>{rate.effective_start_date}{rate.effective_end_date?` – ${rate.effective_end_date}`:" – current"}: {money(rate.amount_cents,rate.currency)} {rate.compensation_type==="hourly"?"/ hour":"/ year"}</li>)}</ul>:<p>No compensation configured.</p>}</details>
  <details open><summary><strong>Onboarding checklist</strong></summary><ul>{checklist.map(([name,done,source])=><li key={name}>{done?"✓":"○"} {name} <small>({source})</small></li>)}</ul></details>
 </section>;
}
