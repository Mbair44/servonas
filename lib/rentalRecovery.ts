export type RecoveryRow={kind:string;item_id:string;bookings:number|string;units:number|string;booked_cents:number|string;direct_cents:number|string;package_cents:number|string};

export function rentalRecovery(cost:number|null,collected:number,cyclePrice:number) {
 const remaining=cost==null?null:Math.max(0,cost-collected);
 return {remaining,percent:cost!=null&&cost>0?100*collected/cost:null,
  cycles:remaining===0?0:remaining!=null&&cyclePrice>0?Math.ceil(remaining/cyclePrice):null};
}

export function inventoryInvestment(items:{id:string;purchase_cost_cents:number|null}[],physicalIds:Set<string>) {
 const physical=[...new Map(items.filter(item=>physicalIds.has(item.id)).map(item=>[item.id,item])).values()];
 return {known:physical.reduce((sum,item)=>sum+(item.purchase_cost_cents??0),0),missing:physical.filter(item=>item.purchase_cost_cents==null).length};
}

export function packageEquipmentCost(rows:{id:string;quantity:number}[],inventory:{id:string;purchase_cost_cents?:number|null;stock_quantity?:number;physicalRequirements?:{id:string;quantity:number}[]}[]) {
 const byId=new Map(inventory.map(item=>[item.id,item]));
 let total=0;
 for(const row of rows){
  const item=byId.get(row.id);
  if(!item)return null;
  for(const requirement of item.physicalRequirements?.length?item.physicalRequirements:[{id:item.id,quantity:1}]){
   const resource=byId.get(requirement.id);
   if(resource?.purchase_cost_cents==null||!resource.stock_quantity)return null;
   total+=resource.purchase_cost_cents*row.quantity*requirement.quantity/resource.stock_quantity;
  }
 }
 return rows.length?Math.round(total):null;
}
