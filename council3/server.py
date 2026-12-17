"""3자 회담 화면 서버 (이 PC에서만 열린다).

  python -m council3.server            → http://127.0.0.1:8721
  python -m council3.server --port 8722 --data 폴더

- 127.0.0.1 에만 붙는다. 바깥에서 들어오는 길이 없다.
- 쓰는 요청(회담 열기 · 질문 · 끝내기)은 화면이 받아 간 표를 함께 보내야 한다(다른 사이트가 몰래 회담을 열지 못하게).
- 본인이 본인 PC에서 쓰는 도구다. 로그인 · 사용자 구분 · 남용 막이가 없으니 인터넷에 열어 두지 않는다.
"""
import argparse
import json
import mimetypes
import os
import re
import secrets
import sys
import threading
import time
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
from urllib.parse import parse_qs, urlsplit

from . import brains as B
from . import host as H
from .engine import MATERIALS_MAX, TOPIC_MAX, TOPIC_MIN, check, document, run, write_out
from .packs import CLOSE_LIMIT, LIMIT, NAME_MAX, PACKS, STAGES, STANCE_MAX, TITLE_MAX, custom

WEB = Path(__file__).resolve().parent / 'web'
PAGES = {'/': 'index.html', '/talk': 'talk.html', '/read': 'read.html'}
SAMPLES = Path(__file__).resolve().parent / 'samples'
CLI = {'claude': '클로드', 'codex': '코덱스', 'antigravity': '안티그래비티'}
MAX_LIVE = 3
IDENT = re.compile(r'\d{8}-\d{6}(-\d+)?')


def brain_list():
    """화면에 보일 두뇌들. API 모델은 COUNCIL3_MODELS 에 쉼표로 적은 것만 나온다."""
    rows = [{'key': 'cli:' + k, 'label': v, 'ready': B.installed(k), 'why': '설치 안 됨'} for k, v in CLI.items()]
    ready = bool(os.environ.get('COUNCIL3_BASE_URL') and os.environ.get('COUNCIL3_API_KEY'))
    for model in filter(None, (m.strip() for m in os.environ.get('COUNCIL3_MODELS', '').split(','))):
        rows.append({'key': 'api:' + model, 'label': model + ' (API · 쓴 만큼 요금)', 'ready': ready, 'why': '주소나 키 없음'})
    return rows + [{'key': 'mock', 'label': '연습용 (AI를 부르지 않음)', 'ready': True, 'why': ''},
                   {'key': 'mock:slow', 'label': '연습용 · 천천히', 'ready': True, 'why': ''}]


