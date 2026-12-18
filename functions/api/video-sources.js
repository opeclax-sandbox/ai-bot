const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","access-control-allow-origin":"*","access-control-allow-methods":"GET, POST, PATCH, OPTIONS","access-control-allow-headers":"authorization, content-type"}});
const uuid=()=>crypto.randomUUID();
const blocked=/(强奸|诱奸|轮奸|迷奸|被迫|强迫|偷拍|偷录|隐秘拍摄|未成年|幼女|儿童|萝莉|乱伦|incest|rape|forced|non[- ]?consensual|hidden camera|secretly recorded|underage|minor)/i;
const providers=new Set(["hxx","hcclip","clipviet","kinostream"]);
const https=(v)=>typeof v==="string"&&/^https:\/\//i.test(v);
async function isAdmin(request,env){
 const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 return Boolean(env.ADMIN_TOKEN&&token&&token===env.ADMIN_TOKEN);
}
const actor=(env)=>String(env.ADMIN_ACTOR_ID||"preview-admin");
function eventStatement(env,sourceId,actorId,type,before,after,reason){
 return env.DB.prepare("INSERT INTO video_source_events (id,source_id,actor_id,event_type,before_json,after_json,reason) VALUES (?,?,?,?,?,?,?)")
 .bind(uuid(),sourceId,actorId,type,before?JSON.stringify(before):null,after?JSON.stringify(after):null,reason||null);
}
async function event(...args){
 await eventStatement(...args).run();
}
// Verification timestamps have second precision; prefer the last insert on a tie.
const latestVerifiedRightsId=(sourceIdSql)=>`
 SELECT id FROM video_rights WHERE source_id=${sourceIdSql} AND rights_status='verified'
 ORDER BY verified_at DESC, rowid DESC LIMIT 1
`;
async function rightsEligible(env,sourceId){
 const row=await env.DB.prepare(`SELECT * FROM video_rights WHERE id=(${latestVerifiedRightsId("?")})`).bind(sourceId).first();
 if(!row)return false;
 return Number(row.distribution_rights_verified)===1&&Number(row.age_verified)===1&&Number(row.consent_verified)===1
  &&Boolean(row.distribution_evidence_ref)&&Boolean(row.age_evidence_ref)&&Boolean(row.consent_evidence_ref)
  &&Boolean(row.verified_by)&&Boolean(row.verified_at)&&Date.parse(row.valid_until)>Date.now();
}
function unsafe(row){return blocked.test([row.title,row.description,row.category].filter(Boolean).join(" "));}
async function importSources(request,env,who){
 let body;try{body=await request.json();}catch{return json({error:"invalid_json"},400);}
 const provider=String(body.provider||"");
 if(!providers.has(provider)||!Array.isArray(body.records)||body.records.length>500)return json({error:"invalid_provider_or_records"},400);
 const inserted=[];
 let duplicates=0;
 const result=()=>({inserted:inserted.length,duplicate_or_invalid:duplicates,source_ids:inserted});
 for(const item of body.records){
  if(!item||typeof item.title!=="string"||!item.title.trim())continue;
  const stream=typeof item.stream_url==="string"?item.stream_url:typeof item.streamUrl==="string"?item.streamUrl:null;
  const source=typeof item.source_url==="string"?item.source_url:stream;
  if(stream&&!https(stream))continue;
  if(source&&!https(source))continue;
  if(unsafe(item))continue;
  const id=uuid(),external=String(item.external_id||item.id||"").slice(0,255)||null;
  try{
   const sourceInsert=env.DB.prepare("INSERT INTO video_sources (id,provider,external_id,canonical_asset_id,title,description,category,thumbnail_url,source_url,stream_url,stream_type,metadata_json,status,imported_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'pending_review',?)")
    .bind(id,provider,external,String(item.canonical_asset_id||"").slice(0,255)||null,item.title.trim().slice(0,500),String(item.description||"").slice(0,5000)||null,String(item.category||"").slice(0,200)||null,https(item.thumbnail_url)?item.thumbnail_url:null,source,stream,String(item.stream_type||"").slice(0,40)||null,JSON.stringify(item.metadata||{}).slice(0,20000),who);
   const auditInsert=eventStatement(env,id,who,"import",null,{provider,external_id:external,title:item.title.trim(),status:"pending_review"},"Imported to centralized review queue");
   await env.DB.batch([sourceInsert,auditInsert]);
   inserted.push(id);
  }catch(e){
   const duplicate=/UNIQUE constraint failed: video_sources\.provider, video_sources\.external_id(?=$|:)/;
   if(duplicate.test(e?.message)||duplicate.test(e?.cause?.message)){
    duplicates++;
    continue;
   }
   return json({ok:false,error:"source_import_failed",...result()},500);
  }
 }
 return json({ok:true,...result()},201);
}
export async function handleVideoSources({request,env}){
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET, POST, PATCH, OPTIONS","access-control-allow-headers":"authorization, content-type","access-control-max-age":"86400"}});
 const url=new URL(request.url),path=url.pathname;
 if(!env.DB)return json({error:"database_unavailable"},503);
 if(path==="/api/video-catalog"&&request.method==="GET"){
  const rows=await env.DB.prepare(`
   SELECT s.id,s.provider,s.external_id,s.title,s.description,s.category,s.thumbnail_url,s.stream_type
   FROM video_sources s
   JOIN video_rights r ON r.id=(${latestVerifiedRightsId("s.id")})
   WHERE s.status='approved' AND r.distribution_rights_verified=1 AND r.age_verified=1 AND r.consent_verified=1
     AND r.distribution_evidence_ref IS NOT NULL AND r.age_evidence_ref IS NOT NULL AND r.consent_evidence_ref IS NOT NULL
     AND r.verified_by IS NOT NULL AND r.verified_at IS NOT NULL AND julianday(r.valid_until) > julianday('now')
   ORDER BY s.updated_at DESC LIMIT 200
  `).all();
  return json({items:(rows.results||[]).filter(row=>!unsafe(row))});
 }
 if(path.startsWith("/api/video-sources/")&&path.endsWith("/playback")&&request.method==="GET"){
  const id=decodeURIComponent(path.split("/")[3]||"");
  const row=await env.DB.prepare("SELECT id,provider,title,description,category,stream_url,stream_type,status FROM video_sources WHERE id=?").bind(id).first();
  if(!row||row.status!=="approved"||unsafe(row)||!await rightsEligible(env,id))return json({error:"playback_locked"},423);
  if(!https(row.stream_url))return json({error:"playback_url_unavailable"},404);
  return json({id:row.id,provider:row.provider,title:row.title,stream_url:row.stream_url,stream_type:row.stream_type});
 }
 if(!path.startsWith("/api/admin/video-sources"))return json({error:"not_found"},404);
 if(!await isAdmin(request,env))return json({error:"unauthorized"},401);
 const who=actor(env);
 if(path==="/api/admin/video-sources/review-bulk"&&request.method==="POST"){
  let body;try{body=await request.json();}catch{return json({error:"invalid_json"},400);}
  const action=String(body.action||""),reason=String(body.reason||"").trim();
  const ids=Array.isArray(body.source_ids)?[...new Set(body.source_ids.filter(x=>typeof x==="string"&&x.length>0))]:[];
  if(!["approve","reject"].includes(action)||!reason||reason.length>1000||!ids.length||ids.length>50)
   return json({error:"action_reason_and_1_to_50_source_ids_required"},400);
  const placeholders=ids.map(()=>"?").join(",");
  const rows=await env.DB.prepare("SELECT * FROM video_sources WHERE id IN ("+placeholders+")").bind(...ids).all();
  const byId=new Map((rows.results||[]).map(row=>[row.id,row]));
  const missing=ids.filter(id=>!byId.has(id));
  const notPending=ids.filter(id=>byId.has(id)&&byId.get(id).status!=="pending_review");
  const ineligible=[];
  if(action==="approve"){
   for(const id of ids){
    const row=byId.get(id);
    if(row&&(unsafe(row)||!await rightsEligible(env,id)))ineligible.push(id);
   }
  }
  if(missing.length||notPending.length||ineligible.length)
   return json({ok:false,error:"bulk_review_precheck_failed",applied:0,missing,not_pending:notPending,ineligible},409);
  const statements=[];
  for(const sourceId of ids){
   const source=byId.get(sourceId),next=action==="approve"?"approved":"rejected";
   statements.push(env.DB.prepare("INSERT INTO video_source_reviews (id,source_id,reviewer_id,action,reason,previous_status,new_status) VALUES (?,?,?,?,?,?,?)")
    .bind(uuid(),sourceId,who,action,reason,source.status,next));
   statements.push(env.DB.prepare("UPDATE video_sources SET status=?,updated_at=datetime('now') WHERE id=? AND status='pending_review'").bind(next,sourceId));
   statements.push(eventStatement(env,sourceId,who,action,source,{status:next},reason));
  }
  await env.DB.batch(statements);
  return json({ok:true,action,applied:ids.length,source_ids:ids,status:action==="approve"?"approved":"rejected"});
 }
 if(path==="/api/admin/video-sources"&&request.method==="GET"){
  const status=url.searchParams.get("status"),provider=url.searchParams.get("provider");
  const where=[],bind=[];
  if(status){where.push("status=?");bind.push(status);}
  if(provider){if(!providers.has(provider))return json({error:"invalid_provider"},400);where.push("provider=?");bind.push(provider);}
  const sql="SELECT * FROM video_sources"+(where.length?" WHERE "+where.join(" AND "):"")+" ORDER BY created_at DESC LIMIT 500";
  const rows=await env.DB.prepare(sql).bind(...bind).all();
  return json({items:rows.results||[]});
 }
 if(path==="/api/admin/video-sources/import"&&request.method==="POST")return importSources(request,env,who);
 const match=path.match(/^\/api\/admin\/video-sources\/([^/]+)(?:\/(review|rights))?$/);
 if(!match)return json({error:"not_found"},404);
 const sourceId=decodeURIComponent(match[1]),operation=match[2]||"source";
 const source=await env.DB.prepare("SELECT * FROM video_sources WHERE id=?").bind(sourceId).first();
 if(!source)return json({error:"not_found"},404);
 if(operation==="source"&&request.method==="PATCH"){
  let body;try{body=await request.json();}catch{return json({error:"invalid_json"},400);}
  const title=body.title===undefined?source.title:String(body.title).trim();
  const sourceUrl=body.source_url===undefined?source.source_url:body.source_url;
  const streamUrl=body.stream_url===undefined?source.stream_url:body.stream_url;
  const thumbnail=body.thumbnail_url===undefined?source.thumbnail_url:body.thumbnail_url;
  if(!title||title.length>500||(sourceUrl&&!https(sourceUrl))||(streamUrl&&!https(streamUrl))||(thumbnail&&!https(thumbnail)))return json({error:"invalid_source_fields"},400);
  const description=body.description===undefined?source.description:String(body.description).slice(0,5000);
  const category=body.category===undefined?source.category:String(body.category).slice(0,200);
  const streamType=body.stream_type===undefined?source.stream_type:String(body.stream_type).slice(0,40);
  const metadata=body.metadata===undefined?source.metadata_json:JSON.stringify(body.metadata).slice(0,20000);
  const after={title,description,category,source_url:sourceUrl,stream_url:streamUrl,thumbnail_url:thumbnail,stream_type:streamType,metadata_json:metadata};
  if(unsafe(after))return json({error:"unsafe_metadata_blocked"},423);
  await env.DB.prepare("UPDATE video_sources SET title=?,description=?,category=?,source_url=?,stream_url=?,thumbnail_url=?,stream_type=?,metadata_json=?,updated_at=datetime('now') WHERE id=?")
   .bind(title,description,category,sourceUrl,streamUrl,thumbnail,streamType,metadata,sourceId).run();
  await event(env,sourceId,who,"update",source,after,String(body.reason||"Source metadata updated"));
  return json({ok:true,id:sourceId,updated:true});
 }
 let body;try{body=await request.json();}catch{return json({error:"invalid_json"},400);}
 if(operation==="review"&&request.method==="PATCH"){
  const action=String(body.action||""),reason=String(body.reason||"").trim();
  if(!["approve","reject","request_changes","block"].includes(action)||!reason)return json({error:"action_and_reason_required"},400);
  if(action==="approve"&&(unsafe(source)||!await rightsEligible(env,sourceId)))return json({error:"rights_or_safety_evidence_incomplete"},423);
  const next=action==="approve"?"approved":action==="reject"?"rejected":action==="block"?"blocked":"pending_review";
  await env.DB.prepare("INSERT INTO video_source_reviews (id,source_id,reviewer_id,action,reason,previous_status,new_status) VALUES (?,?,?,?,?,?,?)")
   .bind(uuid(),sourceId,who,action,reason,source.status,next).run();
  await env.DB.prepare("UPDATE video_sources SET status=?,updated_at=datetime('now') WHERE id=?").bind(next,sourceId).run();
  await event(env,sourceId,who,action,source,{status:next},reason);
  return json({ok:true,id:sourceId,status:next});
 }
 if(operation==="rights"&&request.method==="PATCH"){
  const valid=body.distribution_rights_verified===true&&body.age_verified===true&&body.consent_verified===true
   &&typeof body.distribution_evidence_ref==="string"&&body.distribution_evidence_ref.trim()
   &&typeof body.age_evidence_ref==="string"&&body.age_evidence_ref.trim()
   &&typeof body.consent_evidence_ref==="string"&&body.consent_evidence_ref.trim()
   &&typeof body.valid_until==="string"&&Date.parse(body.valid_until)>Date.now();
  if(!valid)return json({error:"complete_rights_evidence_required"},400);
  const rid=uuid();
  await env.DB.prepare("INSERT INTO video_rights (id,source_id,rights_status,distribution_rights_verified,age_verified,consent_verified,distribution_evidence_ref,age_evidence_ref,consent_evidence_ref,evidence_notes,verified_by,verified_at,valid_until) VALUES (?,?,'verified',1,1,1,?,?,?,?,?,datetime('now'),?)")
   .bind(rid,sourceId,body.distribution_evidence_ref.trim(),body.age_evidence_ref.trim(),body.consent_evidence_ref.trim(),String(body.evidence_notes||"").slice(0,3000),who,new Date(body.valid_until).toISOString()).run();
  await event(env,sourceId,who,"rights_verified",null,{rights_id:rid,valid_until:body.valid_until},"Rights evidence verified by admin");
  return json({ok:true,rights_id:rid,rights_status:"verified"});
 }
 return json({error:"method_not_allowed"},405);
}
