@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "OMB_DESKTOP=1"
set "OMB_STOP=0"
set "OMB_INSTALL=auto"
set "OMB_SKIP_CLOUDFLARED=0"
set "OMB_CONDA_ENV="
set "OMB_NO_PAUSE=0"
set "OMB_HELP=0"

:parse_args
if "%~1"=="" goto :run_ps
if /i "%~1"=="--desktop"          set "OMB_DESKTOP=1"          & shift & goto :parse_args
if /i "%~1"=="-Desktop"           set "OMB_DESKTOP=1"          & shift & goto :parse_args
if /i "%~1"=="--no-desktop"       set "OMB_DESKTOP=0"          & shift & goto :parse_args
if /i "%~1"=="-NoDesktop"         set "OMB_DESKTOP=0"          & shift & goto :parse_args
if /i "%~1"=="--install"          set "OMB_INSTALL=force"      & shift & goto :parse_args
if /i "%~1"=="-Install"           set "OMB_INSTALL=force"      & shift & goto :parse_args
if /i "%~1"=="--skip-cloudflared" set "OMB_SKIP_CLOUDFLARED=1" & shift & goto :parse_args
if /i "%~1"=="-SkipCloudflared"   set "OMB_SKIP_CLOUDFLARED=1" & shift & goto :parse_args
if /i "%~1"=="--stop"             set "OMB_STOP=1"             & shift & goto :parse_args
if /i "%~1"=="-Stop"              set "OMB_STOP=1"             & shift & goto :parse_args
if /i "%~1"=="--no-pause"         set "OMB_NO_PAUSE=1"         & shift & goto :parse_args
if /i "%~1"=="-NoPause"           set "OMB_NO_PAUSE=1"         & shift & goto :parse_args
if /i "%~1"=="--help"             set "OMB_HELP=1"             & shift & goto :parse_args
if /i "%~1"=="-Help"              set "OMB_HELP=1"             & shift & goto :parse_args
if /i "%~1"=="-h"                 set "OMB_HELP=1"             & shift & goto :parse_args
if /i "%~1"=="/?"                 set "OMB_HELP=1"             & shift & goto :parse_args
if /i "%~1"=="--conda-env" (
  if "%~2"=="" (
    echo Error: --conda-env requires an environment name or path. 1>&2
    exit /b 2
  )
  set "OMB_CONDA_ENV=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="-CondaEnv" (
  if "%~2"=="" (
    echo Error: -CondaEnv requires an environment name or path. 1>&2
    exit /b 2
  )
  set "OMB_CONDA_ENV=%~2"
  shift
  shift
  goto :parse_args
)
echo Unknown argument: "%~1" 1>&2
echo Run "start.bat --help" for usage. 1>&2
exit /b 2

:run_ps
set "OMB_SELF=%~f0"
set "OMB_ROOT=%~dp0"
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell.exe"
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Console]::InputEncoding=[System.Text.Encoding]::UTF8; $lines=[System.IO.File]::ReadAllLines($env:OMB_SELF,[System.Text.Encoding]::UTF8); $idx=[Array]::IndexOf($lines,'REM ===POWERSHELL_BELOW==='); $code=($lines[($idx+1)..($lines.Length-1)] -join [Environment]::NewLine); & ([ScriptBlock]::Create($code))"
exit /b %ERRORLEVEL%
goto :eof
REM ===POWERSHELL_BELOW===
$ErrorActionPreference = 'Stop'

$Desktop = ($env:OMB_DESKTOP -eq '1')
$Stop = ($env:OMB_STOP -eq '1')
$InstallMode = $env:OMB_INSTALL
$SkipCloudflared = ($env:OMB_SKIP_CLOUDFLARED -eq '1')
$CondaEnvArg = if ($env:OMB_CONDA_ENV) { $env:OMB_CONDA_ENV } elseif ($env:LANTERA_CONDA_ENV) { $env:LANTERA_CONDA_ENV } else { '' }
$NoPause = ($env:OMB_NO_PAUSE -eq '1')
$Help = ($env:OMB_HELP -eq '1')

if ($Help) {
    Write-Host @'
用法: start.bat [选项]

  (默认)                  停止旧进程，自动发现 Node 24+（含 Conda 环境），缺依赖自动 pnpm install，并启动后端 + Vite 前端 + Electron 桌面端
  --conda-env <名称|路径>  指定使用某个 Conda 环境（如 --conda-env nodejs，也可设环境变量 LANTERA_CONDA_ENV）
  --no-desktop            仅启动后端与 Vite 前端（浏览器访问 http://127.0.0.1:5199），不启动 Electron
  --install               启动前强制执行一次 pnpm install
  --skip-cloudflared      跳过 cloudflared 检查/下载，加快本地桌面端启动
  --stop                  仅停止正在运行的前后端及 Electron 桌面端进程
  --no-pause              双击运行时结束后不暂停等待按键
  --help, -h              显示此帮助信息
'@
    exit 0
}

