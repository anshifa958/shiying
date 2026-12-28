const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const code=['core','catalog','search'].map(f=>fs.readFileSync(require.resolve('../ui/'+f),'utf8')).join('\n')
function search(request,document){
 return vm.runInNewContext(code+'\n;searchSource',{URL,request,document})
}

test('腾讯保留匹配的专辑，排除同分类单条视频、未上映预告和无关推荐',async()=>{
 const album=(id,changes={})=>({videoInfo:{
  title:'<em>测试</em>剧',typeName:'电视剧',coverDoc:{timeLong:2400},imgUrl:'poster',
  playSites:[{enName:'qq',episodeInfoList:[{url:'https://v.qq.com/x/cover/'+id+'/ep.html'}]}],
  ...changes
 }})
 const data={normalList:{itemList:[album('clip',{videoDoc:{},coverDoc:null})]},
  areaBoxList:[{itemList:[
   {nestedDocs:[album('series'),album('trailer',{coverDoc:{timeLong:0}})]},
   album('extras',{title:'测试剧花絮'}),album('other',{title:'另一部剧'}),
   album('doc',{typeName:'纪录片'}),album('series')
  ]}]}
 const list=await search(()=>({data}))(0,'测试')
 assert.equal(list.length,1)
 assert.equal(list[0].url,'https://v.qq.com/x/cover/series/ep.html')
})

test('爱奇艺按频道及落地页过滤，跨站结果也不允许普通投稿',async()=>{
 const album=(id,changes={})=>({title:'测试',channel:'综艺,6',img:'poster',
  pageUrl:'https://www.iqiyi.com/v_'+id+'.html',...changes})
 const redirect=url=>'https://www.iqiyi.com/common/redirect.html?url='+encodeURIComponent(url)
 const data={templates:[{albumInfo:album(1),intentAlbumInfos:[
  album(2,{channel:'片花,10'}),album(3,{uploader:'用户'}),album(4,{btnText:'预约'}),
  album(5,{pageUrl:redirect('https://www.bilibili.com/video/BVabc')}),
  album(6,{pageUrl:redirect('https://v.youku.com/v_show/id_Xabc.html')}),
  album(7,{channel:'教育,12'}),album(8,{isMiniDrama:true}),album(9,{title:'测试·预告片'})
 ]}]}
 const list=await search(()=>({data}))(1,'测试')
 assert.deepEqual(Array.from(list,x=>x.url),['https://www.iqiyi.com/v_1.html','https://v.youku.com/v_show/id_Xabc.html'])
})

test('优酷回退到片库时只用作品 ID，不使用预览视频 ID',async()=>{
 const show=(id,changes={})=>({title:'测试',img:'poster',action_type:'JUMP_TO_SHOW',
  action_value:id,lbTexts:'影',previewInfo:{videoId:'preview'},...changes})
 const itemList=[show('full'),show('kids',{lbTexts:'少儿'}),show('missing',{action_value:null}),
  show('soon',{mark:{text:'预约'}}),show('other',{title:'其他电影'})]
 const data={moduleList:[{components:[{itemList}]}]}
 const document={createElement:()=>({content:{querySelectorAll:()=>[]}})}
 const list=await search(async url=>url.includes('webhome')?'window.__INITIAL_DATA__='+JSON.stringify(data)+';</script>':'',document)(2,'测试')
 assert.deepEqual(Array.from(list,x=>x.url),['https://v.youku.com/video?s=full'])
})

test('哔哩哔哩只保留正片作品卡，排除投稿、纪录片、预约和无分类卡',async()=>{
 const card=(type,link,badge='')=>({querySelector(selector){
  if(selector.startsWith('a['))return {getAttribute:()=>link,title:'测试'}
  if(selector==='img')return {getAttribute:()=>'poster'}
  if(selector==='.media-card-content-head-title-tag')return {textContent:type}
  if(selector==='.media-card-image-tag')return {textContent:badge}
 }})
 const link='//www.bilibili.com/bangumi/play/ss'
 const cards=[card('国创',link+1),card('番剧',link+2),card('纪录片',link+3),
  card('电影','//www.bilibili.com/video/BVabc'),card('电影',link+4,'预约'),card('',link+5)]
 const document={createElement:()=>({content:{querySelectorAll:()=>cards}})}
 const list=await search(async()=>'',document)(3,'测试')
 assert.deepEqual(Array.from(list,x=>x.tag),['国创','番剧'])
})
