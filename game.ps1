#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$StateDir = Join-Path $RootDir '.local\game'
$PidFile = Join-Path $StateDir 'server.pid'
$MetaFile = Join-Path $StateDir 'server.meta'
$LogFile = Join-Path $StateDir 'server.log'
$ErrLogFile = Join-Path $StateDir 'server.err.log'

$DefaultDevPort = 5173
$DefaultPreviewPort = 4173
$DefaultHost = '127.0.0.1'

function Show-Usage {
    @'
Tailfin 游戏启停脚本 (Windows)

用法:
  .\game.ps1 start [选项]      启动游戏本地服务（后台运行）
  .\game.ps1 stop              停止游戏本地服务
  .\game.ps1 restart [选项]    重启游戏本地服务
  .\game.ps1 status            查看服务运行状态
  .\game.ps1 logs [-f]         查看服务日志（-f 实时跟踪）
  .\game.ps1 help              显示此帮助信息

  也可以通过 cmd 使用: game.bat <子命令> [选项]

start / restart 选项:
  --dev                       使用开发模式启动（默认，端口 5173）
  --preview                   使用构建产物预览模式启动（端口 4173）
  --port <端口>               指定监听端口
  --host <主机>               指定监听地址（默认 127.0.0.1）
  --open                      启动后自动用默认浏览器打开
  --foreground                前台运行（同时维护 PID/日志）

示例:
  .\game.ps1 start
  .\game.ps1 start --open
  .\game.ps1 start --preview --port 4173
  .\game.ps1 restart --port 5174
  .\game.ps1 logs -f
  .\game.ps1 stop
'@ | Write-Host
}

function Test-PidRunning {
    param([string]$ProcessId)
    if ([string]::IsNullOrWhiteSpace($ProcessId)) { return $false }
    $parsed = 0
    if (-not [int]::TryParse($ProcessId.Trim(), [ref]$parsed)) { return $false }
    $proc = Get-Process -Id $parsed -ErrorAction SilentlyContinue
    return ($null -ne $proc -and -not $proc.HasExited)
}

function Read-PidFile {
    if (Test-Path -LiteralPath $PidFile) {
        return (Get-Content -LiteralPath $PidFile -Raw -ErrorAction SilentlyContinue).Trim()
    }
    return ''
}

function Read-MetaFile {
    $meta = @{
        MODE = ''
        HOST = ''
        PORT = ''
        URL  = ''
    }
    if (Test-Path -LiteralPath $MetaFile) {
        foreach ($line in (Get-Content -LiteralPath $MetaFile -ErrorAction SilentlyContinue)) {
            if ($line -match '^([A-Z_]+)=(.*)$') {
                $meta[$Matches[1]] = $Matches[2].Trim()
            }
        }
    }
    return $meta
}

function Clear-ServerState {
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $MetaFile -Force -ErrorAction SilentlyContinue
}

function Test-PortInUse {
    param([int]$Port)
    try {
        $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        foreach ($ep in $listeners) {
            if ($ep.Port -eq $Port) {
                return $true
            }
        }
    } catch {
        # Fallback if IPGlobalProperties is unavailable
    }
    return $false
}

function Open-GameBrowser {
    param([string]$Url)
    try {
        Start-Process $Url | Out-Null
    } catch {
        Write-Host "提示: 无法自动打开浏览器，请手动访问 $Url"
    }
}

function Assert-Dependencies {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $nodeCmd) {
        Write-Error '未找到 node，请先安装 Node.js (>= 22)。'
        exit 1
    }

    $viteJs = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
    if (-not (Test-Path -LiteralPath $viteJs)) {
        $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
        if ($null -ne $pnpmCmd) {
            Write-Host '未检测到依赖，正在运行 pnpm install ...'
            Push-Location $RootDir
            try {
                & pnpm install
                if ($LASTEXITCODE -ne 0) {
                    Write-Error "pnpm install 失败 (退出码: $LASTEXITCODE)。"
                    exit 1
                }
            } finally {
                Pop-Location
            }
        } else {
            Write-Error '未找到 node_modules\vite\bin\vite.js 且未安装 pnpm，请先安装依赖 (pnpm install)。'
            exit 1
        }
    }
}

function Stop-ProcessTree {
    param(
        [int]$ProcessId,
        [switch]$Force
    )
    $argsList = @('/PID', "$ProcessId", '/T')
    if ($Force) {
        $argsList += '/F'
    }
    $prevErrorAction = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & taskkill.exe @argsList *> $null
    } finally {
        $ErrorActionPreference = $prevErrorAction
    }
}

