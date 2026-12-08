Describe 'NEO health report validator' {
    BeforeAll {
        $validator = Join-Path $PSScriptRoot 'Test-NeoHealthReport.ps1'
        $shell = (Get-Process -Id $PID).Path
    }

    It '<Name>' -ForEach @(
        @{ Name = 'accepts a healthy report'; Json = '{"status":"healthy"}'; Code = 0; Status = 'HEALTHY' }
        @{ Name = 'reports an unhealthy service'; Json = '{"status":"unhealthy"}'; Code = 1; Status = 'UNHEALTHY' }
        @{ Name = 'rejects a missing status'; Json = '{}'; Code = 2; Status = 'INVALID: status must be healthy or unhealthy' }
        @{ Name = 'rejects malformed JSON'; Json = '{"status":'; Code = 2; Status = 'INVALID: unreadable report or malformed JSON' }
        @{ Name = 'rejects a one-element array'; Json = '[{"status":"healthy"}]'; Code = 2; Status = 'INVALID: status must be healthy or unhealthy' }
    ) {
        $report = Join-Path $TestDrive 'report.json'
        Set-Content -LiteralPath $report -Value $Json -Encoding utf8
        $output = & $shell -NoProfile -NonInteractive -File $validator -LiteralPath $report
        $exitCode = $LASTEXITCODE

        $exitCode | Should -Be $Code
        $output | Should -BeExactly $Status
    }
}
