const test=require('node:test')
const assert=require('node:assert/strict')
const {bindVolume}=require('../ui/volume')
function player(data){
 const video=new EventTarget(),slider=new EventTarget(),output={}
 const storage={getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=v}
 bindVolume(video,slider,output,storage)
 return {video,slider,output}
}
test('首次音量为 20%，无效设置也使用默认值',()=>{
 for(const v of [null,'',' ', 'NaN', '-1','1.5']){
  const {video,slider,output}=player({playerVolume:v})
  assert.equal(video.volume,0.2)
  assert.equal(slider.value,'20')
  assert.equal(output.textContent,'20%')
 }
})
test('拖动滑块后恢复音量，播放器原生调节可同步并记住零音量',()=>{
 const data={}
 const {video,slider,output}=player(data)
 slider.value='43'
 slider.dispatchEvent(new Event('input'))
 assert.equal(player(data).video.volume,0.43)
 video.volume=0
 video.dispatchEvent(new Event('volumechange'))
 assert.equal(output.textContent,'0%')
 assert.equal(player(data).video.volume,0)
})
