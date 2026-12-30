# Developer-only, offline staging. Does not start a program or change Windows.
# No installed profile, registerable URI, dev switch or writable share.
#Requires -Version 7.0
[CmdletBinding()]
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9-]{3,28}$')][string]$Label)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$project=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$lab=Join-Path $project '.astra'
$product=Join-Path $lab 'desktop'
$version=(Get-Content -LiteralPath (Join-Path $project 'package.json') -Raw | ConvertFrom-Json).version
if($version -cnotmatch '^\d+\.\d+\.\d+(-[a-z]+(?:\.\d+)?)?$'){throw 'Bad candidate version'}
$zipName="Lumina-DSH-$version-Windows.zip"
$release=Join-Path $project ('evidence\ASTRA\MAIN\release-final-'+($version -replace '\.','-'))
$manifest=Get-Content -LiteralPath (Join-Path $release 'manifest.json') -Raw | ConvertFrom-Json
$zip=Join-Path $project "dist\$zipName"
$probe=Join-Path $project 'evidence\R3\MAIN\packaged-04\probe.json'
$frozen=Get-Content -LiteralPath $probe -Raw | ConvertFrom-Json
if($manifest.file -cne $zipName -or $manifest.desktop -cne '0.4.0-rc.1' -or $manifest.version -cne $version){throw 'Wrong release'}
function Assert-LuminaInput([string]$Literal) {
    $item=Get-Item -LiteralPath $Literal -Force
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected input'}
    if($item.FullName -cne [IO.Path]::GetFullPath($Literal)){throw 'Noncanonical input'}
}
foreach($dir in @($project,$lab,$product,(Join-Path $project 'dist'),$zip)){Assert-LuminaInput $dir}
if((Get-FileHash -LiteralPath $zip).Hash -ne $manifest.sha256){throw 'Wrong ZIP hash'}
$exe='DeepSeek Harness.exe'
if((Get-AuthenticodeSignature -LiteralPath (Join-Path $product $exe)).Status -ne 'Valid'){throw 'Expected valid Desktop signature'}
$fixed=@($exe,'resources\app.asar')
foreach($file in $fixed){
    if((Get-FileHash -LiteralPath (Join-Path $product $file)).Hash -ne $frozen.$file){throw 'Product is not the audited build'}
}
# Require a fresh destination. No recursive deletion or reuse of an old share.
$base=Join-Path $lab 'windows-sandbox'
[void][IO.Directory]::CreateDirectory($base)
Assert-LuminaInput $base
$stage=Join-Path $base $Label
if(Test-Path -LiteralPath $stage){throw 'Choose a new unused label'}
$inputFolder=Join-Path $stage 'read-only'
$app=Join-Path $inputFolder 'DeepSeek Harness'
[void][IO.Directory]::CreateDirectory($app)
foreach($dir in @($stage,$inputFolder,$app)){Assert-LuminaInput $dir}
$count=0
$skippedRuntimeLog=0
foreach($item in Get-ChildItem -LiteralPath $product -Recurse -Force) {
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked product entry'}
    if($item.PSIsContainer){continue}
    $rel=[IO.Path]::GetRelativePath($product,$item.FullName)
    if($rel -eq 'debug.log'){continue}
    if($rel -ceq 'resources\app.asar.unpacked\dsh\node_modules\@deepseek-ai\dsh-cua-windows\native\bin\win-x64\dsh-cua-windows.log'){
        $skippedRuntimeLog++;continue
    }
    if($rel -match '(?:^|\\)(?:user data|sessions|profiles)\\' -or $rel -match '\.(?:log|dmp)$'){throw 'Unexpected product data'}
    $dest=[IO.Path]::GetFullPath((Join-Path $app $rel))
    if(!$dest.StartsWith($app+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Escaped staging directory'}
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
    [IO.File]::Copy($item.FullName,$dest,$false)
    $count++
}
if($count+$skippedRuntimeLog -ne $frozen.files){throw 'Desktop file count changed'}
foreach($file in $fixed){
    if((Get-FileHash -LiteralPath (Join-Path $app $file)).Hash -ne $frozen.$file){throw 'Staged product verification failed'}
}
$target=Join-Path $inputFolder $zipName
[IO.File]::Copy($zip,$target,$false)
if((Get-FileHash -LiteralPath $target).Hash -ne $manifest.sha256){throw 'Staged package verification failed'}
$shared=[Security.SecurityElement]::Escape($inputFolder)
[xml]$xml=@"
<Configuration>
  <Networking>Disable</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <AudioInput>Disable</AudioInput>
  <VideoInput>Disable</VideoInput>
  <PrinterRedirection>Disable</PrinterRedirection>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>$shared</HostFolder>
      <SandboxFolder>C:\LuminaInput</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
</Configuration>
"@
$file=Join-Path $stage 'Lumina-offline.wsb'
$xml.Save($file)
[xml]$test=Get-Content -Raw -LiteralPath $file
$folder=$test.Configuration.MappedFolders.MappedFolder
if($test.SelectNodes('//MappedFolder').Count -ne 1 -or $folder.HostFolder -cne $inputFolder -or
   $folder.ReadOnly -cne 'true' -or $test.SelectNodes('//LogonCommand').Count -or
   $test.Configuration.Networking -cne 'Disable' -or $test.Configuration.ClipboardRedirection -cne 'Disable'){throw 'Invalid sandbox mapping'}
[ordered]@{label=$Label;version=$version;readOnly=$true;network=$false;clipboard=$false;launched=$false;
    sandboxAvailable=[bool](Get-Command WindowsSandbox.exe -ErrorAction Ignore);desktopFiles=$count;extraLogExcluded=$skippedRuntimeLog;
    zipSha256=$manifest.sha256;exeSha256=$frozen.$exe;asarSha256=$frozen.'resources\app.asar'} | ConvertTo-Json
