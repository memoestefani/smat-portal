# tools/clean_debris.ps1 - Script Soberano de Saneamiento y Purga de Debris
# SMAT Minerals Site (smatminerals.com)

$ErrorActionPreference = "Stop"

Write-Host "[INFO] Iniciando protocolo de saneamiento de debris en 2_smat/site..." -ForegroundColor Cyan

$SiteRoot = Split-Path -Parent $PSScriptRoot

# 1. Purgar archivos temporales y artefactos de sistema operativo (excluyendo node_modules, target, .git, dist)
$DebrisPatterns = @("*.tmp", "*~", "*.swp", ".DS_Store", "Thumbs.db", "desktop.ini")
$DeletedCount = 0
$ExcludeDirs = @("node_modules", "target", ".git", "dist", ".astro")

$TargetDirs = Get-ChildItem -Path $SiteRoot -Directory -Force | Where-Object { $ExcludeDirs -notcontains $_.Name }

foreach ($Pattern in $DebrisPatterns) {
    # Check root level
    $RootFiles = Get-ChildItem -Path $SiteRoot -Filter $Pattern -Force -ErrorAction SilentlyContinue
    foreach ($File in $RootFiles) {
        Write-Host "   [BORRADO] $($File.FullName)" -ForegroundColor Yellow
        Remove-Item -Path $File.FullName -Force
        $DeletedCount++
    }
    # Check non-ignored directories
    foreach ($Dir in $TargetDirs) {
        $Files = Get-ChildItem -Path $Dir.FullName -Recurse -Filter $Pattern -Force -ErrorAction SilentlyContinue
        foreach ($File in $Files) {
            Write-Host "   [BORRADO] $($File.FullName)" -ForegroundColor Yellow
            Remove-Item -Path $File.FullName -Force
            $DeletedCount++
        }
    }
}

# 1b. Purgar directorios efimeros .ortho_doctor_cache y restos BOM retirados V15.0 (DEB-V3-01 / DEB-V15)
$OrthoCaches = Get-ChildItem -Path $SiteRoot -Filter ".ortho_doctor_cache" -Directory -Recurse -Force -ErrorAction SilentlyContinue
foreach ($CacheDir in $OrthoCaches) {
    Write-Host "   [BORRADO CACHE] $($CacheDir.FullName)" -ForegroundColor Yellow
    Remove-Item -Path $CacheDir.FullName -Recurse -Force -ErrorAction SilentlyContinue
    $DeletedCount++
}
foreach ($LegacyBom in @(
    "data/atomic_parts.json",
    "data/bom_catalog.json",
    "data/physical_bom_curation.json",
    "tools/build_bom_catalog.mjs",
    "tools/build_don_manuel_photo_signoff.mjs",
    "tests/v55_task_first_e2e_and_css_layers.test.mjs",
    "tests/v56_typed_seams_and_cascade.test.mjs",
    "tests/v58_reactive_contract_and_empty_state.test.mjs",
    "tests/v220_purchase_first_wave_a.test.mjs"
)) {
    $LegacyPath = Join-Path $SiteRoot $LegacyBom
    if (Test-Path -LiteralPath $LegacyPath) {
        Write-Host "   [BORRADO BOM/DEBRIS] $LegacyPath" -ForegroundColor Yellow
        Remove-Item -LiteralPath $LegacyPath -Force
        $DeletedCount++
    }
}
$CacheSignoffs = Get-ChildItem -Path (Join-Path $SiteRoot ".cache") -Filter "don_*_photo_signoff*.html" -File -ErrorAction SilentlyContinue
foreach ($SignoffHtml in $CacheSignoffs) {
    Write-Host "   [BORRADO CACHE SIGNOFF] $($SignoffHtml.FullName)" -ForegroundColor Yellow
    Remove-Item -LiteralPath $SignoffHtml.FullName -Force
    $DeletedCount++
}

# 2. Verificar que no existan archivos .env con secretos en el arbol publico
$EnvFiles = Get-ChildItem -Path $SiteRoot -Filter ".env*" -Force -ErrorAction SilentlyContinue
if ($EnvFiles.Count -gt 0) {
    Write-Warning "[WARN] Se detectaron archivos .env en el arbol del sitio."
}

# 3. Verificar que no se hayan copiado carpetas privadas de ideas/
$ForbiddenPaths = @("Cuenta BBVA", "ERP", "Warrants", "Clientes Minería SMAT")
foreach ($Forbidden in $ForbiddenPaths) {
    $ForbiddenItem = Join-Path $SiteRoot $Forbidden
    if (Test-Path $ForbiddenItem) {
        Write-Error "[ERROR] VIOLACION DE FRONTERA HERMETICA: Se detecto carpeta confidencial '$Forbidden' en site/. Abortando."
    }
}

Write-Host "[OK] Protocolo de saneamiento completado. $DeletedCount archivos de debris eliminados. Frontera hermetica verificada." -ForegroundColor Green
