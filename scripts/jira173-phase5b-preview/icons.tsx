import React from "react";
const paths:Record<string,string>={
  home:"M3 11l9-8 9 8 M5 10v11h14V10 M10 21v-6h4v6",
  "my-day":"M3 11l9-8 9 8 M5 10v11h14V10 M10 21v-6h4v6",
  messages:"M4 4h16v12H10l-5 4v-4H4z",
  team:"M9 8a3 3 0 1 1 6 0 3 3 0 1 1-6 0 M4 20l1-5 4-3h6l4 3 1 5z",
  more:"M4 12h2 M11 12h2 M18 12h2",
  jobs:"M5 5h14v16H5z M8 10h8 M8 14h8 M8 17h5",
  timecards:"M12 3l6 2 3 6-2 6-6 4-7-2-3-6 2-6z M12 7v5l4 2",
  plus:"M12 5v14M5 12h14",bookings:"M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5",
  calendar:"M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5",up:"M5 15l7-7 7 7",down:"M5 9l7 7 7-7",
  chevron:"M9 6l6 6-6 6",
  pin:"M12 22s8-8 8-14a8 8 0 0 0-16 0c0 6 8 14 8 14z M12 5a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
  delivery:"M2 6h12v11H2z M14 10h4l4 4v3h-2 M6 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M17 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  pickup:"M4 12v8h16v-8h-5 M9 12H4 M12 3v12 M7 8l5-5 5 5 M7 15h10",
};
export function DashboardIcon({name,color,size=24}:{name:string;color:string;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]??paths.bookings}/></svg>;
}
