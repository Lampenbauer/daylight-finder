"""Builds public/icon-d2-grid.bin: the cell centres of the native ICON-D2 grid, for the map clouds.

    pip install eccodes numpy && python scripts/icon-d2-grid.py

Only needed again if the DWD changes the grid; the app then notices the different number of cells
and shows its even veil instead of the cloud fields. Source: Deutscher Wetterdienst, CC BY 4.0.

Format: raw deflate of two blocks, latitudes and longitudes, each as little-endian int16
differences to the previous cell (the first to 0) in units of 0.002 degrees, all low bytes before
all high bytes.
"""

import pathlib
import re
import urllib.request
import zlib

import eccodes
import numpy as np

BASE = "https://opendata.dwd.de/weather/nwp/v1/m/icon-d2/p"
STEP = 0.002


def links(url: str) -> list[str]:
    html = urllib.request.urlopen(url, timeout=60).read().decode()
    return [h for h in re.findall(r'href="([^"]+)"', html) if not h.startswith("..")]


def field(name: str) -> np.ndarray:
    run = f"{BASE}/{name}/r/{links(f'{BASE}/{name}/r/')[-1]}s/"
    handle = eccodes.codes_new_from_message(urllib.request.urlopen(run + links(run)[0], timeout=60).read())
    return eccodes.codes_get_values(handle)


def pack(values: np.ndarray) -> bytes:
    units = np.round(values / STEP).astype(np.int32)
    delta = np.diff(units, prepend=0)
    assert np.abs(delta).max() < 32768
    raw = delta.astype("<i2").view(np.uint8).reshape(-1, 2)
    return raw[:, 0].tobytes() + raw[:, 1].tobytes()


lat, lon = field("CLAT"), field("CLON")
assert len(lat) == len(lon)
deflate = zlib.compressobj(9, zlib.DEFLATED, -15)
data = deflate.compress(pack(lat) + pack(lon)) + deflate.flush()
out = pathlib.Path(__file__).parent.parent / "public" / "icon-d2-grid.bin"
out.write_bytes(data)
print(f"{len(lat)} cells, {lat.min():.2f}..{lat.max():.2f} N, {lon.min():.2f}..{lon.max():.2f} E, {len(data) / 1e6:.2f} MB")
