# FraudWatch — Reset Sandbox Database to Initial Reproducible Seed
$body = @{ confirm = $true } | ConvertTo-Json
$resp = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/lab/reset" -Method Post -ContentType "application/json" -Body $body
$resp | ConvertTo-Json
