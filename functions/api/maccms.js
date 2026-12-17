const DEFAULTS=[
 {id:"souavzy",name:"souavzy.vip",baseUrl:"https://api.souavzy.vip/api.php/provide/vod/",enabled:false,rightsVerified:false},
 {id:"apiyutu",name:"apiyutu.com",baseUrl:"https://apiyutu.com/api.php/provide/vod/",enabled:false,rightsVerified:false},
 {id:"lbapi9",name:"lbapi9.com",baseUrl:"https://lbapi9.com/api.php/provide/vod/",enabled:false,rightsVerified:false}
];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=60","x-content-type-options":"nosniff"}});
const split=(v,sep)=>String(v||"").split(sep).map(x=>x.trim()).filter(Boolean);
function parsePlayback(detail){
 const names=split(detail.vod_play_from,"$$$"),groups=split(detail.vod_play_url,"$$$");
 return groups.map((group,gi)=>{
  const episodes=split(group,"#").map((entry,i)=>{
   const p=entry.lastIndexOf("$");if(p<0)return null;
   const url=entry.slice(p+1).trim();if(!/^https?:\/\//i.test(url))return null;
   const name=entry.slice(0,p).trim()||"Episode "+(i+1);
   return {name,url,type:/\.m3u8(?:$|\?)/i.test(url)?"hls":/\.mp4(?:$|\?)/i.test(url)?"mp4":/\.mpd(?:$|\?)/i.test(url)?"dash":"auto"};
  }).filter(Boolean);
  if(!episodes.length)return null;
  return {label:names[gi]||"Line "+(gi+1),type:episodes[0].type,episodes};
 }).filter(Boolean);
}
function providers(env){let p=DEFAULTS;try{if(env.MACCMS_PROVIDERS)p=JSON.parse(env.MACCMS_PROVIDERS)}catch{}return p.filter(x=>x.enabled&&x.id&&x.baseUrl&&/^https:\/\//i.test(x.baseUrl));}
async function fetchJson(url){let last;for(let n=0;n<2;n++){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);try{const r=await fetch(url,{headers:{"accept":"application/json","user-agent":"HGXXX-Preview/1.0 (+MacCMS adapter)"},signal:ctrl.signal,redirect:"manual"});if(!r.ok)throw Error("Provider HTTP "+r.status);const d=await r.json();if(Number(d.code)!==1)throw Error("Provider API code "+d.code);return d}catch(e){last=e;if(n===0)await new Promise(r=>setTimeout(r,500))}finally{clearTimeout(timer)}}throw last||Error("Provider unavailable")}
const riskyTitle=s=>/强奸|诱奸|轮奸|迷奸|被迫|强迫|偷拍|偷录|隐秘拍摄|未成年|幼女|儿童|萝莉|乱伦|incest|rape|forced|non[- ]?consensual|hidden camera|secretly recorded|underage|minor/i.test(String(s||""));
function resolvePoster(raw,base){
 if(!raw)return null;
 let value=String(raw).trim();
 if(value.startsWith("mac:"))value=value.slice(4);
 if(!value)return null;
 if(value.startsWith("//"))value="https:"+value;
 if(value.startsWith("http://")||value.startsWith("https://"))return value;
 try{
  const origin=new URL(base).origin;
  return new URL(value.startsWith("/")?value:"/"+value,origin).href;
 }catch(e){return null}
}
function mapItem(x,p){const blocked=riskyTitle(x.vod_name);return {id:p.id+":"+x.vod_id,sourceId:String(x.vod_id),providerId:p.id,title:blocked?"Nội dung chờ rà soát":(x.vod_name||"Untitled"),category:blocked?"Đang rà soát":(x.type_name||"Uncategorized"),categoryId:String(x.type_id||""),poster_url:blocked?null:resolvePoster(x.vod_pic,p.baseUrl),year:blocked?"":(x.vod_year||""),area:blocked?"":(x.vod_area||""),remarks:blocked?"":(x.vod_remarks||""),updatedAt:x.vod_time||"",rightsVerified:!!p.rightsVerified,restricted_metadata:blocked};}
export async function onRequest({request,env}){
 const u=new URL(request.url),action=u.searchParams.get("action")||"providers",all=providers(env);
 if(action==="providers")return json({providers:all.map(p=>({id:p.id,name:p.name||p.id,rightsVerified:!!p.rightsVerified})),configured:all.length>0});
 const id=u.searchParams.get("provider"),p=all.find(x=>x.id===id);if(!p)return json({error:"provider_not_configured_or_not_approved"},404);
 try{
  if(action==="failover"){const title=(u.searchParams.get("title")||"").trim();if(!title)return json({error:"title_required"},400);for(const candidate of all.filter(x=>x.rightsVerified&&x.id!==id)){try{const q=new URLSearchParams({ac:"videolist",pg:"1",pagesize:"20",wd:title});const found=await fetchJson(candidate.baseUrl+"?"+q);const norm=s=>String(s||"").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");const hit=(found.list||[]).find(x=>norm(x.vod_name)===norm(title));if(!hit)continue;const full=await fetchJson(candidate.baseUrl+"?ac=detail&ids="+encodeURIComponent(hit.vod_id));const detail=(full.list||[])[0];const sources=detail&&!riskyTitle(detail.vod_name)?parsePlayback(detail):[];if(sources.length)return json({provider:candidate.id,name:candidate.name,sources})}catch{}}return json({error:"no_verified_fallback"},404)}
  if(action==="categories"){const d=await fetchJson(p.baseUrl+"?ac=list");const cls=d.class||[];const parents=new Set(cls.map(x=>String(x.type_pid)));return json({provider:p.id,categories:cls.filter(x=>!cls.some(y=>String(y.type_pid)===String(x.type_id))).map(x=>({id:String(x.type_id),name:x.type_name,parentId:String(x.type_pid||"")}))})}
  if(action==="list"||action==="search"){const q=new URLSearchParams({ac:"videolist",pg:String(Math.max(1,Number(u.searchParams.get("page")||1))),pagesize:"20"});if(u.searchParams.get("category"))q.set("t",u.searchParams.get("category"));if(u.searchParams.get("q"))q.set("wd",u.searchParams.get("q"));const d=await fetchJson(p.baseUrl+"?"+q);return json({provider:p.id,page:Number(d.page||1),pageCount:Number(d.pagecount||1),total:Number(d.total||0),limit:Number(d.limit||20),items:(d.list||[]).map(x=>mapItem(x,p))})}
  if(action==="detail"){const vodId=u.searchParams.get("id");if(!/^\d+$/.test(vodId||""))return json({error:"invalid_video_id"},400);const d=await fetchJson(p.baseUrl+"?ac=detail&ids="+encodeURIComponent(vodId));const x=(d.list||[])[0];if(!x)return json({error:"not_found"},404);return json({item:mapItem(x,p),description:x.vod_content||x.vod_blurb||"",sources:p.rightsVerified?parsePlayback(x):[],episodes:p.rightsVerified?parsePlayback(x):[],playbackEnabled:!!p.rightsVerified})}
  if(action==="health"){const d=await fetchJson(p.baseUrl+"?ac=list");return json({ok:true,provider:p.id,categories:(d.class||[]).length})}
  return json({error:"unknown_action"},400);
 }catch(e){return json({error:"provider_unavailable",provider:p.id,message:String(e.message||e)},502)}
}
