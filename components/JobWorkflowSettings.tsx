import {workflowRoles} from "@/lib/jobs/workflowPolicy";

export function JobWorkflowSettings({settings,editable,action}:{settings:{enforce_operational_workflow:boolean;enforced_roles:string[]}|null;editable:boolean;action:(form:FormData)=>Promise<void>}){
 return <section className="settings-summary-card job-workflow-settings" id="job-workflow">
  <header className="settings-section-header"><div><span>Operations</span><h2>Job Workflow Settings</h2><p>Choose which roles must follow operational steps before completing a job.</p></div></header>
  <form action={action} className="settings-drawer-form single">
   <label className="settings-check wide"><input type="checkbox" name="enforce" defaultChecked={settings?.enforce_operational_workflow??false} disabled={!editable}/>Enforce operational workflow</label>
   <fieldset><legend>Roles requiring operational workflow</legend>
    {workflowRoles.map(role=><label key={role} className="settings-check wide"><input type="checkbox" name="roles" value={role} defaultChecked={settings?.enforced_roles.includes(role)??false} disabled={!editable}/>{role[0].toUpperCase()+role.slice(1)}</label>)}
   </fieldset>
   <p>When enforcement is off, authorized users can complete jobs directly. Equipment return and compliance safeguards still apply.</p>
   {editable&&<button className="sv-button">Save workflow settings</button>}
  </form>
 </section>;
}
