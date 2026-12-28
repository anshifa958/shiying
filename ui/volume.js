'use strict'
// Bind only the main player. Background line probes create their own muted videos.
function bindVolume(video,slider,output,storage){
 const stored=storage.getItem('playerVolume')
 const saved=Number(stored)
 video.volume=stored?.trim()&&Number.isFinite(saved)&&saved>=0&&saved<=1?saved:0.2
 function sync(){
  const percent=Math.round(video.volume*100)
  slider.value=String(percent)
  slider.style?.setProperty('--level',percent+'%')
  output.textContent=video.muted?'静音':percent+'%'
 }
 function remember(){
  sync()
  storage.setItem('playerVolume',String(video.volume))
 }
 slider.addEventListener('input',()=>{
  video.volume=Number(slider.value)/100
  video.muted=false
  remember()
 })
 video.addEventListener('volumechange',remember)
 sync()
}
if(typeof module!=='undefined')module.exports={bindVolume}
