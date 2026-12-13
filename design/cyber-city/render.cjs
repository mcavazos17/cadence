// Original Cadence skyline. Bake small lights and atmospheric depth once. Only
// the aircraft, sign bloom and running lights move on the device.
const {createRequire}=require('node:module');
const {writeFileSync}=require('node:fs');
const path=require('node:path');
const {chromium}=createRequire(path.resolve(process.env.CADENCE_WEB || path.join(__dirname,'../../../cadence-server/src/StreamBox.Web'),'package.json'))('playwright');

function paint(){
  const canvas=document.createElement('canvas');
  canvas.width=1440;canvas.height=1080;
  const c=canvas.getContext('2d');
  c.scale(3,3);
  let seed=2077;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const box=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const ramp=(x,y,w,h,colors)=>{
    const g=c.createLinearGradient(x,y,x+w,y+h);
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
  };
  const glow=(x,y,r,color)=>{
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    box(x-r,y-r,2*r,2*r,g);
  };
  const line=(x,y,u,v,color,width=.5)=>{
    c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
  };
  const red='#FF345E',ice='#31E6FC',gold='#FFF11B';
  box(0,0,480,360,ramp(0,0,0,265,['#050817','#112039','#1B4263','#3D456B','#101426']));
  glow(338,99,215,'#E9005270');glow(133,161,156,'#01DDF85A');
  c.save();
  c.beginPath();c.arc(325,117,69,0,2*Math.PI);c.clip();
  const sun=ramp(0,48,0,134,['#FFDD70','#FF4357','#EF055E']);
  for(let i=0;i<138;i+=5)box(250,48+i,150,5-Math.max(0,i-38)*.035,sun);
  c.restore();
  for(let i=0;i<270;i++)box(random()*480,random()*160,random()*66,.45+random()*1.6,'#02061215');

  function tower(x,top,w,back,neon=false){
    const a=back?'#24314B':'#070D1C',b=back?'#1B2544':'#0E192C';
    const lit=x<326?1:-1;
    const edge=lit>0?x+w:x;
    const tint=neon||[ice,red,'#9892FB','#FF9862'][Math.floor(random()*4)];
    box(x,top,w,360-top,b);
    box(x+(lit>0?0:w*.43),top,w*.57,360-top,a);
    box(x+w*.14,top-4,w*.66,8,a);
    if(w>14)box(x+w*.53,top-8,w*.17,9,b);
    line(edge,top,edge,305,(x<180?ice:red)+'8D',.65);
    for(let p=0;p<w/9;p++){
      const k=x+random()*w,tip=top-6-random()*(back?10:25);
      line(k,top,k,tip,a,.8);
      if(random()>.35){glow(k,tip,3,red+'90');box(k-.5,tip,1,1,red);}
    }
    for(let y=top+5;y<312;y+=3.5){
      const floor=random()>.71;
      for(let i=x+1;i<x+w-1.2;i+=2.6){
        if(random()>(floor?.3:.86))box(i,y,1.55,.88,random()<.7?tint+'8C':'#BBCFF632');
      }
      if(random()<.13)box(x,y,w,1.5,a);
      if(!back && random()<.07)box(edge-lit*w*.39,y,lit*w*.39,.8,tint+'9A');
    }
    if(back)return;
    if(neon){
      const u=edge-lit*3;
      glow(u,top+19,33,tint+'48');
      box(u,top+2,1.4,43,tint);box(u-lit*2.5,top+2,.65,25,tint);
      for(let i=0;i<5;i++)box(u,top+48+i*3,1.4,1.5,tint);
      box(x+3,top+3,w-6,1,tint);
    }
  }
  for(let i=-10;i<490;){const w=6+random()*19;tower(i,119+random()*54,w,true);i+=w-2;}
  glow(203,167,111,'#5595C989');glow(347,155,93,'#FF4576AB');
  for(const [x,y,w,tint] of [[-6,69,44,red],[42,123,34],[78,88,23,ice],[103,166,35],[161,124,28,red],[193,162,34],[236,104,27],[269,137,18],[283,169,33],[312,151,19],[338,109,17],[360,80,26,red],[384,62,18,ice],[403,113,43],[443,40,44,gold]])tower(x,y,w,false,tint);
  tower(204,67,26,false,ice);tower(228,90,12,false);
  for(const [x,y,w,h,col,name] of [[211,83,11,44,red,'07'],[365,99,14,36,ice,'音'],[45,146,23,14,gold,'FM'],[417,146,19,32,red,'夜']]){
    glow(x+w/2,y+h/2,h*.95,col+'51');box(x,y,w,h,col);box(x+1,y+1,w-2,h-2,'#0A0D24');
    c.fillStyle=col;c.font='bold '+Math.round(w*.72)+'px sans-serif';c.textAlign='center';
    c.fillText(name,x+w/2,y+h*.54,w-2);
    for(let i=0;i<4;i++)box(x+2,y+h-3-i*1.5,w-4,.5,col);
  }
  glow(137,230,172,'#05CAEC62');glow(324,245,134,'#F6165955');
  for(let i=-8;i<490;){const w=18+random()*52;tower(i,202+random()*45,w,false);i+=w-2;}
  for(let i=0;i<3;i++){
    c.beginPath();c.moveTo(0,i*6+22);c.quadraticCurveTo(125,138+8*i,231,82+5*i);
    c.strokeStyle='#040917B0';c.lineWidth=i===0?1:.45;c.stroke();
  }
  for(let i=0;i<360;i++){const x=random()*480,y=random()*320;line(x,y,x-3,y+7,'#7AECFC1E',.35);}
  for(let i=0;i<320;i+=2)box(0,i,480,.5,'#00001035');
  box(0,0,480,360,ramp(0,0,0,345,['#050B1395','#050B1305','#050B1310','#050B1399','#050B13EE','#050B13']));
  box(0,0,480,360,ramp(0,0,360,0,['#050B13BD','#050B1362','#050B1300']));
  return canvas.toDataURL('image/jpeg',.94);
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    const data=await page.evaluate(paint);
    writeFileSync(path.join(__dirname,'../../assets/cyber-city.jpg'),Buffer.from(data.split(',')[1],'base64'));
  }finally{await browser.close();}
})();
