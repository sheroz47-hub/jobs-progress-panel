<img src=".claude-plugin/icon.png" width="96" align="right" alt="">

# jobs-progress-panel

**Панель прогресса для Claude Code** — видно, на какой стадии долгие фоновые задания:
загрузки, сборки, сверки, выгрузки. *(English, Español, O‘zbek, Қазақ — ниже.)*

```
⏳ Сверка сотрудников — 71%
████████████░░░░ 2/3 сверка начислений · 2 мин 09 с
✔ Сборка обработки
готово за 48 с
```

- индикатор с процентом, текущий шаг и время;
- «молчит N мин» жёлтым, если задание давно не присылало новостей (возможно, зависло);
- ✔ готово / ✖ ошибка с текстом; завершённые видны ещё 30 минут;
- коротко в строке состояния; панель открывается сама при новом задании и по команде `/progress`.

## Установка

В терминальной сессии Claude Code:

```
/plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel
```

Из командной строки:

```
claude plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel
```

В приложении Claude (вкладка Code): «+» рядом с полем ввода → Plugins → Add marketplace
`sheroz47-hub/jobs-progress-panel` → Add plugin.

## Язык панели

Английский, испанский, русский, узбекский, казахский. По умолчанию `auto` — по переменным
`LANG` / `LC_ALL` (в Windows их обычно нет, тогда английский). Выбрать явно: `/config` →
jobs-progress-panel → Panel language, или `/plugin configure jobs-progress-panel`, или из
Git Bash / Linux / macOS:

```
printf '%s' '{"language":"ru"}' | claude plugin configure jobs-progress-panel@jobs-progress-panel --values-stdin
```

Затем перезапустить Claude Code.

Названия заданий и шагов панель показывает как есть — на том языке, на каком их пишет задание.

## Как задание сообщает о ходе

Каждое задание пишет свой JSON-файл в папку прогресса: `~/.claude/progress/<id>.json`
(другую папку можно задать переменной окружения `CLAUDE_PROGRESS_DIR`).

```json
{ "title": "Сверка сотрудников", "current": 340, "total": 886, "step": 2, "steps": 3,
  "stepName": "сверка начислений", "status": "running",
  "startedAt": 1796356628184, "updatedAt": 1796356700000 }
```

`status` — `running`, `done` или `error` (при ошибке текст в `message`). Время — миллисекунды
от 1970 года (UTC). `total` и шаги необязательны: без них панель показывает прошедшее время.
Файл лучше писать целиком через временный и переименование — так делают помощники ниже.

Помощники в папке `helpers/`:

**PowerShell**

```powershell
. .\helpers\progress.ps1
$id = Start-Progress -Title 'Сверка сотрудников' -Total 886 -Steps 3
Set-Progress $id -Current 340 -Step 2 -StepName 'сверка начислений'
Complete-Progress $id                      # или: Complete-Progress $id -Error 'текст'
Invoke-WithProgress 'Долгая команда' { ... }   # чужая команда без процента
```

**Python**

```python
from progress import Progress
with Progress('Сверка сотрудников', total=886, steps=3) as pr:
    for i, row in enumerate(rows, 1):
        pr.update(current=i)
```

Посмотреть вживую: `powershell -ExecutionPolicy Bypass -File helpers\demo.ps1` (3 минуты).

Чтобы Claude сам сообщал ход своих долгих заданий, добавьте в `CLAUDE.md` правило вроде:
«задания дольше 2 минут сообщают ход через helpers/progress.ps1 или progress.py».

---

## English

A side panel for Claude Code that shows long background jobs — imports, builds,
reconciliations — with a progress bar, the current step, elapsed time, a yellow
"silent N min" warning for stalled jobs, and ✔/✖ for finished ones (kept for 30 minutes).
It opens by itself when a new job appears, or with `/progress`.

**Language:** English, Spanish, Russian, Uzbek, Kazakh. `auto` (default) follows `LANG` /
`LC_ALL`, English when unset; pick one in `/config` → jobs-progress-panel → Panel language.

**Install:** `/plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel`
(or `claude plugin install …` from a shell; in the Claude desktop app: + → Plugins →
Add marketplace → Add plugin).

**Report progress:** each job writes `~/.claude/progress/<id>.json` (override with
`CLAUDE_PROGRESS_DIR`) with `title`, optional `current`/`total`, `step`/`steps`/`stepName`,
`message`, `status` (`running` | `done` | `error`), `startedAt`, `updatedAt` (Unix ms).
Ready-made helpers for PowerShell and Python are in `helpers/`.

---

## Español

Panel lateral para Claude Code que muestra las tareas largas en segundo plano —
importaciones, compilaciones, conciliaciones— con barra de progreso, paso actual, tiempo
transcurrido, aviso «sin noticias» si una tarea parece colgada y ✔/✖ al terminar.
Se abre sola con cada tarea nueva o con `/progress`. Instalación:
`/plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel`.
Idioma: `/config` → jobs-progress-panel → Panel language → `es`. Cada tarea escribe
`~/.claude/progress/<id>.json` (formato arriba); hay ayudantes para PowerShell y Python en `helpers/`.

## O‘zbekcha

Claude Code uchun yon panel: uzoq davom etadigan fon vazifalari — yuklash, yig‘ish,
solishtirish — jarayonini ko‘rsatadi: foiz chizig‘i, joriy bosqich, o‘tgan vaqt, vazifa
uzoq vaqt xabar bermasa ogohlantirish, tugaganda ✔/✖. O‘rnatish:
`/plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel`.
Til: `/config` → jobs-progress-panel → Panel language → `uz`.

## Қазақша

Claude Code үшін бүйір панелі: ұзақ фондық тапсырмалардың — жүктеу, құрастыру,
салыстыру — барысын көрсетеді: пайыз жолағы, ағымдағы қадам, өткен уақыт, тапсырма ұзақ
хабар бермесе ескерту, аяқталғанда ✔/✖. Орнату:
`/plugin install jobs-progress-panel --marketplace sheroz47-hub/jobs-progress-panel`.
Тіл: `/config` → jobs-progress-panel → Panel language → `kk`.

License: MIT.
