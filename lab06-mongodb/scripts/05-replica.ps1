param(
    [string]$Mongod = 'C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe',
    [string]$Mongosh = (Join-Path $env:LOCALAPPDATA 'Programs\mongosh\mongosh.exe'),
    [string]$DataRoot = (Join-Path (Split-Path $PSScriptRoot) 'replica-data')
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ports = 27161, 27162, 27163
$processes = @{}
try {
    foreach ($port in $ports) {
        $path = Join-Path $DataRoot $port
        New-Item -ItemType Directory -Path $path -Force | Out-Null
        $log = Join-Path $path 'mongod.log'
        $processes[$port] = Start-Process -FilePath $Mongod -ArgumentList (
            "--replSet lab06rs --bind_ip localhost --port $port --dbpath ""$path"" --logpath ""$log"" --logappend"
        ) -WindowStyle Hidden -PassThru
    }

    foreach ($port in $ports) {
        $ready = $false
        $uri = "mongodb://localhost:$port/admin?directConnection=true&serverSelectionTimeoutMS=500"
        foreach ($attempt in 1..20) {
            if ($processes[$port].HasExited) { throw "mongod on $port exited. See $DataRoot." }
            & $Mongosh $uri --norc --quiet --eval 'db.runCommand({ping:1}).ok' 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) { $ready = $true; break }
            Start-Sleep -Milliseconds 300
        }
        if (-not $ready) { throw "mongod on $port is unavailable" }
    }

    $replicaUri = 'mongodb://localhost:27161/admin?directConnection=true'
    & $Mongosh $replicaUri --norc --quiet --file (Join-Path $PSScriptRoot '05-replica.js')
    if ($LASTEXITCODE -ne 0) { throw 'Replica check failed' }
} finally {
    foreach ($port in $processes.Keys) {
        if (-not $processes[$port].HasExited) {
            $uri = "mongodb://localhost:$port/admin?directConnection=true&serverSelectionTimeoutMS=1000"
            & $Mongosh $uri --norc --quiet --eval 'try { db.shutdownServer({force:true,timeoutSecs:0}); } catch(e) {}' 2>$null | Out-Null
        }
    }
}
