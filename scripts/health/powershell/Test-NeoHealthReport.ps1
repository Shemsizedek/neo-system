#Requires -Version 7.0
param(
    [Parameter(Mandatory)]
    [string] $LiteralPath
)

try {
    $json = Get-Content -LiteralPath $LiteralPath -Raw -ErrorAction Stop
    $report = ConvertFrom-Json -InputObject $json -AsHashtable -NoEnumerate -ErrorAction Stop
} catch {
    Write-Output 'INVALID: unreadable report or malformed JSON'
    exit 2
}

if ($report -isnot [System.Collections.IDictionary] -or
    -not ($report.PSBase.Keys -ccontains 'status') -or
    $report.status -isnot [string] -or
    $report.status -cnotin @('healthy', 'unhealthy')) {
    Write-Output 'INVALID: status must be healthy or unhealthy'
    exit 2
}

if ($report.status -ceq 'unhealthy') {
    Write-Output 'UNHEALTHY'
    exit 1
}

Write-Output 'HEALTHY'
exit 0
