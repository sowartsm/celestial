"""Reconstitute the offline HTML from the committed, compressed source assets."""
import gzip, hashlib, json
from pathlib import Path
root=Path(__file__).resolve().parent
assets=root/'assets-parts'
manifest=json.loads((assets/'manifest.json').read_text())
data=gzip.decompress(b''.join((assets/name).read_bytes() for name in manifest['parts']))
if len(data)!=manifest['size'] or hashlib.sha256(data).hexdigest()!=manifest['sha256']:
    raise SystemExit('Embedded OCR asset verification failed')
(root/'EsperLens.html').write_bytes(data)
print('Verified embedded offline OCR:',len(data),'bytes')
