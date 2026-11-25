#requires -Version 5.1
<#
.SYNOPSIS
  Installs the official Understand Anything Agent Skills for Goose on Windows.
.DESCRIPTION
  Uses the upstream installer in its documented "codex" skills mode. Goose
  discovers standard Agent Skills from %USERPROFILE%\.agents\skills.
  Does not change Goose provider/model settings, download models, or start analysis.
#>
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repoUrl = 'https://raw.githubusercontent.com/Egonex-AI/Understand-Anything/main/install.ps1'
$tempInstaller = Join-Path $env:TEMP ('understand-anything-install-' + [guid]::NewGuid().ToString('N') + '.ps1')
$skillsRoot = Join-Path $HOME '.agents\skills'
$expectedSkills = @(
    'understand',
    'understand-chat',
    'understand-dashboard',
    'understand-diff',
    'understand-domain',
    'understand-explain',
    'understand-figma',
    'understand-knowledge',
    'understand-onboard'
)

Write-Host '=== Understand Anything -> Goose / Windows ===' -ForegroundColor Cyan
Write-Host 'This installs the official skills only. It will not change your model settings or download a model.'
Write-Host ''

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git for Windows was not found on PATH. Install Git, reopen PowerShell, and retry."
}

Write-Host '[1/4] Downloading the official upstream installer...' -ForegroundColor Yellow
Invoke-WebRequest -Uri $repoUrl -OutFile $tempInstaller -UseBasicParsing

try {
    Write-Host '[2/4] Installing official skills into %USERPROFILE%\.agents\skills ...' -ForegroundColor Yellow
    & $tempInstaller codex
}
finally {
    Remove-Item -LiteralPath $tempInstaller -Force -ErrorAction SilentlyContinue
}

Write-Host '[3/4] Verifying installed skill entry points...' -ForegroundColor Yellow
$missing = @()
foreach ($skill in $expectedSkills) {
    $skillFile = Join-Path (Join-Path $skillsRoot $skill) 'SKILL.md'
    if (Test-Path -LiteralPath $skillFile) {
        Write-Host "  OK  $skill" -ForegroundColor Green
    } else {
        $missing += $skill
        Write-Host "  MISSING  $skill" -ForegroundColor Red
    }
}
if ($missing.Count -gt 0) {
    throw "Skill verification failed: $($missing -join ', '). Check for existing real folders that prevented safe junction creation."
}

Write-Host '[4/4] Checking local runtimes (read-only)...' -ForegroundColor Yellow
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) {
    $nodeVersion = (& node --version 2>$null)
    Write-Host "Node.js: $nodeVersion"
    if ($nodeVersion -match '^v(\d+)\.' -and [int]$Matches[1] -lt 22) {
        Write-Warning 'Understand Anything requires Node.js 22 or newer for its current build.'
    }
} else {
    Write-Warning 'Node.js was not found on PATH. Install Node.js 22+ before the first /understand analysis.'
}

$pnpmCommand = Get-Command pnpm -ErrorAction SilentlyContinue
if ($pnpmCommand) {
    Write-Host "pnpm: $(& pnpm --version)"
} else {
    Write-Warning 'pnpm was not found on PATH. Install pnpm 10+ before the first /understand analysis.'
}

$ollamaCommand = Get-Command ollama -ErrorAction SilentlyContinue
if ($ollamaCommand) {
    Write-Host 'Ollama CLI found.' -ForegroundColor Green
    try {
        & ollama --version
        & ollama list
    } catch {
        Write-Warning "Ollama CLI exists but could not list models: $($_.Exception.Message)"
    }
} else {
    Write-Warning 'Ollama CLI was not found on PATH. The skill installation can still be used, but local model setup must be checked.'
}

$gooseCommand = Get-Command goose -ErrorAction SilentlyContinue
if ($gooseCommand) {
    Write-Host 'Goose CLI found.' -ForegroundColor Green
    try { & goose skills list } catch { Write-Warning 'Could not query Goose skills list. Restart Goose Desktop and use /skills to verify discovery.' }
} else {
    Write-Warning 'Goose CLI was not found on PATH. Goose Desktop may still be installed; check Extensions > Skills.'
}

$configPath = Join-Path $env:APPDATA 'Block\goose\config\config.yaml'
if (Test-Path -LiteralPath $configPath) {
    Write-Host "Goose configuration found: $configPath"
} else {
    Write-Host 'Goose configuration file not found at the standard Windows path. No configuration was created or modified.'
}

Write-Host ''
Write-Host 'INSTALLATION VERIFIED: all nine Understand Anything skills are present.' -ForegroundColor Green
Write-Host 'Next: restart Goose Desktop, keep/choose Ollama as provider, and confirm the built-in Skills extension is enabled.'
Write-Host 'Then ask Goose: "Use the understand skill to analyze this repository in German."'
Write-Host 'No knowledge graph has been generated yet; that requires an explicit analysis run.'
