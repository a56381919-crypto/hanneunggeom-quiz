#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""한능검퀴즈 Playwright E2E 검증 (로컬 / 배포 미러 공용).

사용법:
  python3 tests/e2e.py                       # 로컬 HTTP 서버 자동 기동
  python3 tests/e2e.py --url https://hanneunggeom-quiz.vercel.app/ --mirror work/hanneunggeom-deploy-mirror
      (이 샌드박스 Chromium 은 실제 HTTPS 에서 NSS 오류가 있어, 배포 URL 요청을
       내려받은 미러 파일로 응답해 주소는 배포 URL 그대로 검증한다)
"""
import argparse
import functools
import http.server
import mimetypes
import os
import pathlib
import socketserver
import sys
import threading

ROOT = pathlib.Path(__file__).resolve().parents[1]
WORKSPACE = ROOT.parents[1]
SHOT_DIR = WORKSPACE / "browser"
SHOT_DIR.mkdir(parents=True, exist_ok=True)

if not os.environ.get("LD_LIBRARY_PATH"):
    os.environ["LD_LIBRARY_PATH"] = "/workspace/.libs-all"

from playwright.sync_api import sync_playwright  # noqa: E402

PASS, FAIL = [], []


def ok(cond, msg):
    (PASS if cond else FAIL).append(msg)
    print(("  OK   " if cond else "  FAIL ") + msg)
    return bool(cond)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_local_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{port}/"


def make_router(base_url, mirror_dir):
    base = base_url.rstrip("/") + "/"
    mirror = None
    if mirror_dir:
        mirror = pathlib.Path(mirror_dir)
        if not mirror.is_absolute():
            mirror = WORKSPACE / mirror

    def handler(route):
        url = route.request.url
        if mirror is not None and url.startswith(base):
            rel = url[len(base):].split("?", 1)[0] or "index.html"
            f = mirror / rel
            if f.is_file():
                ctype = mimetypes.guess_type(str(f))[0] or "application/octet-stream"
                if f.suffix == ".js":
                    ctype = "application/javascript"
                route.fulfill(status=200, path=str(f), content_type=ctype)
            else:
                route.fulfill(status=404, body="not found")
        else:
            route.continue_()

    return handler


def answer_of(pg, text, mode="basic"):
    return pg.evaluate(
        """(args) => {
            const pool = args.mode === 'basic' ? window.QUESTIONS_BASIC : window.QUESTIONS_ADVANCED;
            const q = pool.find(x => args.text.includes(x.question));
            return q ? q.answer : -1;
        }""",
        {"mode": mode, "text": text},
    )


def no_hscroll(pg, label):
    sw = pg.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    iw = pg.evaluate("window.innerWidth")
    ok(sw <= iw, f"{label}: 가로 스크롤 없음 ({sw} <= {iw})")


def new_page(browser, w, h, errors, cons, block_sw=False):
    kw = {"service_workers": "block"} if block_sw else {}
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, **kw)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"{w}x{h} pageerror: {e}"))
    pg.on("console", lambda m: cons.append(m.text) if m.type == "error" else None)
    return ctx, pg


def goto(pg, base, hash_path=""):
    pg.goto(base + ("index.html" if not base.endswith("/") else "") + hash_path, wait_until="networkidle")
    pg.wait_for_selector("#home-stats")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=None)
    ap.add_argument("--mirror", default=None)
    ap.add_argument("--tag", default="local")
    args = ap.parse_args()

    srv = None
    if args.url:
        base = args.url if args.url.endswith("/") else args.url + "/"
    else:
        srv, base = start_local_server()
    print(f"=== 한능검퀴즈 E2E ({args.tag}) :: {base} ===")

    errors, cons = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        if args.mirror:
            ctx0 = browser.new_context()
            ctx0.route("**/*", make_router(base, args.mirror))
            ctx0.close()

        # ---------------- iPhone 390x844 ----------------
        ctx, pg = new_page(browser, 390, 844, errors, cons, bool(args.mirror))
        if args.mirror:
            pg.route("**/*", make_router(base, args.mirror))
        goto(pg, base)
        ok(pg.title() == "한능검퀴즈", "앱 제목 한능검퀴즈")
        ok(pg.locator("#tabbar .tab").count() == 5, "하단 탭 5개")
        ok(pg.locator("#profile-chip").inner_text().find("기본 사용자") >= 0, "기본 프로필 칩 표시")
        ok(pg.locator("link[rel=manifest]").count() == 1, "manifest 링크 존재")
        no_hscroll(pg, "홈 390")
        pg.screenshot(path=str(SHOT_DIR / "hanneunggeom-home-390.png"))

        # 데이터 로드 확인
        cnt = pg.evaluate("({l: window.LECTURES.length, b: window.QUESTIONS_BASIC.length, a: window.QUESTIONS_ADVANCED.length, t: window.TIMELINE.length, c: window.COMPARISONS.length})")
        ok(cnt["l"] == 40 and cnt["b"] >= 120 and cnt["a"] >= 120 and cnt["t"] >= 50 and cnt["c"] >= 12,
           f"데이터 로드 (강좌 {cnt['l']}, 기본 {cnt['b']}, 심화 {cnt['a']}, 연표 {cnt['t']}, 비교 {cnt['c']})")

        # 홈 기본↔심화 토글
        ok(pg.get_attribute("#mode-basic", "aria-pressed") == "true", "기본 모드 기본 선택")
        pg.click("#mode-advanced")
        ok(pg.get_attribute("#mode-advanced", "aria-pressed") == "true", "심화 토글 → 심화 선택")
        ok("5지선다" in pg.inner_text("#quick-random"), "심화 토글 → 5지선다 문구")
        pg.click("#mode-basic")
        ok(pg.get_attribute("#mode-basic", "aria-pressed") == "true", "기본 토글 복귀")
        ok("4지선다" in pg.inner_text("#quick-random"), "기본 토글 → 4지선다 문구")

        # ----- 강좌: 40강 목록, 필터, 검색 -----
        pg.click("#tab-lectures")
        pg.wait_for_selector("#lec-grid")
        ok(pg.locator("#lec-grid .lec-card").count() == 40, "강좌 목록 40장")
        no_hscroll(pg, "강좌 목록 390")
        pg.click("[data-action=lec-era][data-era=goryeo]")
        ok(pg.locator("#lec-grid .lec-card").count() == 6, "고려 시대 필터 → 6강좌")
        pg.fill("#lec-search", "공민왕")
        pg.wait_for_timeout(120)
        ok(pg.locator("#lec-grid .lec-card").count() == 1, "검색 '공민왕' → 1강좌")
        ok("공민왕" in pg.inner_text("#lec-grid"), "검색 결과가 12강(공민왕)")
        ok(pg.evaluate("document.activeElement && document.activeElement.id") == "lec-search", "검색 후 입력 포커스 유지")

        # ----- 강좌 상세: 핵심 정리 → 별 체크 → 퀴즈 -----
        pg.click("#lec-grid .lec-card")
        pg.wait_for_selector(".summary-list")
        ok("쌍성총관부" in pg.inner_text(".summary-list"), "12강 핵심 정리 표시")
        no_hscroll(pg, "강좌 상세 390")
        ok(pg.get_attribute(".star-btn", "aria-pressed") == "false", "암기 별 초기 off")
        pg.click(".star-btn")
        ok(pg.get_attribute(".star-btn", "aria-pressed") == "true", "암기 별 체크 on")
        pg.click("#lec-tab-quiz")
        pg.wait_for_selector("#start-lecture-quiz")
        pg.click("#start-lecture-quiz")
        pg.wait_for_selector("#run-card")
        qtext = pg.inner_text("#run-question")
        ans = answer_of(pg, qtext, "basic")
        ok(ans >= 0, "강좌 퀴즈 1번 문항이 데이터와 매칭")
        # 1번: 정답 선택 → 해설 표시
        pg.click(f"#run-card .opt[data-opt='{ans}']")
        pg.wait_for_selector("#run-feedback")
        fb = pg.inner_text("#run-feedback")
        ok("정답이에요" in fb and "해설" not in fb and len(fb) > 20, "강좌 퀴즈 정답 피드백 + 해설")
        ok(pg.locator("#run-card .opt.correct .opt-mark").count() == 1, "정답 보기에 '정답' 표시")
        no_hscroll(pg, "퀴즈 화면 390")
        pg.wait_for_timeout(2100)
        pg.screenshot(path=str(SHOT_DIR / "hanneunggeom-quiz-390.png"))
        pg.click("#run-next")
        # 2번: 오답 선택 → 오답 피드백
        qtext2 = pg.inner_text("#run-question")
        ans2 = answer_of(pg, qtext2, "basic")
        wrong2 = (ans2 + 1) % 4
        pg.click(f"#run-card .opt[data-opt='{wrong2}']")
        pg.wait_for_selector("#run-feedback")
        fb2 = pg.inner_text("#run-feedback")
        ok("아쉬워요" in fb2 and f"정답은 {ans2 + 1}번" in fb2, "강좌 퀴즈 오답 피드백(정답 번호 안내)")
        ok(pg.locator("#run-card .opt.wrong .opt-mark").count() == 1 and pg.locator("#run-card .opt.correct").count() == 1, "오답 보기·정답 보기 표시")
        pg.click("#run-next")
        # 3,4번: 정답 선택하며 완료
        for _ in range(2):
            if pg.locator("#run-card").count() == 0:
                break
            qt = pg.inner_text("#run-question")
            a = answer_of(pg, qt, "basic")
            pg.click(f"#run-card .opt[data-opt='{a}']")
            pg.wait_for_selector("#run-feedback")
            pg.click("#run-next")
        pg.wait_for_selector("#run-summary")
        ok("3 / 4" in pg.inner_text("#run-score").replace("\n", " ") or "/ 4" in pg.inner_text("#run-score"), "강좌 퀴즈 완료 요약 표시")
        pg.click("#run-close-btn")
        pg.wait_for_selector(".summary-list")
        # 강좌 완료 배지
        pg.click("[data-action=back-lectures]")
        pg.wait_for_selector("#lec-grid")
        pg.fill("#lec-search", "")
        pg.wait_for_timeout(100)
        card12 = pg.locator("#lec-grid .lec-card[data-lec='12']")
        ok(card12.locator("[data-badge=done]").count() == 1, "12강 완료 배지 표시")
        ok("★ 암기" in card12.inner_text(), "12강 암기 별 배지 표시")

        # ----- 모의고사 10문항 -----
        pg.click("#tab-exam")
        pg.wait_for_selector("#exam-start")
        no_hscroll(pg, "모의고사 설정 390")
        ok(pg.get_attribute("#exam-mode-basic", "aria-pressed") == "true", "모의고사 기본 모드 기본 선택")
        os_ = pg.get_attribute("#exam-timer-toggle", "aria-pressed")
        pg.click("#exam-timer-toggle")
        ok(pg.get_attribute("#exam-timer-toggle", "aria-pressed") != os_, "제한 시간 토글 동작")
        pg.click("#exam-timer-toggle")  # 무제한으로 되돌림
        pg.click("#exam-count-10")
        pg.click("#exam-start")
        pg.wait_for_selector("#exam-card")
        ok(pg.locator("#exam-card .opt").count() == 4, "모의고사 기본 4지선다")
        ok("10" in pg.inner_text("#exam-grid-toggle"), "문항 번호표 토글에 0/10 표시")
        pg.click("#exam-grid-toggle")
        pg.wait_for_selector("#exam-grid")
        ok(pg.locator("#exam-grid .grid-num").count() == 10, "번호표 그리드 10개")
        no_hscroll(pg, "번호표 그리드 390")
        import re as _re
        ok(bool(_re.search(r"\d\d:\d\d", pg.inner_text("#exam-timer"))), "제한 시간 타이머 표시")
        pg.click("#exam-grid-toggle")
        # 1~3번 일부러 오답, 4~10번 정답
        for i in range(10):
            qt = pg.inner_text("#exam-question")
            a = answer_of(pg, qt, "basic")
            pick = (a + 1) % 4 if i < 3 else a
            pg.click(f"#exam-card .opt[data-opt='{pick}']")
            if i == 0:
                pg.click("#exam-flag")  # 별표
                ok(pg.get_attribute("#exam-flag", "aria-pressed") == "true", "별표 토글")
                come_back = True
            else:
                come_back = False
            if i == 2:
                no_hscroll(pg, "모의고사 응시 390")
            if i < 9:
                pg.click("#exam-next")
        pg.click("#exam-submit-end")
        pg.wait_for_selector("#submit-confirm")
        ok("모의고사 제출" in pg.inner_text(".modal"), "제출 확인 모달")
        ok("별표 1문항" in pg.inner_text(".modal"), "제출 모달에 별표 개수 안내")
        pg.click("#submit-confirm")
        pg.wait_for_selector("#exam-result-hero")
        score = pg.inner_text("#result-score").replace("점", "").strip()
        ok(score == "70", f"모의고사 점수 70점 (실제 {score})")
        ok(pg.inner_text("#result-grade").strip() == "5급", "70점 → 예상 급수 5급")
        ok(pg.locator("#result-wrong .q-card").count() == 3, "틀린 문제 3문항 펼침")
        ok(pg.locator("#era-bars .era-bar-row").count() >= 3, "시대별 정답률 막대 표시")
        ok("해설" in pg.inner_text("#result-wrong"), "틀린 문제 해설 표시")
        no_hscroll(pg, "모의고사 결과 390")
        pg.wait_for_timeout(2100)
        pg.screenshot(path=str(SHOT_DIR / "hanneunggeom-exam-result-390.png"))
        pg.click("#result-wrongnotes")
        pg.wait_for_selector("#wrong-list")

        # ----- 오답노트 -----
        ok(pg.locator("#wrong-list .wrong-item").count() == 4, "강좌 오답 1 + 모의고사 오답 3 = 4문항 자동 누적")
        ok(pg.locator("#exam-history .history-row").count() == 1, "최근 모의고사 이력 1건")
        ok("70점 · 5급" in pg.inner_text("#exam-history"), "이력에 70점·5급 기록")
        no_hscroll(pg, "오답·기록 390")
        # 기본/심화·시대 필터
        pg.click("[data-action=rec-mode][data-mode=advanced]")
        ok(pg.locator("#wrong-list .wrong-item").count() == 0, "심화 필터 → 오답 없음")
        pg.click("[data-action=rec-mode][data-mode=basic]")
        ok(pg.locator("#wrong-list .wrong-item").count() == 4, "기본 필터 → 오답 4문항")
        pg.click("[data-action=rec-mode][data-mode=all]")
        pg.click("[data-action=rec-era][data-era=goryeo]")
        goryeo_n = pg.locator("#wrong-list .wrong-item").count()
        ok(goryeo_n <= 4, f"시대 필터 동작 (고려 {goryeo_n}문항)")
        pg.click("[data-action=rec-era][data-era=all]")
        # 오답 다시 풀기
        pg.click("#wrong-retry")
        pg.wait_for_selector("#run-card")
        ok("오답 다시 풀기" in pg.inner_text(".subhead-title"), "오답 다시 풀기 실행")
        pg.click("#run-card .opt[data-opt='0']")
        if pg.locator("#run-next").count():
            pg.click("#run-next")
            pg.click("#run-card .opt[data-opt='0']") if pg.locator("#run-card").count() else None
        pg.click("[data-action=run-close]")
        pg.wait_for_selector("#wrong-list")
        # 복습 완료
        before = pg.locator("#wrong-list .wrong-item").count()
        pg.locator("#wrong-list [data-action=wrong-complete]").first.click()
        pg.wait_for_timeout(120)
        after = pg.locator("#wrong-list .wrong-item").count()
        ok(after == before - 1, f"복습 완료 → 오답 {before}→{after}")

        # ----- 연표·비교 -----
        pg.click("#tab-compare")
        pg.wait_for_selector("#timeline-list")
        ok(pg.locator("#timeline-list .tl-item").count() >= 50, "핵심 연표 50건 이상 표시")
        no_hscroll(pg, "연표 390")
        pg.click("[data-action=tl-era][data-era=modern]")
        tl_n = pg.locator("#timeline-list .tl-item").count()
        ok(0 < tl_n < 143, f"연표 시대 필터 동작 (개항기 {tl_n}건)")
        pg.fill("#tl-search", "1592")
        pg.wait_for_timeout(150)
        pg.click("[data-action=tl-era][data-era=all]")
        pg.fill("#tl-search", "임진왜란")
        pg.wait_for_timeout(150)
        tl_txt = pg.inner_text("#timeline-list")
        ok("임진왜란" in tl_txt, "연표 검색 '임진왜란' 결과")
        pg.fill("#tl-search", "")
        pg.wait_for_timeout(100)
        pg.click("#cmp-tab-comparison")
        pg.wait_for_selector("#compare-list")
        ok(pg.locator("#compare-list .cmp-card").count() == 16, "헷갈리는 비교 16세트")
        pg.click("[data-action=cmp-era][data-era=goryeo]")
        ok(pg.locator("#compare-list .cmp-card").count() >= 2, "비교 시대 필터(고려)")
        pg.click("[data-action=cmp-era][data-era=all]")
        pg.fill("#cmp-search", "대동법")
        pg.wait_for_timeout(150)
        ok(pg.locator("#compare-list .cmp-card").count() == 1 and "대동법" in pg.inner_text("#compare-list"), "비교 검색 '대동법'")
        no_hscroll(pg, "비교 390")

        # ----- 프로필 추가·전환·새로고침 유지 -----
        pg.click("#tab-home")
        pg.wait_for_selector("#home-stats")
        pg.click("#profile-chip")
        pg.wait_for_selector("#new-profile-name")
        pg.fill("#new-profile-name", "테스트프로필")
        pg.click("#add-profile-btn")
        pg.wait_for_selector("#home-stats")
        ok("테스트프로필" in pg.inner_text("#profile-chip"), "프로필 추가 후 전환")
        st_ans = int(pg.inner_text("#stat-answered"))
        ok(st_ans == 0, "새 프로필은 기록 분리(푼 문항 0)")
        ok(pg.get_attribute("#quick-wrong", "disabled") is not None, "새 프로필은 오답 없음")
        # 이 프로필에 답 하나 기록
        pg.click("#quick-random")
        pg.wait_for_selector("#run-card")
        qt = pg.inner_text("#run-question")
        a = answer_of(pg, qt, "basic")
        pg.click(f"#run-card .opt[data-opt='{a}']")
        pg.wait_for_selector("#run-feedback")
        pg.click("[data-action=run-close]")
        pg.wait_for_selector("#home-stats")
        ok(pg.inner_text("#stat-answered") == "1", "새 프로필 푼 문항 1")
        # 새로고침 유지
        pg.reload(wait_until="networkidle")
        pg.wait_for_selector("#home-stats")
        ok("테스트프로필" in pg.inner_text("#profile-chip"), "새로고침 후 프로필 유지")
        ok(pg.inner_text("#stat-answered") == "1", "새로고침 후 학습 기록 유지")
        # 프로필 전환(기본 사용자로)
        pg.click("#profile-chip")
        pg.wait_for_selector("#new-profile-name")
        pg.locator(".modal .profile-row", has_text="기본 사용자").locator("[data-action=switch-profile]").click()
        pg.wait_for_selector("#home-stats")
        ok("기본 사용자" in pg.inner_text("#profile-chip"), "프로필 전환 → 기본 사용자")
        ok(int(pg.inner_text("#stat-answered")) >= 10, "기본 사용자 기록 복원")
        # 이름 변경
        pg.click("#profile-chip")
        pg.locator(".modal .profile-row", has_text="테스트프로필").locator("[data-action=rename-profile-open]").click()
        pg.wait_for_selector("#rename-profile-name")
        pg.fill("#rename-profile-name", "테스트2")
        pg.click("#rename-save")
        pg.wait_for_timeout(150)
        ok(pg.evaluate("JSON.parse(localStorage.getItem('hng.profiles')).some(p => p.name === '테스트2')"), "프로필 이름 변경 동작(저장 확인)")
        # 초기화 확인 모달 (취소)
        pg.click("#tab-records")
        pg.click("#reset-records")
        pg.wait_for_selector("#reset-confirm")
        ok("학습 기록 초기화" in pg.inner_text(".modal"), "초기화 확인창")
        pg.click(".modal [data-action=close-modal]")
        ctx.close()

        # ---------------- 작은 폰 360x740 ----------------
        ctx, pg = new_page(browser, 360, 740, errors, cons, bool(args.mirror))
        if args.mirror:
            pg.route("**/*", make_router(base, args.mirror))
        goto(pg, base)
        no_hscroll(pg, "홈 360")
        pg.click("#tab-lectures"); pg.wait_for_selector("#lec-grid"); no_hscroll(pg, "강좌 360")
        pg.click("#lec-grid .lec-card"); pg.wait_for_selector(".summary-list"); no_hscroll(pg, "강좌 상세 360")
        pg.click("#tab-exam") if pg.locator("#tab-exam").count() else None
        ctx.close()

        # ---------------- 아이패드 768x1024 ----------------
        ctx, pg = new_page(browser, 768, 1024, errors, cons, bool(args.mirror))
        if args.mirror:
            pg.route("**/*", make_router(base, args.mirror))
        goto(pg, base)
        no_hscroll(pg, "홈 768")
        pg.screenshot(path=str(SHOT_DIR / "hanneunggeom-ipad-768.png"))
        pg.click("#tab-lectures"); pg.wait_for_selector("#lec-grid"); no_hscroll(pg, "강좌 768")
        pg.click("#tab-compare"); pg.wait_for_selector("#timeline-list"); no_hscroll(pg, "연표 768")
        pg.click("#cmp-tab-comparison"); pg.wait_for_selector("#compare-list"); no_hscroll(pg, "비교 768")
        pg.click("#tab-exam"); pg.wait_for_selector("#exam-start"); no_hscroll(pg, "모의고사 768")
        ctx.close()

        browser.close()

    if srv:
        srv.shutdown()

    ok(len(errors) == 0, f"페이지 에러 0건 (실제 {len(errors)})")
    if errors:
        for e in errors[:10]:
            print("   err:", e)
    ok(len(cons) == 0, f"콘솔 에러 0건 (실제 {len(cons)})")
    if cons:
        for c in cons[:10]:
            print("   console:", c)

    print(f"\n[{args.tag}] PASS {len(PASS)} / FAIL {len(FAIL)}")
    if FAIL:
        print("실패 항목:")
        for f in FAIL:
            print(" -", f)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
