// Next's internal request URL may use the server's bind address. Domain routing
// still resolves the normalized HTTP host against verified tenant bindings.
export function requestHostname(headers:Headers,fallback:string):string {
 const raw=headers.get("host");
 if(!raw)return fallback.toLowerCase();
 if(!/^[a-z0-9.-]+(?::[0-9]{1,5})?$/i.test(raw))return "";
 try{return new URL("http://"+raw).hostname.toLowerCase().replace(/\.$/,"");}
 catch{return "";}
}
