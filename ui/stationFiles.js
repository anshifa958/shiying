function stationKey(prefix){
 const u=http(prefix)
 return u?.protocol==='https:'?u.href:''
}
// The host supplies JSON text, never executable scripts. Ignore broken files individually.
const stationDisk=globalThis.stationFiles??(globalThis.Native?.stationFiles?
 JSON.parse(globalThis.Native.stationFiles()):{builtins:[]})
const stationWarnings=[]
const fileBacked=Array.isArray(stationDisk.custom)
const stationDecoders=new Map([
 ['lxPage',readLXPage],['lxResult',readLXResult],['937Result',read937Result],
 ['resourceId',readResourceId],['resourceList',readResourceList],['smartPage',readSmartPage],
 ['media',value=>value]
])
const customTypes=['json','auto','probe','rule','lx','937','smart','html','resource']
function customStation(s){
 const type=s.kind||s.type
 if(!customTypes.includes(type))throw Error('不支持此解析类型，请检查 type 字段。')
 if(type==='rule')checkRule(s.rule,s.prefix)
 return {name:s.name.trim(),prefix:s.prefix,type,...(type==='rule'?{rule:s.rule}:{})}
}
function checkStationAddress(prefix){
 if(typeof prefix!=='string'||!/^https:\/\/[^/?#\\]+/i.test(prefix)||/[\s#\\]/.test(prefix)||
    /^https:\/\/[^/?]*[{}]/i.test(prefix)||!stationKey(prefix))
  throw Error('请输入固定域名的 HTTPS 地址，不能包含空格或片段。')
}
// Validate pasted documents before assigning a local file ID. Keep legacy disk loading independent.
function parseStationDocument(text){
 let s
 try{s=JSON.parse(text.trim())}catch{throw Error('JSON 格式有误，请检查引号和逗号。')}
 if(!s||typeof s!=='object'||Array.isArray(s))throw Error('请粘贴一个站点的 JSON 对象。')
 if(typeof s.name!=='string'||!s.name.trim())throw Error('请填写站点名称 name。')
 checkStationAddress(s.prefix)
 if(s.kind!==undefined&&s.type!==undefined&&s.kind!==s.type)throw Error('kind 与 type 不一致。')
 const item=customStation(s)
 if(item.type!=='rule'){
  if(s.rule!==undefined)throw Error('包含 rule 的站点请使用 type 为 rule。')
  if(/[{}]/.test(item.prefix.replace('{url}','')))throw Error('此类型只支持一个 {url} 占位符。')
 }
 if(new TextEncoder().encode(stationText(item)).length>262144)throw Error('站点 JSON 不能超过 256 KiB。')
 return item
}
function readStationFiles(files,builtin){
 const result=[],keys=new Set()
 for(const file of files){
  try{
   if(!/^[a-zA-Z0-9_-]{1,80}$/.test(file.id))throw Error('文件名无效')
   const s=JSON.parse(file.text.replace(/^\uFEFF/,''))
   const key=stationKey(s.prefix)
   if(!key||typeof s.name!=='string'||!s.name.trim()||keys.has(key))throw Error('无效或重复的站点')
   const kind=s.kind||s.type
   if(builtin){
    if(kind==='rule')checkRule(s.rule,s.prefix)
    if(!resolverPlugins.has(kind))throw Error('未知请求流程')
    const after={},before={}
    for(const [step,decoder] of Object.entries(s.after||{})){
     if(!/^[a-z]+$/.test(step)||!stationDecoders.has(decoder))throw Error('未知后处理')
     after[step]=stationDecoders.get(decoder)
    }
    for(const [step,overrides] of Object.entries(s.before||{})){
     if(!/^[a-z]+$/.test(step)||!overrides||typeof overrides!=='object')throw Error('请求配置无效')
     before[step]=input=>({...input,...overrides})
    }
    result.push({name:s.name,prefix:s.prefix,kind,after,before,rule:s.rule})
   }else{
    result.push({id:file.id,...customStation(s)})
   }
   keys.add(key)
  }catch{stationWarnings.push(file.id+'.json')}
 }
 return result
}
const diskCustom=fileBacked?readStationFiles(stationDisk.custom,false):[]
const sources=readStationFiles(stationDisk.builtins,true)
// An upgrade may add a preset with the same endpoint as an existing custom file.
// The user-owned station wins. Leave the new preset on disk for future launches.
function preferExisting(custom){
 const keys=new Set(custom.map(c=>stationKey(c?.prefix)))
 for(let i=sources.length-1;i>=0;i--){
  if(keys.has(stationKey(sources[i].prefix)))sources.splice(i,1)
 }
}
preferExisting(diskCustom)
function startStations(defaults,saved){
 if(!fileBacked)return loadStations({...defaults,...saved})
 const order=new Map((saved.stationIds||[]).map((id,i)=>[id,i]))
 const custom=diskCustom.slice().sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity))
 if(!saved.stationIds&&Array.isArray(saved.custom)){
  preferExisting(saved.custom)
  presets.splice(0,presets.length,...sources.map(s=>s.prefix))
  custom.push(...saved.custom)
 }
 // Never recreate a missing or damaged default preset as a generic JSON station.
 const prefix=saved.prefix??(presets.includes(defaults.prefix)?defaults.prefix:presets[0]||'')
 const c=loadStations({...defaults,...saved,prefix,custom})
 // Only files actually loaded into the editor are eligible for deletion.
 const managed=new Set(c.custom.map(e=>e.id))
 for(let i=diskCustom.length-1;i>=0;i--)if(!managed.has(diskCustom[i].id))diskCustom.splice(i,1)
 return c
}
function stationText(entry){
 const {name,prefix,type,rule}=entry
 return JSON.stringify({name,prefix,type,rule},null,2)+'\n'
}
function stationChanges(entries){
 const old=new Map(diskCustom.map(entry=>[entry.id,stationText(entry)]))
 const put=[]
 for(const entry of entries){
  if(!entry.id)entry.id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
  const text=stationText(entry)
  if(old.get(entry.id)!==text)put.push({id:entry.id,text})
  old.delete(entry.id)
 }
 return {put,remove:[...old.keys()]}
}
async function saveStationConfig(next){
 if(!fileBacked){localStorage.setItem('config',JSON.stringify(next));return}
 const changes=stationChanges(next.custom)
 if(changes.put.length||changes.remove.length){
  await new Promise((resolve,reject)=>{
   const id=++serial
   const timer=setTimeout(()=>{apiCalls.delete(id);reject(Error('写入超时'))},15000)
   apiCalls.set(id,{raw:true,resolve,reject,cleanup:()=>clearTimeout(timer)})
   send('saveStations','',JSON.stringify(changes),id)
  })
 }
 diskCustom.splice(0,diskCustom.length,...JSON.parse(JSON.stringify(next.custom)))
 const {custom,...settings}=next
 settings.stationIds=custom.map(entry=>entry.id)
 localStorage.setItem('config',JSON.stringify(settings))
}
