# Assistant de publication vers GitHub — Agent Pédagogique Multimodal v2.0
param(
    [Parameter(Mandatory = $true)]
    [string]$RepoUrl
)

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$git = 'C:\Program Files\Git\cmd\git.exe'
& $git remote remove origin 2>$null
& $git remote add origin $RepoUrl
& $git branch -M main
& $git push -u origin main
if ($LASTEXITCODE -eq 0) {
    Write-Host "Code poussé avec succès ! Ouvrez l'onglet 'Actions' de votre dépôt GitHub pour suivre PostgreSQL 16 + RLS + Next.js CI."
}
