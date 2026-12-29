"""Build a lightweight drag preview from the reviewed turn pages, with matched masks."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
from PIL import Image


def pack(folder):
    # 72 original-pitch views plus two rings of 36. Masks occupy the lower half.
    size = 144
    result = Image.new('RGBA', (12*size,24*size))
    index = 0
    for row, count in enumerate((18,9,9)):
        for page in range(count):
            with Image.open(folder/f'{row}-{page}.webp') as img:
                if img.size != (1792,3584) or img.mode != 'RGBA':
                    raise ValueError('Wrong input dimensions')
                small = img.resize((size*2,size*4),Image.Resampling.BOX)
            for slot in range(4):
                x, y = (slot%2)*size, (slot//2)*size
                for panel in range(2):
                    top = y+panel*2*size
                    view = small.crop((x,top,x+size,top+size))
                    result.paste(view, ((index%12)*size,(index//12+panel*12)*size))
                index += 1
    if index != 144:
        raise ValueError('Incomplete orbit')
    result.save(folder/'drag.webp',quality=92,method=3)


folders = list(Path(sys.argv[1]).glob('*/*/0-0.webp'))
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(pack,[p.parent for p in folders]))
print('Verified drag previews',len(folders))
