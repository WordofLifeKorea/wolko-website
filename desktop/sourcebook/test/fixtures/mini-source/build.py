import content1, content2
L = content1.L + content2.L

class Book:
    def __init__(self, kind):
        self.kind = kind
    def html(self, bleed=0):
        verse = open('/src/bib/40_28.html', encoding='cp949').read()
        rows = verse + ''.join('<h2>%d과 %s</h2><p>%s</p>' % (l['no'], l['title'], l['t']['med']) for l in L)
        return '<html><head><style>@font-face{src:url(file:///src/fonts/a.otf)}</style></head><body><div data-kind="%s" data-bleed="%s">%s</div></body></html>' % (self.kind, bleed, rows)

def student(el):
    return Book('el' if el else 'mh')

def teacher():
    return Book('t')
