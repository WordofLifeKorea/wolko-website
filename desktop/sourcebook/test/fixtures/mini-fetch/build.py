# -*- coding: utf-8 -*-
# 시험용 틀 (진짜 원고가 아님): 원래 틀처럼 성경 저장본에 없는 장은 curl 로 받고, 크롬으로 PDF 를 만들려 한다
import os, re, subprocess
D = os.path.dirname(os.path.abspath(__file__)) + "/bib/"

def chapter(no, ch):
    f = f"{D}{no}_{ch}.html"
    if not os.path.exists(f) or os.path.getsize(f) < 2000:
        subprocess.run(["curl", "-sL", "-m", "30", f"https://www.holybible.or.kr/B_GAE/cgi/bibleftxt.php?VR=GAE&VL={no}&CN={ch}&CV=99", "-o", f])
    h = open(f, "rb").read().decode("cp949", "replace")
    return [re.sub(r"<[^>]+>", "", m).strip() for m in re.findall(r"<li><font class=tk4l>(.*?)</font>", h)]

if __name__ == "__main__":
    v = chapter(43, 3)[15]
    w = chapter(40, 28)[18]
    r = subprocess.run(["google-chrome", "--headless", "--print-to-pdf=A_s.pdf", "A_s.html"])
    open("A_s.html", "w", encoding="utf-8").write(f'<html><body><p>시험 복음</p><p>{v}</p><p>{w}</p><p>chrome={r.returncode}</p></body></html>')
