import re, sys
src = open('/home/claude/canvas/project/Main.dc.html', encoding='utf-8').read()
helmet = re.search(r'<helmet>(.*?)</helmet>', src, re.S).group(1)
tpl = re.search(r'</helmet>(.*?)</x-dc>', src, re.S).group(1)
script = re.search(r'<script type="text/x-dc"[^>]*>(.*?)</script>', src, re.S).group(1)

LOOPVARS = set()
# self-close void elements
tpl = re.sub(r'<(input|img|br|hr)\b([^>]*?)\s*/?>', r'<\1\2 />', tpl)
# drop hint attrs
tpl = re.sub(r'\s+hint-placeholder-[a-z-]+="[^"]*"', '', tpl)
# onChange -> onInput (not for file input)
def fix_change(m):
    t = m.group(0)
    if 'type="file"' in t: return t
    return t.replace('onChange=', 'onInput=')
tpl = re.sub(r'<(input|textarea)\b[^>]*>', fix_change, tpl)

out = []
stack = []  # loop var names in scope
pos = 0
tok = re.compile(r'<sc-for list="\{\{([\w.]+)\}\}" as="(\w+)">|</sc-for>|<sc-if value="\{\{([\w.]+)\}\}">|</sc-if>')
def ref(path):
    head = path.split('.')[0]
    return path if head in stack else 'v.' + path
def holes(text):
    return re.sub(r'\{\{([\w.]+)\}\}', lambda m: '${' + ref(m.group(1)) + '}', text)
for m in tok.finditer(tpl):
    out.append(holes(tpl[pos:m.start()]))
    if m.group(1):
        out.append('${(' + ref(m.group(1)) + '||[]).map((' + m.group(2) + ') => html`')
        stack.append(m.group(2))
    elif m.group(0) == '</sc-for>':
        stack.pop(); out.append('`)}')
    elif m.group(3):
        out.append('${' + ref(m.group(3)) + ' ? html`')
        stack.append(None)
    else:
        stack.pop(); out.append('` : null}')
    pos = m.end()
out.append(holes(tpl[pos:]))
body = ''.join(out).strip()
body = re.sub(r"=\"(\$\{[^}]*\})\"", r"=\1", body)
assert '`' not in tpl
script = script.replace('class Component extends DCLogic', 'class Component extends DCLogic')

page = f'''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>강의설계 스튜디오 (시안)</title>
{helmet.strip()}
</head>
<body>
<div id="app"></div>
<script type="module">
import {{ h, html, render, Component as PComponent }} from './vendor/htm-preact.js';
class DCLogic extends PComponent {{
  render() {{ const v = this.renderVals(); return view(v); }}
}}
const view = (v) => html`{body}`;
{script}
render(h(Component, {{}}), document.getElementById('app'));
</script>
</body>
</html>
'''
open('/home/claude/site/index.html', 'w', encoding='utf-8').write(page)
print(len(page))
