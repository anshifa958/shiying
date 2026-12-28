(()=>{
 if(location.origin!=='https://www.youku.com')return null
 const box=document.querySelector('[class^="s_container_"]')
 if(!box)return null
 const filter=new URLSearchParams(location.search).get('filter')
 if(!box.querySelector('.video-lib-col a[href]')&&!/暂无相关|没有找到|暂无筛选/.test(box.innerText))return null
 const toggle=text=>[...box.querySelectorAll('span')].find(e=>e.textContent.trim()===text)
 const expand=!previous&&toggle('展开')
 if(expand&&!box.dataset.expanding){
  box.dataset.expanding='1'
  expand.click()
  return null
 }
 const groups=new Map()
 if(!previous)for(const el of box.querySelectorAll('a[filtertype]')){
  const key=el.getAttribute('filtertype')
  if(key==='type')continue
  const label=el.textContent.trim(),value=el.getAttribute('filtervalue')||''
  if(!groups.has(key))groups.set(key,{name:['pay_type','status_type'].includes(key)?'资费':label,key,options:[]})
  groups.get(key).options.push([value?label:'全部',value])
 }
 const items=[]
 for(const a of box.querySelectorAll('.video-lib-col a[href]')){
  const show=new URL(a.href).searchParams.get('s')
  if(!show||!/^[\w-]+$/.test(show))continue
  items.push({url:'https://v.youku.com/video?s='+show,title:a.querySelector('[class*="pack_title"]')?.textContent,
   img:a.querySelector('img')?.src,tag:a.querySelector('span[class*="lb_texts"]')?.textContent,
   badge:a.querySelector('[class*="pack_mark"] span')?.textContent})
 }
 if(!items.length&&!/暂无相关|没有找到|暂无筛选/.test(box.innerText))return null
 if(!previous)toggle('收起')?.click()
 const ended=/没有更多|到底了|已经到底|全部加载完/.test(box.innerText.slice(-32))
 if(items.length<=previous&&previous>0&&!ended){
  // A tall WebView can fit all 30 cards. Give the hidden list room to scroll.
  if(box.clientHeight&&box.scrollHeight-box.clientHeight<240&&!box.dataset.sized){
   box.style.maxHeight=Math.min(720,Math.floor(box.clientHeight*.7))+'px'
   box.dataset.sized='1'
  }
  const bottom=box.scrollHeight-box.clientHeight
  const now=Date.now()
  if(bottom>0&&box.scrollTop>=bottom-1&&now-Number(box.dataset.lastScroll||0)>5500){
   // A failed request can leave the list at the bottom. Re-arm on the next poll.
   box.scrollTop=Math.max(0,bottom-420)
  }else if(box.scrollTop<bottom-1){
   box.dataset.lastScroll=String(now)
   box.scrollTop=bottom
  }
  return {filter,pending:true}
 }
 return {filter,facets:[...groups.values()],items,next:ended||items.length%30?null:items.length}
})()
