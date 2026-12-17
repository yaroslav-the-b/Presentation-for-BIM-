"""Локальный сервер для презентации: отдаёт папку по http://127.0.0.1:8777

Отличия от `python -m http.server`:
  * поддерживает Range — видео можно перематывать, браузер не качает 180 МБ целиком;
  * правильные Content-Type для .mp4/.bin/.js (Windows не всегда их знает);
  * сам открывает браузер.

Запускается из «Открыть презентацию.bat». Ctrl+C — остановить.
"""
import os
import re
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = 8777
ROOT = os.path.dirname(os.path.abspath(__file__))

EXTRA_TYPES = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.bin': 'application/octet-stream',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.css': 'text/css; charset=utf-8',
}


class Handler(SimpleHTTPRequestHandler):
    server_version = 'TornadoDeck/1.0'

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        if ext in EXTRA_TYPES:
            return EXTRA_TYPES[ext]
        return super().guess_type(path)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Accept-Ranges', 'bytes')
        super().end_headers()

    def do_GET(self):
        rng = self.headers.get('Range')
        if not rng:
            return super().do_GET()

        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            return super().do_GET()

        size = os.path.getsize(path)
        m = re.match(r'bytes=(\d*)-(\d*)$', rng.strip())
        if not m:
            self.send_error(416, 'Bad Range')
            return

        start_s, end_s = m.group(1), m.group(2)
        if start_s == '':
            # bytes=-N — последние N байт (так браузер читает moov в конце файла)
            length = int(end_s or 0)
            start = max(0, size - length)
            end = size - 1
        else:
            start = int(start_s)
            end = int(end_s) if end_s else size - 1
        end = min(end, size - 1)
        if start > end:
            self.send_error(416, 'Bad Range')
            return

        length = end - start + 1
        self.send_response(206)
        self.send_header('Content-Type', self.guess_type(path))
        self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
        self.send_header('Content-Length', str(length))
        self.end_headers()
        with open(path, 'rb') as f:
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(262144, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except OSError:      # обрыв соединения: BrokenPipe, ConnectionReset, ConnectionAborted
                    return
                remaining -= len(chunk)

    def log_message(self, fmt, *args):
        pass  # не засоряем консоль

    def handle_error(self, request, client_address):
        # обрыв соединения посреди отдачи файла — обычное дело, не показываем traceback
        pass


def main():
    if not os.path.isfile(os.path.join(ROOT, 'index.html')):
        print('  index.html не найден рядом с server.py')
        input('  Enter — закрыть')
        return

    handler = partial(Handler, directory=ROOT)
    try:
        httpd = ThreadingHTTPServer(('127.0.0.1', PORT), handler)
    except OSError:
        print('  Порт %d занят — возможно, презентация уже открыта.' % PORT)
        print('  Откройте: http://127.0.0.1:%d/index.html' % PORT)
        input('  Enter — закрыть')
        return

    url = 'http://127.0.0.1:%d/index.html' % PORT
    print()
    print('  Башня "Торнадо" — интерактивная презентация')
    print('  Сервер: %s' % url)
    print('  Не закрывайте это окно во время показа. Ctrl+C — остановить.')
    print()
    if not os.environ.get('DECK_NO_BROWSER'):
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print('\n  Остановлено.')
        httpd.server_close()


if __name__ == '__main__':
    sys.exit(main())
