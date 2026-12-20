const sharp=require("sharp");
const path=require("node:path");
const dir=path.resolve(__dirname,"../jira173-phase4/screenshots");
const panels=[["Owner · Light","owner-light"],["Owner · Dark","owner-dark"],["Technician · Light","technician-light"],["Technician · Dark","technician-dark"],["Dashboard customization","customization-light"],["Technician · On break","technician-break"]];
const width=830,height=2706;
(async()=>{
 const layers=[];
 for(let i=0;i<panels.length;i++){
  const [label,file]=panels[i],left=20+(i%2)*400,top=20+Math.floor(i/2)*895;
  const svg=Buffer.from(`<svg width="390" height="32"><text x="0" y="23" font-family="Arial" font-size="18" font-weight="bold" fill="#e9eef8">${label}</text></svg>`);
  layers.push({input:svg,left,top},{input:await sharp(path.join(dir,file+".png")).toBuffer(),left,top:top+36});
 }
 await sharp({create:{width,height,channels:3,background:"#18243b"}}).composite(layers).png().toFile(path.join(__dirname,"review-board.png"));
})();
