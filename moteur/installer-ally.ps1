# Installation du moteur robuste EAO Fablab-Riviera sur le PC de l'atelier (Windows 11).
# A lancer dans PowerShell depuis le dossier "moteur" du depot. Ne demande aucun mot de passe.
# Ne configure pas Cloudflare : le tunnel est installe a part, avec l'accord de Florian.
$ErrorActionPreference = "Stop"
$cible = Join-Path $env:USERPROFILE "eao\moteur"
New-Item -ItemType Directory -Force -Path $cible | Out-Null
Copy-Item -Recurse -Force -Path (Join-Path $PSScriptRoot "*") -Destination $cible

if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
  Write-Host "Python 3.12 manque : winget install Python.Python.3.12"
  exit 1
}
Push-Location $cible
py -3.12 -m venv .venv
.\.venv\Scripts\python -m pip install --upgrade pip
.\.venv\Scripts\pip install -e ".[test]"
.\.venv\Scripts\python -X utf8 -m pytest -q tests
Pop-Location

# Outils facultatifs (affiches seulement, pas installes d'office)
if (-not (Get-Command java -ErrorAction SilentlyContinue)) { Write-Host "Facultatif, pour Freerouting : winget install EclipseAdoptium.Temurin.25.JRE" }
if (-not (Test-Path "C:\Program Files\KiCad")) { Write-Host "Facultatif : winget install KiCad.KiCad" }

# Lancement au demarrage de la session (tache planifiee de l'utilisateur, sans droits administrateur)
# pythonw.exe : aucune fenêtre console à fermer par erreur ; journal dans moteur.log
# -X utf8 : sinon Windows écrit les fichiers KiCad en cp1252 et refuse « Ω » (schematizer ouvre sans encodage)
$action = New-ScheduledTaskAction -Execute (Join-Path $cible ".venv\Scripts\pythonw.exe") -Argument "-X utf8 -m eao_moteur" -WorkingDirectory $cible
$declencheur = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
# l'Ally tourne souvent sur batterie : démarrer quand même, ne jamais arrêter, pas de limite de durée
$reglages = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Stop-ScheduledTask -TaskName "EAO moteur robuste" -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName "EAO moteur robuste" -Action $action -Trigger $declencheur -Settings $reglages -Description "Moteur robuste EAO Fablab-Riviera (127.0.0.1:8765)" -Force | Out-Null
Start-ScheduledTask -TaskName "EAO moteur robuste"
Write-Host "Moteur installe et lance sans fenetre depuis $cible (journal : moteur.log). Test : http://127.0.0.1:8765/sante"
