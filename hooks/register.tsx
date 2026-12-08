import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Job, JobStatus } from '../types'

// Each job writes one file to the progress folder: <folder>/<id>.json
// { title, current?, total?, step?, steps?, stepName?, message?, status, startedAt?, updatedAt }
// Times are Unix milliseconds. Folder: CLAUDE_PROGRESS_DIR, otherwise ~/.claude/progress.
const PANE = 'jobs-progress-panel'
const POLL_MS = 2000
const STALE_MS = 3 * 60 * 1000 // this long without an update reads as "silent"
const HIDE_FINISHED_MS = 30 * 60 * 1000 // finished jobs stay visible this long

// ---------- languages ----------

type Strings = {
  title: string
  command: string
  none: string
  done: (t: string) => string
  silent: (t: string) => string
  error: string
  many: (n: number) => string
  opened: string
  notShown: (why: string) => string
  units: [h: string, m: string, s: string]
}

const STRINGS: Record<'en' | 'es' | 'ru' | 'uz' | 'kk', Strings> = {
  en: {
    title: 'Background jobs',
    command: 'Background jobs panel: progress of imports, builds and reconciliations',
    none: 'No background jobs',
    done: t => `done in ${t}`,
    silent: t => `silent for ${t}`,
    error: 'error',
    many: n => `background jobs: ${n}`,
    opened: 'Background jobs panel opened.',
    notShown: why => `Panel not shown: ${why}`,
    units: ['h', 'min', 's'],
  },
  es: {
    title: 'Tareas en segundo plano',
    command: 'Panel de tareas en segundo plano: progreso de importaciones, compilaciones y conciliaciones',
    none: 'No hay tareas en segundo plano',
    done: t => `terminado en ${t}`,
    silent: t => `sin noticias desde hace ${t}`,
    error: 'error',
    many: n => `tareas en segundo plano: ${n}`,
    opened: 'Panel de tareas en segundo plano abierto.',
    notShown: why => `El panel no se muestra: ${why}`,
    units: ['h', 'min', 's'],
  },
  ru: {
    title: 'Фоновые задания',
    command: 'Панель «Фоновые задания»: ход загрузок, сборок и сверок',
    none: 'Фоновых заданий нет',
    done: t => `готово за ${t}`,
    silent: t => `молчит ${t}`,
    error: 'ошибка',
    many: n => `фоновых заданий: ${n}`,
    opened: 'Панель «Фоновые задания» открыта.',
    notShown: why => `Панель не показана: ${why}`,
    units: ['ч', 'мин', 'с'],
  },
  uz: {
    title: 'Fon vazifalari',
    command: 'Fon vazifalari paneli: yuklash, yig‘ish va solishtirish jarayoni',
    none: 'Fon vazifalari yo‘q',
    done: t => `tayyor, ${t}`,
    silent: t => `${t} dan beri xabar yo‘q`,
    error: 'xato',
    many: n => `fon vazifalari: ${n}`,
    opened: 'Fon vazifalari paneli ochildi.',
    notShown: why => `Panel ko‘rsatilmadi: ${why}`,
    units: ['soat', 'daq', 's'],
  },
  kk: {
    title: 'Фондық тапсырмалар',
    command: 'Фондық тапсырмалар панелі: жүктеу, құрастыру және салыстыру барысы',
    none: 'Фондық тапсырмалар жоқ',
    done: t => `дайын, ${t}`,
    silent: t => `${t} бойы хабар жоқ`,
    error: 'қате',
    many: n => `фондық тапсырмалар: ${n}`,
    opened: 'Фондық тапсырмалар панелі ашылды.',
    notShown: why => `Панель көрсетілмеді: ${why}`,
    units: ['сағ', 'мин', 'с'],
  },
}

let T: Strings = STRINGS.en
let DIR = ''

function pickLanguage(wanted: string, envLang: string | undefined): Strings {
  const code = (wanted && wanted !== 'auto' ? wanted : (envLang ?? '')).slice(0, 2).toLowerCase()
  return code in STRINGS ? STRINGS[code as keyof typeof STRINGS] : STRINGS.en
}

