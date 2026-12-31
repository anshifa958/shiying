// Declarative single-request adapter. No code, arbitrary headers or dynamic hosts.
// Shared definitions are read-only. A custom decoder is stored inline on one station.
const sharedResponses=new Map([
 ['json',{label:'共用 · JSON 常见字段',template:{stream:['stream_url','url','play_url','playUrl','data.url','data.stream_url','data']}}],
 ['text',{label:'共用 · 纯文本直链',template:{format:'text',stream:'$',transforms:['trim']}}],
 ['encoded',{label:'共用 · Base64 编码的 data.url',template:{stream:'data.url',transforms:['trim','base64']}}]
])
function responseFor(rule){
 const ref=rule.after
 return typeof ref==='string'?sharedResponses.get(ref)?.template:ref
}
const ruleTransforms=new Map([
 ['trim',s=>s.trim()],
 ['base64',s=>atob(s)],
 ['decodeURIComponent',s=>decodeURIComponent(s)]
])
function rulePath(obj,path){
 if(path==='$')return obj
 for(const key of path.split('.')){
  if(obj==null||!Object.prototype.hasOwnProperty.call(obj,key))return
  obj=obj[key]
 }
 return obj
}
function checkRule(rule,prefix){
 function object(value,keys){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('规则需要 JSON 对象')
  for(const k of Object.keys(value))if(!keys.includes(k))throw Error('规则未知字段 '+k)
 }
 function path(value){
  if(typeof value!=='string'||!/^(\$|[\w-]+(\.[\w-]+)*)$/.test(value))throw Error('规则字段路径无效')
 }
 object(rule,['version','method','body','after'])
 const spec=responseFor(rule)
 object(spec,['format','success','stream','title','episode','transforms'])
 if(rule.version!==1)throw Error('规则版本应为 1')
 const {method='GET',body}=rule
 const {format='json',success,transforms=[]}=spec
 if(!['GET','POST'].includes(method)||!['json','text'].includes(format))throw Error('规则方法或格式无效')
 if(!stationKey(prefix)||/[\s#]/.test(prefix)||/^https:\/\/[^/?]*[{}]/i.test(prefix))throw Error('规则需要固定的 HTTPS 域名')
 if(method==='POST'){
  if(!body||typeof body!=='object'||Array.isArray(body)||/[{}]/.test(prefix))throw Error('规则 POST 需要固定地址和 JSON 对象 body')
 }else if(body!==undefined)throw Error('规则 GET 不能设置 body')
 if(method==='GET'&&/[{}]/.test(prefix.replace(/\{(url|title|episode)\}/g,'')))throw Error('规则地址占位符无效')
 if(success!==undefined){
  object(success,['path','equals'])
  path(success.path)
  if(!['boolean','string','number'].includes(typeof success.equals))throw Error('规则缺少有效的 equals')
 }
 const paths=Array.isArray(spec.stream)?spec.stream:[spec.stream]
 if(!paths.length||paths.length>20)throw Error('规则需要 1 到 20 个候选字段')
 paths.forEach(path)
 if(spec.title!==undefined)path(spec.title)
 if(spec.episode!==undefined)path(spec.episode)
 if(format==='text'&&(spec.stream!=='$'||spec.title||spec.episode||success))throw Error('规则纯文本只支持 stream 为 $')
 if(!Array.isArray(transforms)||transforms.length>8||transforms.some(t=>!ruleTransforms.has(t)))throw Error('规则后处理无效')
 return rule
}
function ruleRequest(rule,prefix,ctx){
 const values={url:ctx.url,title:ctx.title||'',episode:ctx.ep}
 if(rule.method==='POST'){
  // Substitute complete JSON string values only. Never interpolate into JSON source.
  const post=JSON.parse(JSON.stringify(rule.body),(key,value)=>{
   const match=typeof value==='string'&&/^\{(url|title|episode)\}$/.exec(value)
   return match?values[match[1]]:value
  })
  return {url:prefix,post}
 }
 const url=prefix.includes('{')?prefix.replace(/\{(url|title|episode)\}/g,(_,k)=>encodeURIComponent(values[k])):join(prefix,ctx.url)
 if(http(url)?.origin!==http(prefix)?.origin)throw Error('规则请求域名无效')
 return {url,post:null}
}
async function resolveRule({station,ctx,sendStep}){
 const rule=checkRule(station.rule,station.prefix)
 const spec=responseFor(rule)
 if(ctx.explicit&&rule.after!=='json'&&!spec.episode)throw Error('集数不符')
 const {url,post}=ruleRequest(rule,station.prefix,ctx)
 const response=await sendStep('result',url,post,spec.format==='text')
 if(ctx.signal?.aborted)throw Error('已取消')
 return parseRuleResponse(rule,response,url,ctx)
}
function parseRuleResponse(rule,response,url,ctx={}){
 if(rule.after==='json')return {d:response,base:url}
 const spec=responseFor(rule)
 const {success}=spec
 if(success&&rulePath(response,success.path)!==success.equals)throw Error('规则成功条件未满足')
 const paths=Array.isArray(spec.stream)?spec.stream:[spec.stream]
 let target,reason='规则未找到直链字段'
 for(const path of paths){
  let value=rulePath(response,path)
  if(typeof value!=='string'||!value.trim())continue
  try{
   for(const name of spec.transforms||[])value=ruleTransforms.get(name)(value)
  }catch{reason='规则后处理失败';continue}
  reason='规则直链需要有效的 HTTPS 地址'
  if(!/^(https:\/\/|\/|\.\.?\/)/i.test(value)||/[\u0000-\u001f\\]/.test(value))continue
  try{target=http(new URL(value,url).href)}catch{continue}
  if(target?.protocol==='https:')break
 }
 if(target?.protocol!=='https:')throw Error(reason)
 const episode=spec.episode?rulePath(response,spec.episode):undefined
 if(spec.episode&&(episode==null||Number(episode)!==Number(ctx.ep))&&(ctx.knownEpisode||ctx.explicit))throw Error('集数不符')
 return {d:{stream_url:target.href,title:spec.title?rulePath(response,spec.title):undefined,selected_episode:episode}}
}
