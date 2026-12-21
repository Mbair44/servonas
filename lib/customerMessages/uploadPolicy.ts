export const maxPhotoSourceBytes=25*1024*1024;
export const maxOutboundMediaBytes=5*1024*1024;
export const maxOutboundAttachments=10;
const uploadTypes=new Set(["image/jpeg","image/png","image/gif","video/mp4","video/3gpp"]);
export function uploadValidationError(input:{type:string;size:number;ordinal:number}):string|null{
 if(!Number.isInteger(input.ordinal)||input.ordinal<0||input.ordinal>=maxOutboundAttachments)return "This draft has reached the 10-attachment limit. Remove all attachments to start again.";
 if(!uploadTypes.has(input.type))return "Choose a JPG, PNG, GIF, MP4, or 3GP file. Photos in other formats must be converted first.";
 const limit=input.type.startsWith("video/")?600*1024:maxOutboundMediaBytes;
 if(!Number.isInteger(input.size)||input.size<=0||input.size>limit)return input.type.startsWith("video/")?"Videos must be 600 KB or smaller.":"Photos must be 5 MB or smaller after processing.";
 return null;
}
