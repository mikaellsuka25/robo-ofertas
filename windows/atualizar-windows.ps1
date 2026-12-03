# Atualiza o Robô de Ofertas a partir do GitHub (roda sozinho toda madrugada).
# Só baixa e reinstala quando existe uma versão nova. Suas configurações e o WhatsApp continuam salvos.
param([switch]$Forcar)
$ErrorActionPreference = 'Stop'
$repo  = 'mikaellsuka25/robo-ofertas'
$dir   = Split-Path $PSScriptRoot -Parent
$state = Join-Path $env:USERPROFILE 'robo-ofertas-versao.txt'
$log   = Join-Path $env:USERPROFILE 'robo-ofertas-atualizacao.log'
function Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm') $m" | Add-Content -Path $log -Encoding UTF8 }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# Descobre a versão mais nova. Primeiro pelo endereço do git (não tem o limite de consultas da API,
# que devolve "403 Proibido" quando muitas consultas saem da mesma internet); a API fica de reserva.
function Get-MainSha {
  try {
    $r = Invoke-WebRequest "https://github.com/$repo.git/info/refs?service=git-upload-pack" -UseBasicParsing -Headers @{ 'User-Agent' = 'git/2.40' }
    $c = $r.Content
    if ($c -is [byte[]]) { $c = [Text.Encoding]::ASCII.GetString($c) }
    $m = [regex]::Match($c, '([0-9a-f]{40}) refs/heads/main')
    if ($m.Success) { return $m.Groups[1].Value }
  } catch { }
  return (Invoke-RestMethod "https://api.github.com/repos/$repo/commits/main" -Headers @{ 'User-Agent' = 'robo-ofertas' }).sha
}

try {
  $sha = Get-MainSha
  if (-not $sha) { throw "não consegui descobrir a versão mais nova no GitHub" }
  $cur = if (Test-Path $state) { (Get-Content $state -Raw).Trim() } else { '' }
  if (($sha -eq $cur) -and -not $Forcar) { Log "Sem novidades."; exit 0 }

  $ErrorActionPreference = 'Continue'   # o docker escreve o progresso como 'erro'; não pode derrubar o script
  docker version *> $null
  if ($LASTEXITCODE -ne 0) { Log "Docker Desktop fechado; tento de novo na próxima vez."; exit 1 }

  $tmp = Join-Path $env:TEMP "robo-ofertas-$sha"
  $zip = "$tmp.zip"
  Invoke-WebRequest "https://github.com/$repo/archive/$sha.zip" -OutFile $zip -UseBasicParsing
  $ErrorActionPreference = 'Stop'
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive $zip $tmp -Force
  $src = Get-ChildItem $tmp -Directory | Select-Object -First 1
  Copy-Item (Join-Path $src.FullName '*') $dir -Recurse -Force

  $ErrorActionPreference = 'Continue'
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'windows\criar-env.ps1')
  Push-Location $dir
  docker compose -p robo-ofertas-main up -d --build --remove-orphans 2>&1 | Out-Null
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { throw "docker compose terminou com erro ($code)" }

  Set-Content -Path $state -Value $sha
  Log "Atualizado para a versão $($sha.Substring(0,7))."
  Remove-Item $zip, $tmp -Recurse -Force -ErrorAction SilentlyContinue
} catch {
  Log "ERRO: $($_.Exception.Message)"
  exit 1
}
