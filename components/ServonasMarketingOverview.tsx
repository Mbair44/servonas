"use client";

import Link from "next/link";
import {publicOnboardingDestination} from "@/lib/publicOnboarding";
import {MarketingVideo} from "./MarketingVideo";
import {trackMarketingVideo} from "./MarketingAnalytics";
import "./marketing-video.css";

const videoId="EvhjUC6l0UM";

export function ServonasMarketingOverview({placement,paused}:{placement:"home"|"demo";paused:boolean}){
 const destination=publicOnboardingDestination(paused);
 const trackCta=(cta:"primary"|"secondary")=>trackMarketingVideo({name:"marketing_video_cta_click",videoId,placement,cta});
 return <section className="servonas-video-overview" aria-labelledby={`video-overview-${placement}`}>
  <div className="sv-container servonas-video-grid">
   <div className="servonas-video-copy">
    <span className="sv-kicker">SEE SERVONAS IN ACTION</span>
    <h2 id={`video-overview-${placement}`}>More Bookings. <span>Less Busywork.</span></h2>
    <p>See how Servonas brings online bookings, scheduling, payments and rental operations together in one powerful platform — in just 60 seconds.</p>
    <div className="sv-actions">
     <Link className="sv-button" href={paused?destination.href:"/signup?source=servonas.com"} data-acquisition-signup={!paused?true:undefined} data-marketing-video-control onClick={()=>trackCta("primary")}>{destination.label} <span aria-hidden="true">→</span></Link>
     <Link className="sv-button sv-secondary" href="/features" data-marketing-video-control onClick={()=>trackCta("secondary")}>Explore Features</Link>
    </div>
   </div>
   <MarketingVideo videoId={videoId} thumbnail="/images/servonas-party-rental-commercial.webp" title="Servonas party rental software commercial" placement={placement} durationLabel="60-second product overview"/>
  </div>
 </section>;
}
