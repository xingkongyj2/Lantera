@echo off
setlocal EnableExtensions
chcp 65001 >nul

set "OMB_DESKTOP=1"
set "OMB_STOP=0"
set "OMB_HELP=0"

:parse_args
if "%~1"=="" goto :run_ps
if /i "%~1"=="--desktop"    set "OMB_DESKTOP=1" & shift & goto :parse_args
if /i "%~1"=="-Desktop"     set "OMB_DESKTOP=1" & shift & goto :parse_args
if /i "%~1"=="--no-desktop" set "OMB_DESKTOP=0" & shift & goto :parse_args
if /i "%~1"=="-NoDesktop"   set "OMB_DESKTOP=0" & shift & goto :parse_args
if /i "%~1"=="--stop"       set "OMB_STOP=1"    & shift & goto :parse_args
if /i "%~1"=="-Stop"        set "OMB_STOP=1"    & shift & goto :parse_args
if /i "%~1"=="--help"       set "OMB_HELP=1"    & shift & goto :parse_args
if /i "%~1"=="-Help"        set "OMB_HELP=1"    & shift & goto :parse_args
if /i "%~1"=="-h"           set "OMB_HELP=1"    & shift & goto :parse_args
if /i "%~1"=="/?"           set "OMB_HELP=1"    & shift & goto :parse_args
echo Unknown argument: "%~1" 1>&2
exit /b 2

:run_ps
set "OMB_SELF=%~f0"
set "OMB_ROOT=%~dp0"
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell.exe"
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $lines=[System.IO.File]::ReadAllLines($env:OMB_SELF,[System.Text.Encoding]::UTF8); $idx=[Array]::IndexOf($lines,'REM ===POWERSHELL_BELOW==='); $code=($lines[($idx+1)..($lines.Length-1)] -join [Environment]::NewLine); & ([ScriptBlock]::Create($code))"
exit /b %ERRORLEVEL%
goto :eof
REM ===POWERSHELL_BELOW===
$ErrorActionPreference = 'Stop'

$Desktop = ($env:OMB_DESKTOP -eq '1')
$Stop = ($env:OMB_STOP -eq '1')
$Help = ($env:OMB_HELP -eq '1')

if ($Help) {
    Write-Host @'
用法: start.bat [--no-desktop] [--stop] [--help]

  (默认)        先终止正在运行的前后端与 Electron 桌面端，再重新启动全部服务与桌面端。
  --no-desktop  仅重启后端与前端服务，不启动 Electron 桌面端。
  --stop        仅停止正在运行的前后端及 Electron 桌面端进程。
'@
    exit 0
}

