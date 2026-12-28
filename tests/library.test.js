const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const code=['core','catalog','library'].map(f=>fs.readFileSync(require.resolve('../ui/'+f),'utf8')).join('\n')
function makeLibrary(request){
 return vm.runInNewContext(code+'\n;({libraryUrl,channelNames,qqLibrary,iqLibrary,biliLibrary,clean})',
  {URL,URLSearchParams,request,sessionId:'test'})
}
test('四平台共 17 个片库，番剧和国创有各自的索引地址',()=>{
 const {libraryUrl,channelNames}=makeLibrary()
 const urls=[0,1,2,3].flatMap(site=>channelNames(site).map((_,c)=>libraryUrl(site,c)))
 assert.equal(new Set(urls).size,17)
 assert.deepEqual(urls.slice(0,4).map(x=>new URL(x).searchParams.get('channel_id')),['100113','100173','100109','100119'])
 assert.deepEqual(urls.slice(12).map(x=>new URL(x).pathname.split('/')[1]),['anime','guochuang','variety','movie','tv'])
 const yk=new URL(libraryUrl(2,0,{tags:'悬疑',main_area:'中国内地',year:2025}))
 assert.equal(yk.searchParams.get('filter'),'type_电视剧_tags_悬疑_mainArea_中国内地_year_2025')
})
test('腾讯翻页带回原始游标和组合条件，综艺用横版海报',async()=>{
 const requests=[],cursor={page_num:2}
 const {qqLibrary,clean}=makeLibrary((_,payload)=>{
  requests.push(payload)
  return {data:{has_next_page:requests.length===1,page_context:cursor,modules:{normal:{cards:[{children_list:{
   poster_card:{cards:[{params:{title:'剧集',cid:'aa',new_pic_hz:'h',new_pic_vt:'v'}}]}
  }}]}}}}
 })
 const q={itype:'14',iyear:'2025'}
 const first=await qqLibrary(2,q)
 assert.equal(first.items[0].img,'h')
 const second=await qqLibrary(2,q,first.next)
 assert.equal(requests[1].page_context,cursor)
 assert.equal(requests[1].page_params.filter_params,'sort=75&itype=14&iyear=2025')
 assert.equal(second.next,null)
 assert.equal(clean([...first.items,...second.items]).length,1)
})
test('爱奇艺保留类型地区和免费条件，翻页参数递增',async()=>{
 const {iqLibrary}=makeLibrary(url=>{
  if(url.includes('videolib/tag'))return []
  const q=new URL(url).searchParams
  assert.equal(q.get('smart_tag'),'悬疑,美国')
  assert.equal(q.get('is_purchase'),'0')
  assert.equal(q.get('page_id'),'2')
  return {data:{list:[],has_next:1}}
 })
 assert.equal((await iqLibrary(0,{genre:'悬疑',region:'美国',is_purchase:'0'},2)).next,3)
})
test('B站使用当前频道排序，翻到末页停止',async()=>{
 const {biliLibrary}=makeLibrary(url=>{
  if(url.includes('condition'))return {data:{order:[{name:'更新',field:'0'}],filter:[]}}
  const q=new URL(url).searchParams
  assert.equal(q.get('season_type'),'4')
  assert.equal(q.get('order'),'0')
  assert.equal(q.get('page'),'3')
  return {data:{list:[],has_next:0}}
 })
 assert.equal((await biliLibrary(1,{},3)).next,null)
})
