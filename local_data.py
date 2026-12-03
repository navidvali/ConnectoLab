"""Random access to local FlyWire skeletons and per-pair Princeton synapse records."""
import csv
import gzip
import hashlib
import io
import json
import math
import os
import re
import shutil
import struct
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path
from zipfile import ZipFile

ROOT_BASE = 720575940000000000
ROOT_RE = re.compile(r"(?<!\d)(720575940\d{9})(?!\d)")
RECORD = struct.Struct('<II9iIH')  # Root suffixes, nm coordinates, voxel count, region lookup.
BUCKETS = 1024
COORDS = [f'{site}_{axis}' for site in ('pre', 'ctr', 'post') for axis in 'xyz']


def find_source(directory, names):
    for folder in [directory, directory / 'flywire', directory / 'data']:
        for name in names:
            p = folder / name
            if p.is_file():
                return p
    return None


def parse_swc(lines):
    """Resolve arbitrary SWC node IDs in a second pass, including multiple trees."""
    indices, rows = {}, []
    for line_no, text in enumerate(lines, 1):
        fields = text.partition('#')[0].split()
        if not fields:
            continue
        if len(fields) < 7:
            raise ValueError(f'SWC line {line_no} has fewer than seven fields')
        key = int(fields[0])
        coords = list(map(float, fields[2:6]))
        if key in indices or not all(map(math.isfinite, coords)):
            raise ValueError(f'Duplicate node or invalid SWC coordinate on line {line_no}')
        indices[key] = len(rows)
        rows.append(coords + [int(fields[6])])
    if not rows:
        raise ValueError('Empty reconstruction')
    for row in rows:
        parent = row[4]
        if parent < 0 or (parent == 0 and 0 not in indices):
            row[4] = -1
        elif parent in indices:
            row[4] = indices[parent]
        else:
            raise ValueError(f'Missing SWC parent {parent}')
    return rows


class Skeletons:
    def __init__(self, folder):
        self.archive, self.members, self.error = None, {}, ''
        self.loading = True
        self.folder = folder

    def load(self):
        try:
            path = find_source(self.folder, ['sk_lod1_783_healed.zip', 'sk_lod1_783_healed.zip.zip'])
            if path is not None:
                self.archive = ZipFile(path, allowZip64=True)
                items = self.archive.namelist()
            else:
                items = self.folder.rglob('*.swc*')
            members = {}
            for name in items:
                filename = Path(name).name
                if filename.startswith('.') or not filename.lower().endswith(('.swc', '.swc.gz')):
                    continue
                match = ROOT_RE.search(filename)
                if match:
                    members[match[1]] = name
            self.members = members
            if not members:
                self.error = ('No root-ID SWCs found inside the ZIP.' if path else
                              'Select the folder with sk_lod1_783_healed.zip or extracted SWCs.')
        except Exception as exc:
            self.error = str(exc)
        finally:
            self.loading = False

    def read(self, root):
        name = self.members.get(root)
        if name is None:
            raise KeyError('No skeleton for root ' + root)
        with (self.archive.open(name) if self.archive else Path(name).open('rb')) as raw:
            stream = gzip.GzipFile(fileobj=raw) if str(name).lower().endswith('.gz') else raw
            with io.TextIOWrapper(stream, encoding='utf-8-sig', errors='replace') as text:
                return parse_swc(text)


def suffix_parser(column):
    match = re.fullmatch(r'(?:pre|post)_root_id(?:_(\d+))?', column)
    if not match:
        raise ValueError('Unrecognized cell ID header: ' + column)
    prefix = match[1] or ''
    if prefix and prefix != '720575940':
        raise ValueError('Expected FAFB v783 root ID prefix 720575940')

    def parse(value):
        number = int(value)
        if number >= ROOT_BASE:
            number -= ROOT_BASE
        elif not prefix:
            raise ValueError('A shortened root ID needs its prefix in the CSV header.')
        if not 0 <= number < 1_000_000_000:
            raise ValueError('Invalid FlyWire ID: ' + value)
        return number
    return parse


def bucket(a, b):
    return ((a * 2654435761) ^ (b * 2246822519)) % BUCKETS


def fingerprint(path):
    stat = path.stat()
    with path.open('rb') as f:
        sample = f.read(65536)
        f.seek(max(0, stat.st_size - 65536))
        sample += f.read(65536)
    signature = f'v2:{stat.st_size}:{stat.st_mtime_ns}:'.encode() + sample
    return hashlib.sha256(signature).hexdigest()[:24]


@contextmanager
def build_lock(path):
    """An OS lock is released on exit, including forced termination on Windows."""
    with path.open('a+b') as lock:
        lock.seek(0)
        try:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError('Another instance is indexing. Retry after it finishes.') from exc
        yield


