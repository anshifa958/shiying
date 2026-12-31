param([switch]$Android,[switch]$Smoke,[switch]$Stage,[switch]$AssetsOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
function Get-PackageFile($url,$file,$hash) {
 if(!(Test-Path $file)){
  $curl=(Get-Command curl -CommandType Application | Select-Object -First 1).Source
  & $curl -fsSL --retry 3 $url -o $file
  if($LASTEXITCODE){throw "Download failed: $file"}
 }
 if ((Get-FileHash $file).Hash -ne $hash){throw "Invalid package $file"}
}
New-Item -ItemType Directory -Force .work | Out-Null
Get-PackageFile 'https://registry.npmjs.org/hls.js/-/hls.js-1.6.13.tgz' '.work/hls.tgz' '5678B229D049CAAA1E2246270D7B5223E387232B43EB4D70DF0E8BE5EFF1C17A'
tar -xf .work/hls.tgz -C .work package/dist/hls.min.js package/LICENSE
if($LASTEXITCODE){throw 'HLS extraction failed'}
Copy-Item .work/package/dist/hls.min.js ui/
Copy-Item .work/package/LICENSE ui/hls.LICENSE.txt
if ($AssetsOnly){return}
New-Item -ItemType Directory -Force dist,dist\ShiYing,dist\ShiYing\ui | Out-Null
if ($Android){
 if(!$env:JAVA_HOME){$env:JAVA_HOME=(Get-ChildItem D:\scripts\Toolchains\JDK21 -Directory | Select-Object -First 1).FullName}
 if(!$env:ANDROID_HOME){$env:ANDROID_HOME='D:\scripts\AndroidSDK'}
 Push-Location android
 try { .\gradlew.bat :app:assembleDebug --console=plain; if($LASTEXITCODE){throw 'Gradle failed'} }finally{Pop-Location}
 Copy-Item android\app\build\outputs\apk\debug\app-debug.apk dist\ShiYing.apk
 return
}
Get-PackageFile 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' '.work/webview.zip' 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
if(!(Test-Path .work/webview/lib/net462)){Expand-Archive .work/webview.zip .work/webview -Force}
$dest=if($Smoke){'.work\smoke'}elseif($Stage){'.work\win-stage'}else{'dist\ShiYing'}
New-Item -ItemType Directory -Force "$dest\ui" | Out-Null
Get-ChildItem -File ui | Copy-Item -Destination "$dest\ui"
New-Item -ItemType Directory -Force "$dest\ui\stations" | Out-Null
Copy-Item ui\stations\*.json "$dest\ui\stations"
Copy-Item .work\webview\runtimes\win-x64\native\WebView2Loader.dll,.work\webview\LICENSE.txt,.work\webview\NOTICE.txt $dest
$lib='.work\webview\lib\net462\Microsoft.Web.WebView2'
Copy-Item "$lib.Core.dll","$lib.WinForms.dll" $dest
$extra=@('/win32icon:windows\ShiYing.ico')
if($Smoke){$extra+='/define:TEST'}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ /out:$dest\ShiYing.exe /r:System.Net.Http.dll /r:System.Web.Extensions.dll /r:$lib.Core.dll /r:$lib.WinForms.dll @extra windows\App.cs windows\StationStore.cs
if($LASTEXITCODE){throw 'C# build failed'}
if(!$Smoke){
 # The live folder may contain a private WebView profile. Only ship build inputs.
 Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
 $zipPath=Join-Path $PSScriptRoot 'dist\ShiYing-Windows-x64.zip'
 $tempZip=Join-Path $PSScriptRoot ('.work\'+[Guid]::NewGuid().ToString()+'.zip')
 $zip=[IO.Compression.ZipFile]::Open($tempZip,[IO.Compression.ZipArchiveMode]::Create)
 try {
  $files=@('ShiYing.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt')
  $files+=Get-ChildItem -File ui | ForEach-Object { 'ui/'+$_.Name }
  $files+=Get-ChildItem -File ui/stations -Filter *.json | ForEach-Object { 'ui/stations/'+$_.Name }
  foreach($file in $files){
   $item=Join-Path $PSScriptRoot "$dest/$file"
   [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$item,"ShiYing/$file")
  }
 }finally{$zip.Dispose()}
 Move-Item -LiteralPath $tempZip -Destination $zipPath -Force
}
