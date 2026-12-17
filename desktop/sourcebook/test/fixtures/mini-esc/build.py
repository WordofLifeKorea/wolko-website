# -*- coding: utf-8 -*-
from esc import *

if __name__ == "__main__":
    body = "".join(f"<p>{x}</p>" for x in (A, B, C, D, E))
    open("out.html", "w", encoding="utf-8").write(
        f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>esc · 인도자용</title></head><body>{body}</body></html>')
