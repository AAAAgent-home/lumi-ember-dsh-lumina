#Requires -Version 7.2
# Retire exact, positively identified synthetic roots. No discovery by session title,
# no process termination, no traversing reparse points and no interpreter chaining.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^batch[0-9]{2}$')][string]$Batch,
  [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Digest,
  [switch]$RemoveVerified
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$repo=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).ProviderPath
$area=Join-Path $repo '.astra'
$localTemp=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Temp'
$manifest=Join-Path $area "$Batch-plan.json"
if ((Get-FileHash -LiteralPath $manifest).Hash -ne $Digest) {throw 'Reviewed inventory has changed'}
$plan=Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
if ($plan.batch -ne $Batch -or $plan.issues.Count -ne 0 -or $plan.verified.Count -eq 0) {throw 'Incomplete plan'}
$active=@(Get-CimInstance Win32_Process -Property ProcessId,CommandLine,ExecutablePath | Where-Object {$_.ProcessId -ne $PID} | ForEach-Object {"$($_.ExecutablePath) $($_.CommandLine)"})
$seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$tested=[Collections.Generic.List[object]]::new()
$proof=Join-Path $repo "evidence/ASTRA/MAIN/retired-$Batch.json"
if (Test-Path -LiteralPath $proof) {throw 'This batch already has an audit record'}
function Assert-LuminaLocalDirectory([string]$Path) {
  if (-not [IO.Path]::IsPathFullyQualified($Path) -or [IO.Path]::GetFullPath($Path) -cne $Path) {throw 'Relative or non-normal directory'}
  $location=(Resolve-Path -LiteralPath $Path).ProviderPath
  if ($location -cne $Path) {throw 'Redirected path'}
  $item=Get-Item -LiteralPath $location -Force
  if (-not $item.PSIsContainer) {throw 'Expected directory'}
  while ($null -ne $item) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'An ancestor redirects outside the reviewed tree'}
    $item=$item.Parent
  }
}
function Confirm-LuminaIsolatedRoot($Entry) {
  $path=[string]$Entry.dir
  $lab=[string]$Entry.lab
  $parent=[IO.Path]::GetDirectoryName($path)
  $leaf=[IO.Path]::GetFileName($path)
  $expected=$path
  $allowed=$false
  if ($Entry.owner -eq 'MAIN' -and $Entry.tag -match '^[a-z][a-z0-9-]{0,40}$') {
    if ($parent -ceq $area -and $leaf -ceq "lab-$($Entry.tag)") {$allowed=$true}
    if ($parent -ceq $localTemp -and $leaf -cmatch '^lumina-owner-[a-zA-Z0-9]{6}$') {
      $pointer=Join-Path $area "owned-$($Entry.tag).json"
      if ($Entry.pointer -cne $pointer -or (Get-Content -Raw -LiteralPath $pointer|ConvertFrom-Json).root -cne $path) {throw 'Owner pointer mismatch'}
      $allowed=$true
    }
  } elseif ($Entry.owner -cin @('A3','B3') -and $leaf -ceq "lab-$($Entry.tag)") {
    $a3=Join-Path $area 'r3\A\src\.astra'
    $b3=Join-Path $area 'r3\B\src\.astra'
    if($Entry.owner -ceq 'A3' -and $leaf -cmatch '^lab-a3-[a-z0-9-]+$' -and $parent -cin @($a3,(Join-Path $a3 'ui\.astra'))){$allowed=$true}
    if($Entry.owner -ceq 'B3' -and $leaf -cmatch '^lab-(?:b3w?-[a-z0-9-]+|b3s-signal0[12])$' -and $parent -ceq $b3){$allowed=$true}
  } elseif ($Entry.owner -ceq 'A9' -and $Entry.tag -ceq 'a9-search') {
    if ($path -ceq (Join-Path $area 'A\A9\.astra\lab-a9-search')) {$allowed=$true}
  } elseif ($Entry.owner -eq 'A') {
    if ($parent -ceq (Join-Path $area 'A\src\.astra') -and $leaf -cmatch '^lab-a[3456]-[a-z0-9]+$') {$allowed=$true}
    if ($parent -ceq $localTemp -and $leaf -cmatch '^lumina-astra-a6-[A-Za-z0-9]{6}$') {
      $name=(Get-Content -LiteralPath (Join-Path $path 'a6-owner.txt') -Raw).Trim()
      if ($name -cnotmatch '^a6-(probe[234]|run1(guard|plain)?)$') {throw 'Unexpected A6 marker'}
      $expected=Join-Path $path ".astra\lab-$name"
      $allowed=$true
    }
  } elseif ($Entry.owner -eq 'C') {
    if ($parent -ceq (Join-Path $area 'C\src\.astra\c2\.astra') -and $leaf -cmatch '^lab-fork-[a-z0-9]+$') {$allowed=$true}
    if ($parent -ceq $localTemp -and $leaf -cmatch '^lmc4-[A-Za-z0-9]{6}$') {
      $marker=Get-Content -LiteralPath (Join-Path $path 'c4-owner.json') -Raw|ConvertFrom-Json
      if ($marker.owner -ne 'C' -or $marker.root -cne $path) {throw 'Unexpected C4 marker'}
      $expected=Join-Path $path '.astra\lab-trees'
      $allowed=$true
    }
  }
  if (-not $allowed -or $lab -cne $expected -or $Entry.marker -cne (Join-Path $lab 'isolation.json')) {throw "Outside lab scope $($Entry.tag)"}
  Assert-LuminaLocalDirectory $path
  Assert-LuminaLocalDirectory $lab
  if ((Get-FileHash -LiteralPath $Entry.marker).Hash -ne $Entry.markerHash) {throw 'Isolation marker has changed'}
  $identity=Get-Content -Raw -LiteralPath $Entry.marker|ConvertFrom-Json
  if ($Entry.owner -cin @('A3','B3') -and ($identity.kind -cne 'web' -or $identity.root -cne $lab)){throw 'Unverified worker lab'}
  if ($identity.purpose -ne 'lumina-synthetic-v1' -or $identity.kind -notin @('desktop','web')) {throw 'Not a synthetic DSH profile'}
  # Original 8.3 spelling is allowed only when it is the same physical marker already verified.
  if ((Get-FileHash -LiteralPath (Join-Path $identity.root 'isolation.json')).Hash -ne $Entry.markerHash) {throw 'Wrong lab marker'}
  foreach($process in $active){
    if($process.Contains($path,[StringComparison]::OrdinalIgnoreCase) -or $process.Contains($identity.root,[StringComparison]::OrdinalIgnoreCase)) {throw "Lab is still in use: $($Entry.tag)"}
  }
  $stack=[Collections.Generic.Stack[IO.DirectoryInfo]]::new()
  $stack.Push([IO.DirectoryInfo]::new($path))
  $count=0
  $sessions=0
  $size=[long]0
  $junctionCount=0
  while($stack.Count -gt 0){
    foreach($entryFile in $stack.Pop().EnumerateFileSystemInfos()){
      if(-not $entryFile.FullName.StartsWith(($path+'\'),[StringComparison]::Ordinal)) {throw 'Escaped boundary'}
      if($entryFile.Attributes -band [IO.FileAttributes]::ReparsePoint){
        $rel=[IO.Path]::GetRelativePath($lab,$entryFile.FullName)
        $to=$entryFile.LinkTarget
        if($entryFile.LinkType -ne 'Junction' -or !$to -or !$to.StartsWith(($lab+'\'),[StringComparison]::Ordinal)) {throw 'Unrecognized or external link'}
        $expectedLink=($rel -cmatch '^pnpm\\store\\v11\\projects\\[a-f0-9]{32}$' -and $to -ceq (Join-Path $lab 'home\profiles\desktop'))
        if($Entry.owner -ceq 'MAIN' -and $Entry.PSObject.Properties['pointer']){
          $cache='profile\AppData\Local\Microsoft\Windows\INetCache\'
          if($rel -ceq ($cache+'Content.IE5') -and $to -ceq (Join-Path $lab ($cache+'IE'))){$expectedLink=$true}
          $modules=Join-Path $lab 'home\profiles\desktop\node_modules'
          if($rel -ceq 'home\profiles\desktop\node_modules\@local\lumina-synthetic-lab' -and
             [IO.Path]::GetRelativePath($modules,$to) -cmatch '^\.pnpm\\@local\+lumina-synthetic-lab_[a-f0-9]{32}\\node_modules\\@local\\lumina-synthetic-lab$'){$expectedLink=$true}
          if($Entry.tag -cmatch '^r3-[a-z0-9-]+$'){
            if($rel -ceq 'home\profiles\desktop\node_modules\@lumi-ember\dsh-lumina' -and
               [IO.Path]::GetRelativePath($modules,$to) -cmatch '^\.pnpm\\@lumi-ember\+dsh-lumina@file_[a-f0-9]{32}\\node_modules\\@lumi-ember\\dsh-lumina$'){$expectedLink=$true}
            $neighbor='.pnpm\@lab+dsh-neighbor@file+..+..+..+lab-dsh-neighbor-1.0.0.tgz\node_modules\@lab\dsh-neighbor'
            if($rel -ceq 'home\profiles\desktop\node_modules\@lab\dsh-neighbor' -and $to -ceq (Join-Path $modules $neighbor)){$expectedLink=$true}
          }
        }
        if(!$expectedLink){throw "Unreviewed reparse point $rel"}
        Assert-LuminaLocalDirectory $to
        $links=@($Entry.junctions | Where-Object {$_.path -ceq $entryFile.FullName -and $_.to -ceq $entryFile.LinkTarget})
        if ($links.Count -ne 1) {throw 'Unknown link'}
        $junctionCount++
      }elseif($entryFile.Attributes -band [IO.FileAttributes]::Directory){$stack.Push($entryFile)}
      else{
        $count++;$size+=$entryFile.Length
        if($entryFile.Name -match '^session\.v4\.jsonl(\.zstd)?$'){$sessions++}
      }
    }
  }
  if($junctionCount -ne $Entry.junctions.Count -or $count -ne $Entry.files -or $size -ne $Entry.bytes -or $sessions -ne $Entry.sessionCount){throw "Changed contents $($Entry.tag) ($count, $size, $sessions)"}
}
foreach($record in $plan.verified){
  if (-not $seen.Add([string]$record.dir)) {throw 'Duplicate target'}
  Confirm-LuminaIsolatedRoot $record
  $tested.Add($record)
}
Write-Output "Validated $($tested.Count) lab roots, $(($tested|Measure-Object -Sum sessionCount).Sum) verified synthetic headers"
if(-not $RemoveVerified){return}
$results=[Collections.Generic.List[object]]::new()
foreach($record in $tested) {
  Confirm-LuminaIsolatedRoot $record
  foreach($link in $record.junctions){
    $junction=Get-Item -LiteralPath $link.path -Force
    if($junction.LinkType -ne 'Junction' -or $junction.LinkTarget -cne $link.to) {throw 'Project link changed'}
    [IO.Directory]::Delete($junction.FullName,$false)
    if(Test-Path -LiteralPath $junction.FullName){throw 'Link remains'}
  }
  $resolved=(Resolve-Path -LiteralPath $record.dir).ProviderPath
  if ($resolved -cne $record.dir -or -not $seen.Contains($resolved)) {throw 'Stale target'}
  Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop
  if (Test-Path -LiteralPath $resolved) {throw 'Residual folder'}
  if($record.PSObject.Properties['pointer']){
    $ptr=Join-Path $area "owned-$($record.tag).json"
    if($ptr -cne $record.pointer -or (Get-Content -LiteralPath $ptr -Raw|ConvertFrom-Json).root -cne $resolved){throw 'Pointer changed'}
    Remove-Item -LiteralPath $ptr -Force
    $empty=Join-Path $area "lab-$($record.tag)"
    if(Test-Path -LiteralPath $empty){
      Assert-LuminaLocalDirectory $empty
      if([IO.Directory]::GetFileSystemEntries($empty).Length -eq 0){[IO.Directory]::Delete($empty,$false)}
    }
  }
  $results.Add([pscustomobject]@{owner=$record.owner;name=$record.tag;sessionHeaders=$record.sessionCount;files=$record.files;cacheFiles=$record.indexFiles;attachmentFiles=$record.attachments;verifiedAbsent=$true;contentsDigest=$record.fingerprint})
}
$remaining=@($tested|Where-Object {Test-Path -LiteralPath $_.dir})
$report=[ordered]@{batch=$Batch;utc=[DateTime]::UtcNow.ToString('o');planHash=$Digest;roots=$tested.Count;headers=($tested|Measure-Object -Sum sessionCount).Sum;residualRoots=$remaining.Count;method='Marked synthetic lab roots, closed processes, verified v4 headers, checked filesystem boundaries';removed=$results}
$report|ConvertTo-Json -Depth 5|Set-Content -LiteralPath $proof -Encoding utf8
Write-Output "Retired $($results.Count) synthetic roots, remaining $($remaining.Count)"
