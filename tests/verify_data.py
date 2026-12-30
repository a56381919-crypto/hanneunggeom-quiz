#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""한능검퀴즈 데이터 검증 스크립트.

검증 항목
  - 1~40강 전부 존재, 시대(era) 값 유효
  - 기본(4지선다) >= 120, 심화(5지선다) >= 120, 총 >= 240
  - 강좌별 배분: 모든 강좌 기본 3+ / 심화 3+ (1강은 2+ 허용)
  - 기본 options 길이 == 4, 심화 options 길이 == 5
  - answer 범위, 보기 중복, 빈 문자열/빈 해설 없음, source 필수(심화 source 유형)
  - ID 중복 없음
  - 비교표 >= 12세트, 연표 >= 50건, 표 열/행 길이 일치
"""
import json
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

NODE_CANDIDATES = [
    shutil.which("node"),
    "/workspace/.local/lib/python3.12/site-packages/playwright/driver/node",
]

LOADER = r"""
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const dir = process.env.HNG_DATA_DIR;
global.window = global;
for (const f of ['lectures.js', 'questions-basic.js', 'questions-advanced.js', 'compare.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(dir, f), 'utf8'), { filename: f });
}
console.log(JSON.stringify({
  ERAS: window.ERAS, LECTURES: window.LECTURES,
  BASIC: window.QUESTIONS_BASIC, ADVANCED: window.QUESTIONS_ADVANCED,
  TIMELINE: window.TIMELINE, COMPARISONS: window.COMPARISONS
}));
"""


def load_data():
    node = next((p for p in NODE_CANDIDATES if p and pathlib.Path(p).exists()), None)
    if not node:
        raise SystemExit("node를 찾을 수 없습니다 (Playwright driver node 필요)")
    import os
    env = dict(os.environ, HNG_DATA_DIR=str(DATA))
    out = subprocess.run(
        [node, "-e", LOADER], capture_output=True, text=True, check=True, env=env
    )
    return json.loads(out.stdout)


def main():
    d = load_data()
    eras = d["ERAS"]
    lectures = d["LECTURES"]
    basic = d["BASIC"]
    adv = d["ADVANCED"]
    timeline = d["TIMELINE"]
    comps = d["COMPARISONS"]

    errors = []
    checks = []

    def check(cond, msg):
        if cond:
            checks.append(msg)
        else:
            errors.append(msg)

    era_ids = {e["id"] for e in eras}
    check(len(eras) == 8, f"시대 8개 (실제 {len(eras)})")

    # 1) 40강 존재
    ids = [l["id"] for l in lectures]
    check(ids == list(range(1, 41)), f"1~40강 전부·순서대로 존재 (실제 {len(lectures)}강)")
    for l in lectures:
        check(l.get("era") in era_ids, f"{l['id']}강 era 유효: {l.get('era')}")
        check(bool(l.get("title") and l.get("title").strip()), f"{l['id']}강 제목 있음")
        check(len(l.get("keywords", [])) >= 3, f"{l['id']}강 키워드 3개 이상")
        check(len(l.get("summary", [])) >= 3, f"{l['id']}강 핵심 정리 3줄 이상")
        check(len(l.get("years", [])) >= 1, f"{l['id']}강 대표 연도 1개 이상")

    # 2) 문항 수
    check(len(basic) >= 120, f"기본 문항 >= 120 (실제 {len(basic)})")
    check(len(adv) >= 120, f"심화 문항 >= 120 (실제 {len(adv)})")
    check(len(basic) + len(adv) >= 240, f"총 문항 >= 240 (실제 {len(basic) + len(adv)})")

    # 3) ID 중복
    all_ids = [q["id"] for q in basic + adv]
    check(len(all_ids) == len(set(all_ids)), f"ID 중복 없음 (총 {len(all_ids)}개)")

    # 4) 강좌별 배분
    from collections import Counter
    bc, ac = Counter(), Counter()
    for q in basic:
        bc[q["lecture"]] += 1
    for q in adv:
        ac[q["lecture"]] += 1
    for lec in range(1, 41):
        need = 2 if lec == 1 else 3
        check(bc[lec] >= need, f"{lec}강 기본 {need}+ (실제 {bc[lec]})")
        check(ac[lec] >= need, f"{lec}강 심화 {need}+ (실제 {ac[lec]})")
    check(set(bc) <= set(range(1, 41)) and set(ac) <= set(range(1, 41)),
          "문항 lecture 번호 모두 1~40")

    # 5) 문항 필드
    for mode, qs, opt_len in (("기본", basic, 4), ("심화", adv, 5)):
        prefix = "b-" if mode == "기본" else "a-"
        for q in qs:
            qid = q.get("id", "?")
            parts = str(qid).split("-")
            check(len(parts) == 3 and parts[0] == prefix[:-1] and parts[1].isdigit() and parts[2].isdigit(),
                  f"{qid}: id 형식")
            opts = q.get("options", [])
            check(isinstance(opts, list) and len(opts) == opt_len,
                  f"{qid}: {mode} 보기 {opt_len}개 (실제 {len(opts)})")
            check(all(isinstance(o, str) and o.strip() for o in opts),
                  f"{qid}: 빈 보기 없음")
            check(len(set(o.strip() for o in opts)) == len(opts),
                  f"{qid}: 보기 중복 없음")
            ans = q.get("answer")
            check(isinstance(ans, int) and not isinstance(ans, bool) and 0 <= ans < len(opts),
                  f"{qid}: answer 인덱스 유효 ({ans})")
            check(isinstance(q.get("question"), str) and q["question"].strip(),
                  f"{qid}: 문제문 있음")
            check(isinstance(q.get("explanation"), str) and len(q["explanation"].strip()) >= 10,
                  f"{qid}: 해설 있음")
            if q.get("type") == "source" or mode == "심화":
                # 심화 중 source 유형은 사료 박스 필수
                if q.get("type") == "source":
                    check(isinstance(q.get("source"), str) and q["source"].strip(),
                          f"{qid}: 사료 박스 있음")
            if mode == "심화" and q.get("type") not in ("source", "order", "concept"):
                errors.append(f"{qid}: 알 수 없는 type {q.get('type')}")
            if q.get("source") is not None:
                check(isinstance(q["source"], str) and q["source"].strip(),
                      f"{qid}: source 비어 있지 않음")

    # 6) 비교표·연표
    check(len(comps) >= 12, f"비교 카드 >= 12세트 (실제 {len(comps)})")
    check(len(timeline) >= 50, f"연표 >= 50건 (실제 {len(timeline)})")
    for c in comps:
        check(len(c.get("headers", [])) >= 3, f"{c.get('id')}: 비교표 머리글")
        ncol = len(c["headers"])
        for row in c.get("rows", []):
            check(len(row) == ncol, f"{c.get('id')}: 행 열 수 일치 ({len(row)}/{ncol})")
        check(len(c.get("rows", [])) >= 2, f"{c.get('id')}: 비교 행 2개 이상")
    for t in timeline:
        check(t.get("era") in era_ids, f"연표 era 유효: {t.get('title')}")
        check(bool(t.get("year") and t.get("title")), f"연표 필드: {t.get('title')}")

    print("=== 한능검퀴즈 데이터 검증 ===")
    print(f"강좌 {len(lectures)}강 / 시대 {len(eras)}개")
    print(f"기본 {len(basic)}문항(4지선다) / 심화 {len(adv)}문항(5지선다) / 총 {len(basic)+len(adv)}문항")
    print(f"비교 카드 {len(comps)}세트 / 연표 {len(timeline)}건")
    print("강좌별 문항 수(기본/심화):")
    for lec in range(1, 41):
        print(f"  {lec:2d}강: {bc[lec]}/{ac[lec]}", end="\n" if lec % 5 == 0 else "   ")
    print()
    print(f"통과 체크 {len(checks)}건, 오류 {len(errors)}건")
    if errors:
        print("\n[오류]")
        for e in errors[:80]:
            print(" -", e)
        if len(errors) > 80:
            print(f" ... 외 {len(errors)-80}건")
        return 1
    print("모든 데이터 검증 통과 ✔")
    return 0


if __name__ == "__main__":
    sys.exit(main())
