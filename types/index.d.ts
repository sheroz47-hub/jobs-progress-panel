export type JobStatus = 'running' | 'done' | 'error'

export type Job = {
  id: string
  title: string
  current?: number
  total?: number
  step?: number
  steps?: number
  stepName?: string
  message?: string
  status: JobStatus
  startedAt?: number
  updatedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'jobs-progress-panel': { jobs: Shaped<Job[]>; now: number }
  }
}
