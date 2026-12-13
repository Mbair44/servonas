import type {Metadata} from "next";
import {ChristmasLanding} from "@/components/ChristmasLanding";

export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Christmas Inflatable Rentals | Copper State Bounce",description:"Keep the kids entertained over Christmas. Copper State Bounce delivers Wednesday, December 23 and picks up Saturday, December 26 for the December 25 one-day price."};
export default function ChristmasPage(){return <ChristmasLanding/>;}
