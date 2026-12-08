# -*- coding: utf-8 -*-
"""Сообщить ход долгого задания на панель «Фоновые задания» (плагин Claude Code jobs-progress-panel).

    import sys; sys.path.insert(0, r'<путь>/helpers')
    from progress import Progress

    with Progress('Сверка сотрудников', total=886, steps=3) as pr:
        for i, row in enumerate(rows, 1):
            ...
            pr.update(current=i)                       # можно на каждой строке — пишется не чаще раза в секунду
        pr.update(step=2, step_name='сверка начислений')
    # вышли из with без исключения — «готово»; с исключением — «ошибка» и текст исключения

Файлы: <папка прогресса>/<id>.json (CLAUDE_PROGRESS_DIR или ~/.claude/progress), пишутся целиком через временный файл.
Сбой записи прогресса никогда не роняет само задание.
"""
import json
import os
import re
import time

# папка прогресса: переменная CLAUDE_PROGRESS_DIR, иначе ~/.claude/progress (её читает панель)
PROGRESS_DIR = os.environ.get('CLAUDE_PROGRESS_DIR') or os.path.join(os.path.expanduser('~'), '.claude', 'progress')


def _now_ms():
    return int(time.time() * 1000)


class Progress:
    def __init__(self, title, total=None, steps=None, job_id=None, message=None):
        self.id = job_id or '%s-%s-%d' % (re.sub(r'[^\w\-]+', '-', title).strip('-'), time.strftime('%H%M%S'), os.getpid())
        self.data = {'title': title, 'status': 'running', 'startedAt': _now_ms()}
        if total is not None:
            self.data.update(total=total, current=0)
        if steps:
            self.data.update(steps=steps, step=1)
        if message:
            self.data['message'] = message
        self._last = 0
        self._save(force=True)

    def update(self, current=None, total=None, step=None, step_name=None, message=None):
        force = False
        if current is not None:
            self.data['current'] = current
        if total is not None:
            self.data['total'] = total
        if step is not None and self.data.get('step') != step:
            self.data['step'] = step
            force = True
        if step_name is not None and self.data.get('stepName') != step_name:
            self.data['stepName'] = step_name
            force = True
        if message is not None:
            self.data['message'] = message
        self._save(force)

    def done(self, message=None):
        self.data['status'] = 'done'
        if message:
            self.data['message'] = message
        if 'total' in self.data:
            self.data['current'] = self.data['total']
        self._save(force=True)

    def fail(self, error):
        self.data['status'] = 'error'
        self.data['message'] = str(error)[:500]
        self._save(force=True)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self.done()
        else:
            self.fail('%s: %s' % (exc_type.__name__, exc))
        return False

    def _save(self, force=False):
        now = _now_ms()
        if not force and now - self._last < 1000:
            return
        self._last = now
        self.data['updatedAt'] = now
        try:
            os.makedirs(PROGRESS_DIR, exist_ok=True)
            path = os.path.join(PROGRESS_DIR, self.id + '.json')
            tmp = path + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(self.data, f, ensure_ascii=False)
            os.replace(tmp, path)
        except OSError:
            pass
