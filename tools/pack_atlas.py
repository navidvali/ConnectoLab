"""Convert the FAFB14.1 PLY volumes inside the FAFBseg wheel into local browser assets."""
import argparse
import base64
import io
import json
import re
import struct
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


def convert(data):
    header, body = data.split(b"end_header\n", 1)
    if b"format binary_little_endian 1.0" not in header or b"property list int int vertex_indices" not in header:
        raise ValueError("Unexpected PLY format")
    n, nf = [int(re.search(rb"element " + kind + rb" (\d+)", header)[1]) for kind in (b"vertex", b"face")]
    if len(body) != n * 12 + nf * 16 or n > 65535:
        raise ValueError("Unexpected mesh length")
    # All views use micrometres. FAFBseg's archived PLY coordinates are nanometres.
    vertices = b''.join(struct.pack('<fff', x/1000, y/1000, z/1000)
                        for x, y, z in struct.iter_unpack('<fff', body[:12*n]))
    faces = bytearray()
    for count, a, b, c in struct.iter_unpack('<4i', body[12*n:]):
        if count != 3 or min(a,b,c) < 0 or max(a,b,c) >= n:
            raise ValueError("Invalid triangle")
        faces.extend(struct.pack('<3H', a,b,c))
    return [base64.b64encode(b).decode() for b in (vertices, faces)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wheel", type=Path)
    args = parser.parse_args()
    with ZipFile(args.wheel) as wheel:
        with ZipFile(io.BytesIO(wheel.read("fafbseg/data/JFRC2NP.surf.fw.zip"))) as archive:
            meshes = {Path(k).stem: convert(archive.read(k)) for k in archive.namelist()
                      if k.endswith('.ply') and '/' not in k}
        if len(meshes) != 78:
            raise ValueError("Expected all 78 registered neuropils")
        license_name = next(n for n in wheel.namelist() if n.endswith('/licenses/LICENSE'))
        (ROOT / 'FAFBseg-LICENSE.txt').write_bytes(wheel.read(license_name))
    output = ROOT / "docs/assets/meshes.js"
    output.write_text("window.flyMeshes=" + json.dumps(meshes, separators=(',', ':')) + ";\n", encoding="utf-8")
    print(len(meshes), "meshes,", output.stat().st_size, "bytes")


if __name__ == '__main__':
    main()
