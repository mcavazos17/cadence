export function youtubeVideoId(link: string): string | undefined {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  const id =
    url.hostname === 'youtu.be'
      ? /^\/([^/]+)\/?$/.exec(url.pathname)?.[1]
      : url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com')
        ? url.pathname === '/watch'
          ? url.searchParams.get('v')
          : /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1]
        : undefined;
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : undefined;
}

export const youtubeWatchUrl = (id: string) =>
  'https://www.youtube.com/watch?v=' + encodeURIComponent(id);

export function splitYouTubeTitle(raw: string, hint = '') {
  let title = raw.trim();
  const parts: string[] = [];
  for (;;) {
    const group = /\s*(?:\(([^()]*)\)|\[([^\[\]]*)\])$/.exec(title);
    const label = (group?.[1] ?? group?.[2] ?? '').trim();
    if (
      !group ||
      !label ||
      !(
        /\b(unreleased|extended|mix|remix|version|live|edit|demo|acoustic|instrumental|remaster(?:ed)?|sped up|slowed|cover|radio)\b/i.test(
          label,
        ) || hint.toLowerCase().includes(label.toLowerCase())
      )
    )
      break;
    parts.unshift(label);
    title = title.slice(0, group.index).trimEnd();
  }
  return {
    title,
    version: parts.length ? parts.join(' · ') : hint,
    suffix: raw.trim().slice(title.length).trim(),
  };
}
export function youtubeTitleTag(
  title: string,
  version: string,
  source: ReturnType<typeof splitYouTubeTitle>,
) {
  if (!version.trim()) return title.trim();
  const suffix =
    version.trim() === source.version && source.suffix ? source.suffix : '(' + version.trim() + ')';
  return [title.trim(), suffix].filter(Boolean).join(' ');
}

// YouTube identifies native WebView clients by the installed package's HTTPS referrer.
// The local page and iframe use that origin. Neither receives a Cadence session or shared URL.
export function youtubePreviewDocument(id: string, packageName: string | undefined) {
  if (
    !/^[A-Za-z0-9_-]{11}$/.test(id) ||
    !packageName ||
    !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/i.test(packageName)
  )
    return;
  const origin = 'https://' + packageName.toLowerCase();
  const embed = 'https://www.youtube.com/embed/' + id;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block;background:black}</style></head><body>
<iframe id="player" title="YouTube video player" referrerpolicy="strict-origin-when-cross-origin"
  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen
  src="${embed}?enablejsapi=1&amp;controls=1&amp;playsinline=1&amp;origin=${encodeURIComponent(origin)}"></iframe>
<script>
  function signal(value){window.ReactNativeWebView.postMessage(value)}
  function onYouTubeIframeAPIReady(){
    var player=new YT.Player('player',{events:{
      onReady:function(event){
        signal('ready');var data=event.target.getVideoData();
        if(data&&data.video_id)signal(JSON.stringify({id:data.video_id,title:data.title,author:data.author}));
      },onError:function(){signal('unavailable')},
      onStateChange:function(event){if(event.data===YT.PlayerState.PLAYING)signal('playing')}
    }});
    document.addEventListener('visibilitychange',function(){if(document.hidden)player.pauseVideo()});
  }
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
  return { origin, embed, source: { html, baseUrl: origin + '/' } };
}
