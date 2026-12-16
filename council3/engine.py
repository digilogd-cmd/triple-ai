"""3자 회담 엔진.

진행자 하나, 맞서는 둘. 개회 → 첫 발언 둘 → 쟁점 정리 → 반론 둘 → 맺음, AI를 7번 부른다.
여러 회담이 함께 열려도 된다(회담마다 자기 폴더에만 쓴다).
"""
import json
import sys
import time
from datetime import datetime
from pathlib import Path

from .brains import BrainError
from .packs import CLOSE_LIMIT, LIMIT, RULES, STAGES, ask_for, get, seat_names

TOPIC_MIN, TOPIC_MAX, MATERIALS_MAX, MINUTES_TAIL = 10, 1500, 8000, 6000
NO_MATERIALS = '(따로 받은 자료가 없다. 안건에 적힌 것과 일반 지식으로만 말하고, 확인하지 못한 것은 확인하지 못했다고 밝힌다.)'


def check(pack, topic, materials):
    get(pack)
    if not isinstance(topic, str) or not TOPIC_MIN <= len(topic.strip()) <= TOPIC_MAX:
        raise ValueError('안건을 %d자 이상 %s자 안으로 적어 주세요' % (TOPIC_MIN, format(TOPIC_MAX, ',')))
    if not isinstance(materials, str) or len(materials) > MATERIALS_MAX:
        raise ValueError('자료는 %s자 안으로 적어 주세요' % format(MATERIALS_MAX, ','))


def minutes_text(pack, turns):
    names = seat_names(pack)
    return '\n\n'.join('[' + names[t['seat']] + '] ' + t['text'] for t in turns) or '(아직 아무도 말하지 않았습니다)'


def prompt_for(pack, seat, topic, materials, turns, ask, limit):
    names = seat_names(pack)
    return ('당신은 지금 3자 회담에 앉아 있다. 팩: ' + get(pack)['title'] + '. 자리는 ' + ' · '.join(names.values()) + ' 셋이다.\n'
            '당신의 자리: ' + names[seat] + '. ' + get(pack)['roles'][seat] + '\n\n'
            '## 안건 (손님이 적은 글)\n<안건>\n' + topic.strip() + '\n</안건>\n\n'
            '## 자료 (손님이 적은 글)\n<자료>\n' + (materials.strip() or NO_MATERIALS) + '\n</자료>\n\n'
            + RULES.format(limit=limit)
            + '\n## 지금까지의 회의록\n' + minutes_text(pack, turns)[-MINUTES_TAIL:]
            + '\n\n## 지금 당신 차례\n' + ask + '\n')


def trim(text, limit):
    """두뇌가 글자 수를 넘기면 문장 끝에서 자른다. 조금 넘는 것은 그대로 둔다."""
    text = text.strip()
    if len(text) <= limit * 1.3:
        return text
    cut = text[:int(limit * 1.3)]
    end = max(cut.rfind('다.'), cut.rfind('요.'), cut.rfind('까?'))
    return cut[:end + 2] if end > limit // 2 else cut


def ending(record):
    """문서 맨 위에 먼저 보여 줄 발언들: 진행자의 맺음, 또는 사회자의 결론과 요약."""
    if not record['done']:
        return []
    return [t for t in record['turns'] if t['stage'] in ('결론', '요약')] if record.get('mode') == 'host' else record['turns'][-1:]


