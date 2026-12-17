# -*- coding: utf-8 -*-
# 시험용 원고 (글 토막 꼴): 과마다 함수가 HTML 토막을 만든다
TITLES = [("첫째 만남", "인사"), ("둘째 만남", "나눔")]

def hero(no, title):
    return f'<div class="hero"><span class="lno">{no:02d}</span><h1>{title}</h1></div>'

def l1(L):
    who = "인도자" if L else "학생"
    out = [hero(1, TITLES[0][0]), '<p class="q">오늘 처음 만난 친구에게 무엇을 묻고 싶나요?</p>']
    out.append(f'<p class="q">{who}는 "환영해요"라고 말해 주세요. {{괄호}} 그대로</p>')
    if L:
        out.append('<p class="guide">이끄는 분은 먼저 자기 이야기를 짧게 나눕니다.</p>')
    return out

def l2(L):
    return [hero(2, TITLES[1][0]), '<p class="q">함께 이야기하기</p>', "<p class='q'>서로의 \"좋은 소식\"을 나눠 보세요.</p>"]
