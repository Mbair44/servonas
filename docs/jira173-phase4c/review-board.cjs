const sharp=require("sharp"),path=require("node:path");
const dir=path.join(__dirname,"screenshots");
const panels=[["Owner · Financial light","owner-financial-light"],["Owner · Financial dark","owner-financial-dark"],
 ["Financial disabled","owner-financial-disabled"],["Financial unavailable","owner-financial-unavailable"],
 ["Manager","manager"],["Technician · Compact clock","technician-compact"],["Technician · Break","technician-break"]];
(async()=>{
 const layers=[];
 for(let i=0;i<panels.length;i++){
  const [label,file]=panels[i],left=20+(i%2)*400,top=20+Math.floor(i/2)*895;
  const svg=Buffer.from(`<svg width="390" height="32"><text x="0" y="23" font-family="Arial" font-size="18" font-weight="bold" fill="#e9eef8">${label}</text></svg>`);
  layers.push({input:svg,left,top},{input:await sharp(path.join(dir,file+".png")).toBuffer(),left,top:top+36});
 }
 await sharp({create:{width:830,height:3601,channels:3,background:"#18243b"}}).composite(layers).png().toFile(path.join(__dirname,"review-board.png"));
})();
