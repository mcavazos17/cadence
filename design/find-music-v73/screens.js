(function findMusic(){
  const root=document.querySelector('main');
  const params=new URLSearchParams(location.search);
  const view=Number(params.get('view'))||1;
  const combined=!!window.combined;
  let selectedCard=params.get('card')==='preview'?1:0;
  let filter='All';
  const artists='North Shore Assembly';
  const sources={apple:'Apple Music',mb:'MusicBrainz',yt:'YouTube'};
  const songs=[
    {id:'blue',title:'Blue Tides',artist:artists,kind:'Song',length:'3:46',cover:'tides',sleeve:'Blue Tides',sources:['apple','mb','yt']},
    {id:'live',title:'Blue Tides (Live)',artist:'Field Sessions',kind:'Video',length:'4:12',cover:'live',sleeve:'Field Sessions',sources:['yt']},
    {id:'album',title:'Blue Tides',artist:artists,kind:'Album',length:'9 tracks',cover:'tides',sleeve:'Blue Tides',sources:['apple','mb']},
    {id:'demo',title:'Blue Tides (Demo)',artist:artists,kind:'Song',length:'3:21',cover:'demos',sleeve:'Home Tapes',sources:['mb','yt']},
    {id:'session',title:'North Shore Sessions',artist:'Field Sessions',kind:'Playlist',length:'6 videos',cover:'cast',sleeve:'Sessions',sources:['yt']},
    {id:'artist',title:artists,artist:'Artist',kind:'Artist',length:'',cover:'artist',sleeve:'',sources:['apple','mb']},
  ];
  if(combined)songs[0].sources=['apple','mb'];
  const icon=name=>window.icons[name];
  const mark=key=>'<i class="mark '+key+'">'+icon({apple:'Music2',mb:'Hexagon',yt:'Play'}[key])+'</i>';
  const source=key=>'<span class="source">'+mark(key)+sources[key]+'</span>';
  const art=row=>'<div aria-hidden="true" class="cover '+row.cover+'" data-sleeve="'+row.sleeve+'"></div>';
  const button=(row,body,cls='round',key='')=>'<button class="'+cls+'" data-id="'+row.id+'" data-source="'+key+'" aria-label="'+(key?sources[key]+' · ':'')+row.title+'">'+body+'</button>';
  function section(label,side=''){return '<div class="section"><h2>'+label+'</h2><small>'+side+'</small></div>'}
  function row(item){
    const action=item.kind==='Album'||item.kind==='Artist'||item.kind==='Playlist'||(item.sources.length===1&&item.sources[0]==='mb')?'ChevronRight':'Play';
    return '<article class="row">'+art(item)+'<div class="rowtext"><h3>'+item.title+'</h3><p class="by">'+(item.kind==='Artist'?'Artist':item.kind+' · '+item.artist)+'</p><div class="sources">'+item.sources.map(source).join('')+'</div></div>'+button(item,icon(action))+'</article>';
  }
  function lead(item){
    return '<div class="card"><div class="lead">'+art(item)+'<div class="leadtext"><div class="stamp">'+item.kind+'</div><h3>'+item.title+'</h3><p class="by">'+item.artist+'</p><small class="time">'+item.length+' · Studio recording</small></div></div><div class="hero-sources">'+item.sources.map(key=>button(item,source(key),'source-chip',key)).join('')+'</div></div>';
  }
  function matrix(items){
    const legend='<div class="legend"><span>Recording or release</span>'+Object.keys(sources).map(key=>'<span class="abbr">'+mark(key)+sources[key]+'</span>').join('')+'</div>';
    const rows=items.map(r=>'<div class="matrix-row">'+button(r,art(r)+'<span><strong>'+r.title+'</strong><small>'+r.artist+'</small>'+(r.kind==='Artist'?'':'<small class="time">'+r.kind+(r.length?' · '+r.length:'')+'</small>')+'</span>','matrix-label')+Object.keys(sources).map(key=>r.sources.includes(key)?button(r,'<span class="available '+key+'-cell">'+icon(key==='mb'?'BookOpen':(r.kind==='Song'||r.kind==='Video'?'Play':'ArrowUpRight'))+'</span>','cell',key):'<span class="cell" aria-label="No match">–</span>').join('')+'</div>').join('');
    return section('Source availability',items.length+' results')+legend+rows+'<div class="hint">'+icon('Info')+'Tap a source to preview or see its catalog entry.</div>';
  }
  function player(r){
    const wave=Array.from({length:45},(_,i)=>'<i class="'+(i<12?'lit':'')+'" style="height:'+(3+Math.abs(Math.sin(i*2.4)*Math.cos(i*.18))*17)+'px"></i>').join('');
    return '<div class="card"><div class="player-art">'+button(r,source('yt'),'video-source','yt')+'</div><div class="player-content"><h3>'+r.title+'</h3><p class="by">'+r.artist+' · Live performance</p><div class="transport"><button class="round" data-demo data-sec="64" aria-label="Play preview">'+icon('Play')+'</button><div class="wave" aria-hidden="true">'+wave+'</div><small class="time">1:04 / '+r.length+'</small></div></div></div>';
  }
  function deck(items){
    const best=items[0], preview=items.find(r=>r.kind==='Video') || items.find(r=>r.kind==='Song'||r.kind==='Album');
    const tabs='<div class="deck-tabs">'+['Best Match','Preview'].map((text,i)=>'<button data-card="'+i+'" aria-pressed="'+(i===selectedCard)+'"><i></i>'+text+'</button>').join('')+'</div>';
    const bestCard='<div class="feature-card"><div class="feature-lead">'+art(best)+'<div><div class="stamp">'+best.kind+'</div><h3>'+best.title+'</h3><p class="by">'+best.artist+'</p></div></div><div class="sources">'+best.sources.map(k=>button(best,source(k),'source-chip',k)).join('')+'</div></div>';
    let previewCard='<div class="preview-empty">No preview is available for these results.</div>';
    if(preview){
      const video=preview.kind==='Video', kind=video?'YouTube':'Deezer sample';
      previewCard='<button class="visual-preview '+(video?'live':'tides')+'" data-play-card aria-label="Preview '+preview.title+'"><span class="hero-play">'+icon('Play')+'</span><span><span class="stamp">'+kind+(preview.id!==best.id?' · Another result':'')+'</span><strong>'+preview.title+'</strong><small>'+preview.artist+'</small></span></button>'+
        (video?button(preview,'Review this upload '+icon('ChevronRight'),'review-upload','yt'):'');
    }
    return tabs+'<div class="deck">'+bestCard+'<div class="feature-card">'+previewCard+'</div></div>'+
      '<div class="section"><h2>Results</h2></div>'+items.map(r=>'<article class="row combined-row">'+art(r)+'<div class="rowtext"><h3>'+r.title+'</h3><p class="by">'+(r.kind==='Artist'?'Artist':r.kind+' · '+r.artist)+'</p><div class="sources">'+r.sources.map(k=>button(r,source(k),'source-chip',k)).join('')+'</div></div>'+button(r,icon('Ellipsis'),'round')+'</article>').join('');
  }
  function sky(){
    return '<div class="sky"></div>';
  }
  function header(){return sky()+'<div class="status"><span>9:41</span><span>'+icon('Signal')+icon('Wifi')+icon('BatteryFull')+'</span></div><header><div class="heading"><h1>Search</h1><i class="corner"></i></div><div class="query">'+icon('Search')+'north shore blue tides'+icon('X')+'</div><div class="nav"><span>Find music</span><span>My library</span><span>Requests</span></div></header>'}
  function dock(){return '<div class="dock-gradient"></div><div class="dock"><div class="filterbar">'+['All','Artists','Albums','Songs'].map(f=>'<button data-filter="'+f+'" class="'+(f===filter?'sel':'')+'">'+f+'</button>').join('')+'</div><div class="handle"></div><div class="docknav"><span>'+icon('House')+'</span><span class="sel">'+icon('Search')+'Search</span><span>'+icon('Library')+'</span><span>'+icon('LayoutGrid')+'</span></div></div><div class="safe"></div>'}
  function draw(){
    const items=songs.filter(r=>filter==='All'||(({Album:'Albums',Playlist:'Albums',Artist:'Artists'})[r.kind]||'Songs')===filter);
    let body='';
    if(combined)body=deck(items);
    else if(view===2)body=matrix(items);
    else if(view===3&&items.includes(songs[1]))body=section('Preview', 'Video')+player(songs[1])+section('Other matches',String(items.length-1))+items.filter(r=>r!==songs[1]).map(row).join('');
    else if(view===1&&items.includes(songs[0]))body=section('Top match','3 sources')+lead(songs[0])+section('More results',String(items.length-1))+items.slice(1).map(row).join('');
    else body=section(filter==='All'?'Results':filter,String(items.length))+items.map(row).join('');
    const options=params.has('capture')||combined?'':'<nav class="options" aria-label="Design options">'+['Recording first','Source matrix','Preview first'].map((name,i)=>'<a class="'+(view===i+1?'current':'')+'" href="?view='+(i+1)+'">'+name+'</a>').join('')+'</nav>';
    root.innerHTML=options+'<div class="phone">'+header()+'<div class="scroll">'+body+'</div>'+dock()+'</div>';
    const cards=root.querySelector('.deck');
    if(cards){
      cards.scrollLeft=cards.clientWidth*selectedCard;
      cards.addEventListener('scroll',()=>{
        selectedCard=Math.round(cards.scrollLeft/cards.clientWidth);
        root.querySelectorAll('[data-card]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selectedCard)));
        const poster=root.querySelector('[data-play-card]');
        if(!selectedCard && poster){poster.dataset.playing='0';poster.querySelector('.hero-play').innerHTML=icon('Play');}
      });
    }
  }
  function sheet(id,key){
    root.querySelector('.sheet-back')?.remove();
    const r=songs.find(v=>v.id===id);
    const action=key==='mb'?'Recording details':key==='yt'&&r.kind==='Playlist'?'View playlist tracks':r.kind==='Album'?'View album':r.kind==='Artist'?'View artist':'Preview';
    const demo=action==='Preview'?'<div class="transport"><button class="round" data-demo aria-label="Play preview">'+icon('Play')+'</button><div class="wave">'+Array.from({length:40},(_,i)=>'<i style="height:'+(4+(i*17%19))+'px"></i>').join('')+'</div><small class="time">0:00 / '+r.length+'</small></div>':'';
    const inner=key?'<div>'+source(key)+'</div><p>'+r.artist+' · '+r.kind+(r.length?' · '+r.length:'')+'</p><strong>'+action+'</strong><p>'+({mb:'MusicBrainz catalog entry',yt:'Selected YouTube upload',apple:'Apple Music catalog entry'}[key])+'</p>'+demo:r.sources.map(k=>button(r,source(k)+'<span>'+(k==='mb'?'Catalog details':'Preview or details')+'</span>','source-chip',k)).join('');
    root.querySelector('.phone').insertAdjacentHTML('beforeend','<div class="sheet-back"><div class="sheet" role="dialog" aria-label="'+r.title+'"><div class="section"><h2>'+r.title+'</h2><button data-close class="round">'+icon('X')+'</button></div>'+inner+'</div></div>');
  }
  root.addEventListener('click',e=>{
    const card=e.target.closest('[data-card]');
    if(card){const cards=root.querySelector('.deck');cards.scrollTo({left:cards.clientWidth*Number(card.dataset.card),behavior:'smooth'});return;}
    const poster=e.target.closest('[data-play-card]');
    if(poster){poster.querySelector('.hero-play').innerHTML=icon(poster.dataset.playing==='1'?'Play':'Pause');poster.dataset.playing=poster.dataset.playing==='1'?'0':'1';return;}
    const play=e.target.closest('[data-demo]');
    if(play){
      const transport=play.parentElement, time=transport.querySelector('.time'), bars=transport.querySelectorAll('.wave i');
      const playing=play.getAttribute('aria-label')==='Play preview';
      clearInterval(Number(play.dataset.timer));
      play.setAttribute('aria-label',playing?'Pause preview':'Play preview');
      play.innerHTML=icon(playing?'Pause':'Play');
      if(playing){
        const tick=setInterval(()=>{
          if(!play.isConnected||play.getAttribute('aria-label')!=='Pause preview'){clearInterval(tick);return}
          const elapsed=(Number(play.dataset.sec)||0)+1;
          play.dataset.sec=elapsed;
          const total=time.textContent.split(' / ')[1], [minutes,seconds]=total.split(':').map(Number);
          time.textContent=Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0')+' / '+total;
          bars.forEach((bar,i)=>bar.classList.toggle('lit',i<Math.ceil(elapsed*bars.length/(minutes*60+seconds))));
          if(elapsed>=minutes*60+seconds){
            clearInterval(tick);play.dataset.sec=0;play.setAttribute('aria-label','Play preview');play.innerHTML=icon('Play');
          }
        },1000);
        play.dataset.timer=tick;
      }
      return;
    }
    if(e.target.matches('.sheet-back')||e.target.closest('[data-close]'))return root.querySelector('.sheet-back')?.remove();
    const f=e.target.closest('[data-filter]');
    if(f){filter=f.dataset.filter;selectedCard=0;draw();return}
    const b=e.target.closest('[data-id]'); if(b)sheet(b.dataset.id,b.dataset.source);
  });
  draw();
})();
