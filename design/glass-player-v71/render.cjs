const {createRequire}=require('node:module'),fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events'),path=require('node:path'),url=require('node:url');
const dep=createRequire(path.resolve(process.env.CADENCE_WEB||'../../../cadence-server/src/StreamBox.Web','package.json'));
const {chromium}=dep('playwright'),icons=dep('lucide-react'),react=dep('react'),ssr=dep('react-dom/server');
const svg=(name,size=20,fill)=>ssr.renderToStaticMarkup(react.createElement(icons[name],{size:+size,strokeWidth:1.85,fill:fill?'currentColor':'none'}));
let set=Object.fromEntries(['Search','Plus','ChevronRight','AudioLines','Ellipsis','ListFilter','X'].map(s=>[s,svg(s)]));
let html=fs.readFileSync('prototype.html.in','utf8').replace(/\[(\w+):(\d+)(:f)?\]/g,(_,name,size,fill)=>svg(name,size,fill)).replace('<script>','<script>const icons='+JSON.stringify(set)+';');
for(const filename of ['weekly-session','rediscovery-coast','record-crate','player-stage','midnight-horizon'])html=html.replaceAll('../../assets/'+filename+'.jpg','data:image/jpeg;base64,'+fs.readFileSync('../../assets/'+filename+'.jpg').toString('base64'));
html=html.replace('</script>',"let start;function animate(t){if(!start)start=t;draw(((t-start)/1000)%8.2);requestAnimationFrame(animate)}if(!window.rendering)requestAnimationFrame(animate);</script>");
fs.writeFileSync('Preview.html',html);
(async()=>{const browser=await chromium.launch({headless:true});try{
const page=await browser.newPage({viewport:{width:390,height:880},deviceScaleFactor:2});
page.on('pageerror',e=>console.error(String(e)));
await page.addInitScript(()=>window.rendering=true);
await page.goto(url.pathToFileURL(path.resolve('Preview.html')).href);
await page.evaluate(()=>document.fonts.ready);
const frame=async t=>{await page.evaluate(t=>draw(t),t);};
for(const [name,t] of [['01-Library',0],['02-Open-player',4],['03-Separation',2.65]]){await frame(t);await page.screenshot({path:name+'.png'})}
if(process.argv.includes('movie')){
const enc=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','-','-vf','scale=out_color_matrix=bt709,format=yuv420p','-an','-c:v','libx264','-preset','fast','-crf','16','-movflags','+faststart','Cadence-glass.mp4'],{stdio:['pipe','inherit','inherit'],windowsHide:true});
const done=once(enc,'close');
for(let i=0;i<246;i++){await frame(i/30);if(!enc.stdin.write(await page.screenshot({type:'jpeg',quality:94})))await once(enc.stdin,'drain');}
enc.stdin.end();if((await done)[0])throw Error('Video encode failed');
}
await page.evaluate(()=>contextView());
await page.screenshot({path:'04-Search.png'});
}finally{await browser.close()}})();