function Show-RecentLogs {
    param([int]$TailLines = 30)
    if (Test-Path -LiteralPath $LogFile) {
        Get-Content -LiteralPath $LogFile -Tail $TailLines -ErrorAction SilentlyContinue | Write-Host
    }
    if ((Test-Path -LiteralPath $ErrLogFile) -and ((Get-Item -LiteralPath $ErrLogFile).Length -gt 0)) {
        Get-Content -LiteralPath $ErrLogFile -Tail $TailLines -ErrorAction SilentlyContinue | Write-Host
    }
}

function Start-GameServer {
    param([string[]]$CliArgs = @())

    $mode = 'dev'
    $listenHost = $DefaultHost
    $port = 0
    $shouldOpen = $false
    $foreground = $false

    [string[]]$argList = @()
    if ($null -ne $CliArgs) {
        $argList = @($CliArgs)
    }
    $i = 0
    while ($i -lt $argList.Count) {
        $arg = $argList[$i]
        switch ($arg) {
            '--dev' {
                $mode = 'dev'
                $i++
            }
            '--preview' {
                $mode = 'preview'
                $i++
            }
            '--port' {
                if ($i + 1 -ge $argList.Count) {
                    Write-Error '错误: --port 需要指定端口号。'
                    exit 1
                }
                $parsedPort = 0
                if (-not [int]::TryParse($argList[$i + 1], [ref]$parsedPort) -or $parsedPort -lt 1 -or $parsedPort -gt 65535) {
                    Write-Error "错误: 无效端口号 '$($argList[$i + 1])'。"
                    exit 1
                }
                $port = $parsedPort
                $i += 2
            }
            '--host' {
                if ($i + 1 -ge $argList.Count) {
                    Write-Error '错误: --host 需要指定监听地址。'
                    exit 1
                }
                $listenHost = $argList[$i + 1]
                $i += 2
            }
            '--open' {
                $shouldOpen = $true
                $i++
            }
            '--foreground' {
                $foreground = $true
                $i++
            }
            { $_ -eq '-h' -or $_ -eq '--help' } {
                Show-Usage
                exit 0
            }
            default {
                Write-Error "错误: 未知参数 '$arg'。"
                Show-Usage
                exit 1
            }
        }
    }

    if ($port -eq 0) {
        if ($mode -eq 'preview') {
            $port = $DefaultPreviewPort
        } else {
            $port = $DefaultDevPort
        }
    }

    $existingPid = Read-PidFile
    if (Test-PidRunning -ProcessId $existingPid) {
        $meta = Read-MetaFile
        $runningMode = if ($meta.MODE) { $meta.MODE } else { 'unknown' }
        $runningUrl = if ($meta.URL) { $meta.URL } else { "http://${DefaultHost}:${DefaultDevPort}/" }
        Write-Host "Tailfin 已在运行中 (PID: $existingPid, 模式: $runningMode)"
        Write-Host "访问地址: $runningUrl"
        if ($shouldOpen) {
            Open-GameBrowser -Url $runningUrl
        }
        return
    } elseif (Test-Path -LiteralPath $PidFile) {
        Clear-ServerState
    }

    Assert-Dependencies

    if ($mode -eq 'preview' -and -not (Test-Path -LiteralPath (Join-Path $RootDir 'dist'))) {
        Write-Error '错误: preview 模式需要先构建 dist 目录，请先运行: pnpm build'
        exit 1
    }

    if (Test-PortInUse -Port $port) {
        Write-Error "错误: 端口 $port 已被其他进程占用，请使用 --port 指定其他端口或先释放该端口。"
        exit 1
    }

    New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
    Set-Content -LiteralPath $LogFile -Value '' -Encoding UTF8
    Set-Content -LiteralPath $ErrLogFile -Value '' -Encoding UTF8

    $displayHost = $listenHost
    if ($listenHost -eq '0.0.0.0' -or $listenHost -eq '::') {
        $displayHost = 'localhost'
    }
    $url = "http://${displayHost}:${port}/"

    $nodeExe = (Get-Command node).Source
    $viteJs = Join-Path $RootDir 'node_modules\vite\bin\vite.js'
    $viteArgs = if ($mode -eq 'preview') {
        @("`"$viteJs`"", 'preview', '--host', $listenHost, '--port', "$port", '--strictPort')
    } else {
        @("`"$viteJs`"", '--host', $listenHost, '--port', "$port", '--strictPort')
    }

    Write-Host "正在启动 Tailfin (${mode} 模式)..."

    $proc = Start-Process -FilePath $nodeExe `
        -ArgumentList $viteArgs `
        -WorkingDirectory $RootDir `
        -RedirectStandardOutput $LogFile `
        -RedirectStandardError $ErrLogFile `
        -WindowStyle Hidden `
        -PassThru

    $serverPid = $proc.Id
    Set-Content -LiteralPath $PidFile -Value "$serverPid" -Encoding ASCII
    @(
        "MODE=$mode"
        "HOST=$listenHost"
        "PORT=$port"
        "URL=$url"
    ) | Set-Content -LiteralPath $MetaFile -Encoding UTF8

    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($proc.HasExited) {
            break
        }
        if (Test-PortInUse -Port $port) {
            $ready = $true
            break
        }
        try {
            $resp = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1 -ErrorAction Stop
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) {
                $ready = $true
                break
            }
        } catch {
            # Not ready yet
        }
        Start-Sleep -Milliseconds 250
    }

    if (-not $ready) {
        Write-Host '错误: Tailfin 启动失败。最近日志:' -ForegroundColor Red
        Show-RecentLogs -TailLines 30
        if (Test-PidRunning -ProcessId "$serverPid") {
            Stop-ProcessTree -ProcessId $serverPid -Force
        }
        Clear-ServerState
        exit 1
    }

    Write-Host 'Tailfin 已启动!'
    Write-Host "  PID:      $serverPid"
    Write-Host "  模式:     $mode"
    Write-Host "  访问地址: $url"
    Write-Host "  日志文件: $LogFile"

    if ($shouldOpen) {
        Open-GameBrowser -Url $url
    }

    if ($foreground) {
        Write-Host '正在前台运行，按 Ctrl+C 停止服务...'
        try {
            $proc.WaitForExit()
        } finally {
            if (Test-PidRunning -ProcessId "$serverPid") {
                Stop-ProcessTree -ProcessId $serverPid -Force
            }
            Clear-ServerState
        }
    }
}

