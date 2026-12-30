# Isolated development only. No foreground switching, global input, clipboard,
# user browser, network inspection or enumeration of unrelated windows.
param(
 [Parameter(Mandatory=$true)][ValidateSet('stream','list','inspect','click','fill','close','minimize','maximize','restore','capture','resize')][string]$Action,
 [int64]$WindowHandle, [int]$OwnerPid, [int]$LabParent, [string]$Name, [string]$TextBase64, [string]$Path,
 [int]$Width=840,[int]$Height=690
)
$ErrorActionPreference='Stop'
$writer=New-Object IO.StreamWriter([Console]::OpenStandardOutput(),(New-Object Text.UTF8Encoding($false)))
$writer.AutoFlush=$true
function Get-LuminaTestPowershell([string]$Filter) {
    $rows=Get-CimInstance Win32_Process -Filter "($Filter) AND Name = 'powershell.exe'" -Property ProcessId,CommandLine
    foreach($row in $rows) {
        if($row.CommandLine -notmatch '(?i)(?:^|\s)-File\s+"?[^"\r\n]+[\\/]dsh-webview\.ps1"?\s*$'){continue}
        $process=Get-Process -Id $row.ProcessId -ErrorAction SilentlyContinue
        if($process -and $process.MainWindowHandle -ne 0 -and ([string]$process.MainWindowTitle).StartsWith('流眄 · ',[StringComparison]::Ordinal)){$process}
    }
}
function Invoke-LuminaTest {
    if ($Action -eq 'list') {
        if ($LabParent -le 0) {throw 'Expected isolated parent PID'}
        return @{windows=@(foreach ($p in Get-LuminaTestPowershell "ParentProcessId = $LabParent") {
            @{pid=$p.Id;handle=$p.MainWindowHandle.ToInt64();title=$p.MainWindowTitle}
        })}
    }
    if($OwnerPid -le 0 -or $WindowHandle -le 0){throw 'Specify both PID and HWND'}
    $match="ProcessId = $OwnerPid"
    if ($LabParent -gt 0) {$match+=" AND ParentProcessId = $LabParent"}
    $p=Get-LuminaTestPowershell $match
    if(!$p -or $p.MainWindowHandle.ToInt64() -ne $WindowHandle){throw 'Not the requested test renderer'}
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing
    if (-not ('LuminaTestUi' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LuminaTestUi {
 [StructLayout(LayoutKind.Sequential)] public struct Rect { public int X,Y,Right,Bottom; }
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out Rect rect);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int width,int height,uint flags);
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int n);
 [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);
 [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr hdc,uint flags);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h,uint cmd);
 [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
 public static int[] Position(IntPtr h){
  Rect r; if(!GetWindowRect(h,out r)) throw new Exception("position");
  return new int[]{r.X,r.Y,r.Right-r.X,r.Bottom-r.Y};
 }
 public static int[] Bounds(IntPtr h){
  Rect r; if(!GetWindowRect(h,out r)) throw new Exception("bounds");
  return new int[]{r.Right-r.X,r.Bottom-r.Y};
 }
}
'@
    }
    [void][LuminaTestUi]::SetThreadDpiAwarenessContext([IntPtr](-4))
    $handle=[IntPtr]$WindowHandle
    $frame=[Windows.Automation.AutomationElement]::FromHandle($handle)
    if($frame.Current.ProcessId -ne $OwnerPid){throw 'Frame owner mismatch'}
    $prompt=$null
    $popup=[LuminaTestUi]::GetWindow($handle,6)
    if($popup -ne [IntPtr]::Zero -and $popup -ne $handle) {
        $owned=[Windows.Automation.AutomationElement]::FromHandle($popup)
        if($owned.Current.ProcessId -eq $OwnerPid -and $owned.Current.Name -eq '关闭独立窗口'){$prompt=$owned}
    }
    if($Action -eq 'inspect'){
        $summary=@{title=$frame.Current.Name;handle=$WindowHandle;pid=$OwnerPid;size=[LuminaTestUi]::Bounds($handle);rect=[LuminaTestUi]::Position($handle);items=@();prompt=[bool]$prompt}
        $summary.state=$frame.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Current.WindowVisualState.ToString()
        foreach($scope in @($frame,$prompt)) {
            if(!$scope){continue}
            $nodes=$scope.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
            foreach($node in $nodes){
                try{
                    $c=$node.Current
                    $label=$c.Name
                    if($null -eq $c -or $null -eq $c.ControlType){continue}
                    $type=([string]$c.ControlType.ProgrammaticName).Replace('ControlType.','')
                    if(-not $label -and $type -notin @('Edit','Button','Document','CheckBox','ComboBox')){continue}
                    if($label.Length -gt 1000){$label=$label.Substring(0,1000)}
                    $value=$null;$pat=$null
                    if($type -in @('Edit','ComboBox') -and $node.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pat) -and $pat){
                        $value=$pat.Current.Value
                        if($value.Length -gt 1000){$value=$value.Substring(0,1000)}
                    }
                    $summary.items+=@{name=$label;kind=$type;enabled=$c.IsEnabled;offscreen=$c.IsOffscreen;value=$value}
                }catch [Windows.Automation.ElementNotAvailableException]{}
                if($summary.items.Count -gt 400){break}
            }
        }
        return $summary
    }
    if($Action -in @('fill','click')){
        if([string]::IsNullOrWhiteSpace($Name)){throw 'Expected non-empty accessible name'}
        $scope=if($prompt){$prompt}else{$frame}
        $query=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,$Name)
        $found=$scope.FindAll([Windows.Automation.TreeScope]::Descendants,$query)
        $actions=@()
        foreach($item in $found) {
            if(!$item.Current.IsEnabled){continue}
            if($item.Current.IsOffscreen -and $found.Count -eq 1 -and $Action -eq 'click'){
                $scrollPattern=$null
                if($item.TryGetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern,[ref]$scrollPattern)){
                    $scrollPattern.ScrollIntoView()
                    Start-Sleep -Milliseconds 180
                }
            }
            if($item.Current.IsOffscreen){continue}
            # .NET Framework 4.8 can expose WinForms buttons as Pane without
            # InvokePattern. Only the two exact controls on this owned modal
            # can use a targeted native BM_CLICK, never the current focus.
            if($prompt -and $Action -eq 'click' -and $Name -in @('继续编辑','丢弃并关闭') -and
               $item.Current.ProcessId -eq $OwnerPid -and $item.Current.NativeWindowHandle -and
               [LuminaTestUi]::GetParent([IntPtr]$item.Current.NativeWindowHandle) -eq $popup) {
                if(-not [LuminaTestUi]::PostMessage([IntPtr]$item.Current.NativeWindowHandle,245,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'Dialog control unavailable'}
                return @{ok=$true;action=$Action;name=$Name}
            }
            $pattern=$null
            if($Action -eq 'click' -and $item.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){$actions+=$pattern}
            elseif($Action -eq 'click' -and $Name -in @('项目树','分区') -and $item.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern,[ref]$pattern)){$actions+=$pattern}
            elseif($Action -eq 'click' -and $Name -in @('会话外观','打开会话外观') -and $item.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern,[ref]$pattern)){$actions+=$pattern}
            if($Action -eq 'fill' -and $item.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)){$actions+=$pattern}
        }
        if($actions.Count -ne 1){
            $details=@($found|ForEach-Object { "$($_.Current.ControlType.ProgrammaticName) enabled=$($_.Current.IsEnabled) offscreen=$($_.Current.IsOffscreen) patterns=$(($_.GetSupportedPatterns().ProgrammaticName) -join ',')" })
            throw "Expected exactly one actionable control named $Name, found $($actions.Count) $($details -join ' | ')"
        }
        if($Action -eq 'click' -and $actions[0] -is [Windows.Automation.TogglePattern]){$actions[0].Toggle()}
        elseif($Action -eq 'click' -and $actions[0] -is [Windows.Automation.ExpandCollapsePattern]){$actions[0].Expand()}
        elseif($Action -eq 'click'){$actions[0].Invoke()}else{$actions[0].SetValue([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TextBase64)))}
        return @{ok=$true;action=$Action;name=$Name}
    }
    if($Action -eq 'capture'){
        if(!$Path -or [IO.Path]::GetExtension($Path) -ne '.png' -or [IO.File]::Exists($Path)){throw 'Expected a new PNG file'}
        $target=if($prompt){$popup}else{$handle}
        $size=[LuminaTestUi]::Bounds($target)
        $bmp=New-Object Drawing.Bitmap($size[0],$size[1])
        try {
            $graphics=[Drawing.Graphics]::FromImage($bmp)
            try{
                $hdc=$graphics.GetHdc()
                try{if(-not [LuminaTestUi]::PrintWindow($target,$hdc,2)){throw 'PrintWindow failed'}}
                finally{$graphics.ReleaseHdc($hdc)}
            }finally{$graphics.Dispose()}
            $bmp.Save([IO.Path]::GetFullPath($Path),[Drawing.Imaging.ImageFormat]::Png)
        }finally{$bmp.Dispose()}
        return @{ok=$true;size=$size;file=$Path}
    }
    switch($Action){
        'close'{[void][LuminaTestUi]::PostMessage($handle,274,[IntPtr]61536,[IntPtr]::Zero)}
        'minimize'{[void][LuminaTestUi]::ShowWindowAsync($handle,6)}
        'maximize'{[void][LuminaTestUi]::ShowWindowAsync($handle,3)}
        'restore'{[void][LuminaTestUi]::ShowWindowAsync($handle,9)}
        'resize'{
            if($Width -lt 320 -or $Height -lt 320 -or $Width -gt 4096 -or $Height -gt 4096){throw 'Out of test size range'}
            if(![LuminaTestUi]::SetWindowPos($handle,[IntPtr]::Zero,0,0,$Width,$Height,22)){throw 'Resize failed'}
        }
    }
    return @{ok=$true;action=$Action}
}
function Write-LuminaReply {
    try { $writer.WriteLine((Invoke-LuminaTest | ConvertTo-Json -Depth 8 -Compress)) }
    catch { $writer.WriteLine((@{error=$_.Exception.Message;number=$_.InvocationInfo.ScriptLineNumber} | ConvertTo-Json -Compress)) }
}
if ($Action -eq 'stream') {
    if ($LabParent -le 0 -or !$Path -or -not (Test-Path -LiteralPath $Path -PathType Container)) {throw 'Missing lab identity'}
    $proofRoot=(Resolve-Path -LiteralPath $Path).Path
    $expected=[IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot,'..\evidence\ASTRA\MAIN\'))
    $review=[IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot,'..\evidence\R3\MAIN\'))
    if (!$proofRoot.StartsWith($expected,[StringComparison]::OrdinalIgnoreCase) -and !$proofRoot.StartsWith($review,[StringComparison]::OrdinalIgnoreCase)) {throw 'Invalid evidence root'}
    $reader=New-Object IO.StreamReader([Console]::OpenStandardInput(),(New-Object Text.UTF8Encoding($false)))
    while ($null -ne ($line=$reader.ReadLine())) {
        if($line.Length -gt 90000){throw 'Invalid command size'}
        $item=$line|ConvertFrom-Json
        $Action=$item.action
        if ($Action -eq 'stream'){throw 'Invalid action'}
        $OwnerPid=[int]$item.pid;$WindowHandle=[long]$item.handle;$Name=[string]$item.name
        $TextBase64=[string]$item.value
        if ($Action -eq 'resize') { $Width=[int]$item.width; $Height=[int]$item.height }
        if ($Action -eq 'capture') {
            if ($item.file -notmatch '^[a-zA-Z0-9_-]{1,80}\.png$') {throw 'Invalid proof filename'}
            $Path=Join-Path $proofRoot $item.file
        }
        Write-LuminaReply
    }
} else { Write-LuminaReply }
