"""Small in-memory image routines for the Windows capture helper."""
import struct
import zlib


def rgb_from_bgra(data):
    """A GDI DIB is blue-first and the fourth channel is unused."""
    rgb = bytearray(len(data) // 4 * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = data[2::4], data[1::4], data[0::4]
    return bytes(rgb)


def region(start, end, width, height):
    ax, ay = start
    bx, by = end
    x0, x1 = sorted((min(width, max(0, ax)), min(width, max(0, bx))))
    y0, y1 = sorted((min(height, max(0, ay)), min(height, max(0, by))))
    return x0, y0, x1-x0, y1-y0


def png_crop(rgb, screen_width, rect):
    x, y, w, h = rect
    if min(x, y) < 0 or min(w, h) < 1 or x+w > screen_width or (y+h)*screen_width*3 > len(rgb):
        raise ValueError("Selection out of range")
    def chunk(name, content):
        return struct.pack(">I", len(content)) + name + content + struct.pack(">I", zlib.crc32(name+content))
    rows = bytearray()
    for row in range(y, y+h):
        i = (row*screen_width+x)*3
        rows.append(0)
        rows.extend(rgb[i:i+w*3])
    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b'IHDR', struct.pack('>2I5B', w, h, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(rows, 2)) + chunk(b'IEND', b''))

