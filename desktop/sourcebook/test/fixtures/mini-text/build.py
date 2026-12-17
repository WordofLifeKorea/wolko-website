# -*- coding: utf-8 -*-
# 시험용 틀: python3 build.py [bleed] → A_l.html, A_s.html (bleed 면 _bleed)
import sys
from lessons import *

BLEED = float(sys.argv[1]) if len(sys.argv) > 1 else 0

def book(L):
    who = "인도자용" if L else "학생용"
    body = "".join(p for f in (l1, l2) for p in f(L))
    css = open("base.css", encoding="utf-8").read().replace("BLEED", "%gmm" % BLEED)
    toc = "".join(f'<li>{t}</li>' for t, _ in TITLES)
    return (f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>시험 · {who}</title><style>{css}</style></head>'
            f'<body data-foot="시험 · {who}"><section class="page"><ul class="toc">{toc}</ul>{body}</section></body></html>')

if __name__ == "__main__":
    sfx = "" if BLEED == 0 else "_bleed"
    for L in (False, True):
        open(f"A_{'l' if L else 's'}{sfx}.html", "w", encoding="utf-8").write(book(L))
        print("wrote")
