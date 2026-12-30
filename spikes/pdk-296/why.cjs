const { chromium } = require('playwright');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); p.on('console',m=>m.text().startsWith('WHY')&&console.log(m.text().slice(0,400))); await p.goto('http://127.0.0.1:4296/spikes/pdk-296/bench.html'); await p.waitForFunction('window.ready');
for(const a of process.argv.slice(2)){ const [u,pages]=a.split('@'); console.log('==',u); await p.evaluate(async([u,n])=>{ const {n:N}=await window.prep({url:u,pages:n,opts:{why:true}}); const r=await window.saveOnly('trial'); },[u,Number(pages||3)]); } await b.close(); })();
