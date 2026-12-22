// Build a single-file kpl-livewall.html: no server, no login, no VPN.
// - Player libs (hls.js/mpegts.js) and the 167-player catalog are inlined.
// - Huya resolves client-side via JSONP (mp.huya.com supports callback=;
//   verified 2026-12-22). Other platforms have no CORS and no JSONP
//   (Douyu homeH5Enc/getH5Play, Bilibili, Douyin, Kuaishou all verified
//   no Access-Control-Allow-Origin), so they need an API server: set
//   localStorage 'kpl-api-base' to a deployed site origin (e.g. the
//   Netlify/EdgeOne URL) and those platforms resolve through it.
// Usage: node tools/build-single.js [output.html]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const hls = fs.readFileSync(path.join(root, 'public/vendor/hls.min.js'), 'utf8');
const mpegts = fs.readFileSync(path.join(root, 'public/vendor/mpegts.min.js'), 'utf8');
const players = JSON.parse(fs.readFileSync(path.join(root, 'players.json'), 'utf8'));

const shim = `<script>
/* Single-file mode: intercept /api/* — Huya via JSONP, others via optional API base. */
(function(){
  const PLAYERS=${JSON.stringify(players)};
  const apiBase=(localStorage.getItem('kpl-api-base')||'').replace(/\\/$/,'');
  const realFetch=window.fetch.bind(window);
  const jsonRes=obj=>new Response(JSON.stringify(obj),{headers:{'Content-Type':'application/json'}});
  let cbN=0;
  function jsonp(url,timeout=9000){return new Promise((res,rej)=>{
    const cb='__kpl_cb_'+(++cbN);const el=document.createElement('script');
    const t=setTimeout(()=>{cleanup();rej(new Error('timeout'))},timeout);
    function cleanup(){clearTimeout(t);delete window[cb];el.remove()}
    window[cb]=d=>{cleanup();res(d)};
    el.onerror=()=>{cleanup();rej(new Error('jsonp error'))};
    el.src=url+(url.includes('?')?'&':'?')+'callback='+cb;
    document.head.appendChild(el);});}
  const huyaProfile=room=>jsonp('https://mp.huya.com/cache.php?m=Live&do=profileRoom&roomid='+encodeURIComponent(room)).then(j=>j.data||{});
  function tierOfName(n){n=String(n||'');if(/流畅|普清|标清/.test(n))return 0;if(/高清/.test(n))return 1;if(/超清/.test(n))return 2;if(/原画|蓝光/.test(n))return 3;return null}
  async function resolveHuya(room){
    if(!/^\\d+$/.test(room))return{live:false,streams:[],message:'虎牙账号名房间暂无法解析，请用原站打开',originUrl:'https://www.huya.com/'+room};
    const lines=['AL','TX','HS'];
    const profiles=await Promise.all(lines.map(()=>huyaProfile(room).catch(()=>null)));
    const streams=[];let live=false;
    profiles.forEach((d,i)=>{if(!d||d.liveStatus!=='ON')return;live=true;
      const base=((d.stream||{}).baseSteamInfoList||[]).find(x=>x.sCdnType===lines[i]);if(!base)return;
      const rates=(((d.stream||{}).flv||{}).rateArray||[]).slice().sort((a,b)=>(a.iBitRate||99999)-(b.iBitRate||99999));
      const tiers=rates.length?rates:[{sDisplayName:'流畅',iBitRate:500}];
      const mk=(u,suf,anti)=>u.replace(/^http:/,'https:')+'/'+base.sStreamName+'.'+suf+'?'+anti;
      for(const r of tiers){const tier=tierOfName(r.sDisplayName)??(r.iBitRate===0?3:r.iBitRate<=600?0:r.iBitRate<=1200?1:r.iBitRate<=2500?2:3);
        const label=lines[i]+' '+r.sDisplayName;
        streams.push({url:mk(base.sHlsUrl,base.sHlsUrlSuffix||'m3u8',base.sHlsAntiCode)+'&ratio='+r.iBitRate,type:'hls',label,bitrate:r.iBitRate||8000,tier});
        streams.push({url:mk(base.sFlvUrl,base.sFlvUrlSuffix||'flv',base.sFlvAntiCode)+'&ratio='+r.iBitRate,type:'flv',label,bitrate:r.iBitRate||8000,tier});}});
    streams.sort((a,b)=>a.tier-b.tier||(a.type===b.type?lines.indexOf(a.label.slice(0,2))-lines.indexOf(b.label.slice(0,2)):a.type==='hls'?-1:1));
    if(new Set(streams.map(x=>x.tier)).size===1)streams.forEach(x=>x.onlyTier=true);
    return{live,streams,originUrl:'https://www.huya.com/'+room};}
  function toPlayers(rows){const seen=new Map();return rows.map(([name,team,role,platform,room])=>{
    let key=platform&&room?platform+':'+room:'none:'+team+':'+name;
    const n=(seen.get(key)||0)+1;seen.set(key,n);if(n>1)key+='#'+name;
    return{name,team,role,platform,room,key}})}
  async function statuses(){
    const list=toPlayers(PLAYERS);const entries={};
    list.forEach(p=>entries[p.key]={status:p.platform&&p.room?'unknown':'none',title:'',anchor:''});
    const huya=list.filter(p=>p.platform==='huya'&&/^\\d+$/.test(p.room));
    let i=0;await Promise.all(Array.from({length:12},async()=>{while(i<huya.length){const p=huya[i++];
      try{const d=await huyaProfile(p.room);entries[p.key]={status:d.liveStatus==='ON'?'live':'offline',
        title:(d.liveData||{}).introduction||'',anchor:(d.liveData||{}).nick||''}}catch(e){}}}));
    return{checkedAt:Date.now(),entries};}
  window.fetch=function(url,opts){
    const s=String(url);
    if(!s.startsWith('/api/'))return realFetch(url,opts);
    if(apiBase)return realFetch(apiBase+s,opts);
    const u=new URL(s,'http://x');
    if(u.pathname==='/api/players')return Promise.resolve(jsonRes({players:toPlayers(PLAYERS)}));
    if(u.pathname==='/api/status')return statuses().then(jsonRes);
    if(u.pathname==='/api/resolve'){
      const platform=u.searchParams.get('platform')||'',room=u.searchParams.get('room')||'';
      if(platform==='huya')return resolveHuya(room).then(jsonRes).catch(e=>jsonRes({live:false,streams:[],message:'虎牙解析失败：'+e.message}));
      if(platform==='xiaohongshu')return Promise.resolve(jsonRes({live:false,streams:[],message:'小红书暂时解析不出画面，请去原站观看'}));
      if(!platform||!room)return Promise.resolve(jsonRes({live:false,streams:[],message:'暂未收录，该选手暂无直播间信息'}));
      return Promise.resolve(jsonRes({live:false,streams:[],message:'单文件版暂不支持该平台直连（平台接口不允许浏览器跨域），虎牙可直接播；其他平台请用网站版'}));
    }
    return realFetch(url,opts);
  };
})();
</script>`;

html = html.replace(/const LIBS=\{hls:\[[\s\S]*?\]\};/, 'const LIBS={hls:[],flv:[]}; // libs inlined in single-file build');
html = html.replace("function loadLib(name){\n  if(libPromises[name])",
  "function loadLib(name){\n  if(name==='hls'&&window.Hls)return Promise.resolve(true);\n  if(name==='flv'&&window.mpegts)return Promise.resolve(true);\n  if(libPromises[name])");
const inject = '<script>\n' + hls + '\n</script>\n<script>\n' + mpegts + '\n</script>\n' + shim + '\n';
html = html.replace('<script>\n// Catalog embedded', () => inject + '<script>\n// Catalog embedded');
if (!html.includes('Single-file mode') || !html.includes('window.Hls')) throw new Error('injection failed');
const out = process.argv[2] || path.join(root, 'kpl-livewall.html');
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1024).toFixed(0) + 'KB');
