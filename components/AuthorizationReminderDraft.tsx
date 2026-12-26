import {authorizationReminderRules} from "@/lib/bookingManage/authorizationReminderDraft";
import {readAuthorizationReminderDraft,saveAuthorizationReminderDraft} from "@/lib/bookingManage/authorizationReminderDraftActions";

export async function AuthorizationReminderDraft({slug}:{slug:string}){
 const draft=await readAuthorizationReminderDraft(slug);
 if(!draft)return null;
 return <section className="settings-summary-card">
  <h2>Payment authorization reminders</h2>
  <p>Choose a draft schedule for review. Saving disables delivery and clears prior approval.</p>
  {draft.enabled&&<p role="status">An approved schedule is currently enabled. Saving this draft will disable it.</p>}
  <form className="settings-drawer-form single" action={saveAuthorizationReminderDraft.bind(null,slug)}>
   {authorizationReminderRules.map(rule=><label key={rule.id} className="settings-check wide">
    <input type="checkbox" name="rules" value={rule.id} defaultChecked={draft.rules.includes(rule.id)}/>{rule.label}
   </label>)}
   <button className="sv-button">Save draft</button>
  </form>
 </section>;
}
