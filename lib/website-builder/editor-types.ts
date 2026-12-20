import type {PublicationState,PublicationResult} from "./publishing";
import type {WebsiteDocument} from "./document";
import type {TemplateId} from "./registry";
import type {WebsitePresentation,WebsiteImage} from "./rendering/presentation";
export type EditorAsset=WebsiteImage;
export type EditorData={
 slug:string;businessId:string;name:string;role:string;eligible:TemplateId[];
 draft:{document:WebsiteDocument;version:number}|null;
 publication?:PublicationState;timezone?:string;
 presentation:WebsitePresentation;assets:EditorAsset[];inventory:WebsitePresentation["inventory"];categories:{id:string;name:string}[];
};
export type SaveResult={ok:true;version:number}|{ok:false;conflict?:boolean;message:string};
export type UploadResult={ok:true;asset:EditorAsset}|{ok:false;message:string};
export type EditorActions={
 changeRenderer?:(target:"legacy"|"builder",confirmed:boolean)=>Promise<PublicationResult>;
 refreshPublication?:()=>Promise<PublicationState>;
 moreRevisions?:(offset:number)=>Promise<PublicationState>;
 loadRevision?:(id:string)=>Promise<WebsiteDocument|null>;
 loadDraft?:()=>Promise<{document:WebsiteDocument;version:number}>;
 publish?:(version:number,pointer:string|null)=>Promise<PublicationResult>;
 rollback?:(revision:string,pointer:string|null)=>Promise<PublicationResult>;
 save:(version:number,document:WebsiteDocument)=>Promise<SaveResult>;
 optIn:(template:TemplateId)=>Promise<{ok:true;document:WebsiteDocument;version:number}|{ok:false;message:string}>;
 upload:(form:FormData)=>Promise<UploadResult>;
};
