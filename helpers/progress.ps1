<#
.SYNOPSIS
  Сообщить ход долгого задания на панель «Фоновые задания» (плагин Claude Code jobs-progress-panel).

.DESCRIPTION
  Подключить:  . <путь>\helpers\progress.ps1

  $id = Start-Progress -Title 'Сверка сотрудников' -Total 886 -Steps 3     # вернёт id задания
  Set-Progress $id -Current 340 -Step 2 -StepName 'сверка начислений'      # сколько угодно раз
  Set-Progress $id -Message 'прочитано 12 файлов'
  Complete-Progress $id                       # успешно
  Complete-Progress $id -Error 'нет связи с базой'   # с ошибкой

  Объём (-Total) можно не задавать: панель покажет, сколько прошло времени.
  Для чужой долгой команды без процента:  Invoke-WithProgress 'Загрузка .dt' { ibcmd ... }
  Файлы: <папка прогресса>\<id>.json (CLAUDE_PROGRESS_DIR или ~/.claude/progress); пишутся целиком через временный файл,
  чтобы панель не прочитала половину. Частые вызовы Set-Progress дешёвы, но сам файл
  переписывается не чаще раза в секунду (кроме смены шага и завершения).
#>

# Папка прогресса: переменная CLAUDE_PROGRESS_DIR, иначе ~/.claude/progress (её читает панель)
$script:ProgressDir = if ($env:CLAUDE_PROGRESS_DIR) { $env:CLAUDE_PROGRESS_DIR } else { Join-Path $(if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }) '.claude\progress' }
$script:ProgressState = @{}

function ConvertTo-ProgressMs { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function Save-ProgressFile([string]$Id, [switch]$Force) {
    $st = $script:ProgressState[$Id]
    if (-not $st) { return }
    $now = ConvertTo-ProgressMs
    if (-not $Force -and $st._lastWrite -and ($now - $st._lastWrite) -lt 1000) { return }
    $st._lastWrite = $now
    $st.updatedAt = $now
    $obj = [ordered]@{}
    foreach ($k in 'title', 'current', 'total', 'step', 'steps', 'stepName', 'message', 'status', 'startedAt', 'updatedAt') {
        if ($null -ne $st[$k]) { $obj[$k] = $st[$k] }
    }
    if (-not (Test-Path -LiteralPath $script:ProgressDir)) { New-Item -ItemType Directory -Force -Path $script:ProgressDir | Out-Null }
    $path = Join-Path $script:ProgressDir "$Id.json"
    $tmp = "$path.tmp"
    try {
        [IO.File]::WriteAllText($tmp, ($obj | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding($false)))
        Move-Item -LiteralPath $tmp -Destination $path -Force
    } catch {
        # прогресс — вспомогательная вещь: его сбой не должен ронять само задание
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    }
}

function Start-Progress {
    param([Parameter(Mandatory)][string]$Title, [double]$Total, [int]$Steps, [string]$Id, [string]$Message)
    if (-not $Id) { $Id = (($Title -replace '[^\w\-]+', '-').Trim('-')) + '-' + (Get-Date -Format 'HHmmss') + '-' + $PID }
    $script:ProgressState[$Id] = @{ title = $Title; status = 'running'; startedAt = (ConvertTo-ProgressMs) }
    if ($PSBoundParameters.ContainsKey('Total')) { $script:ProgressState[$Id].total = $Total; $script:ProgressState[$Id].current = 0 }
    if ($Steps) { $script:ProgressState[$Id].steps = $Steps; $script:ProgressState[$Id].step = 1 }
    if ($Message) { $script:ProgressState[$Id].message = $Message }
    Save-ProgressFile $Id -Force
    return $Id
}

function Set-Progress {
    param([Parameter(Mandatory, Position = 0)][string]$Id, [double]$Current, [double]$Total, [int]$Step, [string]$StepName, [string]$Message)
    $st = $script:ProgressState[$Id]
    if (-not $st) { return }
    $force = $false
    if ($PSBoundParameters.ContainsKey('Current')) { $st.current = $Current }
    if ($PSBoundParameters.ContainsKey('Total')) { $st.total = $Total }
    if ($PSBoundParameters.ContainsKey('Step') -and $st.step -ne $Step) { $st.step = $Step; $force = $true }
    if ($PSBoundParameters.ContainsKey('StepName') -and $st.stepName -ne $StepName) { $st.stepName = $StepName; $force = $true }
    if ($PSBoundParameters.ContainsKey('Message')) { $st.message = $Message }
    Save-ProgressFile $Id -Force:$force
}

function Complete-Progress {
    param([Parameter(Mandatory, Position = 0)][string]$Id, [Alias('Error')][string]$Failure, [string]$Message)
    $st = $script:ProgressState[$Id]
    if (-not $st) { return }
    if ($Failure) { $st.status = 'error'; $st.message = $Failure }
    else {
        $st.status = 'done'
        if ($Message) { $st.message = $Message }
        if ($null -ne $st.total) { $st.current = $st.total }
    }
    Save-ProgressFile $Id -Force
    $script:ProgressState.Remove($Id)
}

function Invoke-WithProgress {
    # Чужая долгая команда без процента: панель показывает «идёт N мин», итог — по исключению.
    param([Parameter(Mandatory, Position = 0)][string]$Title, [Parameter(Mandatory, Position = 1)][scriptblock]$Script)
    $id = Start-Progress -Title $Title
    try { & $Script; Complete-Progress $id }
    catch { Complete-Progress $id -Error $_.Exception.Message; throw }
}
