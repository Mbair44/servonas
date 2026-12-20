import {loadEditor} from "@/lib/website-builder/editor-data";
import {WebsiteEditor} from "@/components/website-editor/WebsiteEditor";
import {saveEditorDraft,startEditorDraft,uploadEditorImage,loadEditorDraft,loadEditorRevision,publishEditorWebsite,rollbackEditorWebsite,refreshEditorPublication,moreEditorRevisions,changeEditorRenderer} from "./actions";
import "@/components/website-editor/preview.css";
import "@/components/website-editor/editor.css";

export const dynamic="force-dynamic";
export const metadata={robots:{index:false,follow:false}};
export default async function WebsiteEditorPage({params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const data=await loadEditor(businessSlug);
 return <WebsiteEditor initial={data} actions={{
  save:saveEditorDraft.bind(null,businessSlug),
  loadDraft:loadEditorDraft.bind(null,businessSlug),
  loadRevision:loadEditorRevision.bind(null,businessSlug),
  publish:publishEditorWebsite.bind(null,businessSlug),
  rollback:rollbackEditorWebsite.bind(null,businessSlug),
  refreshPublication:refreshEditorPublication.bind(null,businessSlug),
  moreRevisions:moreEditorRevisions.bind(null,businessSlug),
  changeRenderer:changeEditorRenderer.bind(null,businessSlug),
  optIn:startEditorDraft.bind(null,businessSlug),
  upload:uploadEditorImage.bind(null,businessSlug),
 }}/>;
}
