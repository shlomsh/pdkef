const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const O='/home/user/pdkef/spikes/pdk-296/corpus/';
const para = (i) => `<p>${i}. The Supplier shall deliver the goods described in Schedule ${i} to Mr. Jonathan Example at 14 Harbour Street no later than ${1+i%28} March 2027, account number ${100000+i*7919}. Any delay beyond ten working days entitles the Buyer to withhold payment until delivery is complete, without affecting any other right under this Agreement.</p>`;
for (const [n,k] of [['chrome-100',1480],['chrome-300',4440]]) { const p = await b.newPage(); await p.setContent('<meta charset=utf-8><style>body{font:11pt/1.35 sans-serif}</style>'+Array.from({length:k},(_,i)=>para(i+1)).join('')); await p.pdf({path:O+n+'.pdf',format:'A4'}); await p.close(); }
await b.close(); })();
