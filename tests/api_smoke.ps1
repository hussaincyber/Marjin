$ErrorActionPreference = "Stop"
$health = Invoke-RestMethod "http://127.0.0.1:8787/api/health"
if ($health.name -ne "Marjin" -or $health.status -ne "ready") {
  throw "Marjin health endpoint failed"
}
Write-Output "Marjin health endpoint passed"
