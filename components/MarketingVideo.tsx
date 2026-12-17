"use client";

import Image from "next/image";
import {useEffect,useRef,useState} from "react";
import {trackMarketingVideo} from "./MarketingAnalytics";

type Player={getCurrentTime:()=>number;getDuration:()=>number;destroy:()=>void};
type YouTubeApi={Player:new (iframe:HTMLIFrameElement,options:{events:{onStateChange:(event:{data:number;target:Player})=>void}})=>Player};
type YouTubeWindow=Window & {YT?:YouTubeApi;onYouTubeIframeAPIReady?:()=>void};
let apiPromise:Promise<YouTubeApi>|undefined;

function loadYouTubeApi(){
 const browser=window as YouTubeWindow;
 if(browser.YT?.Player)return Promise.resolve(browser.YT);
 if(!apiPromise)apiPromise=new Promise((resolve,reject)=>{
  const previous=browser.onYouTubeIframeAPIReady;
  browser.onYouTubeIframeAPIReady=()=>{previous?.();if(browser.YT?.Player)resolve(browser.YT);else reject(new Error("YouTube API unavailable"));};
  const script=document.createElement("script");
  script.src="https://www.youtube.com/iframe_api";
  script.onerror=()=>{apiPromise=undefined;script.remove();reject(new Error("YouTube API unavailable"));};
  document.head.appendChild(script);
 });
 return apiPromise;
}

export type MarketingVideoProps={
 videoId:string;
 thumbnail:string;
 title:string;
 placement:string;
 durationLabel?:string;
};

export function MarketingVideo({videoId,thumbnail,title,placement,durationLabel}:MarketingVideoProps){
 const [playing,setPlaying]=useState(false);
 const [origin,setOrigin]=useState("");
 const frame=useRef<HTMLIFrameElement>(null);
 const container=useRef<HTMLDivElement>(null);
 const sent=useRef(new Set<string>());
 const emit=(name:"marketing_video_impression"|"marketing_video_play"|"marketing_video_progress",progress?:25|50|75|100)=>{
  const key=name+String(progress??"");
  if(!sent.current.has(key)&&trackMarketingVideo({name,videoId,placement,progress}))sent.current.add(key);
 };
 useEffect(()=>{
  const node=container.current;
  if(!node)return;
  let visible=false;
  const record=()=>{if(visible)emit("marketing_video_impression");};
  const observer=new IntersectionObserver(entries=>{visible=entries.some(entry=>entry.isIntersecting&&entry.intersectionRatio>=0.5);record();},{threshold:0.5});
  observer.observe(node);
  window.addEventListener("servonas:analytics-consent-updated",record);
  return()=>{observer.disconnect();window.removeEventListener("servonas:analytics-consent-updated",record);};
  // The observer is scoped to this video placement.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[videoId,placement]);
 useEffect(()=>{
  if(!playing||!frame.current)return;
  let cancelled=false,player:Player|undefined,timer:ReturnType<typeof setInterval>|undefined;
  const iframe=frame.current;
  const progress=(target:Player,ended=false)=>{
   const duration=target.getDuration(),current=target.getCurrentTime();
   if(!duration||!Number.isFinite(duration))return;
   for(const milestone of [25,50,75,100] as const){
    if((ended&&milestone===100)||current/duration>=milestone/100)emit("marketing_video_progress",milestone);
   }
  };
  void loadYouTubeApi().then(api=>{
   if(cancelled)return;
   player=new api.Player(iframe,{events:{onStateChange:event=>{
    if(timer)clearInterval(timer);
    if(event.data===1){emit("marketing_video_play");timer=setInterval(()=>progress(event.target),500);}
    if(event.data===0)progress(event.target,true);
   }}});
  }).catch(()=>{/* Playback and the YouTube fallback remain available. */});
  iframe.focus();
  return()=>{cancelled=true;if(timer)clearInterval(timer);player?.destroy();};
  // Create one player per playback session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[playing,videoId,placement]);
 const play=()=>{
  if(!/^[A-Za-z0-9_-]{11}$/.test(videoId))return;
  emit("marketing_video_play");
  setOrigin(window.location.origin);
  setPlaying(true);
 };
 return <div className="marketing-video" ref={container}>
  <div className="marketing-video-screen">
   {playing?<iframe ref={frame} title={title} src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&enablejsapi=1&origin=${encodeURIComponent(origin)}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>:
    <button type="button" className="marketing-video-facade" onClick={play} aria-label={`Play ${title}`} data-marketing-video-control>
     <Image src={thumbnail} alt="" fill sizes="(max-width: 900px) 100vw, 720px"/>
     <span className="marketing-video-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 4.5v15l12-7.5z"/></svg></span>
    </button>}
  </div>
  <div className="marketing-video-caption">
   {durationLabel&&<span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{durationLabel}</span>}
   <a href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer" data-marketing-video-control onClick={()=>trackMarketingVideo({name:"marketing_video_cta_click",videoId,placement,cta:"fallback"})}>Watch on YouTube <span aria-hidden="true">↗</span></a>
  </div>
 </div>;
}