// ---------- state and helpers ----------

const jobsAtom = atom({ plugin: 'jobs-progress-panel', key: 'jobs' } as const, [] as Job[], {
  shape: 'jobs-1',
})
const nowAtom = atom({ plugin: 'jobs-progress-panel', key: 'now' } as const, 0)

const asNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined
const asText = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined

function duration(ms: number): string {
  const [uh, um, us] = T.units
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} ${uh} ${String(m).padStart(2, '0')} ${um}`
  if (m > 0) return `${m} ${um} ${String(sec).padStart(2, '0')} ${us}`
  return `${sec} ${us}`
}

function bar(fraction: number, width = 16): string {
  const filled = Math.round(Math.min(1, Math.max(0, fraction)) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

function percent(job: Job): number | undefined {
  if (job.total && job.total > 0) return Math.min(100, Math.floor((100 * (job.current ?? 0)) / job.total))
  return undefined
}

// a new job opens the panel once per module lifetime
const announced = new Set<string>()

export const register: Register = (on, options) => {
  const wantedLanguage = String((options as Record<string, unknown> | undefined)?.language ?? 'auto')

  on('session.start', async ($, e, next) => {
    const envLang =
      (await $.env.get('CLAUDE_PROGRESS_LANG')) ??
      (await $.env.get('LC_ALL')) ??
      (await $.env.get('LC_MESSAGES')) ??
      (await $.env.get('LANG'))
    T = pickLanguage(wantedLanguage, envLang)

    await $.command.register({ name: 'progress', description: T.command })

    const custom = await $.env.get('CLAUDE_PROGRESS_DIR')
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '.'
    DIR = (custom && custom.trim() !== '' ? custom : `${home}/.claude/progress`).replace(/\\/g, '/').replace(/\/+$/, '')

    const poll = async () => {
      const now = await $.clock.now()
      let entries: Awaited<ReturnType<typeof $.fs.list>> = []
      try {
        entries = await $.fs.list(DIR)
      } catch {
        entries = [] // no folder yet — no jobs
      }
      const jobs: Job[] = []
      for (const entry of entries) {
        if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith('.json')) continue
        try {
          const text = await $.fs.read(`${DIR}/${entry.name}`)
          const raw = JSON.parse(String(text).replace(/^﻿/, '')) as Record<string, unknown>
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
          // the file is being written right now — read it on the next tick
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
        $.ui.status(`⏳ ${T.many(running.length)}`)
      }

      const fresh = running.filter(j => !announced.has(j.id))
      for (const j of fresh) announced.add(j.id)
      if (fresh.length > 0) void $.ui.open({ id: PANE, title: T.title, placement: 'widget' })
    }

    await poll()
    $.clock.every(POLL_MS, poll)

    return next(e)
  })

  on('command.run', { command: 'progress' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: T.title })
    return { text: opened.isPlaced ? T.opened : T.notShown(String(opened.reason)) }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const jobs = await read($, jobsAtom)
    const now = (await read($, nowAtom)) || (await $.clock.now())

    if (jobs.length === 0) {
      return <Text dimColor>{T.none} ({DIR})</Text>
    }

    // Two lines per job: "icon title — percent", then "bar · step · time".
    // The message is shown only for an error.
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
            isStale ? T.silent(duration(quiet)) : time,
          ].filter(Boolean).join(' · ')
          return (
            <Box flexDirection="column" marginBottom={1}>
              <Text bold color={color}>{head}</Text>
              {job.status === 'running' ? (
                <Text color={color}>
                  {p !== undefined ? `${bar(p / 100)} ` : ''}
                  <Text dimColor={!isStale}>{tail}</Text>
                </Text>
              ) : job.status === 'error' ? (
                <Text color="error">{job.message ?? T.error}</Text>
              ) : (
                <Text dimColor>{time ? T.done(time) : T.done('—')}</Text>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
