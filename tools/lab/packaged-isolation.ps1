# Isolation probe for the unmodified, signed Windows application.
# Never starts the product in a normal token or with a fallback policy.
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9-]{3,32}$')][string]$Label,[switch]$PackageAC)
$ErrorActionPreference='Stop'
$project=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$source=Join-Path $project '.astra\desktop'
$proof=Join-Path $project ('evidence\R3\MAIN\'+$Label)
if([IO.Directory]::Exists($proof)){throw 'Choose a new label'}
[void][IO.Directory]::CreateDirectory($proof)
$exe='DeepSeek Harness.exe'
if((Get-Item -LiteralPath $source).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected Desktop path'}
if((Get-AuthenticodeSignature -LiteralPath (Join-Path $source $exe)).Status -ne 'Valid'){throw 'Expected a signed copy of Desktop'}
$name='Lumina.R3.'+[Guid]::NewGuid().ToString('N').Substring(0,12)
$summary=[ordered]@{scope='Fresh Windows AppContainer, no capabilities or loopback exceptions';profile=$name;policyChanged=$false;devEnvironment=$false;fixture=$false;stage='create'}
function Write-LuminaIsolationProof {
  $summary|ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $proof 'probe.json') -Encoding utf8
}
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.ComponentModel;
using System.Text;
using System.Security.Principal;
using System.Diagnostics;
public static class LuminaIsolatedProduct {
  [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,uint count,out IntPtr sid);
  [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  public static extern int DeleteAppContainerProfile(string name);
  [DllImport("userenv.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  static extern int GetAppContainerFolderPath(string sid,out IntPtr path);
  [DllImport("advapi32.dll",ExactSpelling=true)] public static extern IntPtr FreeSid(IntPtr sid);
  [StructLayout(LayoutKind.Sequential)] struct Start {
    public int cb;
    public IntPtr reserved,desk,title;
    public int x,y,width,height,xc,yc,fill,flags;
    public short show,reservedCount;
    public IntPtr reserved2,stdin,stdout,stderr;
  }
  [StructLayout(LayoutKind.Sequential)] struct StartEx { public Start start; public IntPtr attributes; }
  [StructLayout(LayoutKind.Sequential)] struct Result { public IntPtr process,thread;public int pid,tid; }
  [StructLayout(LayoutKind.Sequential)] struct Caps {public IntPtr sid,capabilities; public uint count,reserved;}
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
  [DllImport("kernel32.dll",SetLastError=true)]
  static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,IntPtr size,IntPtr prev,IntPtr ret);
  [DllImport("kernel32.dll")]
  static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,ExactSpelling=true)]
  static extern bool CreateProcessW(string application,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref StartEx startup,out Result result);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool GetExitCodeProcess(IntPtr p,out uint code);
  static IntPtr ownedHandle;
  public static string ExitCode() {
    uint code;
    if(ownedHandle==IntPtr.Zero||!GetExitCodeProcess(ownedHandle,out code))throw new Win32Exception(Marshal.GetLastWin32Error());
    return "0x"+code.ToString("X8");
  }
  public static void Release() {
    if(ownedHandle!=IntPtr.Zero){CloseHandle(ownedHandle);ownedHandle=IntPtr.Zero;}
  }
  [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
  public static IntPtr Create(string name) {
    IntPtr sid;
    int hr=CreateAppContainerProfile(name,name,"Temporary DSH isolation check",IntPtr.Zero,0,out sid);
    if(hr!=0)throw new COMException("CreateAppContainerProfile",hr);
    return sid;
  }
  public static string Folder(IntPtr sid) {
    IntPtr ptr;
    int hr=GetAppContainerFolderPath(new SecurityIdentifier(sid).Value,out ptr);
    if(hr!=0)throw new COMException("GetAppContainerFolderPath",hr);
    try{return Marshal.PtrToStringUni(ptr);}finally{Marshal.FreeCoTaskMem(ptr);}
  }
  public static Process Launch(IntPtr sid,string exe,string data,string cwd,string[] vars) {
    var startup=new StartEx();
    startup.start.cb=Marshal.SizeOf(typeof(StartEx));
    IntPtr size=IntPtr.Zero;
    if(sid==IntPtr.Zero)throw new Exception("No AppContainer");
    InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);
    if(size==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());
    var list=Marshal.AllocHGlobal(size);
    var caps=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(Caps)));
    var env=Marshal.StringToHGlobalUni(String.Join("\0",vars)+"\0\0");
    bool initialized=false;
    try{
      if(!InitializeProcThreadAttributeList(list,1,0,ref size))throw new Win32Exception(Marshal.GetLastWin32Error());
      initialized=true;
      Marshal.StructureToPtr(new Caps{sid=sid},caps,false);
      // PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, zero granted capabilities.
      if(!UpdateProcThreadAttribute(list,0,new IntPtr(0x00020009),caps,new IntPtr(Marshal.SizeOf(typeof(Caps))),IntPtr.Zero,IntPtr.Zero))
        throw new Win32Exception(Marshal.GetLastWin32Error());
      startup.attributes=list;
      Result r;
      var line=new StringBuilder("\""+exe+"\" \"--user-data-dir="+data+"\"");
      if(!CreateProcessW(exe,line,IntPtr.Zero,IntPtr.Zero,false,0x00080400,env,cwd,ref startup,out r))
        throw new Win32Exception(Marshal.GetLastWin32Error(),"AppContainer CreateProcessW");
      ownedHandle=r.process;CloseHandle(r.thread);
      return Process.GetProcessById(r.pid);
    }finally{
      if(initialized)DeleteProcThreadAttributeList(list);
      Marshal.FreeHGlobal(list);Marshal.FreeHGlobal(caps);Marshal.FreeHGlobal(env);
    }
  }
}
"@
$sid=[IntPtr]::Zero
$test=$null
$base=$null
try{
  $sid=[LuminaIsolatedProduct]::Create($name)
  $summary.stage='container-root'
  $base=[IO.Path]::GetFullPath([LuminaIsolatedProduct]::Folder($sid))
  $expected=[IO.Path]::GetFullPath([IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'),'Packages',$name))
  $summary.container=[IO.Path]::GetRelativePath([IO.Path]::GetDirectoryName($expected),$base)
  if($base -ine $expected -and $base -ine (Join-Path $expected 'AC')){throw 'Unknown app container root'}
  foreach($dir in @($base,$expected)){if((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected app container root'}}
  $base=$expected
  $summary.storage=if($PackageAC){'AC'}else{'LocalState'}
  $lab=[IO.Path]::Combine($base,$summary.storage,'iso')
  if(Test-Path -LiteralPath $lab){throw 'Unexpected non-empty lab'}
  $summary.stage='copy'
  Write-LuminaIsolationProof
  foreach($d in @('app','user','data','tmp','local','roaming','home','agents','project')){
    [void][IO.Directory]::CreateDirectory((Join-Path $lab $d))
  }
  $product=Join-Path $lab 'app'
  $files=0
  foreach($item in (Get-ChildItem -LiteralPath $source -Recurse -Force)) {
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected linked product entry'}
    if($item.FullName -eq (Join-Path $source 'debug.log')){continue}
    $rel=[IO.Path]::GetRelativePath($source,$item.FullName)
    $dst=[IO.Path]::GetFullPath((Join-Path $product $rel))
    if(!$dst.StartsWith($product+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Product path outside lab'}
    if($item.PSIsContainer){[void][IO.Directory]::CreateDirectory($dst)}
    else {[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dst));[IO.File]::Copy($item.FullName,$dst,$false);$files++}
  }
  $summary.files=$files
  foreach($n in @($exe,'resources\app.asar')){
    $hash=(Get-FileHash -LiteralPath (Join-Path $product $n)).Hash
    if($hash -ne (Get-FileHash -LiteralPath (Join-Path $source $n)).Hash){throw 'Product copy hash mismatch'}
    $summary[$n]=$hash
  }
  $environment=@{}
  foreach($k in @('SystemRoot','WINDIR','OS','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','SystemDrive','ProgramFiles','ProgramFiles(x86)','ProgramData','COMSPEC','PATHEXT')){
    $v=[Environment]::GetEnvironmentVariable($k)
    if($v){$environment[$k]=$v}
  }
  $environment.Path="$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"
  $environment.DSH_HOME=Join-Path $lab 'home'
  $environment.DSH_AGENTS_HOME=Join-Path $lab 'agents'
  $environment.DSH_TELEMETRY_DISABLED='1'
  $environment.DO_NOT_TRACK='1'
  $environment.USERPROFILE=Join-Path $lab 'user'
  $environment.HOME=$environment.USERPROFILE
  $environment.LOCALAPPDATA=Join-Path $lab 'local'
  $environment.APPDATA=Join-Path $lab 'roaming'
  $environment.TEMP=Join-Path $lab 'tmp'
  $environment.TMP=$environment.TEMP
  $vars=@($environment.Keys|Sort-Object|ForEach-Object { "$_="+$environment[$_] })
  $summary.stage='launch'
  Write-LuminaIsolationProof
  $test=[LuminaIsolatedProduct]::Launch($sid,(Join-Path $product $exe),(Join-Path $lab 'data'),(Join-Path $lab 'project'),$vars)
  $summary.stage='startup'
  $summary.pid=$test.Id
  Write-LuminaIsolationProof
  $timer=[Diagnostics.Stopwatch]::StartNew()
  while($timer.Elapsed.TotalSeconds -lt 48 -and !$test.HasExited){
    $test.Refresh()
    if($test.MainWindowHandle -ne 0){
      $summary.nativeHandle=$test.MainWindowHandle.ToInt64()
      $summary.visibleTitle=$test.MainWindowTitle.Substring(0,[Math]::Min(70,$test.MainWindowTitle.Length))
      if($timer.Elapsed.TotalSeconds -ge 15){break}
    }
    Start-Sleep -Milliseconds 400
  }
  $summary.elapsedMs=$timer.ElapsedMilliseconds
  if($test.HasExited){$summary.exitCode=[LuminaIsolatedProduct]::ExitCode()}
  $debug=Join-Path $product 'debug.log'
  if(Test-Path -LiteralPath $debug){$summary.log=@(Get-Content -LiteralPath $debug -Tail 4|ForEach-Object { $_.Replace($base,'<container>').Replace($env:USERPROFILE,'<user>') })}
  $summary.initialized=Test-Path -LiteralPath (Join-Path $lab 'home\profiles\desktop\package.json')
  $summary.userDataCreated=([IO.Directory]::GetFileSystemEntries((Join-Path $lab 'data'))).Length -gt 0
  $summary.logs=@((Get-ChildItem -LiteralPath (Join-Path $lab 'data') -Recurse -File -Filter 'crash*.log'|Select-Object -First 5 -ExpandProperty Name))
  $summary.stage=if($summary.initialized -and $summary.nativeHandle){'profile-and-window'}else{'unavailable'}
}catch{
  $exception=$_.Exception.GetBaseException()
  $summary.error=$exception.Message.Replace($env:USERPROFILE,'<user>').Substring(0,[Math]::Min(240,$exception.Message.Replace($env:USERPROFILE,'<user>').Length))
  $summary.line=$_.InvocationInfo.ScriptLineNumber
  $summary.hresult='0x{0:X8}' -f $exception.HResult
  if($exception -is [ComponentModel.Win32Exception]){$summary.win32=$exception.NativeErrorCode}
}finally{
  if($null -ne $test){
    if(!$test.HasExited){
      [void]$test.CloseMainWindow()
      if(!$test.WaitForExit(5500)){
        if($test.MainModule.FileName -ine (Join-Path $product $exe)){throw 'Unexpected process identity'}
        $test.Kill($true)
        [void]$test.WaitForExit(5000)
      }
    }
    $test.Dispose()
  }
  [LuminaIsolatedProduct]::Release()
  if($sid -ne [IntPtr]::Zero){
    [void][LuminaIsolatedProduct]::FreeSid($sid)
    for($i=0;$i -lt 5;$i++){
      Start-Sleep -Milliseconds 750
      $result=[LuminaIsolatedProduct]::DeleteAppContainerProfile($name)
      if($result -eq 0){break}
    }
    $summary.removal='0x{0:X8}' -f $result
    $summary.released=($result -eq 0 -and ($null -eq $base -or !(Test-Path -LiteralPath $base)))
  }
  Write-LuminaIsolationProof
  $summary|ConvertTo-Json -Depth 4
}
