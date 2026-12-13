(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const body = document.body;
  const icons = {
    down: '<path d="m5 9 7 7 7-7"/>',
    left: '<path d="m14 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    book: '<path d="M12 6c-3-2-6-2.5-10-1v14c4-1.5 7-1 10 1 3-2 6-2.5 10-1V5c-4-1.5-7-1-10 1Zm0 0v14"/>',
    player: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none"/>',
    heart: '<path d="M20.6 5.6a5.3 5.3 0 0 0-7.5 0L12 6.7l-1.1-1.1a5.3 5.3 0 0 0-7.5 7.5L12 22l8.6-8.9a5.3 5.3 0 0 0 0-7.5Z" transform="translate(1.15 -.8) scale(.9)"/>',
    next: '<path d="M5 4.8c0-.6.7-1 1.2-.6l10.2 7.2a.7.7 0 0 1 0 1.2L6.2 19.8c-.5.4-1.2 0-1.2-.6Z" fill="currentColor" stroke="none"/><path d="M19 4.8v14.4" stroke-width="2.6"/>',
    previous: '<g transform="translate(24 0) scale(-1 1)"><path d="M5 4.8c0-.6.7-1 1.2-.6l10.2 7.2a.7.7 0 0 1 0 1.2L6.2 19.8c-.5.4-1.2 0-1.2-.6Z" fill="currentColor" stroke="none"/><path d="M19 4.8v14.4" stroke-width="2.6"/></g>',
    play: '<path d="M6 3.8c0-.8.8-1.2 1.5-.8l13 8.2c.6.4.6 1.2 0 1.6l-13 8.2c-.7.4-1.5 0-1.5-.8Z" fill="currentColor" stroke="none"/>',
    pause: '<g fill="currentColor" stroke="none"><rect x="5" y="4" width="5" height="16" rx="1.2"/><rect x="14" y="4" width="5" height="16" rx="1.2"/></g>',
    shuffle: '<path d="M3 6h2c5 0 7 12 12 12h4m-4-4 4 4-4 4M3 18h2c2.3 0 4.2-2.5 6-5.5M13 8.7C14.5 6.8 15.8 6 17 6h4m-4-4 4 4-4 4"/>',
    repeat: '<path d="M3 11V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4M21 13v2a3 3 0 0 1-3 3H4m4 4-4-4 4-4"/>',
    motion: '<path d="m3 15 9-5 9 5-9 5-9-5Zm0-5 9-5 9 5"/>',
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[name] + '</svg>'; }
  $$('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
  const albums = {
    coast: {
      title: 'Blue Hour', artist: 'North Assembly', number: 'NA–024', photo: 'rediscovery-coast.jpg',
      alt: 'A breaking ocean wave beneath an overcast sky',
      notes: 'We recorded these songs by the water. Between takes, the tide kept its own time. Listen closely at the end of Side A and you can hear the room open to the sea.',
      tracks: [['Offshore',214],['Low Tide',255],['The Breakwater',292],['Salt Air',198],['Weather Station',248],['Lights Across the Sound',318]],
    },
    amber: {
      title: 'Amber Tape', artist: 'Mira Vale', number: 'MV–011', photo: 'weekly-session.jpg',
      alt: 'Late sunlight across an amber cassette resting on denim',
      notes: 'An old cassette sat in the glove box all summer. When we played it back in the studio, the hiss between songs sounded almost like rain. We kept the first take.',
      tracks: [['Late Light',226],['Pocket Radio',190],['Slow Rewind',251],['The Long Way',213],['Open Window',235],['End of Tape',279]],
    },
  };
  const params = new URLSearchParams(location.search);
  let albumId = params.get('album') === 'amber' ? 'amber' : 'coast';
  let index = Math.min(5, Math.max(0, Number(params.get('track') ?? 1) || 0));
  let playing = params.get('play') !== '0';
  let seconds = Math.min(albums[albumId].tracks[index][1], Math.max(0, Number(params.get('time') ?? 84) || 0));
  let repeat = 0, shuffle = false, lastBack = -Infinity;
  let history = [];
  const likes = new Set();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const time = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0');
  const pad = n => String(n).padStart(2,'0');
  function setText(selector,value) { $$(selector).forEach(el => { el.textContent = value; }); }
  function say(message) { $('#announce').textContent = message; }
  function linkState() {
    const q = new URLSearchParams({album: albumId, track: index, time: seconds, play: playing ? 1 : 0});
    $$('a[href^="gatefold.html"],a[href^="player.html"]').forEach(a => {
      a.href = a.getAttribute('href').split('?')[0] + '?' + q;
    });
  }
  function renderTime() {
    const length = albums[albumId].tracks[index][1];
    if ($('#seek')) {
      $('#seek').max = length;
      $('#seek').value = seconds;
      $('#seek').setAttribute('aria-valuetext',time(seconds) + ' of ' + time(length));
      $('#seek').style.setProperty('--progress',100 * seconds / length + '%');
      setText('#elapsed',time(seconds)); setText('#length',time(length));
    }
    linkState();
  }
  function render() {
    const album = albums[albumId], [title] = album.tracks[index];
    body.dataset.album = albumId;
    body.dataset.playing = String(playing);
    setText('#song-title,#mini-title',title);
    setText('#credit,.mini-info small,.album-context p,.sleeve-artist,.signature',album.artist);
    setText('#album-link,.album-context h1,.sleeve-title,.back-cover h2',album.title);
    setText('.sleeve-catalog',album.number + '  /  STEREO');
    setText('.pressing span:last-child,.back-cover .paper-kicker span:last-child',album.number);
    setText('.notes .paper-kicker span:first-child,.back-cover .paper-kicker span:first-child',album.artist);
    setText('.track-paper .paper-kicker span:first-child',album.title);
    setText('.note-body',album.notes); setText('.back-imprint',album.artist + ' Recordings · Stereo LP');
    setText('#position-label','Track ' + pad(index + 1) + ' / ' + pad(album.tracks.length));
    $$('.cover-art img').forEach(img => { img.src = '../../assets/' + album.photo; img.alt = album.alt; });
    $('#play').innerHTML = icon(playing ? 'pause' : 'play');
    $('#play').setAttribute('aria-label',playing ? 'Pause' : 'Play');
    if ($('#like')) {
      const liked = likes.has(albumId + index);
      $('#like').setAttribute('aria-pressed',String(liked));
      $('#like').setAttribute('aria-label',liked ? 'Remove saved track' : 'Save track');
    }
    if ($('#tracklist')) {
      const art = $('.inset-art'); art.setAttribute('aria-label',album.alt);
      $$('.back-sides').forEach((side,n) => {
        side.nextElementSibling.replaceChildren();
        album.tracks.slice(n*3,n*3+3).forEach(([name],i) => {
          if (i) side.nextElementSibling.append(document.createElement('br'));
          side.nextElementSibling.append(name);
        });
      });
      const rows = $$('.track-row');
      rows.forEach((row,i) => {
        row.setAttribute('aria-current',String(index === i));
        row.setAttribute('aria-label','Play ' + album.tracks[i][0]);
        row.querySelector('.slot').textContent = index === i && playing ? '▶' : pad(i + 1);
        row.querySelector('.track-name').textContent = album.tracks[i][0];
        row.querySelector('.runtime').textContent = time(album.tracks[i][1]);
      });
    }
    renderTime();
  }
  function choose(next, shouldPlay = playing) {
    index = next; seconds = 0; playing = shouldPlay; render();
    say(albums[albumId].tracks[index][0] + ', ' + albums[albumId].artist);
  }
  function advance(auto = false) {
    if (auto && repeat === 2) return choose(index);
    if (shuffle) {
      history.push(index);
      return choose((index + 1 + Math.floor(Math.random() * 5)) % 6);
    }
    if (index === 5 && auto && repeat === 0) {
      playing = false; seconds = albums[albumId].tracks[index][1]; render(); return;
    }
    choose((index + 1) % 6);
  }
  $('#play').onclick = () => {
    if (!playing && seconds >= albums[albumId].tracks[index][1]) seconds = 0;
    playing = !playing; render();
  };
  $('#next').onclick = () => { lastBack = -Infinity; advance(); };
  if ($('#back')) {
    $('#back').onclick = () => {
      const now = performance.now(), double = now - lastBack < 600;
      lastBack = double ? -Infinity : now;
      if (double) choose(shuffle && history.length ? history.pop() : Math.max(0,index - 1));
      else { seconds = 0; renderTime(); say('Restarted ' + albums[albumId].tracks[index][0]); }
    };
    $('#shuffle').onclick = () => {
      shuffle = !shuffle; history = []; $('#shuffle').setAttribute('aria-pressed',String(shuffle));
      say(shuffle ? 'Shuffle on' : 'Shuffle off');
    };
    $('#repeat').onclick = () => {
      repeat = (repeat + 1) % 3;
      const label = ['Repeat off','Repeat album','Repeat track'][repeat];
      $('#repeat').setAttribute('aria-label',label); $('#repeat').setAttribute('aria-pressed',String(!!repeat));
      $('.repeat-one').hidden = repeat !== 2; say(label);
    };
    $('#like').onclick = () => {
      const key = albumId + index;
      if (likes.has(key)) likes.delete(key); else likes.add(key);
      render();
    };
    $('#seek').oninput = event => { seconds = Number(event.target.value); renderTime(); };
    $('#next-album').onclick = () => {
      albumId = albumId === 'coast' ? 'amber' : 'coast'; history = []; lastBack = -Infinity;
      choose(0); say(albums[albumId].title + ' by ' + albums[albumId].artist);
    };
  }
  document.addEventListener('visibilitychange',() => { body.dataset.hidden = String(document.hidden); });
  setInterval(() => {
    if (!playing || document.hidden) return;
    if (++seconds >= albums[albumId].tracks[index][1]) advance(true);
    else renderTime();
  },1000);

  if ($('#tilt')) {
    const tile = $('#tilt');
    let selected = 'subtle';
    try { const saved = localStorage.getItem('cadence-fold-motion'); if (['still','subtle','vivid'].includes(saved)) selected = saved; } catch {}
    function relax() {
      tile.dataset.drag = 'false';
      tile.style.setProperty('--rx','0deg'); tile.style.setProperty('--ry','0deg');
    }
    function motion() {
      const level = reduce.matches ? 'still' : selected;
      body.dataset.motion = level;
      $$('[data-level]').forEach(button => {
        button.setAttribute('aria-pressed',String(button.dataset.level === level));
        button.disabled = reduce.matches && button.dataset.level !== 'still';
      });
      setText('#motion-caption',reduce.matches ? 'System reduced motion is active.' : level === 'still' ? 'Artwork and lighting stay still.' : 'Touch the artwork to tilt the sleeve.');
      relax();
    }
    $$('[data-level]').forEach(button => button.onclick = () => {
      selected = button.dataset.level;
      try { localStorage.setItem('cadence-fold-motion',selected); } catch {}
      motion();
    });
    reduce.addEventListener('change',motion); motion();
    function tilt(event) {
      if (body.dataset.motion === 'still') return;
      const r = tile.getBoundingClientRect(), x = (event.clientX - r.left) / r.width, y = (event.clientY - r.top) / r.height;
      const amount = selected === 'vivid' ? 15 : 8;
      tile.dataset.drag = 'true';
      tile.style.setProperty('--rx',(0.5 - y) * amount + 'deg');
      tile.style.setProperty('--ry',(x - 0.5) * amount + 'deg');
      tile.style.setProperty('--reflection',25 + x * 48 + '%');
    }
    tile.onpointerdown = e => { tile.setPointerCapture(e.pointerId); tilt(e); };
    tile.onpointermove = e => { if (e.pointerType === 'mouse' || tile.hasPointerCapture(e.pointerId)) tilt(e); };
    tile.onpointerup = tile.onpointercancel = tile.onpointerleave = relax;
  }
  if ($('#stage')) {
    const stage = $('#stage'), spread = $('#spread'), compact = matchMedia('(max-width: 599px)');
    const views = ['cover','inside','back'];
    let current = 0, panel = 'tracks', drag = null, suppress = false;
    const clamp = n => Math.max(-1,Math.min(1,n));
    function pose(value) {
      let center = value * 25;
      if (compact.matches) {
        const inside = panel === 'notes' ? 25 : -25;
        center = value < 0 ? inside + (inside + 25) * value : inside + (25 - inside) * value;
      }
      spread.style.setProperty('--center',center + '%');
      spread.style.setProperty('--left-angle',(-Math.min(0,value) * 179.8) + 'deg');
      spread.style.setProperty('--right-angle',(-Math.max(0,value) * 179.8) + 'deg');
    }
    function setView(n, announce = true) {
      current = clamp(n); const view = views[current + 1];
      body.dataset.view = view; body.dataset.panel = panel;
      stage.dataset.drag = 'false';
      pose(current);
      $('.notes').inert = view !== 'inside' || (compact.matches && panel !== 'notes');
      $('.track-paper').inert = view !== 'inside' || (compact.matches && panel !== 'tracks');
      $('.back-cover').inert = view !== 'back';
      $('.leaf-left .reverse').inert = view !== 'cover';
      $$('.fold-nav [data-view]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.view === view)));
      $('#prev-view').disabled = current === -1; $('#next-view').disabled = current === 1;
      $('#panel-toggle').textContent = panel === 'tracks' ? 'Read liner notes' : 'Show track listing';
      if (announce) say([ 'Front cover', 'Inside sleeve', 'Back cover'][current + 1]);
    }
    $('#prev-view').onclick = () => setView(current - 1);
    $('#next-view').onclick = () => setView(current + 1);
    $$('.fold-nav [data-view]').forEach(b => b.onclick = () => setView(views.indexOf(b.dataset.view) - 1));
    $('#panel-toggle').onclick = () => { panel = panel === 'notes' ? 'tracks' : 'notes'; setView(0); };
    stage.onkeydown = e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); setView(current + (e.key === 'ArrowLeft' ? -1 : 1));
      } else if ((e.key === ' ' || e.key === 'Enter') && e.target === stage && current !== 0) {
        e.preventDefault(); setView(0);
      }
    };
    stage.ondragstart = e => e.preventDefault();
    stage.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return;
      drag = {x: e.clientX, y: e.clientY, id: e.pointerId, moved: false};
    };
    stage.onpointermove = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const delta = e.clientX - drag.x;
      if (!drag.moved && (Math.abs(delta) < 8 || Math.abs(delta) < Math.abs(e.clientY - drag.y))) return;
      drag.moved = true; stage.setPointerCapture(e.pointerId); stage.dataset.drag = 'true';
      if (!reduce.matches) pose(clamp(current - delta / (spread.offsetWidth * .43)));
    };
    stage.onpointerup = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const delta = e.clientX - drag.x;
      if (drag.moved) {
        suppress = true; setTimeout(() => { suppress = false; },0);
        setView(current + (Math.abs(delta) > 28 ? -Math.sign(delta) : 0));
      } else if (current !== 0 && e.target.closest('.leaf')) setView(0);
      drag = null;
    };
    stage.onpointercancel = () => { drag = null; setView(current,false); };
    stage.addEventListener('click',e => { if (suppress) { e.preventDefault(); e.stopPropagation(); } },true);
    compact.addEventListener('change',() => setView(current,false));
    for (let i = 0; i < 6; i++) {
      if (i % 3 === 0) { const side = document.createElement('p'); side.className = 'side-label'; side.textContent = i ? 'Side B' : 'Side A'; $('#tracklist').append(side); }
      const row = document.createElement('button'); row.className = 'track-row'; row.type = 'button';
      row.innerHTML = '<span class="slot"></span><span class="track-name"></span><span class="runtime"></span>';
      row.onclick = () => choose(i,true); $('#tracklist').append(row);
    }
    setView(0,false);
  }
  render();
})();
