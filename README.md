# Bars · Electron 1.7 beta

Private Windows desktop visualizer and widget dashboard. This snapshot comes from the internal QA package. It contains Weyv-derived material. Review [attribution](ATTRIBUTION.txt) before sharing. Redistribution has not been cleared.

## Run locally

Use Windows 11 x64, Node.js with npm, .NET Framework 4.x and the Windows SDK for media metadata. In PowerShell at the repository root run

    npm install --no-save --package-lock=false electron@39.2.7 koffi
    node -e "const fs=require('fs'),m=require('module'),p=require.resolve('./scripts/build-helper.js'); const b=new m(p); b.filename=p; b._compile(fs.readFileSync(p,'utf8').replace('const PACKAGED = true;', 'const PACKAGED = false;'),p); b.exports.build()"
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /r:System.Management.dll /out:tools\BarsControls.exe tools\BarsControls.cs
    .\node_modules\.bin\electron.cmd .

The helper command enables compilation in memory because the QA script expects prebuilt helpers. Check tools for pulse-loopback.exe and pulse-nowplaying.exe. Missing SDK metadata can disable track details.

## Smoke test

Play audio, enable a visualizer, open Dynamic Island and check playback, seek and collapse. Restart to check saved preferences. Exit from the tray before switching versions.

Setup17.cs is installer source only. The packaged runtime and installer payload are excluded. This snapshot has no reproducible installer pipeline. Keep credentials, local settings and binaries outside Git.
