#!/usr/bin/env python3
"""
فاکتوریار — سرور محلی توسعه با MIME درست و بدون کش
====================================================
چرا این اسکریپت؟  `python3 -m http.server` نوع صحیح برخی فایل‌ها را نمی‌فرستد
(به‌ویژه `.webmanifest` برای PWA و `.woff2` برای فونت‌ها) و کش مرورگر می‌تواند
توسعه را گیج‌کننده کند.

استفاده:
    python3 tools/serve.py            # پورت پیش‌فرض ۸۰۸۰
    python3 tools/serve.py 9000       # پورت دلخواه

سپس در مرورگر:  http://localhost:8080
"""
import http.server
import socketserver
import sys
import os

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.xml': 'application/xml; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.pdf': 'application/pdf',
    '.md': 'text/markdown; charset=utf-8',
    '.php': 'text/plain; charset=utf-8',
    '.sql': 'text/plain; charset=utf-8',
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return MIME.get(ext, super().guess_type(path))

    def end_headers(self):
        # بدون کش در توسعه + هدرهای مفید
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write('  %s — %s\n' % (self.address_string(), fmt % args))


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    with Server(('0.0.0.0', PORT), Handler) as httpd:
        print('═' * 62)
        print('  فاکتوریار — سرور محلی توسعه')
        print('─' * 62)
        print(f'  آدرس برنامه : http://localhost:{PORT}/index.html')
        print(f'  آزمون مرورگر: http://localhost:{PORT}/tests/test.html')
        print(f'  پیش‌نمایش چاپ: http://localhost:{PORT}/preview/invoice-print.html')
        print(f'  ریشه فایل‌ها : {ROOT}')
        print('─' * 62)
        print('  برای توقف: Ctrl+C')
        print('═' * 62)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nسرور متوقف شد.')


if __name__ == '__main__':
    main()
