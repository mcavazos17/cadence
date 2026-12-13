const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const web = createRequire(path.resolve(__dirname, '../../../cadence-server/src/StreamBox.Web/package.json'));
const { chromium } = web('playwright');
const icons = web('lucide-react');
const { createElement } = web('react');
const { renderToStaticMarkup } = web('react-dom/server');
const file = name => path.join(__dirname, name);
const assets = path.resolve(__dirname, '../../assets');
const names = ['Music2','Hexagon','Play','Pause','Ellipsis','ChevronRight','BookOpen','ArrowUpRight','Info','Signal','Wifi','BatteryFull','Search','X','House','Library','LayoutGrid'];
const glyphs = Object.fromEntries(names.map(name => [name, renderToStaticMarkup(createElement(icons[name], {size: 18, strokeWidth: 1.8}))]));
const css = fs.readFileSync(file('layout.css'), 'utf8').replace(/\.\.\/\.\.\/assets\/([\w-]+\.jpg)/g,
  (_, name) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(assets, name)).toString('base64'));
const script = fs.readFileSync(file('screens.js'), 'utf8');
const preview = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadence · Find music</title><style>'+css+'</style></head><body><main></main><script>window.icons='+JSON.stringify(glyphs)+';'+script+'</script></body></html>';
fs.writeFileSync(file('Preview.tmp.html'), preview);
fs.renameSync(file('Preview.tmp.html'),file('Preview.html'));
fs.writeFileSync(file('Combined.tmp.html'),preview.replace('<script>window.icons','<script>window.combined=true;window.icons'));
fs.renameSync(file('Combined.tmp.html'),file('Combined.html'));
const options = [
  ['01-recording-first','Recording first','See the best match and its sources together.'],
  ['02-source-matrix','Source matrix','Compare availability across recordings.'],
  ['03-preview-first','Preview first','Check a specific upload alongside other versions.'],
];
async function render() {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:880},deviceScaleFactor:2});
    const failures = [];
    page.on('pageerror', error => failures.push(String(error)));
    for (const [index, [filename]] of options.entries()) {
      await page.goto(pathToFileURL(file('Preview.html')).href + '?capture=1&view='+(index+1));
      await page.locator('.filterbar button').last().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:file(filename+'.png')});
      await page.getByRole('button',{name:'Artists',exact:true}).click();
      if (!(await page.locator('.scroll').innerText()).includes('North Shore Assembly')) throw Error('Artist filter did not populate');
      await page.getByRole('button',{name:'All',exact:true}).click();
      await page.locator('button[data-source="yt"]').first().click();
      await page.getByRole('dialog').waitFor();
      if(index===2){
        await page.locator('[data-close]').click();
        await page.getByRole('button',{name:'Play preview'}).click();
        await page.getByRole('button',{name:'Pause preview'}).click();
      }
    }
    await page.goto(pathToFileURL(file('Preview.html')).href);
    await page.getByRole('link',{name:'Source matrix'}).click();
    await page.getByRole('heading',{name:'Source availability'}).waitFor();
    await page.goto(pathToFileURL(file('Combined.html')).href+'?capture=1');
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:file('04-combined-best-match.png')});
    const initialRows=await page.locator('.combined-row').count();
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    await page.waitForFunction(()=>{const deck=document.querySelector('.deck');return Math.abs(deck.scrollLeft-deck.clientWidth)<1;});
    await page.screenshot({path:file('05-combined-preview.png')});
    if(await page.locator('.combined-row').count()!==initialRows)throw Error('Combined card hid a result');
    await page.locator('[data-play-card]').click();
    await page.getByRole('button',{name:'Best Match',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.deck').scrollLeft<1);
    if(await page.locator('[data-play-card]').getAttribute('data-playing')!=='0')throw Error('Preview continued after leaving card');
    const plate = await browser.newPage({viewport:{width:1432,height:1156},deviceScaleFactor:1});
    const data = fileName => 'data:image/png;base64,'+fs.readFileSync(file(fileName)).toString('base64');
    const panels = options.map(([filename,title,description]) => '<article><h2>'+title+'</h2><p>'+description+'</p><img src="'+data(filename+'.png')+'"></article>').join('');
    await plate.setContent('<style>*{box-sizing:border-box}body{margin:0;background:#0b121b;color:#eff4f8;font-family:Segoe UI, sans-serif;padding:34px 46px}header{border-bottom:1px solid #344550;display:flex;align-items:center;justify-content:space-between;padding-bottom:17px}header span{color:#77a2ae;font:12px Consolas,monospace;letter-spacing:1.5px}h1{font-weight:550;margin:0;font-size:33px;letter-spacing:-1.25px}main{display:flex;justify-content:space-between;margin-top:21px}article{width:405px}h2{margin:0;color:#fcee09;letter-spacing:-.6px;font-weight:600;font-size:23px}p{margin:6px 0 19px;font-size:14px;color:#b4c2cc}img{border:1px solid #39505c;display:block;width:405px;height:auto}</style><header><h1>Find music</h1><span>CADENCE  /  DESIGN REVIEW</span></header><main>'+panels+'</main>');
    await plate.locator('img').last().waitFor();
    await plate.screenshot({path:file('Compare.png')});
    if (failures.length) throw new Error(failures.join('\n'));
  } finally { await browser.close(); }
}
render().catch(error => { console.error(error); process.exitCode=1; });
