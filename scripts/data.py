"""Install only the organizer's validated catalogue. Never extract arbitrary ZIP paths."""
import collections, csv, hashlib, io, json, pathlib, urllib.request, zipfile
root = pathlib.Path('.data')
root.mkdir(exist_ok=True)
target = root / 'twiggy-v1.zip'
url = 'https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip'
digest = 'c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f'
raw = target.read_bytes() if target.exists() else urllib.request.urlopen(url, timeout=45).read(2000000)
if hashlib.sha256(raw).hexdigest() != digest:
    raise ValueError('Unexpected dataset checksum')
target.write_bytes(raw)
archive = zipfile.ZipFile(io.BytesIO(raw))
def read(name):
    return archive.read(next(p for p in archive.namelist() if p.split('/')[-1] == name))
for table, size, pattern in [('restaurants',120,'R%03d'), ('dishes',3000,'D%04d'), ('intents',40,'%d')]:
    source = read(table+'.json')
    rows = json.loads(source)
    assert len(rows) == size and {str(r['id']) for r in rows} == {pattern % i for i in range(1,size+1)}
    if table != 'intents':
        csv_rows = csv.DictReader(io.StringIO(read(table+'.csv').decode()))
        for row, other in zip(rows,csv_rows,strict=True):
            for k,v in row.items():
                if isinstance(v,float):
                    assert float(other[k])==v
                else:
                    assert other[k] == (';'.join(v) if isinstance(v,list) else str(v))
    if table=='dishes':
        assert collections.Counter(d['restaurant_id'] for d in rows)=={'R%03d'%i:25 for i in range(1,121)}
    (root/(table+'.json')).write_bytes(source)
    print(table, len(rows), 'verified')
