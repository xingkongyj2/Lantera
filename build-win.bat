@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "LANTERA_BUILD_CLEAN=none"
set "LANTERA_BUILD_INSTALL=auto"
set "LANTERA_BUILD_PUBLISH=0"
set "LANTERA_BUILD_NOTES="
set "LANTERA_BUILD_PROXY="
set "LANTERA_BUILD_NO_PROXY=0"
set "LANTERA_BUILD_CONDA_ENV="
set "LANTERA_BUILD_NO_PAUSE=0"
set "LANTERA_BUILD_HELP=0"

:parse_args
if "%~1"=="" goto :run_ps
if /i "%~1"=="--clean"        set "LANTERA_BUILD_CLEAN=output"   & shift & goto :parse_args
if /i "%~1"=="-Clean"         set "LANTERA_BUILD_CLEAN=output"   & shift & goto :parse_args
if /i "%~1"=="--clean-all"    set "LANTERA_BUILD_CLEAN=all"      & shift & goto :parse_args
if /i "%~1"=="-CleanAll"      set "LANTERA_BUILD_CLEAN=all"      & shift & goto :parse_args
if /i "%~1"=="--install"      set "LANTERA_BUILD_INSTALL=force"  & shift & goto :parse_args
if /i "%~1"=="-Install"       set "LANTERA_BUILD_INSTALL=force"  & shift & goto :parse_args
if /i "%~1"=="--skip-install" set "LANTERA_BUILD_INSTALL=skip"   & shift & goto :parse_args
if /i "%~1"=="-SkipInstall"   set "LANTERA_BUILD_INSTALL=skip"   & shift & goto :parse_args
if /i "%~1"=="--publish"      set "LANTERA_BUILD_PUBLISH=1"      & shift & goto :parse_args
if /i "%~1"=="-Publish"       set "LANTERA_BUILD_PUBLISH=1"      & shift & goto :parse_args
if /i "%~1"=="--no-proxy"     set "LANTERA_BUILD_NO_PROXY=1"     & shift & goto :parse_args
if /i "%~1"=="-NoProxy"       set "LANTERA_BUILD_NO_PROXY=1"     & shift & goto :parse_args
if /i "%~1"=="--no-pause"     set "LANTERA_BUILD_NO_PAUSE=1"     & shift & goto :parse_args
if /i "%~1"=="-NoPause"       set "LANTERA_BUILD_NO_PAUSE=1"     & shift & goto :parse_args
if /i "%~1"=="--help"         set "LANTERA_BUILD_HELP=1"         & shift & goto :parse_args
if /i "%~1"=="-Help"          set "LANTERA_BUILD_HELP=1"         & shift & goto :parse_args
if /i "%~1"=="-h"             set "LANTERA_BUILD_HELP=1"         & shift & goto :parse_args
if /i "%~1"=="/?"             set "LANTERA_BUILD_HELP=1"         & shift & goto :parse_args
if /i "%~1"=="--notes" (
  if "%~2"=="" (
    echo Error: --notes requires a text value. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_NOTES=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="-Notes" (
  if "%~2"=="" (
    echo Error: -Notes requires a text value. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_NOTES=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="--proxy" (
  if "%~2"=="" (
    echo Error: --proxy requires a URL value. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_PROXY=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="-Proxy" (
  if "%~2"=="" (
    echo Error: -Proxy requires a URL value. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_PROXY=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="--conda-env" (
  if "%~2"=="" (
    echo Error: --conda-env requires an environment name or path. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_CONDA_ENV=%~2"
  shift
  shift
  goto :parse_args
)
if /i "%~1"=="-CondaEnv" (
  if "%~2"=="" (
    echo Error: -CondaEnv requires an environment name or path. 1>&2
    exit /b 2
  )
  set "LANTERA_BUILD_CONDA_ENV=%~2"
  shift
  shift
  goto :parse_args
)
echo Unknown argument: "%~1" 1>&2
echo Run "build-win.bat --help" for usage. 1>&2
exit /b 2

:run_ps
set "LANTERA_BUILD_SELF=%~f0"
set "LANTERA_BUILD_ROOT=%~dp0"
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell.exe"
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Console]::InputEncoding=[System.Text.Encoding]::UTF8; $lines=[System.IO.File]::ReadAllLines($env:LANTERA_BUILD_SELF,[System.Text.Encoding]::UTF8); $idx=[Array]::IndexOf($lines,'REM ===POWERSHELL_BELOW==='); $code=($lines[($idx+1)..($lines.Length-1)] -join [Environment]::NewLine); & ([ScriptBlock]::Create($code))"
exit /b %ERRORLEVEL%
goto :eof
REM ===POWERSHELL_BELOW===
$ErrorActionPreference = 'Stop'

$CleanMode = $env:LANTERA_BUILD_CLEAN
$InstallMode = $env:LANTERA_BUILD_INSTALL
$Publish = ($env:LANTERA_BUILD_PUBLISH -eq '1')
$Notes = $env:LANTERA_BUILD_NOTES
$ProxyUrl = $env:LANTERA_BUILD_PROXY
$NoProxyAuto = ($env:LANTERA_BUILD_NO_PROXY -eq '1')
$CondaEnvArg = if ($env:LANTERA_BUILD_CONDA_ENV) { $env:LANTERA_BUILD_CONDA_ENV } elseif ($env:LANTERA_CONDA_ENV) { $env:LANTERA_CONDA_ENV } else { '' }
$NoPause = ($env:LANTERA_BUILD_NO_PAUSE -eq '1')
$Help = ($env:LANTERA_BUILD_HELP -eq '1')

if ($Help) {
    Write-Host @'
用法: build-win.bat [选项]

选项:
  --clean          打包前清理旧的构建与 release 产物（保留 dist-native 下载缓存）
  --clean-all      打包前执行完整清理（含 dist-native，需重新准备原生组件）
  --install        强制先执行 pnpm install
  --skip-install   跳过依赖完整性检查与自动安装
  --publish        打包完成后自动上传到缤纷云并更新 latest.json（需配置 .env.bitiful）
  --notes <文本>   写入 release\latest.json 的更新说明
  --proxy <URL>    显式指定 HTTP/HTTPS 代理（如 http://127.0.0.1:7890）
  --no-proxy       不自动继承 Windows 系统代理
  --conda-env <名> 指定 Conda 环境名或路径（如 --conda-env nodejs，默认自动扫描 Conda 环境）
  --no-pause       双击运行时结束后不暂停等待按键
  --help, -h       显示此帮助信息
'@
    exit 0
}

$RootDir = $env:LANTERA_BUILD_ROOT.TrimEnd('\', '/')
Set-Location -LiteralPath $RootDir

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

function Write-Info([string]$Msg) {
    Write-Host "[Lantera Win] $Msg" -ForegroundColor Cyan
}

function Write-Ok([string]$Msg) {
    Write-Host "[Lantera Win] $Msg" -ForegroundColor Green
}

function Write-WarnMsg([string]$Msg) {
    Write-Host "[Lantera Win] $Msg" -ForegroundColor Yellow
}

function Write-ErrMsg([string]$Msg) {
    Write-Host "[Lantera Win] $Msg" -ForegroundColor Red
}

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
        $env:PATH = (($prepend -join ';') + ';' + $env:PATH)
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

$script:StepIndex = 0
$script:TotalSteps = 10
$TotalStopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$ExitCode = 0

function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$Exe,
        [string[]]$Arguments = @()
    )
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Exe @Arguments
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
}

function Invoke-Step {
    param(
        [Parameter(Mandatory = $true)][string]$Title,
        [Parameter(Mandatory = $true)][string]$Exe,
        [string[]]$Arguments = @()
    )
    $script:StepIndex++
    Write-Host ""
    Write-Host "==> [$($script:StepIndex)/$($script:TotalSteps)] $Title" -ForegroundColor Cyan
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $code = Invoke-Native -Exe $Exe -Arguments $Arguments
    $sw.Stop()
    if ($code -ne 0) {
        throw "步骤失败（退出码 $code）：$Title"
    }
    $sec = [math]::Round($sw.Elapsed.TotalSeconds, 1)
    Write-Ok "完成：$Title（耗时 ${sec}s）"
}

try {
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if (-not [Environment]::Is64BitOperatingSystem -or $arch -ne 'AMD64') {
        throw "当前系统架构为 $arch，Windows 打包需要 64 位 x64（AMD64）环境。"
    }

    $NodeExe = Find-Node24
    if (-not $NodeExe) {
        throw "未找到 Node.js >= 24（项目要求 Node >= 24）。若在 Conda 环境中，可用 build-win.bat --conda-env <环境名或路径> 指定。"
    }
    Add-NodeEnvToPath $NodeExe
    $NodeVer = ([string](& $NodeExe -v)).Trim()

    $PnpmExe = $null
    $PnpmPrefix = @()
    $pnpmCmd = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
    if (-not $pnpmCmd) { $pnpmCmd = Get-Command pnpm.exe -ErrorAction SilentlyContinue }
    if (-not $pnpmCmd) { $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue }
    if ($pnpmCmd) {
        $PnpmExe = $pnpmCmd.Source
    } else {
        $corepackCmd = Get-Command corepack.cmd -ErrorAction SilentlyContinue
        if (-not $corepackCmd) { $corepackCmd = Get-Command corepack -ErrorAction SilentlyContinue }
        if ($corepackCmd) {
            $PnpmExe = $corepackCmd.Source
            $PnpmPrefix = @('pnpm')
        } else {
            throw "未找到 pnpm 或 corepack。请先执行 'npm install -g pnpm@10.33.0' 或 'corepack enable' 后再重试。"
        }
    }
    $PnpmVer = (& $PnpmExe @($PnpmPrefix + @('-v')) | Select-Object -First 1).Trim()

    $Pkg = Get-Content -LiteralPath (Join-Path $RootDir 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $AppVersion = [string]$Pkg.version

    if ($ProxyUrl) {
        $env:HTTP_PROXY = $ProxyUrl
        $env:HTTPS_PROXY = $ProxyUrl
        $env:http_proxy = $ProxyUrl
        $env:https_proxy = $ProxyUrl
        $env:NODE_USE_ENV_PROXY = '1'
        Write-Info "使用指定代理：$ProxyUrl"
    } elseif (-not $NoProxyAuto) {
        $existingProxy = if ($env:HTTPS_PROXY) { $env:HTTPS_PROXY } elseif ($env:https_proxy) { $env:https_proxy } elseif ($env:HTTP_PROXY) { $env:HTTP_PROXY } elseif ($env:http_proxy) { $env:http_proxy } else { $null }
        if ($existingProxy) {
            $env:NODE_USE_ENV_PROXY = '1'
            Write-Info "已启用环境变量代理（NODE_USE_ENV_PROXY=1）"
        } else {
            $sysProxy = Get-WindowsSystemProxy
            if ($sysProxy) {
                $env:HTTP_PROXY = $sysProxy
                $env:HTTPS_PROXY = $sysProxy
                $env:http_proxy = $sysProxy
                $env:https_proxy = $sysProxy
                $env:NODE_USE_ENV_PROXY = '1'
                Write-Info "已自动继承 Windows 系统代理：$sysProxy"
            }
        }
    }

    if (-not $env:CSC_LINK -and -not $env:WIN_CSC_LINK) {
        $env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
    }

    if ($Publish) {
        $envBitiful = Join-Path $RootDir '.env.bitiful'
        if (-not (Test-Path -LiteralPath $envBitiful) -and (-not $env:BITIFUL_ACCESS_KEY_ID -or -not $env:BITIFUL_SECRET_ACCESS_KEY)) {
            throw "已开启 --publish，但未检测到 .env.bitiful 或 BITIFUL_ACCESS_KEY_ID / BITIFUL_SECRET_ACCESS_KEY 环境变量。请参考 .env.bitiful.example 创建 .env.bitiful，或去掉 --publish 改为生成本地 latest.json。"
        }
    }

    $ReleaseDir = Join-Path $RootDir 'release'
    try {
        $runningLantera = Get-Process -Name 'Lantera' -ErrorAction SilentlyContinue
        if ($runningLantera) {
            foreach ($p in $runningLantera) {
                if ($p.Path -and $p.Path.StartsWith($ReleaseDir, [System.StringComparison]::OrdinalIgnoreCase)) {
                    Write-WarnMsg "检测到 release 目录中的 Lantera.exe（PID $($p.Id)）正在运行，可能会占用文件导致打包失败；如遇文件占用请先关闭它。"
                }
            }
        }
    } catch {}

    Write-Info "准备打包 Lantera v$AppVersion（Windows x64 / NSIS + ZIP）"
    Write-Info "Node: $NodeVer ($NodeExe) | pnpm: $PnpmVer"

    if ($CleanMode -eq 'all') {
        Write-Info "执行完整清理（pnpm clean）..."
        $cleanCode = Invoke-Native -Exe $PnpmExe -Arguments ($PnpmPrefix + @('clean'))
        if ($cleanCode -ne 0) { throw "pnpm clean 失败（退出码 $cleanCode）" }
    } elseif ($CleanMode -eq 'output') {
        Write-Info "清理旧的构建输出（保留 dist-native 缓存）..."
        foreach ($rel in @('dist', 'dist-server', 'dist-companion', 'dist-electron', 'release')) {
            $targetPath = Join-Path $RootDir $rel
            if (Test-Path -LiteralPath $targetPath) {
                Remove-Item -LiteralPath $targetPath -Recurse -Force
            }
        }
    }

    $needsInstall = $false
    if ($InstallMode -eq 'force') {
        $needsInstall = $true
    } elseif ($InstallMode -eq 'auto') {
        $electronExe = Join-Path $RootDir 'node_modules\electron\dist\electron.exe'
        if (-not (Test-Path -LiteralPath (Join-Path $RootDir 'node_modules')) -or -not (Test-Path -LiteralPath $electronExe)) {
            $needsInstall = $true
        } else {
            $probeScript = 'try { const { existsSync, realpathSync } = await import("node:fs"); const { dirname, join } = await import("node:path"); const { fileURLToPath } = await import("node:url"); const entry = fileURLToPath(import.meta.resolve("@trycua/cua-driver")); const depRoot = join(realpathSync(join(dirname(entry), "..")), "..", ".."); process.exit(existsSync(join(depRoot, "@trycua", "cua-driver-win32-x64-msvc")) ? 0 : 1); } catch { process.exit(1); }'
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                & $NodeExe --input-type=module -e $probeScript *> $null
                $probeCode = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevEap
            }
            if ($probeCode -ne 0) {
                Write-WarnMsg "检测到缺少 Windows 原生依赖（@trycua/cua-driver-win32-x64-msvc），将自动执行 pnpm install 补齐..."
                $needsInstall = $true
            }
        }
    }

    if ($needsInstall) {
        Write-Info "安装项目依赖（pnpm install）..."
        $installCode = Invoke-Native -Exe $PnpmExe -Arguments ($PnpmPrefix + @('install'))
        if ($installCode -ne 0) { throw "pnpm install 失败（退出码 $installCode）" }
    }

    Invoke-Step -Title '编译前端与类型（pnpm build）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build'))
    Invoke-Step -Title '构建后端服务包（pnpm build:server）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:server'))
    Invoke-Step -Title '构建 Companion Sidecar（pnpm build:companion）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:companion'))
    Invoke-Step -Title '准备 Android Platform Tools（pnpm build:android-tools）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:android-tools'))
    Invoke-Step -Title '准备 cloudflared（pnpm build:cloudflared）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:cloudflared'))
    Invoke-Step -Title '准备内置浏览器引擎（pnpm build:browser）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:browser'))
    Invoke-Step -Title '准备 DuckDB / resvg / 1Password 原生模块（pnpm build:duckdb）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:duckdb'))
    Invoke-Step -Title '准备 Windows CUA 驱动与 SDK（pnpm build:cua:win）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('build:cua:win'))
    Invoke-Step -Title 'Electron Builder 打包 NSIS 安装包与 ZIP（win32 x64）' -Exe $PnpmExe -Arguments ($PnpmPrefix + @('exec', 'electron-builder', '--win', '--publish', 'never'))

    $publishArgs = @('scripts/publish-bitiful.mjs')
    if (-not $Publish) {
        $publishArgs += '--manifest-only'
    }
    if ($Notes) {
        $publishArgs += @('--notes', $Notes)
    }
    $publishTitle = if ($Publish) { '上传发布包到缤纷云并更新 latest.json' } else { '生成 release\latest.json 更新清单' }
    Invoke-Step -Title $publishTitle -Exe $NodeExe -Arguments $publishArgs

    $TotalStopwatch.Stop()
    $TotalSec = [math]::Round($TotalStopwatch.Elapsed.TotalSeconds, 1)
    Write-Host ""
    Write-Ok "Windows 打包完成！总耗时 ${TotalSec}s"
    Write-Info "输出目录：$ReleaseDir"

    foreach ($name in @("Lantera-$AppVersion-setup.exe", "Lantera-$AppVersion-x64.zip", 'latest.json')) {
        $fp = Join-Path $ReleaseDir $name
        if (Test-Path -LiteralPath $fp) {
            $item = Get-Item -LiteralPath $fp
            $sizeText = if ($item.Length -ge 1MB) {
                '{0:N1} MB' -f ($item.Length / 1MB)
            } elseif ($item.Length -ge 1KB) {
                '{0:N1} KB' -f ($item.Length / 1KB)
            } else {
                "$($item.Length) B"
            }
            Write-Host "  - release\$name ($sizeText)"
        }
    }
} catch {
    $ExitCode = 1
    Write-Host ""
    Write-ErrMsg $_.Exception.Message
    Write-WarnMsg "常见排查提示："
    Write-WarnMsg "  1. 网络下载失败/超时：确认代理已开启，或手动传入 --proxy http://127.0.0.1:7890"
    Write-WarnMsg "  2. 符号链接权限报错：请开启 Windows「开发者模式」或以管理员身份运行"
    Write-WarnMsg "  3. 原生依赖异常：可尝试加 --install 重新安装依赖"
} finally {
    if ($PauseOnExit) {
        Write-Host ""
        Write-Host "按任意键关闭窗口..." -ForegroundColor DarkGray
        $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
    }
}

exit $ExitCode
