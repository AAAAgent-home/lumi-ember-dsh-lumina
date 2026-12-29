# Isolated desktop test only. Only windows belonging to a named PowerShell
# child of our own lab Host can be touched. No physical keyboard or pointer use.
param([int]$LabParent, [string]$ProofDir)
$ErrorActionPreference='Stop'
if ($LabParent -le 0 -or -not (Test-Path -LiteralPath $ProofDir)) { throw 'Expected a live isolated lab' }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class LuminaTestFrame {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int X,Y,Right,Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr handle, out Rect rect);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr z, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);
  public static int[] Bounds(IntPtr handle) {
      IntPtr previous=SetThreadDpiAwarenessContext(new IntPtr(-1));
      try {
        Rect r; if(!GetWindowRect(handle,out r)) throw new Exception("Window rect unavailable");
        return new int[] { r.Right-r.X, r.Bottom-r.Y };
      } finally { SetThreadDpiAwarenessContext(previous); }
  }
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr handle, IntPtr hdc, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgCtrlID(IntPtr h);
  public static string Text(IntPtr h) {
    var b = new StringBuilder(65536);
    SendMessage(h,13,(IntPtr)b.Capacity,b);
    return b.ToString();
  }
  public static void Input(IntPtr h, string text) {
    SendMessage(h,177,IntPtr.Zero,(IntPtr)(-1));
    SendMessage(h,194,(IntPtr)1,text);
    if(Text(h)!=text) throw new Exception("EM_REPLACESEL failed");
  }
  public static void Activate(IntPtr h) { SendMessage(h,245,IntPtr.Zero,IntPtr.Zero); }
  public static string Select(IntPtr h, string text) {
    int count=(int)SendMessage(h,395,IntPtr.Zero,IntPtr.Zero);
    for (int i=0;i<count;i++) {
      var b=new StringBuilder(2048);
      SendMessage(h,393,(IntPtr)i,b);
      if (!b.ToString().Contains(text)) continue;
      SendMessage(h,390,(IntPtr)i,IntPtr.Zero);
      SendMessage(GetParent(h),273,(IntPtr)(65536 | ((int)GetDlgCtrlID(h) & 65535)),h);
      return b.ToString();
    }
    throw new Exception("Not in native list");
  }
}
'@
$writer = New-Object IO.StreamWriter([Console]::OpenStandardOutput(),(New-Object Text.UTF8Encoding($false)))
$writer.AutoFlush=$true
$reader = New-Object IO.StreamReader([Console]::OpenStandardInput(),(New-Object Text.UTF8Encoding($false)))
function Get-LabViewProcesses {
    $matches = Get-CimInstance Win32_Process -Filter "ParentProcessId = $LabParent AND Name = 'powershell.exe'" -Property ProcessId
    foreach ($item in $matches) {
        $p=Get-Process -Id $item.ProcessId -ErrorAction SilentlyContinue
        if ($p -and $p.MainWindowHandle -ne 0 -and ([string]$p.MainWindowTitle).StartsWith('流眄 · ',[StringComparison]::Ordinal)) { $p }
    }
}
function Get-LabControl($Frame,$Name) {
    $property = [Windows.Automation.AutomationElement]::AutomationIdProperty
    $condition = New-Object Windows.Automation.PropertyCondition($property,$Name)
    $value = $Frame.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
    if (-not $value) {
        # .NET Framework may report the HWND as the AutomationId. Locate
        # direct children by the fixed WinForms tab order in this build.
        $main = @('toggleWorkspace','title','openMain','activity','earlier','latest','refresh','transcript','status','composer','hint','send')
        $side = @('heading','projects','newSession','search','find','sessions','previousPage','page','nextPage')
        $panels=$Frame.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
        foreach ($panel in $panels) {
            $items=$panel.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
            $idx=-1
            if ($items.Count -eq $main.Count -and $items[0].Current.Name -in @('展开项目','收起项目')) { $idx=$main.IndexOf($Name) }
            if ($items.Count -eq $side.Count -and $items[0].Current.Name -eq '工作区') { $idx=$side.IndexOf($Name) }
            if ($idx -ge 0) { $value=$items[$idx]; break }
        }
    }
    if (-not $value -or $value.Current.ProcessId -ne $Frame.Current.ProcessId) { throw ('No control ' + $Name) }
    return $value
}
function Get-LabState($Element) {
    $value=$null
    $pattern=$null
    if ($Element.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)) {
        $value=$pattern.Current.Value
    } elseif ($Element.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$pattern)) {
        $value=$pattern.DocumentRange.GetText(24000)
    }
    if ($null -eq $value -and $Element.Current.NativeWindowHandle) { $value = [LuminaTestFrame]::Text([IntPtr]$Element.Current.NativeWindowHandle) }
    return @{name=$Element.Current.Name;id=$Element.Current.AutomationId;value=$value;enabled=$Element.Current.IsEnabled}
}
function Invoke-LabUi($Request) {
    if ($Request.op -eq 'diag') {
        $related = Get-CimInstance Win32_Process -Filter "ParentProcessId = $LabParent AND Name = 'powershell.exe'" -Property ProcessId
        return @{ parent=$LabParent; ids=@(foreach ($item in $related) {
            $p=Get-Process -Id $item.ProcessId -ErrorAction SilentlyContinue
            if ($p) { @{ id=$p.Id; handle=$p.MainWindowHandle.ToInt64(); title=$p.MainWindowTitle } }
        }) }
    }
    $matches = @(Get-LabViewProcesses)
    if ($Request.op -eq 'list') {
        return @{ ids=@($matches | ForEach-Object { $_.Id }); titles=@($matches | ForEach-Object { $_.MainWindowTitle }) }
    }
    $process = $matches | Where-Object { $_.Id -eq $Request.id } | Select-Object -First 1
    if (-not $process) { throw 'Unknown isolated window' }
    $handle = $process.MainWindowHandle
    $frame = [Windows.Automation.AutomationElement]::FromHandle($handle)
    if ($frame.Current.ProcessId -ne $process.Id) { throw 'Process mismatch' }
    $win = $frame.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
    $rect = $frame.Current.BoundingRectangle
    if ($Request.control) { $element = Get-LabControl $frame $Request.control; $controlHandle=[IntPtr]$element.Current.NativeWindowHandle }
    switch ($Request.op) {
        'get' { return Get-LabState $element }
        'snapshot' {
            $items = $frame.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
            return @{ items=@(foreach ($item in $items) { Get-LabState $item }) }
        }
        'frame' {
            if ($rect.IsEmpty) { return @{ title=$frame.Current.Name;state=$win.Current.WindowVisualState.ToString();handle=$handle.ToInt64() } }
            return @{ title=$frame.Current.Name;state=$win.Current.WindowVisualState.ToString();x=$rect.X;y=$rect.Y;width=$rect.Width;height=$rect.Height;handle=$handle.ToInt64() }
        }
        'screens' {
            Add-Type -AssemblyName System.Windows.Forms
            return @{ screens=@([Windows.Forms.Screen]::AllScreens | ForEach-Object { @{ x=$_.WorkingArea.X;y=$_.WorkingArea.Y;width=$_.WorkingArea.Width;height=$_.WorkingArea.Height } }) }
        }
        'select' {
            if ($Request.control -ne 'sessions') { throw 'Expected session list' }
            return @{ item=[LuminaTestFrame]::Select($controlHandle,$Request.text) }
        }
        'fill' { [LuminaTestFrame]::Input($controlHandle,$Request.text) }
        'click' {
            if (-not $element.Current.IsEnabled) { throw 'Disabled control' }
            [LuminaTestFrame]::Activate($controlHandle)
        }
        'move' { if (-not [LuminaTestFrame]::SetWindowPos($handle,[IntPtr]::Zero,$Request.x,$Request.y,0,0,21)) { throw 'SetWindowPos failed' } }
        'minimize' { [void][LuminaTestFrame]::ShowWindowAsync($handle,6) }
        'restore' { [void][LuminaTestFrame]::ShowWindowAsync($handle,9) }
        'close' { $win.Close() }
        'capture' {
            if ($Request.name -notmatch '^C3-[a-z0-9_-]+[.]png$') { throw 'Only C3 PNG files are permitted' }
            $size=[LuminaTestFrame]::Bounds($handle)
            $bitmap = New-Object Drawing.Bitmap($size[0],$size[1])
            $g=[Drawing.Graphics]::FromImage($bitmap)
            $dc=$g.GetHdc()
            try { $ok=[LuminaTestFrame]::PrintWindow($handle,$dc,2) }
            finally { $g.ReleaseHdc($dc); $g.Dispose() }
            try {
                if (-not $ok) { throw 'Window print failed' }
                $bitmap.Save((Join-Path $ProofDir $Request.name),[Drawing.Imaging.ImageFormat]::Png)
            } finally { $bitmap.Dispose() }
        }
        default { throw 'Unknown lab action' }
    }
    return @{ok=$true}
}
while ($null -ne ($line=$reader.ReadLine())) {
    try { $value=Invoke-LabUi (ConvertFrom-Json -InputObject $line) }
    catch { $value=@{ error=$_.Exception.Message; line=$_.InvocationInfo.ScriptLineNumber } }
    $writer.WriteLine((ConvertTo-Json -InputObject $value -Depth 5 -Compress))
}

