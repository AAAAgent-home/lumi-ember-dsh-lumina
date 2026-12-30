# Lumina WebView Window/1
# Private, fixed-resource WebView2 renderer. No listener, shell commands, remote
# debugging, shared page profile or script evaluation of Host data. The Desktop Host
# owns all session state and authorizes every operation sent to its stdin peer.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$stage = 'architecture'
$compiled = $false
try {
    if (-not [Environment]::Is64BitProcess -or [Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') { throw 'architecture' }
    $stage = 'profile'
    if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA) -or $env:LOCALAPPDATA -notmatch '^[A-Za-z]:[\\/]') { throw 'profile' }
    if ((Get-ChildItem Env: | Where-Object { $_.Name -like 'WEBVIEW2_*' }).Count) { throw 'override' }
    $stage = 'group'
    $groupId = [Environment]::GetEnvironmentVariable('LUMINA_VIEW_GROUP')
    $slot = [Environment]::GetEnvironmentVariable('LUMINA_VIEW_SLOT')
    if ($null -eq $slot) { $slot = '0' } else {
        [Environment]::SetEnvironmentVariable('LUMINA_VIEW_SLOT',$null,'Process')
        if ($slot -cnotmatch '\A[0-5]\z' -or $null -eq $groupId) { throw 'slot' }
    }
    $groupKey = ''
    if ($null -ne $groupId) {
        [Environment]::SetEnvironmentVariable('LUMINA_VIEW_GROUP',$null,'Process')
        if ($groupId -cnotmatch '\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z') { throw 'group-id' }
        $groupKey = $groupId.Replace('-','')
    }
    $stage = 'dependency'
    $bin = [IO.Path]::Combine($PSScriptRoot, 'webview2')
    $assets = [IO.Path]::Combine([IO.Path]::GetDirectoryName($PSScriptRoot), 'assets')
    foreach ($folder in @($PSScriptRoot,$bin,$assets)) {
        if ([IO.File]::GetAttributes($folder) -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
    }
    # Windows PowerShell 5.1 may hash long files but fail Assembly.LoadFrom
    # with 80070002. Use only the existing package manager projection for
    # these three pinned DLLs. Never run a script or read assets via a link.
    if ([IO.Path]::Combine($bin,'Microsoft.Web.WebView2.WinForms.dll').Length -ge 260) {
        $package=[IO.DirectoryInfo]::new($PSScriptRoot).Parent
        $inner=$package.Parent.Parent
        $store=$inner.Parent.Parent
        if ($package.Name -ceq 'dsh-lumina' -and $package.Parent.Name -ceq '@lumi-ember' -and
            $inner.Name -ceq 'node_modules' -and $store.Name -ceq '.pnpm' -and $store.Parent.Name -ceq 'node_modules') {
            $scope=[IO.Path]::Combine($store.Parent.FullName,'@lumi-ember')
            $direct=[IO.Path]::Combine($scope,'dsh-lumina')
            $candidate=[IO.Path]::Combine($direct,'suite','webview2')
            if ([IO.Path]::Combine($candidate,'Microsoft.Web.WebView2.WinForms.dll').Length -lt 260 -and
                [IO.Directory]::Exists($scope) -and -not ([IO.File]::GetAttributes($scope) -band [IO.FileAttributes]::ReparsePoint)) {
                $entry=Get-Item -LiteralPath $direct -Force -ErrorAction SilentlyContinue
                $targets=@($entry.Target)
                if ($entry.LinkType -cin 'Junction','SymbolicLink' -and $targets.Count -eq 1 -and $targets[0] -ceq $package.FullName) {
                    foreach ($verified in @($store.Parent.FullName,$store.FullName,$inner.Parent.FullName,$inner.FullName,
                        $package.Parent.FullName,$package.FullName,[IO.Path]::GetDirectoryName($candidate),$candidate)) {
                        if ([IO.File]::GetAttributes($verified) -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
                    }
                    $bin=$candidate
                }
            }
        }
    }
    $hashes = @{
        'Microsoft.Web.WebView2.Core.dll' = 'E0D7CE1A7CD11F5BA3CA15986EEF8FEE405B40B72AA69D0FA98030BAA910B9E7'
        'Microsoft.Web.WebView2.WinForms.dll' = '8427511721A4CB7ADA8D0E4466A46EF34106A20F9DFDF51F3FF0B12D969EC494'
        'WebView2Loader.dll' = 'AAB9CEDC175F7C4173A864E4D8B5708CCDE7A2BD5FD07EA7365E85944E6AAFF3'
    }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        foreach ($name in $hashes.Keys) {
            $path = [IO.Path]::Combine($bin,$name)
            if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
            $actual = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($path))).Replace('-','')
            if ($actual -ne $hashes[$name]) { throw 'dependency' }
        }
    } finally { $sha.Dispose() }
    $core = [IO.Path]::Combine($bin, 'Microsoft.Web.WebView2.Core.dll')
    $forms = [IO.Path]::Combine($bin, 'Microsoft.Web.WebView2.WinForms.dll')
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Runtime.Serialization
    [void][Reflection.Assembly]::LoadFrom($core)
    [void][Reflection.Assembly]::LoadFrom($forms)
    [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($bin)
    $stage = 'compile'
    $refs = @('System.dll','System.Core.dll','System.Xml.dll','System.Runtime.Serialization.dll','System.Windows.Forms.dll','System.Drawing.dll',$core,$forms)
    Add-Type -ReferencedAssemblies $refs -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

public sealed class LuminaView : Form {
    public static string StartupStage = "initialization";
    const string Origin = "https://lumina-window.example.invalid/";
    const string Page = Origin + "workspace.html";
    const string Caption = "流眄 · ";
    const string Headers =
        "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\n" +
        "Cross-Origin-Resource-Policy: same-origin\r\nReferrer-Policy: no-referrer\r\n" +
        "Permissions-Policy: camera=(), microphone=(), display-capture=(), geolocation=(), clipboard-read=(), clipboard-write=(), usb=(), serial=(), payment=(), fullscreen=(), publickey-credentials-get=()\r\n" +
        "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; base-uri 'none'; connect-src 'none'; object-src 'none'; worker-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'\r\n";
    // Never read clipboard contents or put them on stdio. Only the browser's
    // default selection and plain-text editor actions can use this allowance.
    const string InputPolicy = @"
(()=>{
 'use strict';
 const block=e=>{e.preventDefault();e.stopImmediatePropagation()};
 const active=()=>document.visibilityState==='visible' && document.hasFocus();
 const editor=n=>n===document.activeElement && !n?.disabled && !n?.readOnly &&
   ((n instanceof HTMLTextAreaElement && n.id==='draft') ||
    (n instanceof HTMLInputElement && n.id==='search' && ['text','search'].includes(n.type)));
 let pending=null;
 const clear=()=>{pending=null};
 const arm=(kind,target,body)=>{
   const action={kind,target,body};
   pending=action;
   setTimeout(()=>{if(pending===action)clear()},body?0:1000);
 };
 window.addEventListener('blur',clear,true);
 document.addEventListener('visibilitychange',clear,true);
 window.addEventListener('pointerdown',clear,true);
 window.addEventListener('keydown',e=>{
   clear();
   if(!e.isTrusted || !active() || e.altKey || e.isComposing)return;
   let kind;
   if(e.ctrlKey || e.metaKey){
     const key=e.key.toLowerCase();
     if(!e.shiftKey && (key==='c' || key==='insert' || e.code==='KeyC'))kind='copy';
     if(!e.shiftKey && (key==='x' || e.code==='KeyX'))kind='cut';
     if(key==='v' || e.code==='KeyV')kind='paste';
   }else if(e.shiftKey){
     if(e.key==='Insert')kind='paste';
     if(e.key==='Delete')kind='cut';
   }
   if(kind==='copy' || (kind && editor(e.target)))arm(kind,e.target,null);
 },true);
 window.addEventListener('click',e=>{
   clear();
   if(e.target.closest?.('a,input[type=file]')){block(e);return}
   if(!e.isTrusted || !active())return;
   const button=e.target.closest?.('#messages article .meta button[data-lm-copy]');
   if(!button || button.disabled)return;
   const body=button.closest('article')?.querySelector(':scope > .body');
   if(body)arm('copy',button,body);
 },true);
 window.addEventListener('click',clear,false);
 for(const kind of ['copy','cut','paste'])window.addEventListener(kind,e=>{
   const action=pending;
   clear();
   if(!e.isTrusted || !active() || action?.kind!==kind){block(e);return}
   if(kind==='copy'){
     const s=window.getSelection();
     const n=document.activeElement;
     const selected=s && s.rangeCount===1 && !s.isCollapsed;
     const field=(n instanceof HTMLTextAreaElement || n instanceof HTMLInputElement) && n.selectionEnd>n.selectionStart;
     if(action.body){
       if(!selected || !action.body.isConnected || !action.body.contains(s.anchorNode) ||
          !action.body.contains(s.focusNode)){block(e);return}
     }else if(!selected && !field){block(e);return}
   }else if(e.target!==action.target || !editor(e.target)){block(e);return}
   // Other listeners never receive ClipboardEvent data. No preventDefault
   // here: Chromium performs the native copy, cut or plain-text paste.
   e.stopImmediatePropagation();
 },true);
 for(const kind of ['dragstart','dragover','drop'])window.addEventListener(kind,block,true);
 for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','showOpenFilePicker','showSaveFilePicker','showDirectoryPicker','print'])
   Object.defineProperty(window,k,{value:undefined});
})();";
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
    static readonly HashSet<string> Allowed = new HashSet<string>(StringComparer.Ordinal) {
        "catalog","select","send","create","main","refresh","earlier","latest","open","focusMain","copy","model","stop","appearance","windows"
    };
    [DataContract]
    sealed class Packet {
        [DataMember] public string type {get;set;}
        [DataMember] public string version {get;set;}
        [DataMember] public string title {get;set;}
        [DataMember] public bool? hasDraft {get;set;}
        [DataMember] public string theme {get;set;}
    }
    // Parsed only on the private Host pipe. The page cannot send placements.
    [DataContract]
    sealed class Placement {
        [DataMember] public object action {get;set;}
        [DataMember] public object slot {get;set;}
        [DataMember] public object total {get;set;}
        [DataMember] public object screen {get;set;}
        [DataMember] public object handle {get;set;}
        [DataMember] public object hwnd {get;set;}
        [DataMember] public object target {get;set;}
        [DataMember] public object pid {get;set;}
        [DataMember] public object force {get;set;}
    }
    [DataContract]
    sealed class WindowReport {
        [DataMember(Order=1)] public string type {get;set;}
        [DataMember(Order=2)] public bool visible {get;set;}
        [DataMember(Order=3)] public bool focused {get;set;}
        [DataMember(Order=4)] public bool draft {get;set;}
        [DataMember(Order=5)] public string screen {get;set;}
    }
    static readonly DataContractJsonSerializer ReportJson=new DataContractJsonSerializer(typeof(WindowReport));
    sealed class Resource {
        public byte[] Bytes;
        public string Path;
        public string Mime;
        public CoreWebView2WebResourceContext Context;
    }
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr handle,int key,ref int value,int size);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point,uint flags);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int kind,out uint x,out uint y);
    // ProcessBasicInformation on this renderer only. Bind the UUID to the
    // live parent process and its creation time without a global WMI query.
    [StructLayout(LayoutKind.Sequential)]
    struct OwnProcess { public IntPtr reserved,peb,reserved1,reserved2,self,parent; }
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr handle,int kind,out OwnProcess info,int length,out int returned);
    // A wait-only handle is bound while this environment still identifies
    // its browser. No process enumeration, PID lookup at shutdown or control.
    [DllImport("kernel32.dll")] static extern Microsoft.Win32.SafeHandles.SafeWaitHandle OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(Microsoft.Win32.SafeHandles.SafeWaitHandle handle,uint milliseconds);
    static string OwnerKey(string id) {
        if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"\A[0-9a-f]{32}\z")) throw new IOException("group-key");
        using(var current=Process.GetCurrentProcess()) {
            OwnProcess info;int length;
            if(NtQueryInformationProcess(current.Handle,0,out info,Marshal.SizeOf(typeof(OwnProcess)),out length)!=0 ||
                length<Marshal.SizeOf(typeof(OwnProcess)) || info.self.ToInt64()!=current.Id ||
                info.parent.ToInt64()<=0 || info.parent==info.self) throw new IOException("group-owner");
            using(var owner=Process.GetProcessById(info.parent.ToInt32())) {
                if(owner.HasExited || owner.StartTime>current.StartTime) throw new IOException("group-owner");
                return id+"-"+owner.Id.ToString("x")+"-"+owner.StartTime.ToFileTimeUtc().ToString("x");
            }
        }
    }
    readonly Dictionary<string,Resource> files = new Dictionary<string,Resource>(StringComparer.Ordinal);
    readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(),Utf8) {AutoFlush=true};
    readonly StreamReader input = new StreamReader(Console.OpenStandardInput(),Utf8,false);
    readonly Timer timer = new Timer {Interval=50};
    readonly Stopwatch started = Stopwatch.StartNew();
    readonly Stopwatch releasing = new Stopwatch();
    readonly WebView2 browser = new WebView2();
    readonly string profile;
    readonly string groupRoot, marker, groupKey;
    readonly System.Threading.Mutex gate;
    FileStream membership;
    CoreWebView2Environment environment;
    CoreWebView2 core;
    readonly TaskCompletionSource<bool> ready = new TaskCompletionSource<bool>();
    Form confirmation;
    bool shuttingDown, announced, pageLoaded, pageReady, navigated, hasDraft;
    bool formClosed, freshGroup, creatingEnvironment, controllerRequested;
    uint browserId, exitedBrowserId;
    Microsoft.Win32.SafeHandles.SafeWaitHandle browserWait;
    bool? lastVisible, lastFocused;
    bool placing,lastDraft;
    string lastScreen;
    int result;

    static string DirectoryPath(string path) {
        string full=Path.GetFullPath(path);
        if (!Directory.Exists(full)) Directory.CreateDirectory(full);
        if ((File.GetAttributes(full)&FileAttributes.ReparsePoint)!=0) throw new IOException("link");
        return full;
    }
    static void Validate(string path) {
        var info=new FileInfo(path);
        if (!info.Exists || (info.Attributes&FileAttributes.ReparsePoint)!=0 ||
            (info.Directory.Attributes&FileAttributes.ReparsePoint)!=0 ||
            (info.Directory.Parent.Attributes&FileAttributes.ReparsePoint)!=0 || info.Length>16777216)
            throw new IOException("asset");
    }
    static byte[] ReadAsset(string path) {
        Validate(path);
        using(var file=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            Validate(path);
            if(file.Length>16777216) throw new IOException("asset");
            using(var reader=new BinaryReader(file)) return reader.ReadBytes((int)file.Length);
        }
    }
    void Map(string root,string name,string mime,CoreWebView2WebResourceContext context,bool required) {
        // Only constant paths reach the filesystem. A request URL never becomes a path.
        string path=Path.Combine(root,name);
        if (!required && !File.Exists(path)) return;
        Validate(path);
        var data=context==CoreWebView2WebResourceContext.Image ? null : ReadAsset(path);
        files.Add(Origin+name,new Resource {Path=path,Bytes=data,Mime=mime,Context=context});
    }
    void Locked(Action action) {
        bool entered=false;
        try {
            try {entered=gate.WaitOne(3000);} catch(System.Threading.AbandonedMutexException) {entered=true;}
            if(!entered) throw new IOException("group-busy");
            action();
        } finally {if(entered)gate.ReleaseMutex();}
    }
    bool IsCurrentGroup() {
        var root=new DirectoryInfo(groupRoot);
        var stamp=new FileInfo(marker);
        return root.Exists && (root.Attributes&FileAttributes.ReparsePoint)==0 &&
            (root.Parent.Attributes&FileAttributes.ReparsePoint)==0 &&
            (root.Parent.Parent.Attributes&FileAttributes.ReparsePoint)==0 &&
            (root.Parent.Parent.Parent.Attributes&FileAttributes.ReparsePoint)==0 &&
            stamp.Exists && (stamp.Attributes&FileAttributes.ReparsePoint)==0 &&
            stamp.Length==groupKey.Length && File.ReadAllText(marker,Encoding.ASCII)==groupKey;
    }
    bool HasPeers() {
        return Directory.GetFiles(groupRoot,"member-*.tmp",SearchOption.TopDirectoryOnly).Length!=0;
    }
    void JoinGroup() {
        Locked(delegate {
            if(Directory.Exists(groupRoot)) {
                // A stale group with no live leases is never reused.
                if(!IsCurrentGroup() || !HasPeers()) throw new IOException("stale-group");
            } else {
                DirectoryPath(groupRoot);
                using(var file=new FileStream(marker,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    var data=Encoding.ASCII.GetBytes(groupKey);
                    file.Write(data,0,data.Length);
                }
                freshGroup=true;
            }
            DirectoryPath(profile);
            // The OS closes this handle on an unexpected process exit too.
            string path=Path.Combine(groupRoot,"member-"+Guid.NewGuid().ToString("N")+".tmp");
            membership=new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read,1,FileOptions.DeleteOnClose);
        });
    }
    LuminaView(string assets,string local,string key,int slot) {
        StartupStage="resource";
        Map(assets,"workspace.html","text/html; charset=utf-8",CoreWebView2WebResourceContext.Document,true);
        Map(assets,"window-hub.js","text/javascript; charset=utf-8",CoreWebView2WebResourceContext.Script,true);
        Map(assets,"workspace.js","text/javascript; charset=utf-8",CoreWebView2WebResourceContext.Script,true);
        Map(assets,"workspace.css","text/css; charset=utf-8",CoreWebView2WebResourceContext.Stylesheet,true);
        Map(assets,"suite-springs.css","text/css; charset=utf-8",CoreWebView2WebResourceContext.Stylesheet,false);
        Map(assets,"lumina-icon.png","image/png",CoreWebView2WebResourceContext.Image,false);
        foreach(string name in new string[]{"everyday","field","walls/observatory","walls/train","walls/aurora","walls/orbit",
            "everyday-mascot-normal","field-mascot-normal","everyday-observatory","field-observatory","field-wide","wide","circuit"})
            Map(assets,name+".webp","image/webp",CoreWebView2WebResourceContext.Image,false);
        // Reviewed, fixed names only. Bytes are opened lazily in Serve.
        foreach(string name in new string[]{"observatory","train","aurora","orbit"})
            Map(assets,"walls/thumbs/"+name+".webp","image/webp",CoreWebView2WebResourceContext.Image,false);
        foreach(string name in new string[]{"lm-still-glasshouse","lm-still-aquarium","lm-still-piano","lm-still-archives",
            "lm-still-harbor","lm-still-lanterns","lm-still-airmail","lm-still-mirror"})
            foreach(string size in new string[]{"lite","native","thumbs"})
                Map(assets,"stills/"+size+"/"+name+".webp","image/webp",CoreWebView2WebResourceContext.Image,false);
        StartupStage="profile";
        string home=DirectoryPath(Path.Combine(DirectoryPath(local),"LuminaDSH"));
        string baseDir=DirectoryPath(Path.Combine(home,"WebView2"));
        if(String.IsNullOrEmpty(key)) {
            string unique=Path.Combine(baseDir,"window-"+Guid.NewGuid().ToString("N"));
            if (Directory.Exists(unique)) throw new IOException("profile");
            profile=DirectoryPath(unique);
        } else {
            StartupStage="group";
            groupKey=OwnerKey(key);
            groupRoot=Path.Combine(baseDir,"g-"+groupKey.Substring(0,groupKey.LastIndexOf('-')));
            marker=Path.Combine(groupRoot,".lumina-group");
            profile=Path.Combine(groupRoot,"r");
            gate=new System.Threading.Mutex(false,@"Local\LuminaDSH-WebView2-"+groupKey);
            JoinGroup();
        }

        StartupStage="initialization";
        Text=Caption+"独立工作区";
        ShowIcon=false;
        ShowInTaskbar=true;
        StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.Sizable;
        MinimizeBox=true;
        MaximizeBox=true;
        AutoScaleMode=AutoScaleMode.None;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        float scale=1;
        try { scale=Math.Max(1,GetDpiForWindow(Handle)/96f); } catch(EntryPointNotFoundException) { }
        int w=Math.Min((int)(1160*scale),(int)(area.Width*.95));
        int h=Math.Min((int)(800*scale),(int)(area.Height*.94));
        MinimumSize=new Size(Math.Min(w,(int)(490*scale)),Math.Min(h,(int)(410*scale)));
        StartPosition=FormStartPosition.Manual;
        // Keep the first window centred. Stagger subsequent windows within
        // this monitor, leaving already moved or tiled windows untouched.
        int offset=((slot+1)/2)*(slot%2==0?-1:1);
        int step=(int)Math.Round(32*scale);
        int x=area.Left+(area.Width-w)/2+offset*Math.Min(step,(area.Width-w)/6);
        int y=area.Top+(area.Height-h)/2+offset*Math.Min(step,(area.Height-h)/6);
        Bounds=new Rectangle(x,y,w,h);
        browser.Dock=DockStyle.Fill;
        AllowDrop=false;
        string theme=Environment.GetEnvironmentVariable("LUMINA_VIEW_THEME");
        Environment.SetEnvironmentVariable("LUMINA_VIEW_THEME",null);
        ApplyTheme(theme=="light");
        SystemColorsChanged+=delegate { ApplyTheme(lightTheme); };
        Controls.Add(browser);
        Shown+=OnShown;
        Activated+=delegate { PublishVisibility(); };
        Deactivate+=delegate { PublishVisibility(); };
        Resize+=delegate { PublishVisibility(); };
        LocationChanged+=delegate { PublishVisibility(); };
        VisibleChanged+=delegate { PublishVisibility(); };
        FormClosing+=BeforeClose;
        FormClosed+=delegate {
            shuttingDown=true;
            timer.Stop();
            formClosed=true;
            // Exclude this view from new group selection immediately. Only
            // acknowledge "closed" once the bounded release has completed.
            if(announced) SendRetirement("{\"type\":\"retiring\"}");
        };
        timer.Tick+=CheckWindow;
    }

    void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs e) {
        Resource file;
        try {
            if (e.Request.Method=="GET" && files.TryGetValue(e.Request.Uri,out file) && e.ResourceContext==file.Context) {
                var stream=new MemoryStream(file.Bytes??ReadAsset(file.Path),false);
                e.Response=environment.CreateWebResourceResponse(stream,200,"OK",
                    "Content-Type: "+file.Mime+"\r\n"+Headers);
            } else {
                e.Response=environment.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"Forbidden",Headers);
            }
        } catch { Stop("resource"); }
    }
    // Only this window. The OS keeps caption buttons, resizing and snap.
    // Older versions may decline the Win11 caption attributes.
    bool lightTheme;
    bool? lastContrast;
    void ApplyTheme(bool light) {
        if(shuttingDown || IsDisposed || !IsHandleCreated) return;
        bool contrast=SystemInformation.HighContrast;
        if(lastContrast==contrast && lightTheme==light && !contrast) return;
        lightTheme=light;
        lastContrast=contrast;
        Color paper=light?Color.FromArgb(250,253,255):Color.FromArgb(17,18,31);
        Color ink=light?Color.FromArgb(34,36,53):Color.FromArgb(246,251,253);
        BackColor=contrast?SystemColors.Window:paper;
        browser.DefaultBackgroundColor=BackColor;
        int dark=light||contrast?0:1;
        int caption=contrast?-1:ColorTranslator.ToWin32(paper);
        int text=contrast?-1:ColorTranslator.ToWin32(ink);
        try {
            DwmSetWindowAttribute(Handle,20,ref dark,sizeof(int));
            DwmSetWindowAttribute(Handle,35,ref caption,sizeof(int));
            DwmSetWindowAttribute(Handle,36,ref text,sizeof(int));
        } catch(DllNotFoundException) {} catch(EntryPointNotFoundException) {}
    }
    async void OnShown(object sender,EventArgs e) {
        try {
            // The Desktop deliberately starts PowerShell with a hidden console.
            if(!IsWindowVisible(Handle)) { Hide(); Show(); }
            timer.Start();
            StartupStage="runtime";
            var options=new CoreWebView2EnvironmentOptions {
                AllowSingleSignOnUsingOSPrimaryAccount=false,
                AreBrowserExtensionsEnabled=false,
                // The SDK default permits multiple processes to share a UDF.
                // Only an explicitly scoped, owner-bound group opts into it.
                ExclusiveUserDataFolderAccess=gate==null,
                IsCustomCrashReportingEnabled=true,
                AdditionalBrowserArguments="--disable-background-networking --disable-component-update --disable-sync --no-first-run --host-resolver-rules=\"MAP * ~NOTFOUND\" --force-webrtc-ip-handling-policy=disable_non_proxied_udp"
            };
            creatingEnvironment=true;
            try { environment=await CoreWebView2Environment.CreateAsync(null,profile,options); }
            finally { creatingEnvironment=false; }
            environment.BrowserProcessExited+=(o,a)=>{exitedBrowserId=a.BrowserProcessId;};
            if (shuttingDown) return;
            StartupStage="controller";
            if (!String.Equals(Path.GetFullPath(environment.UserDataFolder).TrimEnd('\\'),profile,StringComparison.OrdinalIgnoreCase))
                throw new IOException("override");
            var controller=environment.CreateCoreWebView2ControllerOptions();
            string profileName=gate==null?"LuminaWindow":"L"+Process.GetCurrentProcess().Id.ToString("x")+"-"+Guid.NewGuid().ToString("N").Substring(0,12);
            controller.ProfileName=profileName;
            controller.IsInPrivateModeEnabled=true;
            controllerRequested=true;
            await browser.EnsureCoreWebView2Async(environment,controller);
            BindBrowser();
            // A queued quit/EOF must not dispose the form halfway through
            // controller creation, before the runtime can report its exit.
            ReadHost();
            if (shuttingDown) return;
            browser.AllowExternalDrop=false;
            core=browser.CoreWebView2;
            if (!core.Profile.IsInPrivateModeEnabled || core.Profile.ProfileName!=profileName) throw new IOException("private");
            var s=core.Settings;
            s.AreBrowserAcceleratorKeysEnabled=false;
            s.AreDefaultContextMenusEnabled=false;
            s.AreDefaultScriptDialogsEnabled=false;
            s.AreDevToolsEnabled=false;
            s.IsStatusBarEnabled=false;
            s.AreHostObjectsAllowed=false;
            s.IsGeneralAutofillEnabled=false;
            s.IsPasswordAutosaveEnabled=false;
            s.IsZoomControlEnabled=false;
            s.IsPinchZoomEnabled=false;
            s.IsBuiltInErrorPageEnabled=false;
            s.IsSwipeNavigationEnabled=false;
            s.IsWebMessageEnabled=true;
            s.IsScriptEnabled=true;
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested+=Serve;
            core.NavigationStarting+=(o,a)=>{
                if(navigated || a.IsRedirected || a.Uri!=Page) a.Cancel=true;
                else navigated=true;
            };
            core.NavigationCompleted+=(o,a)=>{
                if (shuttingDown || pageLoaded) return;
                if (!a.IsSuccess || core.Source!=Page) { Stop("navigation"); return; }
                pageLoaded=true;
                Announce();
            };
            core.SourceChanged+=delegate {
                if(!shuttingDown && navigated && core.Source!=Page) Stop("source");
            };
            core.FrameNavigationStarting+=(o,a)=>a.Cancel=true;
            core.NewWindowRequested+=(o,a)=>a.Handled=true;
            core.PermissionRequested+=(o,a)=>{
                a.State=CoreWebView2PermissionState.Deny; a.SavesInProfile=false; a.Handled=true;
            };
            core.DownloadStarting+=(o,a)=>{a.Cancel=true;a.Handled=true;};
            core.ClientCertificateRequested+=(o,a)=>{a.Cancel=true;a.Handled=true;};
            core.ServerCertificateErrorDetected+=(o,a)=>a.Action=CoreWebView2ServerCertificateErrorAction.Cancel;
            core.LaunchingExternalUriScheme+=(o,a)=>a.Cancel=true;
            core.SaveAsUIShowing+=(o,a)=>a.Cancel=true;
            core.ScreenCaptureStarting+=(o,a)=>{a.Cancel=true;a.Handled=true;};
            core.BasicAuthenticationRequested+=(o,a)=>a.Cancel=true;
            core.ContextMenuRequested+=(o,a)=>a.Handled=true;
            core.NotificationReceived+=(o,a)=>a.Handled=true;
            core.ProcessFailed+=delegate { Stop("renderer"); };
            core.WindowCloseRequested+=delegate { BeginInvoke(new Action(Close)); };
            core.WebMessageReceived+=Receive;
            StartupStage="navigation";
            await core.AddScriptToExecuteOnDocumentCreatedAsync(InputPolicy);
            if(!shuttingDown) core.Navigate(Page);
        } catch(Exception ex) { Stop(StartupStage+"-"+ex.GetBaseException().HResult.ToString("X8")); }
    }
    static Packet Parse(string line) {
        if (String.IsNullOrEmpty(line) || line[0]!='{' || line.IndexOfAny(new char[]{'\r','\n','\0'})>=0) return null;
        try {
            using(var stream=new MemoryStream(Utf8.GetBytes(line),false))
                return (Packet)new DataContractJsonSerializer(typeof(Packet)).ReadObject(stream);
        } catch { return null; }
    }
    void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
        if(shuttingDown || e.Source!=Page || core.Source!=Page) return;
        try {
            string raw=e.WebMessageAsJson;
            if(raw==null || raw.Length>131072) return;
            Packet data=Parse(raw);
            if (data==null) return;
            if(data.type=="ready") {
                if(data.version=="1") {pageReady=true; Announce();}
                return;
            }
            if(data.type=="ui") {
                if(data.hasDraft.HasValue && data.hasDraft.Value!=hasDraft) {
                    hasDraft=data.hasDraft.Value;
                    PublishVisibility();
                }
                if(!String.IsNullOrWhiteSpace(data.title)) {
                    var title=new StringBuilder(Caption);
                    foreach(char c in data.title) {
                        if(title.Length>=140) break;
                        if(!Char.IsControl(c) && Char.GetUnicodeCategory(c)!=System.Globalization.UnicodeCategory.Format) title.Append(c);
                    }
                    Text=title.ToString();
                }
                return;
            }
            if(announced && Allowed.Contains(data.type)) output.WriteLine(raw);
        } catch { Stop("upstream"); }
    }
    bool VisibleWindow() {return IsHandleCreated && IsWindowVisible(Handle) && WindowState!=FormWindowState.Minimized;}
    void Announce() {
        if(shuttingDown || announced || !pageReady || !pageLoaded || !VisibleWindow()) return;
        try {
            output.WriteLine("{\"type\":\"ready\",\"version\":\"1\",\"visible\":true,\"handle\":"+Handle.ToInt64()+"}");
            announced=true;
            PublishVisibility();
            ready.TrySetResult(true);
        } catch {Stop("handshake");}
    }
    void PublishVisibility() {
        if(!announced || shuttingDown || placing) return;
        try {
            bool visible=VisibleWindow();
            bool focused=visible && ActiveForm==this;
            string screen=Screen.FromHandle(Handle).DeviceName;
            bool changed=lastVisible!=visible || lastFocused!=focused;
            if(!changed && lastDraft==hasDraft && lastScreen==screen) return;
            lastVisible=visible;
            lastFocused=focused;
            lastDraft=hasDraft;
            lastScreen=screen;
            timer.Interval=focused?1000:2500;
            if(changed) core.PostWebMessageAsJson("{\"type\":\"visibility\",\"visible\":"+(visible?"true":"false")+
                ",\"focused\":"+(focused?"true":"false")+"}");
            using(var stream=new MemoryStream()) {
                ReportJson.WriteObject(stream,new WindowReport {type="windowState",visible=visible,
                    focused=focused,draft=hasDraft,screen=screen});
                output.WriteLine(Utf8.GetString(stream.ToArray()));
            }
        } catch {Stop("visibility");}
    }
    static Placement ReadPlacement(string line) {
        if(line.Length>2048) return null;
        try {
            Placement p;
            using(var stream=new MemoryStream(Utf8.GetBytes(line),false))
                p=(Placement)new DataContractJsonSerializer(typeof(Placement)).ReadObject(stream);
            if(p==null || !(p.action is string) || !(p.slot is int) || !(p.total is int) ||
               (p.screen!=null && !(p.screen is string)) || p.handle!=null || p.hwnd!=null ||
               p.target!=null || p.pid!=null || p.force!=null) return null;
            int n=(int)p.total,slot=(int)p.slot;
            if(n<1 || n>6 || slot<0 || slot>=n) return null;
            switch((string)p.action) {
                case "focus": case "minimize": case "close": case "tile": case "cascade": return p;
                default:return null;
            }
        } catch { return null; }
    }
    static int DpiAt(Rectangle area) {
        try {
            var center=new Point(area.Left+area.Width/2,area.Top+area.Height/2);
            uint x,y;
            if(GetDpiForMonitor(MonitorFromPoint(center,2),0,out x,out y)==0 && x>=96 && x<=960)
                return (int)x;
        } catch(EntryPointNotFoundException) {} catch(DllNotFoundException) {}
        return 96;
    }
    static int Pixels(int units,int dpi) {return (units*dpi+48)/96;}
    static Rectangle PlaceBounds(Rectangle area,string action,int slot,int total,int dpi) {
        if(action=="tile") {
            int cols=total<=1?1:total<=4?2:3;
            int rows=(total+cols-1)/cols,row=slot/cols,col=slot%cols;
            // Split odd pixel remainders by edges, not by repeating a rounded
            // width. The last row spans the full work area even with 3 or 5.
            int inRow=Math.Min(cols,total-row*cols);
            int x0=area.Left+(int)((long)area.Width*col/inRow);
            int x1=area.Left+(int)((long)area.Width*(col+1)/inRow);
            int y0=area.Top+(int)((long)area.Height*row/rows);
            int y1=area.Top+(int)((long)area.Height*(row+1)/rows);
            return Rectangle.FromLTRB(x0,y0,x1,y1);
        }
        int steps=total-1;
        int step=Math.Min(Pixels(35,dpi),Math.Min(area.Width,area.Height)/(steps+3));
        int offset=steps*step;
        int w=Math.Min(Pixels(1160,dpi),area.Width-offset);
        int h=Math.Min(Pixels(800,dpi),area.Height-offset);
        return new Rectangle(area.Left+(area.Width-w-offset)/2+slot*step,
            area.Top+(area.Height-h-offset)/2+slot*step,w,h);
    }
    void ApplyPlacement(Placement p) {
        if(p==null || shuttingDown || !IsHandleCreated || IsDisposed) return;
        string action=(string)p.action;
        try {
            placing=true;
            // Close via the same cancellable FormClosing path as the title bar.
            if(action=="close") {Close();return;}
            if(confirmation!=null) {
                if(action=="focus") confirmation.Activate();
                return;
            }
            if(action=="minimize") {WindowState=FormWindowState.Minimized;return;}
            if(action=="focus") {
                if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
                Activate(); // Windows may decline this normal activation request.
                return;
            }
            Screen target=Screen.FromHandle(Handle);
            if(p.screen!=null)foreach(var panel in Screen.AllScreens) {
                if(String.Equals(panel.DeviceName,(string)p.screen,StringComparison.OrdinalIgnoreCase)) {
                    target=panel;break;
                }
            }
            var area=target.WorkingArea;
            if(area.Width<3 || area.Height<2) return;
            int dpi=DpiAt(area);
            var next=PlaceBounds(area,action,(int)p.slot,(int)p.total,dpi);
            if(WindowState!=FormWindowState.Normal)WindowState=FormWindowState.Normal;
            // Clear the old monitor's minimum before crossing DPI boundaries.
            // An assigned cell on a small display may be below the usual minimum.
            MinimumSize=Size.Empty;
            Bounds=next;
            MinimumSize=new Size(Math.Min(next.Width,Pixels(490,dpi)),Math.Min(next.Height,Pixels(410,dpi)));
            if(Bounds!=next)Bounds=next;
        } catch(ArgumentException) {} catch(InvalidOperationException) {} catch(ExternalException) {}
        finally {placing=false;PublishVisibility();}
    }
    void CheckWindow(object sender, EventArgs args) {
        if(shuttingDown) return;
        if(!announced && started.ElapsedMilliseconds>12500) { Stop("timeout"); return; }
        Announce();
        PublishVisibility();
    }
    async void ReadHost() {
        try {
            int batch=0;
            while(!shuttingDown) {
                string line=await input.ReadLineAsync();
                if(shuttingDown) return;
                if(line==null) { Stop(null); return; }
                if(line.Length>4194304) { Stop("oversize"); return; }
                var packet=Parse(line);
                if(packet!=null && packet.type=="quit") { Stop(null); return; }
                if(!announced) await ready.Task;
                if(shuttingDown) return;
                if(packet!=null && packet.type=="appearance" && (packet.theme=="light" || packet.theme=="dark"))
                    ApplyTheme(packet.theme=="light");
                if(packet!=null && packet.type=="placement")ApplyPlacement(ReadPlacement(line));
                else if(packet!=null && core.Source==Page) core.PostWebMessageAsJson(line);
                if(++batch==16) {batch=0;await Task.Yield();}
            }
        } catch {Stop("downstream");}
    }
    void Stop(string reason) {
        if(shuttingDown) return;
        shuttingDown=true;
        if(reason!=null) { result=1; Diagnostic(reason); }
        if(IsHandleCreated) BeginInvoke(new Action(Close));
    }

    void SendRetirement(string packet) {
        try {output.WriteLine(packet);} catch(IOException) {} catch(ObjectDisposedException) {}
    }
    static void Diagnostic(string reason) {
        try {Console.Error.WriteLine("LUMINA_WEBVIEW "+reason);} catch(IOException) {} catch(ObjectDisposedException) {}
    }

    void BeforeClose(object sender,FormClosingEventArgs e) {
        if(shuttingDown || !hasDraft || e.CloseReason==CloseReason.WindowsShutDown) return;
        e.Cancel=true;
        if(confirmation!=null) { confirmation.Activate(); return; }
        // Owned, nonblocking prompt. stdin quit/EOF still terminates this renderer.
        var dialog=new Form {
            Text="关闭独立窗口", ShowInTaskbar=false, ShowIcon=false,
            FormBorderStyle=FormBorderStyle.FixedDialog, StartPosition=FormStartPosition.CenterParent,
            AutoScaleMode=AutoScaleMode.Dpi, AutoScaleDimensions=new SizeF(96,96),
            ClientSize=new Size(394,130), MinimizeBox=false, MaximizeBox=false
        };
        confirmation=dialog;
        dialog.Controls.Add(new Label {Text="有尚未发送的草稿，关闭将丢弃草稿。\n已开始的任务将继续运行。",AutoSize=true,Location=new Point(20,16)});
        var keep=new Button {Text="继续编辑",Location=new Point(150,82),Size=new Size(100,32)};
        var close=new Button {Text="丢弃并关闭",Location=new Point(260,82),Size=new Size(112,32)};
        dialog.Controls.AddRange(new Control[]{keep,close});
        dialog.AcceptButton=keep;
        dialog.CancelButton=keep;
        keep.Click+=delegate {dialog.Close();};
        close.Click+=delegate {hasDraft=false;dialog.Close();Stop(null);};
        dialog.FormClosed+=delegate {confirmation=null;if(!shuttingDown) Enabled=true;};
        dialog.Show(this);
        Enabled=false;
    }
    static bool PlainDirectory(DirectoryInfo dir) {
        if((dir.Attributes&FileAttributes.ReparsePoint)!=0) return false;
        foreach(var item in dir.EnumerateFileSystemInfos()) {
            if((item.Attributes&FileAttributes.ReparsePoint)!=0) return false;
            if(item is DirectoryInfo && !PlainDirectory((DirectoryInfo)item)) return false;
        }
        return true;
    }
    void BindBrowser() {
        try {
            browserId=browser.CoreWebView2.BrowserProcessId;
            if(browserId==0 || gate==null) return;
            var handle=OpenProcess(0x00100000,false,browserId); // SYNCHRONIZE only
            try {
                if(!handle.IsInvalid && WaitForSingleObject(handle,0)==258 &&
                    browser.CoreWebView2.BrowserProcessId==browserId) {
                    foreach(var process in environment.GetProcessInfos()) {
                        if(process.Kind==CoreWebView2ProcessKind.Browser && process.ProcessId==browserId) {
                            browserWait=handle;
                            return;
                        }
                    }
                }
            } finally {if(browserWait==null) handle.Dispose();}
        } catch(Exception) { /* Optional corroboration. The SDK event remains authoritative. */ }
    }
    bool BrowserGone() {
        try {
            return browserWait!=null && WaitForSingleObject(browserWait,0)==0 &&
                environment.GetProcessInfos().Count==0;
        } catch(Exception) {return false;}
    }
    bool RuntimeReleased() {
        // No controller request and no pending environment creation. Only
        // this member's own freshly created, empty profile is eligible.
        if(!controllerRequested && !creatingEnvironment && environment==null && freshGroup) {
            var empty=new DirectoryInfo(profile);
            if(empty.Exists && (empty.Attributes&FileAttributes.ReparsePoint)==0 &&
               empty.GetFileSystemInfos().Length==0) return true;
        }
        var wait=Stopwatch.StartNew();
        int confirmed=0;
        while(environment!=null && wait.ElapsedMilliseconds<(gate==null?1400:4800) && releasing.ElapsedMilliseconds<6300) {
            Application.DoEvents();
            if(exitedBrowserId!=0 && (browserId==0 || exitedBrowserId==browserId)) return true;
            // If the callback did not arrive, require both the exact process
            // handle to be signalled and this SDK environment to be empty.
            if(wait.ElapsedMilliseconds>=600 && BrowserGone()) {
                if(++confirmed>=3) return true;
            } else confirmed=0;
            System.Threading.Thread.Sleep(20);
        }
        Diagnostic("shutdown-timeout");
        return false;
    }
    void RetireGroup() {
        var wait=Stopwatch.StartNew();
        int pause=40;
        bool stampRemoved=false;
        while(true) {
            try {
                if(!IsCurrentGroup() || HasPeers()) return;
                var root=new DirectoryInfo(groupRoot);
                foreach(var entry in root.GetFileSystemInfos()) {
                    if((entry.Attributes&FileAttributes.ReparsePoint)!=0 ||
                       (entry.FullName!=marker && (entry.FullName!=profile || !(entry is DirectoryInfo)))) return;
                }
                if(!PlainDirectory(root) || !IsCurrentGroup() || HasPeers()) return;
                // Delete only the known runtime subtree first. A sharing
                // violation must not erase the ownership stamp on failure.
                var data=new DirectoryInfo(profile);
                if(data.Exists && (data.Attributes&FileAttributes.ReparsePoint)!=0) return;
                if(data.Exists) data.Delete(true);
                if(!IsCurrentGroup() || HasPeers() || root.GetFileSystemInfos().Length!=1) return;
                File.Delete(marker);
                stampRemoved=true;
                root.Delete(false);
                return;
            } catch(IOException) {if(stampRemoved || wait.ElapsedMilliseconds>=1700 || releasing.ElapsedMilliseconds>=6300) throw;}
              catch(UnauthorizedAccessException) {if(stampRemoved || wait.ElapsedMilliseconds>=1700 || releasing.ElapsedMilliseconds>=6300) throw;}
            System.Threading.Thread.Sleep(pause);
            pause=Math.Min(180,pause*2);
        }
    }
    void Release() {
        // Bound our waits (including lock contention) below the Host's 7.2s
        // grace period. Never extend it to force cleanup of a busy profile.
        releasing.Start();
        timer.Dispose();
        browser.Dispose();
        // Never stop another WebView process. A non-final member must not wait
        // for the browser to exit, and never removes the shared data folder.
        if(gate!=null) {
            try {
                Locked(delegate {
                    membership.Dispose();
                    if(!IsCurrentGroup() || HasPeers() || !RuntimeReleased()) return;
                    RetireGroup();
                });
            } catch(IOException ex) {Diagnostic("cleanup-"+ex.HResult.ToString("X8"));}
              catch(UnauthorizedAccessException) {Diagnostic("cleanup-access");}
            finally {if(membership!=null) membership.Dispose();gate.Dispose();}
            return;
        }
        if(!RuntimeReleased())return;
        try {
            var dir=new DirectoryInfo(profile);
            if(dir.Exists && dir.Name.StartsWith("window-",StringComparison.Ordinal) &&
               (dir.Parent.Attributes&FileAttributes.ReparsePoint)==0 && PlainDirectory(dir)) dir.Delete(true);
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
    public static int Run(string assets,string local,string key,int slot) {
        try {SetProcessDpiAwarenessContext(new IntPtr(-4));} catch(EntryPointNotFoundException) {}
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using(var app=new LuminaView(assets,local,key,slot)) {
            Application.ThreadException+=delegate {app.Stop("event");};
            try {Application.Run(app);}
            finally {
                try {app.Release();}
                finally {
                    if(app.browserWait!=null) app.browserWait.Dispose();
                    if(app.formClosed) app.SendRetirement("{\"type\":\"closed\"}");
                }
            }
            return app.result;
        }
    }
}
'@
    $compiled = $true
    exit [LuminaView]::Run($assets, $env:LOCALAPPDATA, $groupKey, [int]$slot)
} catch {
    if ($compiled) { $stage = [LuminaView]::StartupStage }
    [Console]::Error.WriteLine('LUMINA_WEBVIEW ' + $stage + '-' + $_.Exception.GetBaseException().HResult.ToString('X8'))
    exit 1
}

