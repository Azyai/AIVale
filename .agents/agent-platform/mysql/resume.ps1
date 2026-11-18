#requires -Version 7.0
# Resume an existing, owned local MySQL instance without reinitializing its data.
[CmdletBinding()]
param(
    [ValidateSet('Start', 'Stop', 'Status')][string]$Action = 'Start',
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{8,24}$')][string]$RunId
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$directory = Join-Path $repository ".local-tests/agent-platform/mysql/$RunId"
$statePath = Join-Path $directory 'environment.json'
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$dataPath = Join-Path $directory 'data'
if ($state.purpose -ne 'p00-t03-mysql' -or $state.runId -ne $RunId -or
    $state.runDirectory -ne $directory -or $state.dataDirectory -ne $dataPath -or
    $state.port -lt 1024 -or $state.port -gt 65535 -or
    $state.rootClientConfigPath -ne (Join-Path $directory 'root.cnf')) { throw 'Unexpected local database identity.' }
for ($candidate = $directory; $candidate -and $candidate.Length -ge $repository.Length; $candidate = [IO.Path]::GetDirectoryName($candidate)) {
    if ((Get-Item -LiteralPath $candidate -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Database paths must not contain junctions or symbolic links.' }
}
$executable = Join-Path $state.mySqlBin 'mysqld.exe'
$existing = Get-CimInstance Win32_Process -Filter "ProcessId = $($state.pid)"
if ($existing) {
    if ($existing.ExecutablePath -ne $executable -or
        $existing.CommandLine -notlike '*--no-defaults*' -or
        $existing.CommandLine -notmatch ('--datadir="?' + [regex]::Escape($dataPath) + '"?(?:\s|$)') -or
        $existing.CommandLine -notmatch "--port=$($state.port)(?:\s|$)") { throw 'Stored PID is not the owned MySQL instance.' }
    if ($Action -eq 'Stop') { & (Join-Path $PSScriptRoot 'environment.ps1') -Action Stop -RunId $RunId; return }
} elseif ($Action -ne 'Start') {
    Write-Output 'MySQL is stopped; stored data is retained.'
    return
} else {
    $reservation = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $state.port)
    try { $reservation.Start() } finally { $reservation.Stop() }
    $process = Start-Process -FilePath $executable -ArgumentList @(
        '--no-defaults', '--no-monitor', ('--basedir="{0}"' -f (Split-Path $state.mySqlBin -Parent)),
        ('--datadir="{0}"' -f $dataPath), "--port=$($state.port)", '--bind-address=127.0.0.1',
        '--mysqlx=OFF', '--skip-name-resolve', ('--pid-file="{0}"' -f (Join-Path $directory 'mysqld.pid')),
        ('--log-error="{0}"' -f (Join-Path $directory 'server.log'))
    ) -WindowStyle Hidden -PassThru
    $state.pid = $process.Id
    $state.status = 'running'
    $state.stoppedAtUtc = $null
    $state | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $statePath -Encoding utf8NoBOM
}
$deadline = [DateTime]::UtcNow.AddSeconds(30)
do {
    $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort $state.port -ErrorAction SilentlyContinue)
    if ($listeners.Count -eq 1 -and $listeners[0].OwningProcess -eq $state.pid) {
        $markerQuery = 'SELECT COUNT(*) FROM `{0}`.__aivale_test_environment WHERE run_id=''{1}'' AND purpose=''p00-t03-mysql''' -f $state.databases.fresh, $RunId
        $result = & (Join-Path $state.mySqlBin 'mysql.exe') "--defaults-file=$($state.rootClientConfigPath)" --batch --skip-column-names --connect-timeout=2 -e $markerQuery 2> (Join-Path $directory 'resume-client-error.log')
        if ($LASTEXITCODE -eq 0 -and "$result".Trim() -eq '1') {
            Write-Output "MySQL $($state.mysqlVersion) ready on loopback; existing data retained."
            return
        }
    }
    if ([DateTime]::UtcNow -gt $deadline) { throw 'Owned MySQL did not become ready; inspect local server.log.' }
    Start-Sleep -Milliseconds 250
} while ($true)
