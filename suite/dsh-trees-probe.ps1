# Lumina Worktree Probe/1
# Windows PowerShell 5.1. One stdin JSON request, no shell arguments, paths
# or credentials in the command line. Inspect names and handles only.
$ErrorActionPreference = 'Stop'
$reader = New-Object IO.StreamReader([Console]::OpenStandardInput(),(New-Object Text.UTF8Encoding($false,$true)))
try {
    $line = $reader.ReadLine()
    if (-not $line -or $line.Length -gt 4194304) { throw 'Probe message size' }
    $inputObject = ConvertFrom-Json -InputObject $line
    if ($inputObject.root -notmatch '^[A-Za-z]:\\' -or $inputObject.root.Length -le 3) { throw 'Local root required' }
    if ($inputObject.paths.Count -gt 25000) { throw 'Too many entries' }
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class LuminaTreeProbe {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct StreamEntry {
        public long Size;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=296)] public string Name;
    }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr attr,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr FindFirstStreamW(string path,uint level,out StreamEntry data,uint flags);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern bool FindNextStreamW(IntPtr find,out StreamEntry data);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool FindClose(IntPtr h);
    static string Streams(string path) {
        StreamEntry data;
        IntPtr find=FindFirstStreamW(path,0,out data,0);
        if(find==new IntPtr(-1)) return Marshal.GetLastWin32Error()==38?"ok":"unknown";
        try {
            do {
                if(!String.Equals(data.Name,"::$DATA",StringComparison.OrdinalIgnoreCase))return "stream";
            } while(FindNextStreamW(find,out data));
            return Marshal.GetLastWin32Error()==38?"ok":"unknown";
        } finally { FindClose(find); }
    }
    static string Inspect(string path) {
        FileAttributes attributes=File.GetAttributes(path);
        if((attributes&FileAttributes.ReparsePoint)!=0)return "reparse";
        string stream=Streams(path);
        if(stream!="ok")return stream;
        // OPEN_EXISTING only. Check that an exclusive read handle is
        // possible. The DELETE access bit checks sharing for a directory
        // held as another process's cwd. No delete disposition, write or
        // file change is requested. The handle is closed immediately.
        using(SafeFileHandle handle=CreateFileW(path,0x80010000,0,IntPtr.Zero,3,0x02200000,IntPtr.Zero)) {
            if(!handle.IsInvalid)return "ok";
            int error=Marshal.GetLastWin32Error();
            return error==32||error==33?"occupied":"unknown";
        }
    }
    public static string Read(string root,string[] paths) {
        if(!String.Equals(root,Path.GetFullPath(root),StringComparison.OrdinalIgnoreCase))return "unknown";
        if(new DriveInfo(Path.GetPathRoot(root)).DriveType!=DriveType.Fixed)return "unknown";
        for(DirectoryInfo dir=new DirectoryInfo(root);dir!=null;dir=dir.Parent) {
            if((dir.Attributes&FileAttributes.ReparsePoint)!=0)return "reparse";
        }
        string result=Inspect(root);
        if(result!="ok")return result;
        foreach(string relative in paths) {
            if(String.IsNullOrWhiteSpace(relative)||Path.IsPathRooted(relative)||relative.Contains(":"))return "unknown";
            string item=Path.GetFullPath(Path.Combine(root,relative));
            if(!item.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase))return "unknown";
            result=Inspect(item);
            if(result!="ok")return result;
        }
        return "ok";
    }
}
'@
    $result = [LuminaTreeProbe]::Read([string]$inputObject.root,[string[]]$inputObject.paths)
    [Console]::Out.WriteLine($result)
} catch {
    [Console]::Out.WriteLine('unknown')
    exit 1
} finally { $reader.Dispose() }

