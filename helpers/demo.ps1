# Демонстрация панели «Фоновые задания»: задание на ~3 минуты в три шага.
. (Join-Path $PSScriptRoot 'progress.ps1')
$id = Start-Progress -Title 'Демонстрация: обработка данных' -Total 180 -Steps 3 -Message 'это пример, ничего не обрабатывается'
$names = 'чтение', 'сопоставление', 'запись'
for ($i = 1; $i -le 180; $i++) {
    $step = [math]::Min(3, [math]::Floor(($i - 1) / 60) + 1)
    Set-Progress $id -Current $i -Step $step -StepName $names[$step - 1] -Message "обработано строк: $i"
    Start-Sleep -Seconds 1
}
Complete-Progress $id -Message 'демонстрация закончена'
