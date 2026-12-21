export function useLocalSearchParams(){return {businessId:"preview-business"};}
export function useRouter(){return {push:(route:unknown)=>{(window as any).__lastRoute=route;},replace:()=>undefined,back:()=>undefined};}
