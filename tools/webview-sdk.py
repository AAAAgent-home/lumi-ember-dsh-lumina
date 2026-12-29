"""Extract only the reviewed WinForms SDK files from the verified Microsoft package.
No download, install, registry changes or profile writes occur during the build.
"""
from pathlib import Path, PurePosixPath
from hashlib import sha256
from zipfile import ZipFile
import argparse

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / 'suite/webview2'
SDK = '1.0.4402.50'
NUPKG = ROOT / '.astra/webview-deps' / f'microsoft.web.webview2.{SDK}.nupkg'
DIGEST = 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
FILES = {
    'lib/net462/Microsoft.Web.WebView2.Core.dll': 'e0d7ce1a7cd11f5ba3ca15986eef8fee405b40b72aa69d0fa98030baa910b9e7',
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll': '8427511721a4cb7ada8d0e4466a46ef34106a20f9dfdf51f3ff0b12d969ec494',
    'runtimes/win-x64/native/WebView2Loader.dll': 'aab9cedc175f7c4173a864e4d8b5708ccde7a2bd5fd07ea7365e85944e6aaff3',
    'LICENSE.txt': '0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55',
    'NOTICE.txt': '106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90',
}

def require(condition, key):
    if not condition:
        raise ValueError('Unexpected WebView2 file or digest ' + str(key))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check',action='store_true',help='Check the vendored files offline')
    opt = parser.parse_args()
    require(DEST.resolve() == DEST, DEST)
    if not opt.check:
        require(sha256(NUPKG.read_bytes()).hexdigest() == DIGEST, NUPKG)
        with ZipFile(NUPKG) as z:
            entries = {name:z.read(name) for name in FILES}
        DEST.mkdir(parents=True, exist_ok=True)
        for name, data in entries.items():
            output = DEST / PurePosixPath(name).name
            require(sha256(data).hexdigest() == FILES[name] and output.resolve() == output, name)
            if not output.exists():
                output.write_bytes(data)
    require({p.name for p in DEST.iterdir()} == {PurePosixPath(name).name for name in FILES}, DEST)
    for name, checksum in FILES.items():
        output = DEST / PurePosixPath(name).name
        require(output.resolve() == output and sha256(output.read_bytes()).hexdigest() == checksum, name)
    print('Verified Microsoft WebView2 SDK',SDK,'WinForms x64 and both license notices')

if __name__ == '__main__':
    main()
