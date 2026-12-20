import {loadEditor} from "@/lib/website-builder/editor-data";
import {WebsiteEditor} from "@/components/website-editor/WebsiteEditor";
import {saveEditorDraft,startEditorDraft,uploadEditorImage} from "./actions";
import "@/components/website-editor/preview.css";
import "@/components/website-editor/editor.css";

export const dynamic="force-dynamic";
export default async function WebsiteEditorPage({params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const data=await loadEditor(businessSlug);
 return <WebsiteEditor initial={data} actions={{
  save:saveEditorDraft.bind(null,businessSlug),
  optIn:startEditorDraft.bind(null,businessSlug),
  upload:uploadEditorImage.bind(null,businessSlug),
 }}/>;
}
