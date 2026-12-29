# Development only. Exact, known isolated Host -> PowerShell -> WebView2 tree.
# No desktop window enumeration, title reads, input events, foreground changes,
# browser debugging, configuration mutation or persistent monitoring.
param(
 [Parameter(Mandatory=$true)][ValidateSet('inspect','move','resize')][string]$Action,
 [Parameter(Mandatory=$true)][Alias('HostPid')][int]$LabParent,
 [Parameter(Mandatory=$true)][int]$OwnerPid,
 [Parameter(Mandatory=$true)][Int64]$WindowHandle,
 [Parameter(Mandatory=$true)][Alias('ExpectedScript')][string]$ScriptPath,
 [ValidatePattern('^[a-z][a-z0-9-]{0,40}$')][string]$OwnedName,
 [ValidateRange(-1,127)][int]$Monitor=-1,
 [ValidateRange(0,65535)][int]$Width=0,
 [ValidateRange(0,65535)][int]$Height=0,
 [ValidateRange(100,10000)][int]$SampleMs=600
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$writer=New-Object IO.StreamWriter([Console]::OpenStandardOutput(),(New-Object Text.UTF8Encoding($false)))
$writer.AutoFlush=$true
function Initialize-LuminaDisplayProbe {
Add-Type -ReferencedAssemblies @('System.dll','System.Core.dll') -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public static class LuminaDisplayProbe {
    const string Suffix = @"\suite\dsh-webview.ps1";
    [StructLayout(LayoutKind.Sequential)] struct RECT {public int left,top,right,bottom;}
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int size; public RECT area,work; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct MEMORY {
        public uint cb,pageFaults;
        public ulong peakWorkingSet,workingSet,peakPaged,paged,peakNonPaged,nonPaged;
        public ulong privateCommit,peakPrivateCommit,privateUsage,privateWorkingSet,sharedCommit;
    }
    [StructLayout(LayoutKind.Sequential)] struct MINMAX {
        public int reservedX,reservedY,maxX,maxY,x,y,minW,minH,largestW,largestH;
    }
    delegate bool Callback(IntPtr monitor,IntPtr dc,IntPtr bounds,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc,IntPtr clip,Callback cb,IntPtr data);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor,ref MONITORINFO info);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT rect);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr m,int kind,out uint x,out uint y);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,uint flags);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h,uint msg,IntPtr w,ref MINMAX info,uint flags,uint timeout,out IntPtr result);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern uint GetFinalPathNameByHandle(SafeFileHandle h,StringBuilder buf,uint capacity,uint flags);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern SafeFileHandle CreateFile(string path,uint desired,uint sharing,IntPtr security,uint create,uint flags,IntPtr template);
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string cmd,out int count);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights,bool inherit,int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("psapi.dll")] static extern bool GetProcessMemoryInfo(IntPtr h,ref MEMORY data,uint cb);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h,out long creation,out long exit,out long kernel,out long user);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder path,ref int capacity);

    public class Box {
        public int left,top,right,bottom;
        public int width {get{return right-left;}}
        public int height {get{return bottom-top;}}
    }
    public class Panel {
        internal IntPtr handle;
        public int index;
        public bool primary;
        public uint dpiX,dpiY;
        public Box bounds,work;
    }
    public class Frame {
        public int monitor;
        public uint dpi;
        public Box rect;
        public string state;
        public bool visible,enabled,fullyVisible;
    }
    public class Usage {
        public int pid;
        public string role;
        public long created;
        public double cpuMs;
        public ulong privateWorkingSetBytes,workingSetBytes,peakWorkingSetBytesIncludingShared,privateCommitBytes;
    }
    static Box ToBox(RECT r) {return new Box {left=r.left,top=r.top,right=r.right,bottom=r.bottom};}
    public static Panel[] Panels() {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if(SetThreadDpiAwarenessContext(new IntPtr(-4))==IntPtr.Zero) throw new Exception("dpi-awareness");
        var list=new List<Panel>();
        bool success=EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,delegate(IntPtr m,IntPtr dc,IntPtr b,IntPtr p){
            MONITORINFO info=new MONITORINFO {size=Marshal.SizeOf(typeof(MONITORINFO))};
            uint x,y;
            if(!GetMonitorInfo(m,ref info) || GetDpiForMonitor(m,0,out x,out y)!=0 || x==0 || y==0) return false;
            list.Add(new Panel {handle=m,primary=(info.flags&1)!=0,dpiX=x,dpiY=y,bounds=ToBox(info.area),work=ToBox(info.work)});
            return true;
        },IntPtr.Zero);
        if(!success || list.Count==0)throw new Exception("display-enumeration");
        list.Sort(delegate(Panel a,Panel b){
            if(a.primary!=b.primary)return a.primary?-1:1;
            int x=a.bounds.left.CompareTo(b.bounds.left);
            return x!=0?x:a.bounds.top.CompareTo(b.bounds.top);
        });
        for(int i=0;i<list.Count;i++) list[i].index=i;
        return list.ToArray();
    }
    static void CheckPath(string path,string root) {
        if(String.IsNullOrWhiteSpace(path) || !path.StartsWith(root,StringComparison.OrdinalIgnoreCase) ||
           !path.EndsWith(Suffix,StringComparison.OrdinalIgnoreCase) ||
           !String.Equals(Path.GetFullPath(path),path,StringComparison.OrdinalIgnoreCase) ||
           path.Contains("..\\") || path.IndexOf(':',2)>=0) throw new Exception("outside-isolated-root");
    }
    static string FinalPath(SafeFileHandle handle) {
        var buf=new StringBuilder(32768);
        uint length=GetFinalPathNameByHandle(handle,buf,(uint)buf.Capacity,0);
        if(length==0 || length>=buf.Capacity || !buf.ToString().StartsWith(@"\\?\")) throw new Exception("physical-path");
        return buf.ToString().Substring(4);
    }
    public static string LocalDirectory(string path) {
        if(path.Length<3 || path[1]!=':' || path[2]!='\\')throw new Exception("not-local-directory");
        using(var h=CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)){
            if(h.IsInvalid)throw new Exception("directory-unavailable");
            return FinalPath(h).TrimEnd('\\');
        }
    }
    static string Physical(string path,string root) {
        CheckPath(path,root);
        using(var file=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
            string physical=FinalPath(file.SafeFileHandle);
            CheckPath(physical,root);
            byte[] prefix=Encoding.UTF8.GetBytes("\ufeff# Lumina WebView Window/1");
            byte[] actual=new byte[prefix.Length];
            if(file.Read(actual,0,actual.Length)!=prefix.Length) throw new Exception("component-header");
            for(int i=0;i<prefix.Length;i++)if(prefix[i]!=actual[i]) throw new Exception("component-header");
            int end=file.ReadByte();
            if(end!=10 && end!=13)throw new Exception("component-version");
            return physical;
        }
    }
    public static void ValidateCommand(string line,string expected,string root) {
        int n;
        IntPtr args=CommandLineToArgvW(line,out n);
        if(args==IntPtr.Zero)throw new Exception("component-command");
        try {
            if(n!=9) throw new Exception("component-arguments");
            var argv=new string[n];
            for(int i=0;i<n;i++)argv[i]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(args,i*IntPtr.Size));
            var first=new HashSet<string>(new[]{argv[1],argv[2]},StringComparer.OrdinalIgnoreCase);
            if(!first.SetEquals(new[]{"-NoLogo","-NoProfile"}) ||
               !String.Equals(String.Join(" ",argv,3,5),"-NonInteractive -STA -WindowStyle Hidden -File",StringComparison.OrdinalIgnoreCase))
               throw new Exception("component-command");
            if(!String.Equals(Physical(argv[8],root),Physical(expected,root),StringComparison.OrdinalIgnoreCase))
               throw new Exception("component-script-mismatch");
        } finally {LocalFree(args);}
    }
    static void ValidateFrame(IntPtr h,int pid) {
        uint id;
        if(h==IntPtr.Zero || GetWindowThreadProcessId(h,out id)==0 || id!=pid ||
           GetAncestor(h,2)!=h || GetWindow(h,4)!=IntPtr.Zero)throw new Exception("component-hwnd");
    }
    public static Frame Inspect(IntPtr h,int pid,Panel[] list) {
        ValidateFrame(h,pid);
        IntPtr current=MonitorFromWindow(h,2);
        Panel panel=Array.Find(list,delegate(Panel p){return p.handle==current;});
        RECT r;
        if(panel==null || !GetWindowRect(h,out r))throw new Exception("display-changed");
        var area=panel.work;
        bool visible=IsWindowVisible(h) && !IsIconic(h);
        return new Frame {monitor=panel.index,dpi=GetDpiForWindow(h),rect=ToBox(r),
            state=IsIconic(h)?"minimized":IsZoomed(h)?"maximized":"normal",visible=visible,enabled=IsWindowEnabled(h),
            fullyVisible=visible && r.left>=area.left && r.top>=area.top && r.right<=area.right && r.bottom<=area.bottom};
    }
    static void Place(IntPtr h,int pid,int x,int y,int w,int height) {
        ValidateFrame(h,pid);
        if(!IsWindowVisible(h)||!IsWindowEnabled(h)||IsIconic(h)||IsZoomed(h)) throw new Exception("window-not-normal");
        if(!SetWindowPos(h,IntPtr.Zero,x,y,w,height,0x0214)) throw new Exception("window-position");
    }
    public static Frame Move(IntPtr h,int pid,Panel[] list,int index,int width,int height) {
        Frame first=Inspect(h,pid,list);
        if(!first.visible || !first.enabled || first.state!="normal" || !first.fullyVisible) throw new Exception("need-visible-restored-window");
        if(index==-1)index=first.monitor;
        if(index<0||index>=list.Length)throw new Exception("unknown-monitor");
        var target=list[index];var area=target.work;
        MINMAX limits=new MINMAX();
        IntPtr ignored;
        // Read sizing constraints from this validated top-level window only.
        if(SendMessageTimeout(h,36,IntPtr.Zero,ref limits,2,750,out ignored)==IntPtr.Zero) throw new Exception("minimum-unavailable");
        int minW=Math.Max(limits.minW,(int)Math.Ceiling(490*target.dpiX/96.0));
        int minH=Math.Max(limits.minH,(int)Math.Ceiling(410*target.dpiY/96.0));
        if(minW>area.width || minH>area.height)throw new Exception("display-too-small");
        int w=Math.Min(area.width,Math.Max(minW,width==0?first.rect.width:width));
        int ht=Math.Min(area.height,Math.Max(minH,height==0?first.rect.height:height));
        var original=first.rect;
        try{
            for(int pass=0;pass<2;pass++){
                Place(h,pid,area.left+(area.width-w)/2,area.top+(area.height-ht)/2,w,ht);
                System.Threading.Thread.Sleep(140);
                var after=Inspect(h,pid,list);
                if(after.monitor==index && after.fullyVisible && after.state=="normal" &&
                   (pass==1 || (after.rect.width==w && after.rect.height==ht))) return after;
                if(after.rect.width>area.width || after.rect.height>area.height)break;
            }
            throw new Exception("placement-not-contained");
        } catch {
            Place(h,pid,original.left,original.top,original.width,original.height);
            throw;
        }
    }
    public static Usage Sample(int pid,bool owner,long parentCreated) {
        IntPtr h=OpenProcess(0x1000,false,pid);
        if(h==IntPtr.Zero)throw new Exception("process-access");
        try {
            var path=new StringBuilder(32768);int cap=path.Capacity;
            if(!QueryFullProcessImageName(h,0,path,ref cap) ||
               !String.Equals(Path.GetFileName(path.ToString()),owner?"powershell.exe":"msedgewebview2.exe",StringComparison.OrdinalIgnoreCase))
                throw new Exception("process-changed");
            long created,exit,kernel,user;
            if(!GetProcessTimes(h,out created,out exit,out kernel,out user) || exit!=0 || created<parentCreated)
                throw new Exception("process-reused");
            var memory=new MEMORY {cb=(uint)Marshal.SizeOf(typeof(MEMORY))};
            if(!GetProcessMemoryInfo(h,ref memory,memory.cb) || memory.privateWorkingSet>memory.workingSet)
                throw new Exception("memory-counters");
            return new Usage {pid=pid,role=owner?"window":"webview2",created=created,cpuMs=(kernel+user)/10000.0,
                privateWorkingSetBytes=memory.privateWorkingSet,workingSetBytes=memory.workingSet,
                peakWorkingSetBytesIncludingShared=memory.peakWorkingSet,privateCommitBytes=memory.privateUsage};
        } finally {CloseHandle(h);}
    }
}
'@
}

