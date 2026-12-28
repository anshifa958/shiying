"""Run with Python + Playwright/Edge after changing ui/logo.svg.

The native assets are checked in so regular builds need no extra tools.
"""
from base64 import b64decode, b64encode
from pathlib import Path
from struct import pack
from xml.etree import ElementTree as ET

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / 'android/app/src/main/res'
SVG = (ROOT / 'ui/logo.svg').read_bytes()
art = ET.fromstring(SVG)
ramps = {g.get('id'): g for g in art.findall('.//{*}linearGradient')}


def save(path, value):
    path = RES / path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(value.encode() if isinstance(value, str) else value)


def vector_path(d, fill):
    if fill.startswith('#'):
        return f'  <path android:fillColor="{fill}" android:pathData="{d}"/>'
    ramp = ramps[fill[5:-1]]
    stops = '\n'.join(
        f'     <item android:offset="{stop.get("offset","0")}" android:color="{stop.get("stop-color")}"/>'
        for stop in ramp)
    return f'''  <path android:pathData="{d}">
   <aapt:attr name="android:fillColor">
    <gradient android:type="linear"
     android:startX="{ramp.get("x1")}" android:startY="{ramp.get("y1")}"
     android:endX="{ramp.get("x2")}" android:endY="{ramp.get("y2")}">
{stops}
    </gradient>
   </aapt:attr>
  </path>'''


def android_vectors():
    # The inner 72dp of each 108dp adaptive layer corresponds to the SVG tile.
    for layer in ('background', 'foreground', 'monochrome'):
        if layer == 'background':
            paths = vector_path('M-27 -27H135V135H-27Z', 'url(#tile)')
        else:
            paths = '\n'.join(vector_path(p.get('d'), '#ffffff' if layer == 'monochrome'
                                          else p.get('fill')) for p in art.findall('{*}path'))
        save(f'drawable/launcher_{layer}.xml', f'''<vector xmlns:android="http://schemas.android.com/apk/res/android"
 xmlns:aapt="http://schemas.android.com/aapt"
 android:width="108dp" android:height="108dp" android:viewportWidth="162" android:viewportHeight="162">
 <group android:translateX="27" android:translateY="27">
{paths}
 </group>
</vector>
''')
    for api in (26, 33):
        layers = ['background', 'foreground']
        if api == 33:
            layers.append('monochrome')
        items = '\n'.join(f' <{name} android:drawable="@drawable/launcher_{name}"/>' for name in layers)
        save(f'mipmap-anydpi-v{api}/ic_launcher.xml', f'''<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
{items}
</adaptive-icon>
''')


def raster_assets():
    densities = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
    sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge')
        page = browser.new_page()
        # Rasterize each target from vector paths, never from another icon size.
        icons = page.evaluate("""async ([src, sizes]) => {
          const img = new Image()
          img.src = 'data:image/svg+xml;base64,' + src
          await img.decode()
          const result = {}
          for (const size of sizes) {
            const c = document.createElement('canvas')
            c.width = c.height = size
            const ctx = c.getContext('2d')
            ctx.drawImage(img, 0, 0, size, size)
            result[size] = {png:c.toDataURL().split(',')[1]}
            if (size >= 256) continue
            const rgba = ctx.getImageData(0,0,size,size).data
            let dib = ''
            for (let y=size-1;y>=0;y--) {
              for (let x=0;x<size;x++) {
                const i=(y*size+x)*4
                dib+=String.fromCharCode(rgba[i+2],rgba[i+1],rgba[i],rgba[i+3])
              }
            }
            result[size].dib = btoa(dib)
          }
          return result
        }""", [b64encode(SVG).decode(), sorted(set(sizes).union(densities.values()))])
        browser.close()
    for density, size in densities.items():
        save(f'mipmap-{density}/ic_launcher.png', b64decode(icons[str(size)]['png']))

    # WinForms uses 32-bit DIBs at smaller sizes. 256 is PNG in an ICO directory.
    entries = bytearray(pack('<HHH', 0, 1, len(sizes)))
    data = bytearray()
    for size in sizes:
        icon = icons[str(size)]
        if size == 256:
            payload = b64decode(icon['png'])
        else:
            pixels = b64decode(icon['dib'])
            mask = bytes(((size + 31) // 32) * 4 * size)
            header = pack('<IiiHHIIiiII', 40, size, size * 2, 1, 32, 0, len(pixels), 0, 0, 0, 0)
            payload = header + pixels + mask
        offset = 6 + 16 * len(sizes) + len(data)
        entries.extend(pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32, len(payload), offset))
        data.extend(payload)
    (ROOT / 'windows/ShiYing.ico').write_bytes(entries + data)


if __name__ == '__main__':
    android_vectors()
    raster_assets()
