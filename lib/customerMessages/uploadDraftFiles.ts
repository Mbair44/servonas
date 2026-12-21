import {prepareOutboundPhoto} from "./preparePhoto";
import {maxOutboundMediaBytes,maxOutboundAttachments,uploadValidationError} from "./uploadPolicy";

export type DraftUploadState={nextOrdinal:number;bytes:number;count:number};
type Target={id:string;bucket:string;path:string;token:string};
type Dependencies={
 authorize:(input:{name:string;type:string;size:number;ordinal:number})=>Promise<{target:Target}|{error:string}>;
 upload:(target:Target,file:File)=>Promise<void>;
 added:(target:Target,file:File,original:File)=>void;
 prepare?:typeof prepareOutboundPhoto;
};
/** Upload only private drafts. Sending is a separate, explicit operation. */
export async function uploadDraftFiles(files:File[],state:DraftUploadState,deps:Dependencies){
 if(state.count+files.length>maxOutboundAttachments)throw new Error("You can send up to 10 attachments.");
 for(const original of files){
  const file=original.type.startsWith("video/")?original:await (deps.prepare??prepareOutboundPhoto)(original,maxOutboundMediaBytes-state.bytes);
  const validation=uploadValidationError({type:file.type,size:file.size,ordinal:state.nextOrdinal});
  if(validation)throw new Error(validation);
  if(state.bytes+file.size>maxOutboundMediaBytes)throw new Error("Attachments together must be 5 MB or smaller.");
  let prepared:Awaited<ReturnType<Dependencies["authorize"]>>;
  try{prepared=await deps.authorize({name:file.name,type:file.type,size:file.size,ordinal:state.nextOrdinal});}
  catch{throw new Error("Could not prepare the attachment upload. Please try again.");}
  if("error" in prepared)throw new Error(prepared.error);
  state.nextOrdinal++;
  try{await deps.upload(prepared.target,file);}
  catch{throw new Error("Attachment upload failed. Please try again.");}
  state.bytes+=file.size;state.count++;
  deps.added(prepared.target,file,original);
 }
}
