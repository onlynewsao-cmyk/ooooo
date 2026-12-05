# Gera as três cópias standalone a partir do cliente 3D que vive na raiz.
# Correr de qualquer directório: python3 tools/build_standalone.py
from pathlib import Path
import re, glob, os, base64, json

ROOT = Path(__file__).resolve().parent.parent
os.chdir(ROOT)
src = Path('index.html').read_text()
imgs = {
    os.path.relpath(f, 'img')[:-4].replace(os.sep, '/'): 'data:image/jpeg;base64,' + base64.b64encode(Path(f).read_bytes()).decode()
    for f in sorted(glob.glob('img/*.jpg') + glob.glob('img/sel/*.jpg')) if '_fix' not in f
}
aud = {
    Path(f).stem: 'data:audio/mpeg;base64,' + base64.b64encode(Path(f).read_bytes()).decode()
    for f in sorted(glob.glob('audio/*.mp3')) if 'trailer' not in f
}

def inline_script(match):
    name = match.group(1)
    js = Path(name).read_text().replace('</script>', '<\\/script>')
    if name == 'three.global.min.js':
        # Three.js embeds GLSL source with mixed indentation and trailing spaces;
        # remove only that insignificant formatting noise in the standalone copies.
        js = re.sub(r'(?m)[ \t]+$', '', js)
        js = re.sub(r'(?m)^ +(?=\t)', '', js)
    pre = ('<script>window.IMG=' + json.dumps(imgs) + ';window.AUD=' + json.dumps(aud) + ';</script>\n') if name == 'three.global.min.js' else ''
    return pre + '<script>' + js + '</script>'

out = re.sub(r'<script src="([a-z0-9.]+\.js)"></script>', inline_script, src)
out = re.sub(r'<a class="v2d"[^>]*>.*?</a>', '', out, flags=re.S)
assert not re.search(r'<script[^>]+src="[^"]*\.js"', out), 'Ficaram scripts JavaScript externos.'
for dest in ('proxima-encarnacao.html', 'proxima-encarnacao-standalone.html', 'standalone/index.html'):
    Path(dest).parent.mkdir(parents=True, exist_ok=True)
    Path(dest).write_text(out)
print(f'{len(out) // 1024} KB · 3 cópias standalone geradas a partir de index.html')