$RootDir = $env:OMB_ROOT.TrimEnd('\', '/')
$NormRoot = $RootDir.Replace('/', '\').TrimEnd('\')
$StateDir = Join-Path $RootDir '.lantera-scratch\dev'

$BackendPort = if ($env:OMB_PORT) { [int]$env:OMB_PORT } elseif ($env:OGB_PORT) { [int]$env:OGB_PORT } else { 8799 }
$WebhookPort = if ($env:OMB_WEBHOOK_PORT) { [int]$env:OMB_WEBHOOK_PORT } else { $BackendPort + 1 }
$FrontendPort = if ($env:OMB_UI_PORT) { [int]$env:OMB_UI_PORT } else { 5199 }

$BackendPidFile = Join-Path $StateDir 'backend.pid'
$FrontendPidFile = Join-Path $StateDir 'frontend.pid'
$DesktopPidFile = Join-Path $StateDir 'desktop.pid'

$BackendLog = Join-Path $StateDir 'backend.log'
$BackendErrLog = Join-Path $StateDir 'backend.err.log'
$FrontendLog = Join-Path $StateDir 'frontend.log'
$FrontendErrLog = Join-Path $StateDir 'frontend.err.log'
$DesktopLog = Join-Path $StateDir 'desktop.log'
$DesktopErrLog = Join-Path $StateDir 'desktop.err.log'

function Test-LaunchedFromExplorer {
    if ($NoPause) { return $false }
    try {
        $pidCur = $PID
        for ($i = 0; $i -lt 5; $i++) {
            $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $pidCur" -ErrorAction SilentlyContinue
            if (-not $proc) { break }
            if ($proc.Name -ieq 'explorer.exe') { return $true }
            if ($proc.ParentProcessId -eq 0 -or $proc.ParentProcessId -eq $pidCur) { break }
            $pidCur = $proc.ParentProcessId
        }
    } catch {}
    return $false
}

$PauseOnExit = Test-LaunchedFromExplorer
$ExitCode = 0

function Get-NodeVersion {
    param([string]$ExePath)
    if (-not (Test-PathSafe $ExePath)) { return $null }
    try {
        $verText = (& $ExePath -p 'process.versions.node' 2>$null | Select-Object -First 1)
        if ($verText -and ($verText.Trim() -match '^\d+\.\d+\.\d+')) {
            return [version]$Matches[0]
        }
    } catch {}
    return $null
}

function Test-PathSafe {
    param([string]$PathValue)
    if ([string]::IsNullOrWhiteSpace($PathValue)) { return $false }
    try {
        return ([System.IO.File]::Exists($PathValue) -or [System.IO.Directory]::Exists($PathValue))
    } catch {
        return $false
    }
}

function Get-CondaEnvDirs {
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $dirs = New-Object 'System.Collections.Generic.List[string]'
    $addDir = {
        param([string]$PathValue)
        if ([string]::IsNullOrWhiteSpace($PathValue)) { return }
        $clean = $PathValue.Trim().TrimEnd('\', '/')
        if ($clean -and (Test-PathSafe $clean) -and $seen.Add($clean)) {
            $dirs.Add($clean)
        }
    }

    if ($env:CONDA_PREFIX) { & $addDir $env:CONDA_PREFIX }

    if ($env:USERPROFILE) {
        $envTxt = [System.IO.Path]::Combine($env:USERPROFILE, '.conda', 'environments.txt')
        if (Test-PathSafe $envTxt) {
            foreach ($line in (Get-Content -LiteralPath $envTxt -ErrorAction SilentlyContinue)) {
                & $addDir $line
            }
        }
    }

    $condaRoots = New-Object 'System.Collections.Generic.List[string]'
    if ($env:CONDA_EXE -and (Test-PathSafe $env:CONDA_EXE)) {
        $scriptsDir = Split-Path -Parent $env:CONDA_EXE
        $condaRoots.Add((Split-Path -Parent $scriptsDir))
    }
    $scanBases = New-Object 'System.Collections.Generic.List[string]'
    try {
        $readyDrives = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq [System.IO.DriveType]::Fixed -and $_.IsReady } | ForEach-Object { $_.Name })
        # Prefer D:\ first when present, then other non-C drives, then C:\.
        foreach ($d in ($readyDrives | Where-Object { $_ -ieq 'D:\' })) { $scanBases.Add($d) }
        foreach ($d in ($readyDrives | Where-Object { $_ -ine 'D:\' -and $_ -ine 'C:\' })) { $scanBases.Add($d) }
        foreach ($d in ($readyDrives | Where-Object { $_ -ieq 'C:\' })) { $scanBases.Add($d) }
    } catch {}
    foreach ($b in @($env:USERPROFILE, $env:LOCALAPPDATA, 'C:\ProgramData')) {
        if ($b -and (Test-PathSafe $b)) { $scanBases.Add($b) }
    }
    foreach ($base in $scanBases) {
        foreach ($name in @('miniconda3', 'anaconda3', 'miniforge3', 'mambaforge', 'conda', 'Miniconda3', 'Anaconda3', 'Miniforge3', '.conda')) {
            $root = [System.IO.Path]::Combine($base, $name)
            if (Test-PathSafe $root) { $condaRoots.Add($root) }
        }
    }
    foreach ($root in $condaRoots) {
        & $addDir $root
        $envsSub = [System.IO.Path]::Combine($root, 'envs')
        if (Test-PathSafe $envsSub) {
            Get-ChildItem -LiteralPath $envsSub -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                & $addDir $_.FullName
            }
        }
    }
    $ordered = New-Object 'System.Collections.Generic.List[string]'
    foreach ($d in $dirs) { if ($d -like 'D:\*') { $ordered.Add($d) } }
    foreach ($d in $dirs) { if ($d -notlike 'D:\*') { $ordered.Add($d) } }
    return $ordered
}

function Find-NodeInDir {
    param([string]$DirPath)
    if ([string]::IsNullOrWhiteSpace($DirPath)) { return $null }
    foreach ($rel in @('node.exe', 'Library\bin\node.exe')) {
        $p = [System.IO.Path]::Combine($DirPath, $rel)
        if (Test-PathSafe $p) { return $p }
    }
    return $null
}

function Add-NodeEnvToPath {
    param([string]$NodePath)
    $nodeDir = Split-Path -Parent $NodePath
    $envRoot = $nodeDir
    if ($nodeDir -match '[\\/]Library[\\/]bin$') {
        $envRoot = Split-Path -Parent (Split-Path -Parent $nodeDir)
    }
    $extraDirs = @(
        $nodeDir,
        $envRoot,
        ([System.IO.Path]::Combine($envRoot, 'Scripts')),
        ([System.IO.Path]::Combine($envRoot, 'Library', 'bin')),
        ([System.IO.Path]::Combine($envRoot, 'Library', 'usr', 'bin')),
        ([System.IO.Path]::Combine($envRoot, 'Library', 'mingw-w64', 'bin'))
    )
    $prepend = New-Object 'System.Collections.Generic.List[string]'
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($d in $extraDirs) {
        if ($d -and (Test-PathSafe $d) -and $seen.Add($d)) {
            $prepend.Add($d)
        }
    }
    if ($prepend.Count -gt 0) {
        $env:Path = (($prepend -join ';') + ';' + $env:Path)
    }
    if (Test-PathSafe ([System.IO.Path]::Combine($envRoot, 'conda-meta'))) {
        $env:CONDA_PREFIX = $envRoot
    }
}

function Get-FreshRegistryPaths {
    $dirs = New-Object 'System.Collections.Generic.List[string]'
    foreach ($scope in @('User', 'Machine')) {
        try {
            $raw = [System.Environment]::GetEnvironmentVariable('Path', $scope)
            if ($raw) {
                foreach ($seg in ($raw -split ';')) {
                    $clean = $seg.Trim().Trim('"')
                    if ($clean -and (Test-PathSafe $clean)) { $dirs.Add($clean) }
                }
            }
        } catch {}
    }
    return $dirs
}

function Get-RegistryNodePaths {
    $paths = New-Object 'System.Collections.Generic.List[string]'
    foreach ($regPath in @(
        'HKLM:\SOFTWARE\Node.js',
        'HKLM:\SOFTWARE\WOW6432Node\Node.js',
        'HKCU:\SOFTWARE\Node.js'
    )) {
        try {
            $item = Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue
            if ($item -and $item.InstallPath) {
                $n = [System.IO.Path]::Combine([string]$item.InstallPath, 'node.exe')
                if (Test-PathSafe $n) { $paths.Add($n) }
            }
        } catch {}
    }
    return $paths
}

function Find-Node24 {
    if ($env:LANTERA_NODE_EXE -and (Test-PathSafe $env:LANTERA_NODE_EXE)) {
        $envVer = Get-NodeVersion $env:LANTERA_NODE_EXE
        if ($envVer -and $envVer.Major -ge 24) { return $env:LANTERA_NODE_EXE }
    }

    $condaEnvs = Get-CondaEnvDirs

    if ($CondaEnvArg) {
        $matchedDir = $null
        if (Test-PathSafe $CondaEnvArg) {
            $matchedDir = $CondaEnvArg
        } else {
            foreach ($dir in $condaEnvs) {
                if ((Split-Path -Leaf $dir) -ieq $CondaEnvArg) {
                    $matchedDir = $dir
                    break
                }
            }
        }
        if (-not $matchedDir) {
            throw "未找到指定的 Conda 环境 '$CondaEnvArg'。请确认环境名称或直接传入环境目录路径。"
        }
        $explicitNode = Find-NodeInDir $matchedDir
        $explicitVer = Get-NodeVersion $explicitNode
        if (-not $explicitVer -or $explicitVer.Major -lt 24) {
            throw "Conda 环境 '$matchedDir' 中未找到 Node.js >= 24（当前: $(if ($explicitVer) { $explicitVer } else { '未安装' })）。"
        }
        return $explicitNode
    }

    if ($env:CONDA_PREFIX) {
        $activeNode = Find-NodeInDir $env:CONDA_PREFIX
        $activeVer = Get-NodeVersion $activeNode
        if ($activeVer -and $activeVer.Major -ge 24) { return $activeNode }
    }

    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        $v = Get-NodeVersion $cmd.Source
        if ($v -and $v.Major -ge 24) { return $cmd.Source }
    }

    $candidates = New-Object 'System.Collections.Generic.List[string]'
    # Pick up newly installed Node.js from registry PATH / Node.js InstallPath even before Explorer restarts.
    foreach ($p in (Get-RegistryNodePaths)) { $candidates.Add($p) }
    foreach ($dir in (Get-FreshRegistryPaths)) {
        $n = [System.IO.Path]::Combine($dir, 'node.exe')
        if (Test-PathSafe $n) { $candidates.Add($n) }
    }
    foreach ($dir in $condaEnvs) {
        $n = Find-NodeInDir $dir
        if ($n) { $candidates.Add($n) }
    }
    if ($env:NVM_SYMLINK) {
        $candidates.Add(([System.IO.Path]::Combine($env:NVM_SYMLINK, 'node.exe')))
    }
    if ($env:NVM_HOME -and (Test-PathSafe $env:NVM_HOME)) {
        Get-ChildItem -LiteralPath $env:NVM_HOME -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
            $candidates.Add(([System.IO.Path]::Combine($_.FullName, 'node.exe')))
        }
    }
    if ($env:APPDATA) {
        $nvmAppData = [System.IO.Path]::Combine($env:APPDATA, 'nvm')
        if (Test-PathSafe $nvmAppData) {
            Get-ChildItem -LiteralPath $nvmAppData -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add(([System.IO.Path]::Combine($_.FullName, 'node.exe')))
            }
        }
    }
    foreach ($fnmBase in @($env:APPDATA, $env:LOCALAPPDATA)) {
        if (-not $fnmBase) { continue }
        $fnmRoot = [System.IO.Path]::Combine($fnmBase, 'fnm', 'node-versions')
        if (Test-PathSafe $fnmRoot) {
            Get-ChildItem -LiteralPath $fnmRoot -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add(([System.IO.Path]::Combine($_.FullName, 'installation', 'node.exe')))
            }
        }
    }
    if ($env:USERPROFILE) {
        $candidates.Add(([System.IO.Path]::Combine($env:USERPROFILE, 'scoop', 'apps', 'nodejs', 'current', 'node.exe')))
        $candidates.Add(([System.IO.Path]::Combine($env:USERPROFILE, '.volta', 'bin', 'node.exe')))
    }
    try {
        foreach ($drv in [System.IO.DriveInfo]::GetDrives()) {
            if ($drv.DriveType -eq [System.IO.DriveType]::Fixed -and $drv.IsReady) {
                foreach ($sub in @('nodejs\node.exe', 'Program Files\nodejs\node.exe', 'node\node.exe', 'Software\nodejs\node.exe')) {
                    $p = [System.IO.Path]::Combine($drv.Name, $sub)
                    if (Test-PathSafe $p) { $candidates.Add($p) }
                }
            }
        }
    } catch {}

    $bestPath = $null
    $bestVer = $null
    $seenCand = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($p in $candidates) {
        if (-not $p -or -not $seenCand.Add($p)) { continue }
        $v = Get-NodeVersion $p
        if ($v -and $v.Major -ge 24) {
            if (-not $bestVer -or $v -gt $bestVer -or ($v -eq $bestVer -and $p -like 'D:\*' -and $bestPath -notlike 'D:\*')) {
                $bestVer = $v
                $bestPath = $p
            }
        }
    }
    return $bestPath
}

function Find-Pnpm {
    foreach ($name in @('pnpm.cmd', 'pnpm.exe', 'pnpm')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd) { return @{ Exe = $cmd.Source; Prefix = @() } }
    }
    foreach ($name in @('corepack.cmd', 'corepack')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd) { return @{ Exe = $cmd.Source; Prefix = @('pnpm') } }
    }
    return $null
}

function Get-WindowsSystemProxy {
    try {
        $reg = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
        if (-not $reg -or $reg.ProxyEnable -ne 1 -or [string]::IsNullOrWhiteSpace($reg.ProxyServer)) {
            return $null
        }
        $raw = $reg.ProxyServer.Trim()
        if ($raw -match '=') {
            $pairs = @{}
            foreach ($entry in ($raw -split ';')) {
                $kv = $entry -split '=', 2
                if ($kv.Length -eq 2) {
                    $pairs[$kv[0].Trim().ToLowerInvariant()] = $kv[1].Trim()
                }
            }
            $selected = if ($pairs.ContainsKey('https')) { $pairs['https'] } elseif ($pairs.ContainsKey('http')) { $pairs['http'] } else { $null }
            if (-not $selected) { return $null }
            if ($selected -notmatch '^https?://') { $selected = "http://$selected" }
            return $selected
        }
        if ($raw -notmatch '^[a-zA-Z][a-zA-Z0-9+.-]*://') {
            return "http://$raw"
        }
        return $raw
    } catch {
        return $null
    }
}

function Get-AncestorPids {
    $ancestors = New-Object 'System.Collections.Generic.HashSet[int]'
    $parentByPid = @{}
    try {
        foreach ($p in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
            $parentByPid[[int]$p.ProcessId] = [int]$p.ParentProcessId
        }
    } catch {
        [void]$ancestors.Add($PID)
        return $ancestors
    }
    $cur = $PID
    while ($cur -gt 0 -and -not $ancestors.Contains($cur)) {
        [void]$ancestors.Add($cur)
        if ($parentByPid.ContainsKey($cur)) {
            $cur = $parentByPid[$cur]
        } else {
            break
        }
    }
    return $ancestors
}

function Read-PidFile {
    param([string]$FilePath)
    if (-not (Test-Path -LiteralPath $FilePath)) { return $null }
    try {
        $raw = (Get-Content -LiteralPath $FilePath -Raw -ErrorAction SilentlyContinue)
        if ($raw -and ($raw.Trim() -match '^\d+$')) {
            $id = [int]$Matches[0]
            if (Get-Process -Id $id -ErrorAction SilentlyContinue) {
                return $id
            }
        }
    } catch {}
    return $null
}

function Get-ListeningPids {
    param([int]$Port)
    $result = New-Object 'System.Collections.Generic.List[int]'
    $usedNetTcp = $false
    if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
        try {
            $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
            foreach ($c in $conns) {
                if ($c.OwningProcess -gt 4) {
                    $result.Add([int]$c.OwningProcess)
                }
            }
            $usedNetTcp = $true
        } catch {
            $usedNetTcp = $false
        }
    }
    if (-not $usedNetTcp) {
        try {
            $lines = & netstat.exe -ano -p TCP 2>$null
            foreach ($line in $lines) {
                if ($line -match "^\s*TCP\s+\S+:$Port\s+\S+\s+LISTENING\s+(\d+)\s*$") {
                    $id = [int]$Matches[1]
                    if ($id -gt 4) {
                        $result.Add($id)
                    }
                }
            }
        } catch {}
    }
    return $result
}

function Get-TargetPids {
    param([System.Collections.Generic.HashSet[int]]$Ancestors)
    $targets = New-Object 'System.Collections.Generic.HashSet[int]'

    foreach ($pidFile in @($BackendPidFile, $FrontendPidFile)) {
        $id = Read-PidFile $pidFile
        if ($id -and -not $Ancestors.Contains($id)) { [void]$targets.Add($id) }
    }
    if ($Desktop -or $Stop) {
        $id = Read-PidFile $DesktopPidFile
        if ($id -and -not $Ancestors.Contains($id)) { [void]$targets.Add($id) }
    }

    foreach ($port in @($BackendPort, $WebhookPort, $FrontendPort)) {
        foreach ($id in (Get-ListeningPids $port)) {
            if ($id -gt 4 -and -not $Ancestors.Contains($id)) {
                [void]$targets.Add($id)
            }
        }
    }

    try {
        foreach ($proc in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
            $id = [int]$proc.ProcessId
            if ($id -le 4 -or $Ancestors.Contains($id) -or -not $proc.CommandLine) { continue }
            $name = if ($proc.Name) { $proc.Name.ToLowerInvariant() } else { '' }
            if ($name -notin @('node.exe', 'pnpm.exe', 'cmd.exe', 'electron.exe')) { continue }

            $cmdNorm = $proc.CommandLine.Replace('/', '\')
            if ($cmdNorm.IndexOf($NormRoot, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }

            $isDevTarget = (
                $cmdNorm.IndexOf('server\dev-server.ts', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                $cmdNorm.IndexOf('server\index.ts', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                $cmdNorm.IndexOf('node_modules\vite\bin\vite.js', [System.StringComparison]::OrdinalIgnoreCase) -ge 0
            )
            $isDesktopTarget = (
                $cmdNorm.IndexOf('node_modules\electron\cli.js', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                (
                    $cmdNorm.IndexOf('electron\dist\electron.exe', [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and
                    $cmdNorm.IndexOf('--type=', [System.StringComparison]::OrdinalIgnoreCase) -lt 0
                )
            )
            if ($isDevTarget -or (($Desktop -or $Stop) -and $isDesktopTarget)) {
                [void]$targets.Add($id)
            }
        }
    } catch {}

    return $targets
}

function Test-PortsBusy {
    foreach ($port in @($BackendPort, $WebhookPort, $FrontendPort)) {
        if ((Get-ListeningPids $port).Count -gt 0) { return $true }
    }
    return $false
}

function Stop-Existing {
    $ancestors = Get-AncestorPids
    $targets = Get-TargetPids $ancestors

    if ($targets.Count -gt 0) {
        $pidListText = ($targets | Sort-Object) -join ' '
        Write-Host "正在停止已有进程: $pidListText"
        foreach ($id in $targets) {
            try { & taskkill.exe /PID $id /T 2>$null | Out-Null } catch {}
        }

        for ($i = 0; $i -lt 10; $i++) {
            $anyAlive = $false
            foreach ($id in $targets) {
                if (Get-Process -Id $id -ErrorAction SilentlyContinue) {
                    $anyAlive = $true
                    break
                }
            }
            if (-not $anyAlive -and -not (Test-PortsBusy)) { break }
            Start-Sleep -Milliseconds 200
        }

        $remaining = New-Object 'System.Collections.Generic.HashSet[int]'
        foreach ($id in $targets) {
            if (Get-Process -Id $id -ErrorAction SilentlyContinue) { [void]$remaining.Add($id) }
        }
        foreach ($port in @($BackendPort, $WebhookPort, $FrontendPort)) {
            foreach ($id in (Get-ListeningPids $port)) {
                if ($id -gt 4 -and -not $ancestors.Contains($id)) { [void]$remaining.Add($id) }
            }
        }
        if ($Desktop -or $Stop) {
            try {
                foreach ($proc in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
                    $id = [int]$proc.ProcessId
                    if ($id -le 4 -or $ancestors.Contains($id) -or -not $proc.CommandLine) { continue }
                    $cmdNorm = $proc.CommandLine.Replace('/', '\')
                    if ($cmdNorm.IndexOf($NormRoot, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
                    if ($cmdNorm.IndexOf('electron\dist\electron.exe', [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                        [void]$remaining.Add($id)
                    }
                }
            } catch {}
        }

        if ($remaining.Count -gt 0) {
            $remText = ($remaining | Sort-Object) -join ' '
            Write-Host "强制结束未退出的进程树: $remText"
            foreach ($id in $remaining) {
                try { & taskkill.exe /PID $id /T /F 2>$null | Out-Null } catch {}
                try { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } catch {}
            }
            for ($j = 0; $j -lt 20; $j++) {
                if (-not (Test-PortsBusy)) { break }
                Start-Sleep -Milliseconds 200
            }
        }
    }

    if (Test-PortsBusy) {
        $lines = New-Object 'System.Collections.Generic.List[string]'
        $lines.Add('以下端口仍被占用，无法继续重启:')
        foreach ($port in @($BackendPort, $WebhookPort, $FrontendPort)) {
            $pids = Get-ListeningPids $port
            if ($pids.Count -gt 0) {
                $lines.Add("  端口 $port -> PID $($pids -join ' ')")
            }
        }
        throw ($lines -join [Environment]::NewLine)
    }

    Remove-Item -LiteralPath $BackendPidFile, $FrontendPidFile -Force -ErrorAction SilentlyContinue
    if ($Desktop -or $Stop) {
        Remove-Item -LiteralPath $DesktopPidFile -Force -ErrorAction SilentlyContinue
    }
}

function Test-HttpOk {
    param([string]$Url)
    $resp = $null
    try {
        $req = [System.Net.HttpWebRequest]::Create($Url)
        $req.Method = 'GET'
        $req.Timeout = 1000
        $req.ReadWriteTimeout = 1000
        # Bypass Windows system proxy for loopback health probes.
        $req.Proxy = $null
        $resp = $req.GetResponse()
        $code = [int]([System.Net.HttpWebResponse]$resp).StatusCode
        return ($code -ge 200 -and $code -lt 400)
    } catch {
        return $false
    } finally {
        if ($resp) { $resp.Close() }
    }
}

function Show-LogTail {
    param([string[]]$Paths)
    foreach ($p in $Paths) {
        if (Test-Path -LiteralPath $p) {
            $lines = Get-Content -LiteralPath $p -Tail 40 -ErrorAction SilentlyContinue
            if ($lines) {
                Write-Host "--- $p ---" -ForegroundColor Yellow
                $lines | ForEach-Object { Write-Host $_ }
            }
        }
    }
}

function Wait-ForHttp {
    param(
        [string]$Label,
        [System.Diagnostics.Process]$Process,
        [string]$Url,
        [string[]]$LogPaths
    )
    for ($i = 0; $i -lt 150; $i++) {
        if ($Process.HasExited) {
            Show-LogTail $LogPaths
            throw "$Label 启动失败并提前退出（PID $($Process.Id), 退出码 $($Process.ExitCode)）。"
        }
        if (Test-HttpOk $Url) { return }
        Start-Sleep -Milliseconds 200
    }
    Show-LogTail $LogPaths
    throw "等待 $Label 就绪超时（$Url）。"
}

try {
    Set-Location -LiteralPath $RootDir
    New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
    Stop-Existing

    if ($Stop) {
        Write-Host '已停止项目相关进程。' -ForegroundColor Green
        return
    }

    $NodeExe = Find-Node24
    if (-not $NodeExe) {
        throw '未找到 Node.js >= 24（package.json 要求 engines.node >= 24）。若在 Conda 环境中，可用 start.bat --conda-env <环境名或路径> 指定。'
    }
    Add-NodeEnvToPath $NodeExe
    $NodeVerText = ([string](& $NodeExe -v 2>$null | Select-Object -First 1)).Trim()
    if ($env:CONDA_PREFIX -and ($NodeExe.StartsWith($env:CONDA_PREFIX, [System.StringComparison]::OrdinalIgnoreCase))) {
        Write-Host "使用 Conda Node: $NodeVerText ($NodeExe)" -ForegroundColor Cyan
    } else {
        Write-Host "使用 Node: $NodeVerText ($NodeExe)" -ForegroundColor Cyan
    }

    $ViteEntry = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
    $ElectronCli = Join-Path $RootDir 'node_modules\electron\cli.js'
    $NeedsInstall = ($InstallMode -eq 'force') -or (-not (Test-Path -LiteralPath $ViteEntry)) -or ($Desktop -and -not (Test-Path -LiteralPath $ElectronCli))
    if ($NeedsInstall) {
        $pnpm = Find-Pnpm
        if (-not $pnpm) {
            throw "缺少依赖且未找到 pnpm / corepack。请先执行 'corepack enable' 或 'npm install -g pnpm@10.33.0' 后再重试。"
        }
        Write-Host '正在安装项目依赖 (pnpm install)...' -ForegroundColor Cyan
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & $pnpm.Exe @($pnpm.Prefix + @('install'))
            $installCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevEap
        }
        if ($installCode -ne 0) {
            throw "pnpm install 失败（退出码 $installCode）。"
        }
        if (-not (Test-Path -LiteralPath $ViteEntry)) {
            throw 'pnpm install 后仍未找到 node_modules\vite\bin\vite.js。'
        }
    }

    $BackendEntry = Join-Path $RootDir 'server\dev-server.ts'
    $QuotedBackendEntry = '"{0}"' -f $BackendEntry
    $QuotedViteEntry = '"{0}"' -f $ViteEntry

    Write-Host "正在启动后端服务 (端口 $BackendPort, Webhook $WebhookPort)..." -ForegroundColor Cyan
    $BackendProc = Start-Process -FilePath $NodeExe `
        -ArgumentList @('--experimental-strip-types', $QuotedBackendEntry) `
        -WorkingDirectory $RootDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $BackendLog `
        -RedirectStandardError $BackendErrLog `
        -PassThru
    Set-Content -LiteralPath $BackendPidFile -Value $BackendProc.Id -NoNewline -Encoding Ascii
    Wait-ForHttp -Label '后端服务' -Process $BackendProc -Url "http://127.0.0.1:$BackendPort/api/health" -LogPaths @($BackendLog, $BackendErrLog)

    Write-Host "正在启动前端服务 (端口 $FrontendPort)..." -ForegroundColor Cyan
    $FrontendProc = Start-Process -FilePath $NodeExe `
        -ArgumentList @($QuotedViteEntry) `
        -WorkingDirectory $RootDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $FrontendLog `
        -RedirectStandardError $FrontendErrLog `
        -PassThru
    Set-Content -LiteralPath $FrontendPidFile -Value $FrontendProc.Id -NoNewline -Encoding Ascii
    Wait-ForHttp -Label '前端 Vite 与 /api 代理' -Process $FrontendProc -Url "http://127.0.0.1:$FrontendPort/api/health" -LogPaths @($FrontendLog, $FrontendErrLog)

    $DesktopProc = $null
    if ($Desktop) {
        if (-not $SkipCloudflared) {
            Write-Host '正在检查 cloudflared...' -ForegroundColor Cyan
            $sysProxy = $null
            if (-not $env:HTTPS_PROXY -and -not $env:HTTP_PROXY) {
                $sysProxy = Get-WindowsSystemProxy
                if ($sysProxy) {
                    $env:HTTP_PROXY = $sysProxy
                    $env:HTTPS_PROXY = $sysProxy
                    $env:NODE_USE_ENV_PROXY = '1'
                }
            } else {
                $env:NODE_USE_ENV_PROXY = '1'
            }
            $CloudflaredScript = Join-Path $RootDir 'scripts\prepare-cloudflared.mjs'
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                & $NodeExe $CloudflaredScript --current
                $cfCode = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevEap
            }
            if ($cfCode -ne 0) {
                Write-Host "[提示] cloudflared 准备失败（退出码 $cfCode），将跳过并继续启动本地桌面端（如需跳过检查可加 --skip-cloudflared）。" -ForegroundColor Yellow
            }
        }

        if (-not (Test-Path -LiteralPath $ElectronCli)) {
            throw '未找到 node_modules\electron\cli.js，请运行 start.bat --install 重新安装依赖。'
        }

        Write-Host '正在启动 Electron 桌面端...' -ForegroundColor Cyan
        # Clear ELECTRON_RUN_AS_NODE so launching from VS Code / Cursor / Antigravity terminal still opens the GUI window.
        Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
        $env:ELECTRON_START_URL = "http://127.0.0.1:$FrontendPort"
        $QuotedElectronCli = '"{0}"' -f $ElectronCli
        $QuotedRootDir = '"{0}"' -f $RootDir
        $DesktopProc = Start-Process -FilePath $NodeExe `
            -ArgumentList @($QuotedElectronCli, $QuotedRootDir) `
            -WorkingDirectory $RootDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $DesktopLog `
            -RedirectStandardError $DesktopErrLog `
            -PassThru
        Set-Content -LiteralPath $DesktopPidFile -Value $DesktopProc.Id -NoNewline -Encoding Ascii
        Start-Sleep -Milliseconds 1200
        if ($DesktopProc.HasExited) {
            Show-LogTail @($DesktopLog, $DesktopErrLog)
            throw "Electron 桌面端启动失败并提前退出（PID $($DesktopProc.Id), 退出码 $($DesktopProc.ExitCode)）。"
        }
    }

    Write-Host ''
    Write-Host '开发服务已就绪：' -ForegroundColor Green
    Write-Host "  前端地址: http://127.0.0.1:$FrontendPort/  (PID $($FrontendProc.Id))"
    Write-Host "  后端地址: http://127.0.0.1:$BackendPort   (PID $($BackendProc.Id))"
    if ($DesktopProc) {
        Write-Host "  桌面端 PID: $($DesktopProc.Id)"
        Write-Host "  桌面端日志: $DesktopLog (错误: $DesktopErrLog)"
    }
    Write-Host "  后端日志: $BackendLog (错误: $BackendErrLog)"
    Write-Host "  前端日志: $FrontendLog (错误: $FrontendErrLog)"
    Write-Host '  停止服务: start.bat --stop'
} catch {
    $ExitCode = 1
    Write-Host ''
    Write-Host "[错误] $($_.Exception.Message)" -ForegroundColor Red
} finally {
    if ($PauseOnExit -or ($ExitCode -ne 0 -and -not $NoPause)) {
        Write-Host ''
        Read-Host '按回车键关闭窗口' | Out-Null
    }
}
exit $ExitCode
