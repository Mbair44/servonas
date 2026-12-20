import type {WebsiteDocument} from "./document";
import type {TemplateId} from "./registry";
import type {WebsitePresentation,WebsiteImage} from "./rendering/presentation";
export type EditorAsset=WebsiteImage;
export type EditorData={
 slug:string;businessId:string;name:string;role:string;eligible:TemplateId[];
 draft:{document:WebsiteDocument;version:number}|null;
 presentation:WebsitePresentation;assets:EditorAsset[];inventory:WebsitePresentation["inventory"];categories:{id:string;name:string}[];
};
export type SaveResult={ok:true;version:number}|{ok:false;conflict?:boolean;message:string};
export type UploadResult={ok:true;asset:EditorAsset}|{ok:false;message:string};
export type EditorActions={
 save:(version:number,document:WebsiteDocument)=>Promise<SaveResult>;
 optIn:(template:TemplateId)=>Promise<{ok:true;document:WebsiteDocument;version:number}|{ok:false;message:string}>;
 upload:(form:FormData)=>Promise<UploadResult>;
};
