# -*- coding: utf-8 -*-
# 시험용 틀 (진짜 원고가 아님): 빈 장을 만나면 바로 멈추는 틀 — 한 번에 한 장씩만 알려 온다.
# 다른 프로그램 부르기(check·check_output·os.system)는 실패로 돌아와야 한다
import os, re, subprocess
D = os.path.dirname(os.path.abspath(__file__)) + "/bib/"

def chapter(no, ch):
    f = f"{D}{no}_{ch}.html"
    if not os.path.exists(f):
        subprocess.check_call(["curl", "-s", f"http://www.holybible.or.kr/B_GAE/cgi/bibleftxt.php?VR=GAE&VL={no}&CN={ch}&CV=99", "-o", f])
    h = open(f, "rb").read().decode("cp949", "replace")
    vs = [re.sub(r"<[^>]+>", "", m).strip() for m in re.findall(r"<li><font class=tk4l>(.*?)</font>", h)]
    assert vs[0], "빈 장"
    return vs

if __name__ == "__main__":
    got = [chapter(43, c)[0] for c in (1, 2, 3)]
    try:
        subprocess.check_output(["google-chrome", "--version"], text=True)
        out = "check_output 됨"
    except subprocess.CalledProcessError as e:
        out = "check_output 실패 %d" % e.returncode
    sysret = os.system("google-chrome --version")
    open("A_s.html", "w", encoding="utf-8").write("<p>" + " / ".join(got) + f"</p><p>{out}</p><p>system={sysret}</p>")
