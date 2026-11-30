#Requires -Version 7.4

[CmdletBinding()]
param(
    [switch]$SkipFrontendBuild,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$projectDir = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $projectDir 'data/jingxi-showcase'
$configPath = Join-Path $runtimeDir 'local.env'
$pidPath = Join-Path $runtimeDir 'server.pid'
$executable = Join-Path $runtimeDir 'jingxi-showcase.exe'
$stdoutPath = Join-Path $runtimeDir 'server.out.log'
$stderrPath = Join-Path $runtimeDir 'server.err.log'
$previewUrl = 'http://127.0.0.1:3012'
$dockerArgs = @(
    '--host', 'npipe:////./pipe/docker_engine', 'compose',
    '--project-name', 'aivale-jingxi-showcase',
    '--file', (Join-Path $projectDir 'docker-compose.jingxi.yml'),
    '--env-file', $configPath
)

if ($Stop -and !(Test-Path -LiteralPath $runtimeDir)) { return }
New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
$launcherLock = [IO.File]::Open((Join-Path $runtimeDir 'launcher.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $runningServer = $null
    if (Test-Path -LiteralPath $pidPath) {
        $serverProcessId = [int](Get-Content -LiteralPath $pidPath -Raw)
        $runningServer = Get-Process -Id $serverProcessId -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $executable }
    }

    if ($Stop) {
        if ($runningServer) {
            Stop-Process -InputObject $runningServer
            $runningServer.WaitForExit()
        }
        if (Test-Path -LiteralPath $configPath) {
            docker @dockerArgs stop
        }
        return
    }

    if (!$runningServer -and (Get-NetTCPConnection -LocalPort 3012 -State Listen -ErrorAction SilentlyContinue)) {
        throw 'Port 3012 is already in use.'
    }

    if (!(Test-Path -LiteralPath $configPath)) {
        $pendingConfig = "$configPath.tmp"
        @(
            "AIVALE_JINGXI_MYSQL_PASSWORD=$([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)))"
            "AIVALE_JINGXI_MYSQL_ROOT_PASSWORD=$([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)))"
            "JINGXI_ADMIN_PASSWORD=$([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)))"
            "JINGXI_SESSION_SECRET=$([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))"
        ) | Set-Content -LiteralPath $pendingConfig -Encoding ascii
        Move-Item -LiteralPath $pendingConfig -Destination $configPath
    }
    $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-StringData
    docker @dockerArgs up -d --wait --wait-timeout 120

    if (!$runningServer) {
        if (!$SkipFrontendBuild) {
            Push-Location -LiteralPath (Join-Path $projectDir 'web')
            try {
                bun install --frozen-lockfile
                bun run build
            } finally {
                Pop-Location
            }
        }
        if (!(Test-Path -LiteralPath (Join-Path $projectDir 'web/dist/index.html'))) {
            throw 'The frontend build is missing.'
        }
        Push-Location -LiteralPath $projectDir
        try {
            go build -o $executable .
        } finally {
            Pop-Location
        }

        $serverEnvironment = @{}
        Get-ChildItem Env: | ForEach-Object {
            if ($_.Name -notin @('SystemRoot', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'Path')) {
                $serverEnvironment[$_.Name] = $null
            }
        }
        $serverEnvironment['TEMP'] = $runtimeDir
        $serverEnvironment['TMP'] = $runtimeDir
        $serverEnvironment['JINGXI_DEMO'] = 'true'
        $serverEnvironment['PORT'] = '3012'
        $serverEnvironment['HTTP_LISTEN_HOST'] = '127.0.0.1'
        $serverEnvironment['SQL_DSN'] = "jingxi_demo:$($config.AIVALE_JINGXI_MYSQL_PASSWORD)@tcp(127.0.0.1:3317)/jingxi_demo?charset=utf8mb4&parseTime=true&loc=Asia%2FShanghai"
        $serverEnvironment['SESSION_SECRET'] = $config.JINGXI_SESSION_SECRET
        $serverEnvironment['TRUSTED_PROXIES'] = 'none'
        $serverEnvironment['NODE_NAME'] = 'jingxi-showcase'
        $serverEnvironment['FEISHU_RECONCILE_ENABLED'] = 'false'
        $serverEnvironment['UPDATE_TASK'] = 'false'
        $serverEnvironment['TZ'] = 'Asia/Shanghai'

        $runningServer = Start-Process -FilePath $executable -WorkingDirectory $runtimeDir -Environment $serverEnvironment `
            -WindowStyle Hidden -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath -PassThru
        Set-Content -LiteralPath $pidPath -Value $runningServer.Id -Encoding ascii
    }

    $status = $null
    $startupDeadline = (Get-Date).AddSeconds(90)
    while (!$status -and (Get-Date) -lt $startupDeadline) {
        if ($runningServer.HasExited) {
            throw "Showcase process exited. See $stdoutPath and $stderrPath."
        }
        try {
            $result = Invoke-RestMethod -Uri "$previewUrl/api/status" -NoProxy -TimeoutSec 2
            if ($result.success -and $result.data.jingxi_demo) { $status = $result.data }
        } catch {
            # The port may not be listening while database initialization runs.
        }
        if (!$status) { Start-Sleep -Milliseconds 600 }
    }
    if (!$status) { throw "Showcase did not become ready. See $stdoutPath and $stderrPath." }

    $setup = Invoke-RestMethod -Uri "$previewUrl/api/setup" -NoProxy -TimeoutSec 5
    if (!$setup.success) { throw 'Could not read showcase setup status.' }
    if (!$setup.data.status) {
        $body = @{
            username = 'jingxiadmin'
            password = $config.JINGXI_ADMIN_PASSWORD
            confirmPassword = $config.JINGXI_ADMIN_PASSWORD
            SelfUseModeEnabled = $false
            DemoSiteEnabled = $true
        } | ConvertTo-Json -Compress
        $setup = Invoke-RestMethod -Uri "$previewUrl/api/setup" -Method Post -NoProxy -TimeoutSec 15 `
            -ContentType 'application/json' -Body $body
        if (!$setup.success) { throw "Showcase setup failed. $($setup.message)" }
    }

    Write-Output $previewUrl
} finally {
    $launcherLock.Dispose()
}
