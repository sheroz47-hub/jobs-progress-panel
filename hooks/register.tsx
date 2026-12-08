import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Job, JobStatus } from '../types'

// Задания пишут по файлу на задание в папку прогресса: <папка>/<id>.json
// { title, current?, total?, step?, steps?, stepName?, message?, status, startedAt?, updatedAt }
// Время — миллисекунды от 1970 (UTC). Папка: переменная CLAUDE_PROGRESS_DIR, иначе ~/.claude/progress.
const PANE = 'jobs-progress-panel'
let DIR = ''
const POLL_MS = 2000
const STALE_MS = 3 * 60 * 1000 // столько без новостей — «давно молчит»
const HIDE_FINISHED_MS = 30 * 60 * 1000 // завершённые показываем ещё 30 минут

const jobsAtom = atom({ plugin: 'jobs-progress-panel', key: 'jobs' } as const, [] as Job[], {
  shape: 'jobs-1',
})
const nowAtom = atom({ plugin: 'jobs-progress-panel', key: 'now' } as const, 0)

const asNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined
const asText = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined

function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} ч ${String(m).padStart(2, '0')} мин`
  if (m > 0) return `${m} мин ${String(sec).padStart(2, '0')} с`
  return `${sec} с`
}

function bar(fraction: number, width = 24): string {
  const filled = Math.round(Math.min(1, Math.max(0, fraction)) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

function percent(job: Job): number | undefined {
  if (job.total && job.total > 0) return Math.min(100, Math.floor((100 * (job.current ?? 0)) / job.total))
  return undefined
}

// новые задания открывают панель один раз за время жизни модуля
const announced = new Set<string>()

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'progress',
      description: 'Панель «Фоновые задания»: ход загрузок, сборок и сверок',
    })

    const custom = await $.env.get('CLAUDE_PROGRESS_DIR')
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '.'
    DIR = (custom && custom.trim() !== '' ? custom : `${home}/.claude/progress`).replace(/\\/g, '/').replace(/\/+$/, '')

    const poll = async () => {
      const now = await $.clock.now()
      let entries: Awaited<ReturnType<typeof $.fs.list>> = []
      try {
        entries = await $.fs.list(DIR)
      } catch {
        entries = [] // папки ещё нет — заданий нет
      }
      const jobs: Job[] = []
      for (const entry of entries) {
        if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith('.json')) continue
        try {
          const text = await $.fs.read(`${DIR}/${entry.name}`)
          const raw = JSON.parse(String(text).replace(/^\uFEFF/, '')) as Record<string, unknown>
          const status: JobStatus = raw.status === 'done' || raw.status === 'error' ? raw.status : 'running'
          const updatedAt = asNumber(raw.updatedAt) ?? entry.mtimeMs
          if (status !== 'running' && now - updatedAt > HIDE_FINISHED_MS) continue
          jobs.push({
            id: entry.name.replace(/\.json$/i, ''),
            title: asText(raw.title) ?? entry.name,
            current: asNumber(raw.current),
            total: asNumber(raw.total),
            step: asNumber(raw.step),
            steps: asNumber(raw.steps),
            stepName: asText(raw.stepName),
            message: asText(raw.message),
            status,
            startedAt: asNumber(raw.startedAt),
            updatedAt,
          })
        } catch {
          // файл пишется прямо сейчас — прочитаем на следующем такте
        }
      }
      jobs.sort(
        (a, b) =>
          (a.status === 'running' ? 0 : 1) - (b.status === 'running' ? 0 : 1) || b.updatedAt - a.updatedAt,
      )
      await update($, jobsAtom, () => jobs)
      await update($, nowAtom, () => now)

      const running = jobs.filter(j => j.status === 'running')
      const first = running[0]
      if (!first) {
        $.ui.status(undefined)
      } else if (running.length === 1) {
        const p = percent(first)
        $.ui.status(`⏳ ${first.title}${p === undefined ? '' : ` — ${p}%`}`)
      } else {
        $.ui.status(`⏳ фоновых заданий: ${running.length}`)
      }

      const fresh = running.filter(j => !announced.has(j.id))
      for (const j of fresh) announced.add(j.id)
      if (fresh.length > 0) void $.ui.open({ id: PANE, title: 'Фоновые задания', placement: 'widget' })
    }

    await poll()
    $.clock.every(POLL_MS, poll)

    return next(e)
  })

  on('command.run', { command: 'progress' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'Фоновые задания' })
    return { text: opened.isPlaced ? 'Панель «Фоновые задания» открыта.' : `Панель не показана: ${opened.reason}` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const jobs = await read($, jobsAtom)
    const now = (await read($, nowAtom)) || (await $.clock.now())

    if (jobs.length === 0) {
      return <Text dimColor>Фоновых заданий нет ({DIR})</Text>
    }

    // Две строки на задание: «значок название — процент», затем «индикатор · шаг · время».
    // Сообщение — только при ошибке.
    return (
      <Box flexDirection="column">
        {jobs.map(job => {
          const p = percent(job)
          const quiet = now - job.updatedAt
          const isStale = job.status === 'running' && quiet > STALE_MS
          const time = job.startedAt
            ? duration((job.status === 'running' ? now : job.updatedAt) - job.startedAt)
            : undefined
          const color = job.status === 'error' ? 'error' : job.status === 'done' ? 'success' : isStale ? 'warning' : 'claude'
          const icon = job.status === 'error' ? '✖' : job.status === 'done' ? '✔' : isStale ? '⚠' : '⏳'
          const head = p !== undefined && job.status === 'running' ? `${icon} ${job.title} — ${p}%` : `${icon} ${job.title}`
          const tail = [
            job.status === 'running' && job.steps ? `${job.step ?? 0}/${job.steps} ${job.stepName ?? ''}`.trim() : undefined,
            isStale ? `молчит ${duration(quiet)}` : time,
          ].filter(Boolean).join(' · ')
          return (
            <Box flexDirection="column" marginBottom={1}>
              <Text bold color={color}>{head}</Text>
              {job.status === 'running' ? (
                <Text color={color}>
                  {p !== undefined ? `${bar(p / 100, 16)} ` : ''}
                  <Text dimColor={!isStale}>{tail}</Text>
                </Text>
              ) : job.status === 'error' ? (
                <Text color="error">{job.message ?? 'ошибка'}</Text>
              ) : (
                <Text dimColor>готово{time ? ` за ${time}` : ''}</Text>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
