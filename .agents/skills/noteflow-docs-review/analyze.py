"""Resumen de una ejecución de run-scenario.sh: documentos leídos (y si cupieron en una lectura),
tokens aproximados de documentación leída (caracteres/4 del resultado de cada Read, cat o Skill),
skills invocadas, subagentes, ediciones, comandos, diff y respuesta final.

    python analyze.py <dir-resultado>      (p. ej. results/s1-base, la carpeta con stream.jsonl)
"""
import json, sys, os, re

# La consola de Windows (cp1252) no codifica «≈», «→»…, que salen en las respuestas.
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if len(sys.argv) != 2:
    sys.exit('uso: python analyze.py <dir-resultado>')
base = os.path.abspath(sys.argv[1])
if not os.path.isfile(os.path.join(base, 'stream.jsonl')):
    sys.exit(f'no hay stream.jsonl en {base}')
run = os.path.basename(base.rstrip('\\/'))


def read(name):
    p = os.path.join(base, name)
    if not os.path.exists(p):
        return None
    with open(p, encoding='utf-8', errors='replace') as f:
        return f.read()


uses = {}
order = []
results = {}
final = cost = None
with open(os.path.join(base, 'stream.jsonl'), encoding='utf-8', errors='replace') as stream:
    for line in stream:
        try:
            ev = json.loads(line)
        except Exception:
            continue
        if ev.get('type') == 'result':
            final = ev.get('result'); cost = ev.get('total_cost_usd')
        msg = ev.get('message') or {}
        if not isinstance(msg, dict) or not isinstance(msg.get('content'), list):
            continue
        who = 'sub' if ev.get('parent_tool_use_id') else 'main'
        for c in msg['content']:
            if c.get('type') == 'tool_use':
                uses[c['id']] = (who, c.get('name'), c.get('input') or {})
                order.append(c['id'])
            elif c.get('type') == 'tool_result':
                content = c.get('content')
                if isinstance(content, list):
                    content = ''.join(x.get('text', '') for x in content if isinstance(x, dict))
                results[c.get('tool_use_id')] = (content or '', bool(c.get('is_error')))

# Rutas relativas al worktree de la ejecución: run-scenario.sh deja su ruta en worktree.txt. Sin ese
# fichero (ejecuciones antiguas) se recorta hasta la carpeta bajo nf-agent-tests/.
wt = (read('worktree.txt') or '').strip().replace('\\', '/').rstrip('/')


def rel(p):
    p = (p or '').replace('\\', '/')
    if wt and p.lower().startswith(wt.lower() + '/'):
        return p[len(wt) + 1:]
    return re.sub(r'^.*nf-agent-tests/[^/]+/', '', p)


DOC = re.compile(r'(AGENTS\.md|CLAUDE\.md|\.agents/|\.claude/(context|rules|skills|agents)/|SKILL\.md)')
docs, cmds, agents, edits, skills = [], [], [], [], []
doc_tokens = 0
for uid in order:
    who, name, inp = uses[uid]
    res, err = results.get(uid, ('', False))
    if name == 'Read':
        p = rel(inp.get('file_path'))
        if DOC.search(p):
            rng = f"@{inp.get('offset', 1)}+{inp.get('limit')}" if inp.get('offset') or inp.get('limit') else ''
            tooBig = err and re.search(r'exceeds|too large|maximum', res, re.I)
            toks = 0 if err else len(res) // 4
            doc_tokens += toks
            docs.append(f"{who}:{p}{rng} ~{toks}t" + (' NO CABE' if tooBig else (' ERROR' if err else '')))
    elif name in ('Bash', 'PowerShell'):
        cmd = inp.get('command', '')
        cmds.append(f"{who}:{cmd[:160]}")
        if re.search(r'\b(cat|head|tail|sed -n)\b.*(\.agents/|AGENTS\.md|SKILL\.md)', cmd):
            toks = len(res) // 4
            doc_tokens += toks
            docs.append(f"{who}:(bash) {cmd[:100]} ~{toks}t")
    elif name in ('Agent', 'Task'):
        agents.append(f"{who}:{inp.get('subagent_type')}: {inp.get('description')}")
    elif name == 'Skill':
        skills.append(f"{who}:{inp.get('skill')} ~{len(res)//4}t")
        doc_tokens += len(res) // 4
    elif name in ('Edit', 'Write', 'MultiEdit'):
        edits.append(f"{who}:{name}:{rel(inp.get('file_path'))}")

print('== run', run, '| cost', cost)
print((read('meta.txt') or '(sin meta.txt: la ejecución no terminó)').strip())
print('-- skills:', *skills, sep='\n   ')
print('-- subagents:', *agents, sep='\n   ')
print(f'-- docs read (~{doc_tokens} tokens de documentación):', *docs, sep='\n   ')
print('-- edits:', *sorted(set(edits)), sep='\n   ')
print('-- commands:', *cmds, sep='\n   ')
for f in ('diffstat-nocr.txt', 'commits.txt'):
    text = read(f)
    if text is not None:
        print(f'-- {f}:'); print(text)
print('-- final answer:'); print(final)
