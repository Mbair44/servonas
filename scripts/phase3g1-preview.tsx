// Local, fixture-only visual review. No authentication or database connection.
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
import AuthForm from "../components/AuthForm";
import {MinimalRegistrationLayout} from "../components/MinimalRegistrationLayout";
import {MinimalRegistrationSetup} from "../components/MinimalRegistrationSetup";

const root=process.cwd();
const views:Record<string,()=>React.ReactElement>={
 "/signup":()=> <AuthForm title="Create your account" subtitle="Start building your Servonas workspace."
  action={async()=>undefined} mode="signup" minimalRegistration/>,
 "/setup":()=> <MinimalRegistrationLayout title="Create your workspace" identity="Signed in as owner@example.test">
  <p>Enter your business name to start. Website, online bookings and payments can be set up later.</p>
  <MinimalRegistrationSetup initialName="Sunshine Event Rentals" initialVersion={1}/>
 </MinimalRegistrationLayout>,
};
createServer(async(req,res)=>{
 const url=new URL(req.url??"/","http://127.0.0.1:4193");
 if(views[url.pathname]){
  const html=renderToStaticMarkup(views[url.pathname]());
  res.writeHead(200,{"content-type":"text/html; charset=utf-8"});
  res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app/globals.css"></head><body>'+html+'</body></html>');
  return;
 }
 const css=/^\/app\/[a-zA-Z0-9-]+\.css$/.test(url.pathname);
 const logo=url.pathname==="/servonas-logo.svg";
 if(css||logo)try{
  const file=css?path.join(root,url.pathname):path.join(root,"public","servonas-logo.svg");
  res.writeHead(200,{"content-type":css?"text/css":"image/svg+xml"});res.end(await readFile(file));return;
 }catch{}
 res.writeHead(404);res.end("Not found");
}).listen(4193,"127.0.0.1",()=>console.log("Phase 3G.1 fixture preview on 127.0.0.1:4193"));
