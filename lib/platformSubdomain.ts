const reserved=new Set(["www","app","api","admin","auth","mail","email","cdn","assets","static","status","support","billing",
 "dashboard","book","booking","portal","preview","dev","staging","test","localhost","ftp","smtp","ns1","ns2","help","docs"]);
export function validPlatformLabel(label:string){
 return label.length>=3&&label.length<=50&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)&&!reserved.has(label);
}
export function platformLabelFromHost(host:string){
 const normalized=host.toLowerCase().replace(/\.$/,"");
 const match=/^([a-z0-9-]+)\.servonas\.com$/.exec(normalized);
 return match&&validPlatformLabel(match[1])?match[1]:null;
}
export function suggestPlatformLabel(name:string){
 const label=name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,50).replace(/-+$/,"");
 return validPlatformLabel(label)?label:"rental-business";
}
