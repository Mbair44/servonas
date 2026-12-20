const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
let esbuild;
try{esbuild=require("esbuild");}
catch{esbuild=require(require.resolve("esbuild",{paths:[require.resolve("tsx")]}));}
const root=process.cwd();
const bundle=esbuild.buildSync({entryPoints:["scripts/website-editor-preview/client.tsx"],bundle:true,write:false,
 platform:"browser",format:"iife",define:{"process.env.NODE_ENV":'"development"'}}).outputFiles[0].contents;
const css=fs.readFileSync("components/website-editor/preview.css","utf8")+"\n"+fs.readFileSync("components/website-editor/editor.css","utf8");
http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1:4182");
 if(url.pathname==="/editor.js"){res.writeHead(200,{"content-type":"text/javascript"});return res.end(bundle);}
 if(url.pathname==="/editor.css"){res.writeHead(200,{"content-type":"text/css"});return res.end(css);}
 const thumb=/^\/website-template-thumbnails\/(wb_(?:playful|modern|signature|showcase|classic)\.webp)$/.exec(url.pathname);
 if(thumb){res.writeHead(200,{"content-type":"image/webp"});return res.end(fs.readFileSync(path.join(root,"public/website-template-thumbnails",thumb[1])));}
 const media=/^\/media\/([a-z]+-(?:800|1600)\.webp)$/.exec(url.pathname);
 if(media){try{res.writeHead(200,{"content-type":"image/webp"});return res.end(fs.readFileSync(path.join(root,"assets/website-templates",media[1])));}catch{res.writeHead(404);return res.end();}}
 if(url.pathname!=="/"){res.writeHead(404);return res.end();}
 res.writeHead(200,{"content-type":"text/html"});
 res.end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Local editor review</title><link rel="stylesheet" href="/editor.css"><style>html,body{margin:0}</style><div id="root"></div><script src="/editor.js"></script></html>');
}).listen(4182,"127.0.0.1",()=>console.log("Local editor review at http://127.0.0.1:4182"));
