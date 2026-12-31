const fs=require('node:fs'),path=require('node:path')
const dir=path.join(__dirname,'../ui/stations')
const builtins=fs.readdirSync(dir).filter(file=>file.endsWith('.json')).sort()
 .map(file=>({id:file.slice(0,-5),text:fs.readFileSync(path.join(dir,file),'utf8')}))
module.exports='globalThis.stationFiles='+JSON.stringify({builtins})+';\n'
