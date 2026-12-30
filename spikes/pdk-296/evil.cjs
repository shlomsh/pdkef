// node evil.cjs <outdir> [loose]: saves every hostile file with every kind of mark; judge.py reads the result.
const { chromium } = require('playwright'); const fs = require('fs'); const C = '/home/user/pdkef/spikes/pdk-296/corpus/'; const out = process.argv[2]; const opts = process.argv[3] === 'loose' ? { loose: true } : {};
(async () => { fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); const b = await chromium.launch(); const all = {};
  const files = ['evil', 'evil-review', 'evil-stage1', 'evil-review2'].flatMap((d) => (fs.existsSync(C + d) ? fs.readdirSync(C + d).filter((f) => f.endsWith('.pdf')).map((f) => [d, f]) : []));
  const work = async () => { const p = await b.newPage(); await p.goto('http://127.0.0.1:4296/spikes/pdk-296/bench.html'); await p.waitForFunction('window.ready');
    for (let j; (j = files.shift());) { const [d, f] = j; try { const r = await p.evaluate(([u, o]) => window.evil(u, o), [`/spikes/pdk-296/corpus/${d}/${f}`, opts]); for (const [k, v] of Object.entries(r.files)) fs.writeFileSync(`${out}/${d}__${f.slice(0, -4)}__${k}.pdf`, Buffer.from(v, 'base64')); all[`${d}/${f}`] = r.fb; } catch (e) { all[`${d}/${f}`] = `ERROR ${e.message.slice(0, 300)}`; } } };
  await Promise.all([work(), work(), work()]); fs.writeFileSync(`${out}/fallbacks.json`, JSON.stringify(all, null, 1)); await b.close(); })();