function Stop-GameServer {
    $serverPid = Read-PidFile
    if ([string]::IsNullOrWhiteSpace($serverPid)) {
        Write-Host 'Tailfin 未在运行。'
        Clear-ServerState
        return
    }

    if (-not (Test-PidRunning -ProcessId $serverPid)) {
        Write-Host "Tailfin 进程 (PID: $serverPid) 已不存在，已清理残留状态。"
        Clear-ServerState
        return
    }

    $pidInt = [int]$serverPid
    Write-Host "正在停止 Tailfin (PID: $pidInt)..."
    Stop-ProcessTree -ProcessId $pidInt

    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if (-not (Test-PidRunning -ProcessId $serverPid)) {
            Clear-ServerState
            Write-Host 'Tailfin 已停止。'
            return
        }
        Start-Sleep -Milliseconds 250
    }

    Write-Host '进程未在预期时间内退出，正在强制终止...'
    Stop-ProcessTree -ProcessId $pidInt -Force
    Start-Sleep -Milliseconds 200
    Clear-ServerState
    Write-Host 'Tailfin 已强制停止。'
}

function Show-GameStatus {
    $serverPid = Read-PidFile
    $meta = Read-MetaFile

    if (Test-PidRunning -ProcessId $serverPid) {
        $mode = if ($meta.MODE) { $meta.MODE } else { 'unknown' }
        $listenHost = if ($meta.HOST) { $meta.HOST } else { 'unknown' }
        $port = if ($meta.PORT) { $meta.PORT } else { 'unknown' }
        $url = if ($meta.URL) { $meta.URL } else { 'unknown' }

        Write-Host 'Tailfin 正在运行'
        Write-Host "  PID:      $serverPid"
        Write-Host "  模式:     $mode"
        Write-Host "  监听地址: ${listenHost}:${port}"
        Write-Host "  访问地址: $url"
        Write-Host "  日志文件: $LogFile"
        return
    }

    Write-Host 'Tailfin 未运行。'
    exit 1
}

function Show-GameLogs {
    param([string[]]$CliArgs = @())
    if (-not (Test-Path -LiteralPath $LogFile)) {
        Write-Host "暂无日志文件: $LogFile"
        return
    }

    [string[]]$argList = @()
    if ($null -ne $CliArgs) {
        $argList = @($CliArgs)
    }
    $follow = ($argList.Count -gt 0 -and ($argList[0] -eq '-f' -or $argList[0] -eq '--follow'))
    if ($follow) {
        Get-Content -LiteralPath $LogFile -Tail 50 -Wait
    } else {
        Show-RecentLogs -TailLines 50
    }
}

# Main dispatch
$subcmd = if ($args.Count -gt 0) { [string]$args[0] } else { 'help' }
$restArgs = if ($args.Count -gt 1) { [string[]]$args[1..($args.Count - 1)] } else { @() }

switch ($subcmd) {
    'start' {
        Start-GameServer -CliArgs $restArgs
    }
    'stop' {
        Stop-GameServer
    }
    'restart' {
        Stop-GameServer
        Start-GameServer -CliArgs $restArgs
    }
    'status' {
        Show-GameStatus
    }
    'logs' {
        Show-GameLogs -CliArgs $restArgs
    }
    { $_ -in @('help', '-h', '--help') } {
        Show-Usage
    }
    default {
        Write-Error "错误: 未知子命令 '$subcmd'。"
        Show-Usage
        exit 1
    }
}