$RootDir = $env:OMB_ROOT.TrimEnd('\', '/')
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

function Get-NodeVersion {
    param([string]$ExePath)
    if (-not $ExePath -or -not (Test-Path -LiteralPath $ExePath)) { return $null }
    try {
        $verText = (& $ExePath -p 'process.versions.node' 2>$null | Select-Object -First 1)
        if ($verText -and ($verText.Trim() -match '^\d+\.\d+\.\d+')) {
            return [version]$Matches[0]
        }
    } catch {}
    return $null
}

function Find-Node24 {
    $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        $v = Get-NodeVersion $cmd.Source
        if ($v -and $v.Major -ge 24) { return $cmd.Source }
    }

    $candidates = New-Object 'System.Collections.Generic.List[string]'
    if ($env:NVM_SYMLINK) {
        $candidates.Add((Join-Path $env:NVM_SYMLINK 'node.exe'))
    }
    if ($env:NVM_HOME -and (Test-Path -LiteralPath $env:NVM_HOME)) {
        Get-ChildItem -Path $env:NVM_HOME -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
            $candidates.Add((Join-Path $_.FullName 'node.exe'))
        }
    }
    if ($env:APPDATA) {
        $nvmAppData = Join-Path $env:APPDATA 'nvm'
        if (Test-Path -LiteralPath $nvmAppData) {
            Get-ChildItem -Path $nvmAppData -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add((Join-Path $_.FullName 'node.exe'))
            }
        }
    }
    foreach ($fnmBase in @($env:APPDATA, $env:LOCALAPPDATA)) {
        if (-not $fnmBase) { continue }
        $fnmRoot = Join-Path $fnmBase 'fnm\node-versions'
        if (Test-Path -LiteralPath $fnmRoot) {
            Get-ChildItem -Path $fnmRoot -Directory -Filter 'v*' -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add((Join-Path $_.FullName 'installation\node.exe'))
            }
        }
    }
    $candidates.Add('C:\Program Files\nodejs\node.exe')

    $bestPath = $null
    $bestVer = $null
    foreach ($p in $candidates) {
        $v = Get-NodeVersion $p
        if ($v -and $v.Major -ge 24) {
            if (-not $bestVer -or $v -gt $bestVer) {
                $bestVer = $v
                $bestPath = $p
            }
        }
    }
    return $bestPath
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

    $normRoot = $RootDir.Replace('/', '\').TrimEnd('\')
    try {
        foreach ($proc in (Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)) {
            $id = [int]$proc.ProcessId
            if ($id -le 4 -or $Ancestors.Contains($id) -or -not $proc.CommandLine) { continue }
            $name = if ($proc.Name) { $proc.Name.ToLowerInvariant() } else { '' }
            if ($name -notin @('node.exe', 'pnpm.exe', 'cmd.exe', 'electron.exe')) { continue }

            $cmdNorm = $proc.CommandLine.Replace('/', '\')
            if ($cmdNorm.IndexOf($normRoot, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }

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
                    if ($cmdNorm.IndexOf($normRoot, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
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
        Write-Host '[错误] 以下端口仍被占用，无法继续重启:' -ForegroundColor Red
        foreach ($port in @($BackendPort, $WebhookPort, $FrontendPort)) {
            $pids = Get-ListeningPids $port
            if ($pids.Count -gt 0) {
                Write-Host "  端口 $port -> PID $($pids -join ' ')" -ForegroundColor Red
            }
        }
        exit 1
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
            Write-Host "[错误] $Label 启动失败并提前退出（PID $($Process.Id), 退出码 $($Process.ExitCode)）。" -ForegroundColor Red
            Show-LogTail $LogPaths
            exit 1
        }
        if (Test-HttpOk $Url) { return }
        Start-Sleep -Milliseconds 200
    }
    Write-Host "[错误] 等待 $Label 就绪超时（$Url）。" -ForegroundColor Red
    Show-LogTail $LogPaths
    exit 1
}

New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
Stop-Existing

if ($Stop) {
    Write-Host '已停止项目相关进程。'
    exit 0
}

$ViteEntry = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
if (-not (Test-Path -LiteralPath $ViteEntry)) {
    Write-Host '[错误] 未找到 node_modules\vite\bin\vite.js，请先在项目根目录执行 pnpm install。' -ForegroundColor Red
    exit 1
}

$NodeExe = Find-Node24
if (-not $NodeExe) {
    Write-Host '[错误] 未找到 Node.js >= 24（package.json 要求 engines.node >= 24）。' -ForegroundColor Red
    exit 1
}
$NodeBinDir = Split-Path -Parent $NodeExe
if ($env:Path -notlike "$NodeBinDir*") {
    $env:Path = "$NodeBinDir;$env:Path"
}
$NodeVerText = (& $NodeExe -v 2>$null | Select-Object -First 1)
Write-Host "使用 Node: $NodeVerText ($NodeExe)"

$BackendEntry = Join-Path $RootDir 'server\dev-server.ts'
$QuotedBackendEntry = '"{0}"' -f $BackendEntry
$QuotedViteEntry = '"{0}"' -f $ViteEntry

Write-Host "正在启动后端服务 (端口 $BackendPort, Webhook $WebhookPort)..."
$BackendProc = Start-Process -FilePath $NodeExe `
    -ArgumentList @('--experimental-strip-types', $QuotedBackendEntry) `
    -WorkingDirectory $RootDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $BackendLog `
    -RedirectStandardError $BackendErrLog `
    -PassThru
Set-Content -LiteralPath $BackendPidFile -Value $BackendProc.Id -NoNewline -Encoding Ascii
Wait-ForHttp -Label '后端服务' -Process $BackendProc -Url "http://127.0.0.1:$BackendPort/api/health" -LogPaths @($BackendLog, $BackendErrLog)

Write-Host "正在启动前端服务 (端口 $FrontendPort)..."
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
    Write-Host '正在准备并启动 Electron 桌面端...'
    $CloudflaredScript = Join-Path $RootDir 'scripts\prepare-cloudflared.mjs'
    & $NodeExe $CloudflaredScript --current
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[错误] cloudflared 准备失败（退出码 $LASTEXITCODE）。" -ForegroundColor Red
        exit $LASTEXITCODE
    }
    $ElectronCli = Join-Path $RootDir 'node_modules\electron\cli.js'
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
    Start-Sleep -Milliseconds 1000
    if ($DesktopProc.HasExited) {
        Write-Host "[错误] Electron 桌面端启动失败并提前退出（PID $($DesktopProc.Id), 退出码 $($DesktopProc.ExitCode)）。" -ForegroundColor Red
        Show-LogTail @($DesktopLog, $DesktopErrLog)
        exit 1
    }
}

Write-Host ''
Write-Host '项目重启完成：'
Write-Host "  前端地址: http://127.0.0.1:$FrontendPort/  (PID $($FrontendProc.Id))"
Write-Host "  后端地址: http://127.0.0.1:$BackendPort   (PID $($BackendProc.Id))"
if ($DesktopProc) {
    Write-Host "  桌面端 PID: $($DesktopProc.Id)"
    Write-Host "  桌面端日志: $DesktopLog (错误: $DesktopErrLog)"
}
Write-Host "  后端日志: $BackendLog (错误: $BackendErrLog)"
Write-Host "  前端日志: $FrontendLog (错误: $FrontendErrLog)"
Write-Host '  停止服务: start.bat --stop'
