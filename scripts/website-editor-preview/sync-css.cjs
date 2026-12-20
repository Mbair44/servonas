const fs=require("node:fs");
const source=fs.readFileSync("lib/website-builder/rendering/templates.css","utf8")
 .replace(/@media\((max-width|min-width):([^)]*)\)/g,"@container wt-preview ($1:$2)")
 .replace(/(\d+(?:\.\d+)?)vw/g,"$1cqw");
fs.writeFileSync("components/website-editor/preview.css","/* Generated from templates.css for the resizable editor preview. */\n"+source);
