import json
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from council3 import brains as B
from council3 import host as H
from council3.server import Room, serve

TOPIC = '회사를 그만두고 창업할지 따져 본다'
SEATS = {'chair': 'mock', 'a': 'mock', 'b': 'mock'}


class Named(B.MockBrain):
    """무엇을 받았는지 남기고, 부르는 순서를 함께 적는다."""

    def __init__(self, seat, log, fail=False):
        super().__init__(seat + '의 말입니다')
        self.seat, self.log, self.fail = seat, log, fail

    def call(self, prompt, limit=500):
        self.log.append(self.seat)
        if self.fail:
            raise B.BrainError('사용 한도에 걸렸습니다')
        return super().call(prompt, limit)


def trio(fail=()):
    log = []
    return {s: Named(s, log, s in fail) for s in H.ORDER}, log


def fresh(opinion='나는 하고 싶다', labels=None):
    return H.opened('20260101-000000', TOPIC, opinion, '', SEATS, labels or {'chair': '클로드', 'a': '코덱스', 'b': '안티그래비티'})


class HostTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name) / 'one'

    def test_first_round_is_blind_and_later_rounds_see_all(self):
        record, (brains, log) = fresh(), trio()
        H.run_round(record, brains, self.folder)
        self.assertEqual(sorted(log), sorted(H.ORDER))
        for brain in brains.values():
            self.assertNotIn('의 말입니다', brain.calls[0])                # 서로의 답을 보지 못한다
            self.assertIn('나는 하고 싶다', brain.calls[0])
            self.assertIn('약한 곳이 있으면 짚는다', brain.calls[0])
        self.assertFalse(record['done'])
        H.asked(record, '셋 다 놓친 것은?')
        log.clear()
        H.run_round(record, brains, self.folder)
        self.assertEqual(log, ['a', 'b', 'chair'])                          # 첫 차례가 돌아간다
        self.assertIn('셋 다 놓친 것은?', brains['chair'].calls[1])
        self.assertIn('b의 말입니다', brains['chair'].calls[1])             # 같은 바퀴에서 앞서 한 말도 본다
        self.assertEqual(len(record['turns']), 8)

    def test_ask_one_seat(self):
        record, (brains, log) = fresh(), trio()
        H.run_round(record, brains, self.folder)
        log.clear()
        H.asked(record, '근거가 무엇인가요?', ['a'])
        H.run_round(record, brains, self.folder)
        self.assertEqual(log, ['a'])
        self.assertIn('사회자가 코덱스에게 물었다', brains['a'].calls[-1])
        for bad in (['me'], ['a', 'x'], 'a'):
            with self.assertRaises(ValueError):
                H.asked(record, '근거가 무엇인가요?', bad)

    def test_one_failure_does_not_stop_the_others(self):
        record, (brains, _) = fresh(), trio(fail=['a'])
        H.run_round(record, brains, self.folder)
        self.assertEqual(record['now']['left'], ['a'])
        self.assertEqual(record['missed'][0]['seat'], 'a')
        brains['a'].fail = False
        H.again(record)
        H.run_round(record, brains, self.folder)
        self.assertEqual(record['now']['left'], [])
        self.assertNotIn('b의 말입니다', brains['a'].calls[0])              # 다시 불러도 첫 바퀴는 남의 답을 못 본다
        with self.assertRaises(ValueError):
            H.again(record)

    def test_close_with_and_without_summary(self):
        record, (brains, log) = fresh(''), trio()
        H.run_round(record, brains, self.folder)
        log.clear()
        self.assertTrue(H.closed(record, '반년 더 준비한다', 'b'))
        H.run_round(record, brains, self.folder)
        self.assertTrue(record['done'])
        self.assertEqual(log, ['b'])
        self.assertIn('반년 더 준비한다', brains['b'].calls[-1])
        self.assertEqual([t['stage'] for t in record['turns'][-2:]], ['결론', '요약'])
        self.assertIn('사회자의 말은 사람이', (self.folder / 'minutes.md').read_text(encoding='utf-8'))
        with self.assertRaises(ValueError):
            H.asked(record, '하나만 더')
        other = fresh('')
        self.assertFalse(H.closed(other))
        self.assertTrue(other['done'])

    def test_names_and_long_minutes(self):
        self.assertEqual(H.names_for({'chair': '클로드', 'a': '클로드', 'b': '코덱스'}), {'chair': '클로드 1', 'a': '클로드 2', 'b': '코덱스'})
        record = fresh()
        record['materials'] = '자' * 8000
        record['turns'] += [dict(H._mine('질문', '%d번 ' % i + '가' * 900, 1, H.ORDER)) for i in range(40)]
        H.asked(record, '마지막 물음')
        prompt = H.prompt_for(record, 'a')
        self.assertIn('뺐다', prompt)
        self.assertIn('39번', prompt)
        self.assertLess(len(prompt), 30000)                                 # 윈도우 명령줄 한도 안

    def test_server_round_trip_and_restart(self):
        server = serve(0, self.tmp.name)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = 'http://127.0.0.1:%d' % server.server_address[1]

        def get(path):
            return json.loads(urllib.request.urlopen(base + path).read())

        def post(path, body, token=None):
            headers = {'X-Council3-Token': server.room.token if token is None else token}
            return json.loads(urllib.request.urlopen(urllib.request.Request(base + path, json.dumps(body).encode(), headers)).read())

        def settled(ident):
            for _ in range(200):
                r = get('/api/council?id=' + ident)
                if not r['live']:
                    return r
                time.sleep(.02)
            self.fail('끝나지 않음')
        ident = post('/api/council', {'pack': 'host', 'topic': TOPIC, 'opinion': '', 'brains': SEATS})['id']
        r = settled(ident)
        self.assertTrue(r['my_turn'])
        self.assertFalse(r['stopped'])
        self.assertEqual((len(r['turns']), r['seats']['a']), (3, '연습용 2'))
        with self.assertRaises(urllib.error.HTTPError) as no:
            post('/api/ask', {'id': ident, 'text': '표 없이'}, token='x')
        self.assertEqual(no.exception.code, 403)
        server.room = Room(self.tmp.name)                                   # 서버를 껐다 켠 셈
        post('/api/ask', {'id': ident, 'text': '더 말해 주세요', 'to': ['b']})
        self.assertEqual(len(settled(ident)['turns']), 5)
        post('/api/close', {'id': ident, 'text': '여기까지', 'summary': None})
        r = settled(ident)
        self.assertTrue(r['done'] and not r['my_turn'])
        self.assertNotIn('my_turn', json.loads((Path(self.tmp.name) / 'talks' / ident / 'minutes.json').read_text(encoding='utf-8')))
        for bad in ('20261215-091538', '20990101-000000', '../x'):          # 견본 · 없는 회담 · 이상한 번호
            with self.assertRaises(urllib.error.HTTPError) as no:
                post('/api/ask', {'id': bad, 'text': '질문입니다'})
            self.assertEqual(no.exception.code, 400)

    def test_no_second_question_while_talking(self):
        room, gate = Room(self.tmp.name), threading.Event()
        slow = B.MockBrain()
        slow.call = lambda prompt, limit=500: (gate.wait(5), ('답', None))[1]
        with mock.patch.object(B, 'make', return_value=slow):
            ident = room.host_open(TOPIC, '', '', SEATS)['id']
            with self.assertRaises(ValueError):
                room.host_turn(ident, lambda r: H.asked(r, '끼어들기'))
            gate.set()
            while ident in room.live:
                time.sleep(.01)


if __name__ == '__main__':
    unittest.main()