class Room:
    """열려 있는 회담들과 장부 폴더."""

    def __init__(self, data):
        self.data = Path(data)
        self.live = {}
        self.lock = threading.Lock()
        self.token = secrets.token_urlsafe(32)
        self.brains = brain_list()

    def folder(self, ident):
        if not IDENT.fullmatch(ident or ''):
            raise ValueError('회담 번호가 올바르지 않습니다')
        return self.data / 'talks' / ident

    def read(self, ident):
        file = self.folder(ident) / 'minutes.json'
        sample = not file.is_file()
        if sample:
            file = SAMPLES / ident / 'minutes.json'          # 함께 들어 있는 견본 회담
        if not file.is_file():
            raise FileNotFoundError('없는 회담입니다')
        for left in range(10, -1, -1):
            try:
                record = json.loads(file.read_text(encoding='utf-8'))
                break
            except PermissionError:                     # 마침 새 회의록으로 바뀌는 찰나
                if not left:
                    raise
                time.sleep(.05)
        record['live'], record['sample'] = ident in self.live, sample
        record['stopped'] = not record['live'] and not record['done'] and not record.get('error')   # 서버가 꺼지며 끊긴 회담
        record['stages'] = [{'stage': stage, 'seat': seat} for stage, seat, _ in STAGES]
        record['my_turn'] = False
        if record.get('mode') == 'host':                 # 사람이 이끄는 회담은 차례가 정해져 있지 않고, 서버가 꺼졌어도 이어서 물을 수 있다
            record['stopped'], record['my_turn'] = False, not record['live'] and not record['done']
            record['stages'] = [{'stage': t['stage'], 'seat': t['seat']} for t in record['turns']] + [{'stage': record['now']['stage'], 'seat': s} for s in record['now']['left']]
        return record

    def index(self):
        items = []
        root = self.data / 'talks'
        names = sorted((f.name for f in root.glob('*')), reverse=True) if root.is_dir() else []
        names += sorted((f.name for f in SAMPLES.glob('*') if f.name not in names), reverse=True)
        for name in names:
            try:
                r = self.read(name)
            except (ValueError, FileNotFoundError, json.JSONDecodeError):
                continue
            tokens = r.get('tokens') or {}
            items.append({'id': r['id'], 'pack': r['pack'], 'pack_title': r['pack_title'], 'topic': r['topic'][:160], 'seats': r['seats'], 'brains': r['brains'],
                          'turns': len(r['turns']), 'calls': r['calls'], 'done': r['done'], 'live': r['live'], 'stopped': r['stopped'], 'my_turn': r['my_turn'], 'mode': r.get('mode'), 'sample': r['sample'], 'error': r.get('error'),
                          'started': r.get('started'), 'seconds': sum(t['seconds'] for t in r['turns']), 'tokens_in': tokens.get('in'), 'tokens_out': tokens.get('out')})
        return items

    def search(self, words):
        """안건 · 자료 · 발언에서 찾는다. 띄어 쓴 낱말이 모두 들어 있는 회담만, 처음 나온 자리의 앞뒤 글과 함께 준다."""
        words = words.lower().split()[:8]
        found = {}
        for item in self.index() if words else []:
            r = self.read(item['id'])
            parts = [('안건', r['topic']), ('자료', r['materials'])] + [(r['seats'][t['seat']] + ' · ' + t['stage'], t['text']) for t in r['turns']]
            whole = '\n'.join(text for _, text in parts).lower()
            if all(w in whole for w in words):
                where, text = next(((a, b) for a, b in parts if all(w in b.lower() for w in words)), None) or next((a, b) for a, b in parts if words[0] in b.lower())
                at = max(0, text.lower().find(words[0]) - 40)
                found[item['id']] = {'where': where, 'text': ('… ' if at else '') + ' '.join(text[at:at + 140].split()) + (' …' if len(text) > at + 140 else '')}
        return found

    def open(self, pack, topic, materials, seats, spec=None):
        if pack == 'custom':
            pack = custom(spec)
        check(pack, topic, materials or '')
        self.check_seats(seats)
        with self.lock:
            self.check_space()
            ident = self.new_ident()
            made = {seat: B.make(spec) for seat, spec in seats.items()}
            folder = self.folder(ident)
            folder.mkdir(parents=True)
            self.live[ident] = True

        self.start(ident, lambda: run(pack, topic, materials or '', made, folder=folder, ident=ident))
        return {'id': ident, 'calls': len(STAGES)}

    def start(self, ident, job):
        def work():
            try:
                job()
            except RuntimeError:
                pass                                   # 까닭은 minutes.json 의 error 에 남는다
            except Exception as exc:
                print('[회담 ' + ident + '] ' + type(exc).__name__ + ': ' + str(exc), file=sys.stderr, flush=True)
            finally:
                with self.lock:
                    self.live.pop(ident, None)
        threading.Thread(target=work, name='council3-' + ident, daemon=True).start()

    def check_seats(self, seats):
        if not isinstance(seats, dict) or set(seats) != {'chair', 'a', 'b'} or any(seats[s] not in {b['key'] for b in self.brains if b['ready']} for s in seats):
            raise ValueError('세 자리의 AI를 목록에서 골라 주세요')

    def check_space(self):
        if len(self.live) >= MAX_LIVE:
            raise ValueError('지금 말하고 있는 회담이 %d개입니다. 하나가 끝나면 다시 해 주세요' % MAX_LIVE)

    def new_ident(self):
        first = ident = datetime.now().strftime('%Y%m%d-%H%M%S')
        n = 1
        while (self.data / 'talks' / ident).exists():
            n += 1
            ident = first + '-' + str(n)
        return ident

    def host_open(self, topic, opinion, materials, seats):
        """내가 사회자: 첫 바퀴를 돌린다."""
        self.check_seats(seats)
        labels = {b['key']: re.sub(r' *[(·].*', '', b['label']) for b in self.brains}
        with self.lock:
            self.check_space()
            record = H.opened(self.new_ident(), topic, opinion, materials or '', seats, {s: labels[seats[s]] for s in seats})
            return self.host_go(record)

    def host_turn(self, ident, act):
        """사회자의 질문 · 다시 부르기 · 끝내기. act(회의록) 이 거짓을 돌려주면 AI를 부르지 않는다."""
        with self.lock:
            if ident in self.live:
                raise ValueError('아직 말하고 있습니다. 이번 바퀴가 끝나면 다시 해 주세요')
            record = self.read(ident)
            for key in ('live', 'sample', 'stopped', 'stages', 'my_turn'):     # 읽을 때 붙인 것은 파일에 남기지 않는다
                record.pop(key)
            if act(record) is False:
                write_out(self.folder(ident), record)
                return {'id': ident}
            self.check_seats(record['brains'])
            self.check_space()
            return self.host_go(record)

    def host_go(self, record):                          # self.lock 을 쥔 채로 부른다
        ident, folder = record['id'], self.folder(record['id'])
        made = {seat: B.make(spec) for seat, spec in record['brains'].items()}
        write_out(folder, record)
        self.live[ident] = True
        self.start(ident, lambda: H.run_round(record, made, folder))
        return {'id': ident}

    def state(self):
        items = self.index()
        mine = [i for i in items if not i['sample']]
        return {'csrf': self.token, 'limits': {'topic_min': TOPIC_MIN, 'topic_max': TOPIC_MAX, 'materials_max': MATERIALS_MAX, 'turn': LIMIT, 'close': CLOSE_LIMIT, 'name': NAME_MAX, 'stance': STANCE_MAX, 'title': TITLE_MAX, 'say': H.SAY_MAX},
                'packs': [{'key': key, 'title': p['title'], 'for': p['for'], 'seats': p['seats']} for key, p in PACKS.items()],
                'brains': self.brains,
                'calls': len(STAGES), 'max_live': MAX_LIVE, 'items': items,
                'totals': {'all': len(mine), 'live': sum(1 for i in mine if i['live']), 'done': sum(1 for i in mine if i['done']),
                           'tokens_in': sum(i['tokens_in'] or 0 for i in mine), 'tokens_out': sum(i['tokens_out'] or 0 for i in mine)}}


