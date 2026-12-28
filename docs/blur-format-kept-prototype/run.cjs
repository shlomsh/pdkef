const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage();
p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('http://localhost:4400/privacy/',{waitUntil:'load'});
const out=await p.evaluate(async(SZ)=>{
 const {redactPdf}=await import('/src/tools/redact/lib/redact.js');
 const L=await import('/src/tools/redact/lib/redact.js');
 const dep=(await (await fetch('/src/tools/redact/lib/redact.js')).text()).match(/from "([^"]*cantoo[^"]*)"/)[1]; const pdf=await import(dep);
 const {getPdfjs}=await import('/src/editor/adapters/pdf/pdfjsLoader.js');
 const {PDFDocument,StandardFonts}=pdf;
 let s=7;const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648};
 const N=40;const secrets=Array.from({length:N},()=>Array.from({length:9},()=>Math.floor(rnd()*10)).join(''));
 const res={secrets,runs:[]};
 for(const [size,boxH] of [SZ]) {
  const pages=[['blank',null]];
  for(let i=0;i<9;i++)for(let d=0;d<10;d++)pages.push([i,String(d)]);
  for(const t of secrets)pages.push([0,t]);
  const doc=await PDFDocument.create();const f=await doc.embedFont(StandardFonts.Helvetica);
  const w=f.widthOfTextAtSize('0',size);const W=Math.ceil(w*9+60),H=60;
  for(const [i,t] of pages){const pg=doc.addPage([W,H]);if(t!==null)pg.drawText(t,{x:30+i*w,y:25,size,font:f});}
  const bytes=await doc.save();
  const top=H-25-size*0.72-(boxH-size*0.72)/2;
  for(const strength of [0.08,0.18,0.28,0.55]){
   const els=pages.map((_,k)=>({id:'e'+k,type:'blur',pageIndex:k,left:100*26/W,top:100*top/H,width:100*(9*w+8)/W,height:100*boxH/H,strength}));
   const {blob}=await redactPdf(new Blob([bytes]),els);
   const lib=await getPdfjs();const d=await lib.getDocument({data:new Uint8Array(await blob.arrayBuffer())}).promise;
   const c=document.createElement('canvas');const x=c.getContext('2d',{willReadFrequently:true});const imgs=[];let dim,shot;
   // take the embedded JPEG itself: the picture an attacker extracts
   const raw=await PDFDocument.load(await blob.arrayBuffer());
   const jpgs=raw.getPages().map(pg=>{const xo=pg.node.Resources().lookup(pdf.PDFName.of('XObject'));return xo.lookup(xo.keys()[0]).getContents()});
   for(let k=0;k<jpgs.length;k++){const bm=await createImageBitmap(new Blob([jpgs[k]],{type:'image/jpeg'}));c.width=bm.width;c.height=bm.height;x.drawImage(bm,0,0);
    const X=Math.ceil(26*2.5)+1,Y=Math.ceil(top*2.5)+1,WW=Math.floor((9*w+8)*2.5)-2,HH=Math.floor(boxH*2.5)-2;
    const im=x.getImageData(X,Y,WW,HH).data;dim=[HH,WW];let q='';for(let j=0;j<im.length;j+=4)q+=String.fromCharCode(im[j+1]);imgs.push(btoa(q));
    if(k===91)shot=c.toDataURL('image/png');}
   res.runs.push({size,boxH,strength,dim,imgs,shot});
  }}
 return res;},process.argv[2].split(',').map(Number));
fs.writeFileSync('/tmp/atk/out'+process.argv[2]+'.json',JSON.stringify(out));console.log(out.runs.length,out.runs.map(r=>r.dim.join('x')).join(' '));await b.close();})();
