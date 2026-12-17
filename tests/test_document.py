import json
import tempfile
import threading
import unittest
import urllib.request

from council3 import host as H
from council3.engine import document, ending
from council3.server import Room, serve


class DocumentTest(unittest.TestCase):
    def test_ending_comes_first_and_only_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            record = Room(tmp).read('20261215-091538')
        text = document(record)
        close = record['turns'][-1]['text']
        self.assertEqual(ending(record), record['turns'][-1:])
        self.assertEqual(text.count(close), 1)
        self.assertLess(text.index(close), text.index(record['turns'][0]['text']))
        self.assertIn('AI가 만든 글', text)

    def test_host_document(self):
        r = H.opened('20260101-000000', '회사를 그만두고 창업할지 따져 본다', '', '함께 볼 자료', dict.fromkeys(H.ORDER, 'mock'), {'chair': '클로드', 'a': '코덱스', 'b': '안티그래비티'})
        H.asked(r, '근거가 무엇인가요?', ['a'])
        self.assertNotIn('결론부터', document(r))
        H.closed(r, '반년 더 준비한다')
        text = document(r)
        self.assertIn('### 사회자 · 질문 → 코덱스', text)
        self.assertLess(text.index('반년 더 준비한다'), text.index('근거가 무엇인가요?'))
        self.assertIn('함께 볼 자료', text)

    def test_search(self):
        with tempfile.TemporaryDirectory() as tmp:
            room = Room(tmp)
            self.assertEqual(list(room.search('회담권')), ['20261215-105707'])
            self.assertEqual(room.search('회담권 세상에없는낱말'), {})
            self.assertEqual(room.search('  '), {})
            self.assertIn('회담권', room.search('회담권')['20261215-105707']['text'])

    def test_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            server = serve(0, tmp)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                base = 'http://127.0.0.1:%d' % server.server_address[1]
                with urllib.request.urlopen(base + '/api/doc?id=20261215-091538') as r:
                    self.assertIn('council3-20261215-091538.md', r.headers['Content-Disposition'])
                    self.assertIn('## 결론부터', r.read().decode('utf-8'))
                self.assertEqual(len(json.loads(urllib.request.urlopen(base + '/api/search?q=AI').read())), 3)
            finally:
                server.shutdown()
                server.server_close()


class ModelNameTest(unittest.TestCase):
    """회의록에 실제로 답한 모델 이름이 남는가."""

    def test_names(self):
        from council3 import brains as B
        self.assertEqual(B._pretty('claude-opus-5-5'), 'Claude Opus 5.5')
        self.assertEqual(B._pretty('claude-haiku-4-5-20251001'), 'Claude Haiku 4.5')
        self.assertEqual(B._pretty('gpt-6.3-astra', 'high'), 'GPT-6.3 Astra (High)')
        self.assertIsNone(B._pretty(''))

    def test_codex_reads_only_the_top(self):
        import os
        from pathlib import Path
        from unittest import mock
        from council3 import brains as B
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {'CODEX_HOME': tmp}):
            self.assertIsNone(B._codex_model())
            (Path(tmp) / 'config.toml').write_text('model = "gpt-6.3-astra"\nmodel_reasoning_effort = "high"\n[profiles.x]\nmodel = "other"\n', encoding='utf-8')
            self.assertEqual(B._codex_model(), 'GPT-6.3 Astra (High)')

    def test_saved_in_minutes(self):
        from council3.brains import MockBrain
        from council3.engine import document, run
        brains = {s: MockBrain() for s in ('chair', 'a', 'b')}
        brains['a'].model = 'Claude Opus 5.5'
        record = run('decision', '모델 이름이 남는지 봅니다', '', brains)
        self.assertEqual({t['model'] for t in record['turns'] if t['seat'] == 'a'}, {'Claude Opus 5.5'})
        self.assertIn('(Claude Opus 5.5, ', document(record))
        self.assertIn('(mock, ', document(record))


if __name__ == '__main__':
    unittest.main()