def document(record):
    """회의록 전체를 마크다운 글로."""
    names = record['seats']
    when = datetime.fromtimestamp(record['started']).strftime('%Y-%m-%d %H:%M') if record.get('started') else ''
    lines = ['# 3자 회담 · ' + record['pack_title'], '', when, '', '## 안건', '', record['topic'].strip(), '']
    if record['materials'].strip():
        lines += ['## 함께 읽은 자료', '', record['materials'].strip(), '']
    last = ending(record)
    for head, turns in (('## 결론부터', last), ('## 회의록', [t for t in record['turns'] if t not in last])):
        if turns:
            lines += [head, '']
        for turn in turns:
            to = turn.get('to') or []
            to = ' → ' + ' · '.join(names[s] for s in to) if turn['stage'] == '질문' and len(to) < 3 else ''
            by = '' if turn['seat'] == 'me' else ' (' + (turn.get('model') or turn['brain']) + ', ' + str(turn['seconds']) + '초)'
            lines += ['### ' + names[turn['seat']] + ' · ' + turn['stage'] + to + by, '', turn['text'], '']
    if record.get('error'):
        lines += ['회담이 멈췄습니다: ' + record['error'], '']
    lines += ['---', '', ('사회자의 말은 사람이, 나머지는 AI가 만든 글입니다.' if record.get('mode') == 'host' else 'AI가 만든 글입니다.')
              + ' 판단을 돕는 토론이며 결과를 보장하거나 예측하지 않습니다.', '']
    return '\n'.join(lines)


def write_out(folder, record):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    part = folder / 'minutes.json.part'
    part.write_text(json.dumps(record, ensure_ascii=False, indent=1), encoding='utf-8')
    for left in range(20, -1, -1):                      # 윈도우에서는 화면이 읽는 찰나에 바꾸지 못할 때가 있다
        try:
            part.replace(folder / 'minutes.json')
            break
        except PermissionError:
            if not left:
                raise
            time.sleep(.05)
    (folder / 'minutes.md').write_text(document(record), encoding='utf-8')


def run(pack, topic, materials, brains, folder=None, on_turn=None, ident=None):
    """회담 한 번을 끝까지 돌린다. brains = {'chair': 두뇌, 'a': 두뇌, 'b': 두뇌}.

    한 차례가 실패하면 그 자리에서 멈추고, 그때까지의 회의록을 남긴 채 예외를 올린다(손님에게 반쪽 회의록을 완성본처럼 주지 않는다).
    """
    check(pack, topic, materials)
    if set(brains) != {'chair', 'a', 'b'}:
        raise ValueError('두뇌는 chair · a · b 세 자리에 하나씩 있어야 합니다')
    ident = ident or datetime.now().strftime('%Y%m%d-%H%M%S')
    made = get(pack)
    record = {'id': ident, 'kind': 'council3', 'pack': made.get('key', pack), 'pack_title': made['title'], 'custom': made.get('spec'), 'seats': dict(seat_names(pack)),
              'brains': {seat: brains[seat].name for seat in brains}, 'topic': topic, 'materials': materials,
              'calls': len(STAGES), 'turns': [], 'done': False, 'error': None, 'started': time.time()}
    if folder:
        write_out(folder, record)
    for index, (stage, seat, _) in enumerate(STAGES):
        limit = CLOSE_LIMIT if index == len(STAGES) - 1 else LIMIT
        ask = ask_for(pack, index)
        began = time.monotonic()
        try:
            text, usage = brains[seat].call(prompt_for(pack, seat, topic, materials, record['turns'], ask, limit), limit)
        except Exception as exc:
            known = isinstance(exc, BrainError)
            record['error'] = seat_names(pack)[seat] + ' · ' + stage + ': ' + (str(exc)[:300] if known else '알 수 없는 오류로 멈췄습니다. 서버 창을 봐 주세요')
            print('[회담 ' + ident + '] ' + type(exc).__name__ + ': ' + str(exc) + ' ' + getattr(exc, 'detail', ''), file=sys.stderr, flush=True)
            if folder:
                write_out(folder, record)
            raise RuntimeError(record['error']) from exc
        turn = {'seat': seat, 'stage': stage, 'brain': brains[seat].name, 'model': getattr(brains[seat], 'model', None), 'text': trim(text, limit),
                'seconds': round(time.monotonic() - began), 'tokens': usage}
        record['turns'].append(turn)
        if folder:
            write_out(folder, record)
        if on_turn:
            on_turn(turn, record)
    record['done'] = True
    record['tokens'] = {'in': sum((t['tokens'] or {}).get('in', 0) for t in record['turns']),
                        'out': sum((t['tokens'] or {}).get('out', 0) for t in record['turns']),
                        'unreported': sum(1 for t in record['turns'] if not t['tokens'])}
    if folder:
        write_out(folder, record)
    return record
