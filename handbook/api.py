import json
from pathlib import Path
days=[p.stem[4:] for p in sorted(Path('dist').glob('day-*.html'))]
assert len(days)==len(set(days)) and days
Path('api.mjs').write_text(Path('worker/index.js').read_text().replace('/*DATES*/[]',json.dumps(days)))