function Read-LuminaOwnerMarker([string]$File) {
    $info=[IO.FileInfo]::new($File)
    if(!$info.Exists -or $info.Length -gt 8192 -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'invalid-owner-marker'}
    return [IO.File]::ReadAllText($File,[Text.Encoding]::UTF8) | ConvertFrom-Json
}
function Get-LuminaProbeRoot {
    $area='D:\projects\DSH-plugin\.astra'
    if([LuminaDisplayProbe]::LocalDirectory($area) -ne $area){throw 'unexpected-project-root'}
    if(!$OwnedName){return $area+'\'}
    if($OwnedName -cnotmatch '^[a-z][a-z0-9-]{0,40}$'){throw 'invalid-lab-name'}
    $pointer=Read-LuminaOwnerMarker (Join-Path $area ('owned-'+$OwnedName+'.json'))
    if($pointer.root -isnot [string]){throw 'invalid-lab-pointer'}
    $lab=$pointer.root
    $leaf=[IO.Path]::GetFileName($lab)
    if($leaf -cnotmatch '^lumina-owner-[a-zA-Z0-9]{6}$' -or $lab -cne [IO.Path]::GetFullPath($lab)){throw 'invalid-lab-leaf'}
    $expected=[LuminaDisplayProbe]::LocalDirectory($env:TEMP)
    if([IO.Path]::GetDirectoryName($lab) -ne $expected){
        # The isolated Desktop sets TEMP to its own child tmp directory.
        if($expected -ne (Join-Path $lab 'tmp')){throw 'unexpected-temporary-parent'}
        $expected=[LuminaDisplayProbe]::LocalDirectory((Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Temp'))
    }
    if([IO.Path]::GetDirectoryName($lab) -ne $expected -or [LuminaDisplayProbe]::LocalDirectory($lab) -ne $lab){throw 'redirected-lab'}
    $marker=Read-LuminaOwnerMarker (Join-Path $lab 'isolation.json')
    if($marker.root -cne $lab -or $marker.kind -cne 'desktop' -or $marker.purpose -cne 'lumina-synthetic-v1'){throw 'invalid-isolation-marker'}
    return $lab+'\'
}
function Get-LuminaProbeOwner {
    if($LabParent -le 0 -or $OwnerPid -le 0 -or $WindowHandle -le 0 -or $LabParent -eq $OwnerPid){throw 'invalid-identity'}
    $row=Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $OwnerPid AND ParentProcessId = $LabParent AND Name = 'powershell.exe'" -Property ProcessId,ParentProcessId,CommandLine,ExecutablePath
    if(!$row -or $row.ExecutablePath -ne (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')){throw 'unverified-host-child'}
    $parent=Get-Process -Id $LabParent -ErrorAction Stop
    $owner=Get-Process -Id $OwnerPid -ErrorAction Stop
    if($owner.MainWindowHandle.ToInt64() -ne $WindowHandle -or $parent.StartTime -gt $owner.StartTime){throw 'owner-handle-or-reuse'}
    [LuminaDisplayProbe]::ValidateCommand($row.CommandLine,$ScriptPath,(Get-LuminaProbeRoot))
    return $owner.StartTime.ToFileTimeUtc()
}
function Get-LuminaOwnedSample([Int64]$Created) {
    $root=[LuminaDisplayProbe]::Sample($OwnerPid,$true,$Created)
    if($root.created -ne $Created){throw 'renderer-replaced'}
    $seen=@{};$seen[$OwnerPid]=$Created
    $current=@($OwnerPid);$result=@($root);$unknown=@()
    for($depth=0;$current.Count -gt 0 -and $depth -lt 8;$depth++) {
        $scope=($current | ForEach-Object {"ParentProcessId = $_"}) -join ' OR '
        $rows=Get-CimInstance -ClassName Win32_Process -Filter "Name = 'msedgewebview2.exe' AND ($scope)" -Property ProcessId,ParentProcessId
        $current=@()
        foreach($row in $rows){
            $childId=[int]$row.ProcessId
            $parentId=[int]$row.ParentProcessId
            if(!$seen.ContainsKey($parentId) -or $seen.ContainsKey($childId)){continue}
            try{$sample=[LuminaDisplayProbe]::Sample($childId,$false,$seen[$parentId])}
            catch{$unknown+=$childId;continue}
            $current+=$childId;$seen[$childId]=$sample.created;$result+=$sample
            if($result.Count -gt 128){throw 'unexpected-process-tree'}
        }
    }
    return [ordered]@{
        count=$result.Count;unknownPids=$unknown;processes=$result
        privateWorkingSetBytes=($result|Measure-Object privateWorkingSetBytes -Sum).Sum
        workingSetBytesIncludingShared=($result|Measure-Object workingSetBytes -Sum).Sum
        privateCommitBytes=($result|Measure-Object privateCommitBytes -Sum).Sum
    }
}

function Invoke-LuminaProbe {
    if(![Environment]::Is64BitProcess){throw 'requires-x64'}
    if($Action -eq 'inspect' -and ($Width -or $Height -or $Monitor -ne -1)){throw 'inspect-does-not-move'}
    if($Action -eq 'resize' -and (!$Width -or !$Height)){throw 'expected-pixel-size'}
    Initialize-LuminaDisplayProbe
    $created=Get-LuminaProbeOwner
    $monitors=[LuminaDisplayProbe]::Panels()
    $handle=[IntPtr]$WindowHandle
    $before=[LuminaDisplayProbe]::Inspect($handle,$OwnerPid,$monitors)
    if($Action -ne 'inspect'){[void][LuminaDisplayProbe]::Move($handle,$OwnerPid,$monitors,$Monitor,$Width,$Height)}
    $timer=[Diagnostics.Stopwatch]::StartNew()
    $start=Get-LuminaOwnedSample $created
    Start-Sleep -Milliseconds $SampleMs
    $end=Get-LuminaOwnedSample $created
    $timer.Stop()
    if((Get-LuminaProbeOwner) -ne $created){throw 'owner-replaced'}
    $after=[LuminaDisplayProbe]::Inspect($handle,$OwnerPid,$monitors)
    if($Action -ne 'inspect' -and (!$after.fullyVisible -or ($Monitor -ge 0 -and $after.monitor -ne $Monitor))){throw 'window-geometry-changed'}
    $delta=0.0;$same=0
    foreach($item in $end.processes) {
        $prior=$start.processes | Where-Object { $_.pid -eq $item.pid -and $_.created -eq $item.created } | Select-Object -First 1
        if($prior){$same++;$delta+=$item.cpuMs-$prior.cpuMs}
    }
    $complete=($start.count -eq $same -and $end.count -eq $same -and !$start.unknownPids.Count -and !$end.unknownPids.Count -and $same -gt 1)
    return [ordered]@{
        ok=$true;action=$Action;hostPid=$LabParent;pid=$OwnerPid;handle=$WindowHandle
        monitorCount=$monitors.Length;monitors=$monitors;before=$before;after=$after
        metrics=[ordered]@{
            samplePauseMs=$SampleMs;elapsedWithQueriesMs=$timer.ElapsedMilliseconds;complete=$complete
            stableProcessCount=$same;cpuDeltaMs=[Math]::Round($delta,3)
            privateWorkingSetPeakSampleBytes=[Math]::Max($start.privateWorkingSetBytes,$end.privateWorkingSetBytes)
            start=$start;end=$end
        }
    }
}
try{$writer.WriteLine((Invoke-LuminaProbe | ConvertTo-Json -Depth 10 -Compress))}
catch{$writer.WriteLine((@{ok=$false;error=$_.Exception.GetBaseException().Message;line=$_.InvocationInfo.ScriptLineNumber} | ConvertTo-Json -Compress))}