class Handler(BaseHTTPRequestHandler):
    server_version = 'council3'
    timeout = 30                                        # 멈춰 있는 연결을 붙들고 있지 않는다

    def log_message(self, *args):
        pass

    def send(self, code, body, kind='application/json; charset=utf-8', save=None):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        if save:
            self.send_header('Content-Disposition', 'attachment; filename="' + save + '"')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' https://cdn.jsdelivr.net https://fonts.googleapis.com; "
                                                    "font-src https://cdn.jsdelivr.net https://fonts.gstatic.com; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def trusted(self, write=False):
        port = self.server.server_address[1]
        hosts = {'127.0.0.1:%d' % port, 'localhost:%d' % port}
        if self.headers.get('Host') not in hosts:
            return False
        origin = self.headers.get('Origin')
        if origin and origin not in {'http://' + h for h in hosts}:
            return False
        return not write or secrets.compare_digest(self.headers.get('X-Council3-Token', ''), self.server.room.token)

    def do_GET(self):
        if not self.trusted():
            return self.send(403, {'error': '이 주소로는 열 수 없습니다'})
        url = urlsplit(self.path)
        room = self.server.room
        try:
            if url.path == '/api/state':
                return self.send(200, room.state())
            if url.path == '/api/council':
                return self.send(200, room.read(parse_qs(url.query).get('id', [''])[0]))
            if url.path == '/api/search':
                return self.send(200, room.search(parse_qs(url.query).get('q', [''])[0][:100]))
            if url.path == '/api/doc':
                record = room.read(parse_qs(url.query).get('id', [''])[0])
                return self.send(200, document(record).encode('utf-8'), 'text/markdown; charset=utf-8', save='council3-' + record['id'] + '.md')
            name = PAGES.get(url.path) or url.path.lstrip('/')
            file = (WEB / name).resolve()
            if WEB not in file.parents or not file.is_file() or file.suffix not in ('.html', '.css', '.js', '.svg'):
                return self.send(404, {'error': '없는 주소'})
            kind = mimetypes.guess_type(file.name)[0] or 'text/plain'
            return self.send(200, file.read_bytes(), kind + '; charset=utf-8')
        except (ValueError, FileNotFoundError) as exc:
            return self.send(404, {'error': str(exc)})

    def do_POST(self):
        if not self.trusted(write=True):
            return self.send(403, {'error': '허락되지 않은 요청입니다. 화면을 새로 고쳐 주세요'})
        try:
            size = int(self.headers.get('Content-Length') or 0)
            if size > 200000:
                raise ValueError('보낸 글이 너무 깁니다')
            p = json.loads(self.rfile.read(size).decode('utf-8') or '{}')
            path, room = urlsplit(self.path).path, self.server.room
            if not isinstance(p, dict):
                raise ValueError('보낸 글을 읽지 못했습니다')
            if path == '/api/ask':
                return self.send(200, room.host_turn(p.get('id'), lambda r: H.asked(r, p.get('text'), p.get('to'))))
            if path == '/api/again':
                return self.send(200, room.host_turn(p.get('id'), H.again))
            if path == '/api/close':
                return self.send(200, room.host_turn(p.get('id'), lambda r: H.closed(r, p.get('text'), p.get('summary'))))
            if path != '/api/council':
                return self.send(404, {'error': '없는 주소'})
            if p.get('pack') == 'host':
                return self.send(200, room.host_open(p.get('topic'), p.get('opinion'), p.get('materials') or '', p.get('brains')))
            return self.send(200, room.open(p.get('pack'), p.get('topic'), p.get('materials') or '', p.get('brains'), p.get('custom')))
        except (ValueError, FileNotFoundError, B.BrainError) as exc:
            return self.send(400, {'error': str(exc)})


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != 'nt'               # 윈도우에서는 켜 두면 같은 주소에 서버 둘이 겹쳐 뜬다

    def server_bind(self):
        TCPServer.server_bind(self)                     # 원래는 내 컴퓨터 이름을 네트워크에 묻는다. 맥에서 켜지는 데 30초 넘게 걸리고 허락 창이 떠서 묻지 않는다
        self.server_name, self.server_port = self.server_address[:2]


def serve(port=8721, data=None):
    server = Server(('127.0.0.1', port), Handler)
    server.room = Room(data or os.environ.get('COUNCIL3_DATA') or 'council3_out')
    return server


def main(argv=None):
    parser = argparse.ArgumentParser(prog='council3.server')
    parser.add_argument('--port', type=int, default=8721)
    parser.add_argument('--data', help='회의록을 둘 폴더(기본 council3_out)')
    parser.add_argument('--open', action='store_true', help='켜지면 브라우저를 연다')
    args = parser.parse_args(argv)
    try:
        server = serve(args.port, args.data)
    except OSError:
        print('%d 번 주소를 다른 프로그램이 쓰고 있습니다. 먼저 켠 창을 끄거나 --port 로 다른 번호를 주세요' % args.port, flush=True)
        return 1
    print('3자 회담: http://127.0.0.1:%d  (끄려면 Ctrl+C)' % args.port, flush=True)
    if args.open:
        threading.Thread(target=webbrowser.open, args=('http://127.0.0.1:%d' % args.port,), daemon=True).start()   # 브라우저가 늦게 열려도 화면은 바로 답한다
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    raise SystemExit(main())
