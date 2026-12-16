"""명령 줄에서 3자 회담 한 번 열기.

  python -m council3 --pack decision --topic "안건 글" [--materials 자료.txt]
                     [--chair cli:claude --a cli:codex --b cli:antigravity] [--out 폴더]

두뇌: mock · cli:claude · cli:codex · cli:antigravity · api:<모델 이름>
기본은 mock(AI를 부르지 않음)이다. 진짜로 돌리려면 세 자리의 두뇌를 적는다.
"""
import argparse
import io
import sys
from datetime import datetime
from pathlib import Path

from . import brains as B
from .engine import run
from .packs import PACKS


def main(argv=None):
    if hasattr(sys.stdout, 'buffer'):
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)
    parser = argparse.ArgumentParser(prog='council3', description='3자 회담')
    parser.add_argument('--pack', default='decision', choices=sorted(PACKS))
    parser.add_argument('--topic', help='안건 글. 파일로 주려면 --topic-file')
    parser.add_argument('--topic-file')
    parser.add_argument('--materials', help='자료가 든 글 파일')
    parser.add_argument('--chair', default='mock')
    parser.add_argument('--a', default='mock')
    parser.add_argument('--b', default='mock')
    parser.add_argument('--out', help='회의록을 둘 폴더(기본: council3_out/<때>)')
    parser.add_argument('--list', action='store_true', help='팩 목록만 보여 준다')
    args = parser.parse_args(argv)
    if args.list:
        for key, pack in PACKS.items():
            print(key, '|', pack['title'], '|', ' · '.join(pack['seats'].values()), '|', pack['for'])
        return 0
    topic = Path(args.topic_file).read_text(encoding='utf-8') if args.topic_file else (args.topic or '')
    materials = Path(args.materials).read_text(encoding='utf-8') if args.materials else ''
    ident = datetime.now().strftime('%Y%m%d-%H%M%S')
    folder = Path(args.out) if args.out else Path('council3_out') / ident
    seats = {'chair': B.make(args.chair), 'a': B.make(args.a), 'b': B.make(args.b)}
    names = PACKS[args.pack]['seats']

    def show(turn, record):
        print('\n### ' + names[turn['seat']] + ' · ' + turn['stage'] + ' (' + turn['brain'] + ', ' + str(turn['seconds']) + '초)\n' + turn['text'])

    try:
        record = run(args.pack, topic, materials, seats, folder=folder, on_turn=show, ident=ident)
    except (ValueError, RuntimeError) as exc:
        print('\n멈췄습니다: ' + str(exc))
        return 1
    print('\n끝났습니다. 회의록: ' + str((folder / 'minutes.md').resolve()))
    print('토큰: 읽음 %(in)s, 씀 %(out)s, 사용량을 알려 주지 않은 차례 %(unreported)s' % record['tokens'])
    return 0


if __name__ == '__main__':
    sys.exit(main())