class Contacts:
    def __init__(self, folder, cache):
        self.source = find_source(folder, ['fafb_v783_princeton_synapse_table.csv.gz',
                                           'fafb_v783_princeton_synapse_table.csv'])
        self.cache, self.lock = cache, threading.Lock()
        self.manifest = None
        self.info = dict(state='missing', rows=0, progress=0)
        if self.source:
            self.key = fingerprint(self.source)
            self.destination = cache / self.key
            self.info['state'] = 'available'
            self.load_cached()

    def load_cached(self):
        path = self.destination / 'manifest.json'
        if not path.exists():
            return False
        manifest = json.loads(path.read_text(encoding='utf-8'))
        if manifest['fingerprint'] != self.key or sum(manifest['counts']) != manifest['rows']:
            raise ValueError('Invalid contact index. Select another cache directory.')
        self.manifest = manifest
        self.info = dict(state='ready', rows=manifest['rows'], progress=100,
                         centres=manifest['centres'])
        return True

    def start(self):
        with self.lock:
            if self.source and self.info['state'] in ('available', 'error'):
                self.info = dict(state='building', rows=0, progress=0)
                threading.Thread(target=self.build, daemon=True).start()

    def build(self):
        try:
            self.cache.mkdir(parents=True, exist_ok=True)
            with build_lock(self.cache / (self.key + '.lock')):
                if self.load_cached():
                    return
                # A killed run can only leave a named, unpublished staging directory.
                for stale in self.cache.glob(self.key + '.work-*'):
                    if stale.is_dir() and not stale.is_symlink():
                        shutil.rmtree(stale)
                if self.source.stat().st_size > 2_000_000_000 and shutil.disk_usage(self.cache).free < 4_200_000_000:
                    raise OSError('Free at least 4.2 GB on the cache drive, then retry.')
                with tempfile.TemporaryDirectory(dir=self.cache, prefix=self.key+'.work-') as stage:
                    out = Path(stage) / 'index'
                    out.mkdir()
                    manifest = self.stream(out)
                    if fingerprint(self.source) != self.key:
                        raise ValueError('The source changed during indexing. Restart Fly Lab.')
                    (out/'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
                    out.rename(self.destination)
                self.load_cached()
        except Exception as exc:
            self.info = {**self.info, 'state':'error', 'error':str(exc)}

    def stream(self, out):
        size = self.source.stat().st_size
        totals, regions = {}, {}
        buffers = [bytearray() for _ in range(BUCKETS)]
        counts = [0] * BUCKETS

        def flush(k):
            with (out/f'{k:04d}.bin').open('ab') as handle:
                handle.write(buffers[k])
            buffers[k].clear()

        with self.source.open('rb') as raw:
            stream = gzip.GzipFile(fileobj=raw) if self.source.suffix == '.gz' else raw
            with io.TextIOWrapper(stream, encoding='utf-8-sig', newline='') as reader:
                lines = csv.reader(reader)
                head = [x.strip().lower() for x in next(lines)]
                ids = [next((c for c in head if c.startswith(key+'_root_id')), '') for key in ('pre','post')]
                pre_id, post_id = map(suffix_parser, ids)
                order = [head.index(x) for x in COORDS + ['size', *ids, 'neuropil']]
                standard = order == list(range(13))
                rows = 0
                for row in lines:
                    if not row:
                        continue
                    try:
                        if not standard:
                            row = [row[j] for j in order]
                        a, b = pre_id(row[10]), post_id(row[11])
                        values = list(map(int, row[:10]))
                        area = regions.setdefault(row[12].strip(), len(regions))
                        k = bucket(a,b)
                        buffers[k].extend(RECORD.pack(a, b, *values, area))
                    except (ValueError, IndexError, struct.error) as exc:
                        raise ValueError(f'Invalid Princeton CSV row {lines.line_num}: {exc}') from exc
                    counts[k] += 1
                    if len(buffers[k]) >= 32768:
                        flush(k)
                    for root, j in ((a,0),(b,6)):
                        sums = totals.get(root)
                        if sums is None:
                            totals[root] = [values[j], values[j+1], values[j+2], 1]
                        else:
                            sums[0] += values[j]
                            sums[1] += values[j+1]
                            sums[2] += values[j+2]
                            sums[3] += 1
                    rows += 1
                    if rows % 100000 == 0:
                        self.info = dict(state='building', rows=rows, progress=min(99, int(100*raw.tell()/size)))
        if not rows:
            raise ValueError('The synapse table is empty')
        for k, buf in enumerate(buffers):
            if buf:
                flush(k)
        # Integer suffix + three float32 coordinates in the same µm frame as the atlas.
        with (out/'centres.bin').open('wb') as f:
            for root, (x,y,z,n) in totals.items():
                f.write(struct.pack('<I3f',root,x/(1000*n),y/(1000*n),z/(1000*n)))
        return dict(fingerprint=self.key, rows=rows, regions=list(regions), counts=counts, centres=len(totals))

    def pair(self, pre, post):
        if not self.manifest:
            raise ValueError('Build the local contact index first.')
        a, b = int(pre) - ROOT_BASE, int(post) - ROOT_BASE
        k = bucket(a,b)
        expected = self.manifest['counts'][k]
        if not expected:
            return []
        data = (self.destination/f'{k:04d}.bin').read_bytes()
        if len(data) != RECORD.size * expected:
            raise ValueError('Incomplete contact bucket. Rebuild in a new cache directory.')
        return [[*[v / 1000 for v in record[2:11]],record[11],self.manifest['regions'][record[12]]]
                for record in RECORD.iter_unpack(data) if record[0] == a and record[1] == b]
