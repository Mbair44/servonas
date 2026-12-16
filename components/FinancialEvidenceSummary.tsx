import {formatCents} from "@/lib/financial/priceBook";
export default function FinancialEvidenceSummary({gross,refunded,net,currency="USD"}:{
 gross:number;refunded:number;net:number;currency?:string;
}){
 return <dl className="financial-evidence-summary">
  {([["Collected",gross],["Refunded",refunded],["Net payments received",net]] as const).map(([label,value])=>
   <div key={label}><dt>{label}</dt><dd>{formatCents(value,currency)}</dd></div>)}
 </dl>;
}
