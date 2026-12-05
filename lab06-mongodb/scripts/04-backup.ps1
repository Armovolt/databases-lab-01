param(
    [string]$Uri = 'mongodb://127.0.0.1:27017',
    [string]$ToolsBin = 'C:\Program Files\MongoDB\Tools\100\bin',
    [string]$Destination = (Join-Path (Split-Path $PSScriptRoot) 'backups')
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Path $Destination -Force | Out-Null
$date = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$archive = Join-Path $Destination "library-$date.archive.gz"
$partial = "$archive.partial"
& (Join-Path $ToolsBin 'mongodump.exe') --uri $Uri --db library "--archive=$partial" --gzip
if ($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $partial).Length -eq 0) {
    throw 'mongodump did not create a usable archive'
}
Move-Item -LiteralPath $partial -Destination $archive
Get-Item -LiteralPath $archive
