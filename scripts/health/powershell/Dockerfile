FROM mcr.microsoft.com/powershell:7.4-ubuntu-22.04
WORKDIR /app
COPY Test-NeoHealthReport.ps1 ./
RUN printf '%s\n' '{"status":"healthy"}' > healthy.json && \
    printf '%s\n' '{"status":"unhealthy"}' > unhealthy.json
CMD ["sh", "-ec", "pwsh -NoProfile -NonInteractive -File ./Test-NeoHealthReport.ps1 -LiteralPath ./healthy.json; result=0; pwsh -NoProfile -NonInteractive -File ./Test-NeoHealthReport.ps1 -LiteralPath ./unhealthy.json || result=$?; test \"$result\" -eq 1; echo 'PASS: synthetic healthy and unhealthy reports'"]
