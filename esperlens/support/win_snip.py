"""Windows snipping overlay. No clipboard polling, input hooks or disk captures."""
import ctypes as C
from ctypes import wintypes as W
import time

from pixels import png_crop, region, rgb_from_bgra


def bind(lib, name, result, *arguments):
    f = getattr(lib, name)
    f.argtypes, f.restype = arguments, result
    return f


user = C.WinDLL("user32", use_last_error=True)
gdi = C.WinDLL("gdi32", use_last_error=True)
P, I, B, U = C.c_void_p, C.c_int, W.BOOL, W.UINT
get_dc = bind(user,"GetDC",P,P)
release_dc = bind(user,"ReleaseDC",I,P,P)
create_dc = bind(gdi,"CreateCompatibleDC",P,P)
delete_dc = bind(gdi,"DeleteDC",B,P)
create_bitmap = bind(gdi,"CreateCompatibleBitmap",P,P,I,I)
select_object = bind(gdi,"SelectObject",P,P,P)
delete_object = bind(gdi,"DeleteObject",B,P)
blit = bind(gdi,"BitBlt",B,P,I,I,I,I,P,I,I,W.DWORD)
get_bits = bind(gdi,"GetDIBits",I,P,P,U,U,P,P,U)
get_metric = bind(user,"GetSystemMetrics",I,I)
wtitle = bind(user,"GetWindowTextW",I,P,W.LPWSTR,I)
visible = bind(user,"IsWindowVisible",B,P)
show = bind(user,"ShowWindow",B,P,I)
foreground = bind(user,"SetForegroundWindow",B,P)
get_foreground = bind(user,"GetForegroundWindow",P)
minimized = bind(user,"IsIconic",B,P)
position = bind(user,"SetWindowPos",B,P,P,I,I,I,I,U)
ancestor = bind(user,"GetAncestor",P,P,U)
get_cursor = bind(user,"GetCursorPos",B,C.POINTER(W.POINT))
register = bind(user,"RegisterHotKey",B,P,I,U,U)
unregister = bind(user,"UnregisterHotKey",B,P,I)
peek = bind(user,"PeekMessageW",B,C.POINTER(W.MSG),P,U,U,U)
WindowProc = C.WINFUNCTYPE(B,P,W.LPARAM)
enumerate_windows = bind(user,"EnumWindows",B,WindowProc,W.LPARAM)


def setup_dpi():
    try:
        if bind(user,"SetProcessDpiAwarenessContext",B,P)(-4):
            return
    except (AttributeError, OSError):
        pass
    try:
        if C.windll.shcore.SetProcessDpiAwareness(2)==0:
            return
    except (AttributeError, OSError):
        pass
    user.SetProcessDPIAware()


def shortcut():
    # MOD_CONTROL | MOD_ALT | MOD_NOREPEAT
    for key in ('X', 'L'):
        if register(None, 273, 0x4003, ord(key)):
            return 'Ctrl + Alt + '+key
    return ''


def pressed():
    msg = W.MSG()
    found = False
    while peek(C.byref(msg), None, 0x312, 0x312, 1):
        found |= msg.wParam == 273
    return found


def remove_shortcut():
    unregister(None, 273)


def find_app(title):
    matches = []

    @WindowProc
    def cb(hwnd, _):
        if visible(hwnd):
            text = C.create_unicode_buffer(512)
            wtitle(hwnd, text, len(text))
            if title in text.value:
                matches.append(hwnd)
                return False
        return True

    enumerate_windows(cb, 0)
    return matches[0] if matches else None


def restore(hwnd):
    if hwnd:
        if minimized(hwnd):
            show(hwnd, 9)
        foreground(hwnd)


def freeze():
    left, top, w, h = (get_metric(i) for i in (76, 77, 78, 79))
    if w < 1 or h < 1 or w*h > 48000000:
        raise ValueError('Desktop is too large for the overlay.')
    screen = get_dc(None)
    memory = bitmap = old = None
    try:
        if not screen:
            raise OSError('Could not open display.')
        memory = create_dc(screen)
        bitmap = create_bitmap(screen,w,h)
        if not memory or not bitmap:
            raise OSError('Could not allocate capture.')
        old = select_object(memory,bitmap)
        if not old:
            raise OSError('Could not select bitmap.')
        if not blit(memory,0,0,w,h,screen,left,top,0x40CC0020):
            raise OSError('Screen capture failed.')
        select_object(memory,old)
        old = None
        # A negative height in BITMAPINFOHEADER requests top-down rows.
        header = (C.c_int32*11)()
        header[0],header[1],header[2],header[3] = 40,w,-h,(32<<16)|1
        buffer = C.create_string_buffer(w*h*4)
        if get_bits(memory,bitmap,0,h,buffer,C.byref(header),0)!=h:
            raise OSError('Could not read the captured pixels.')
        return left,top,w,h,rgb_from_bgra(buffer.raw)
    finally:
        if old:
            select_object(memory,old)
        if bitmap:
            delete_object(bitmap)
        if memory:
            delete_dc(memory)
        if screen:
            release_dc(None,screen)


def capture(title):
    import tkinter as tk
    app = find_app(title)
    prior = get_foreground()
    was_front = app and prior == app
    if was_front:
        show(app, 6)
        time.sleep(.19)
    root = None
    result = None
    try:
        left,top,w,h,rgb = freeze()
        root = tk.Tk()
        root.withdraw()
        root.title("Select an area")
        root.overrideredirect(True)
        root.attributes('-topmost',True)
        root.geometry(f'{w}x{h}+0+0')
        canvas = tk.Canvas(root,width=w,height=h,borderwidth=0,highlightthickness=0,
                           cursor='crosshair',background='#191725')
        canvas.pack(fill='both',expand=True)
        def image(data):
            return tk.PhotoImage(master=root,data=f'P6\n{w} {h}\n255\n'.encode('ascii')+data,format='PPM')
        original = image(rgb)
        dim = image(rgb.translate(bytes(int(a*.55) for a in range(256))))
        layer = canvas.create_image(0,0,image=dim,anchor='nw')
        focus = tk.PhotoImage(master=root,width=1,height=1)
        inner = canvas.create_image(0,0,image=focus,anchor='nw',state='hidden')
        edge = canvas.create_rectangle(0,0,0,0,outline='#B596FF',width=3,state='hidden')
        stroke = canvas.create_rectangle(0,0,0,0,outline='#FFFFFF',width=1,state='hidden')
        cursor = W.POINT()
        get_cursor(C.byref(cursor))
        cx,cy = max(170,min(w-170,cursor.x-left)),max(52,min(h-30,cursor.y-top-52))
        label = canvas.create_text(cx,cy,text='Drag over text     •     Esc to cancel',
                                   fill='#F5F2FF',font=('Segoe UI',11,'bold'))
        bounds = canvas.bbox(label)
        plate = canvas.create_rectangle(bounds[0]-14,bounds[1]-8,bounds[2]+14,bounds[3]+8,
                                        fill='#241F33',outline='#A482FF',width=1)
        canvas.tag_lower(plate,label)
        start = None
        rect = None

        def down(event):
            nonlocal start
            start = (event.x,event.y)
            canvas.itemconfigure(plate,state='hidden')
            canvas.itemconfigure(label,state='hidden')

        def drag(event):
            nonlocal rect
            if start is None:
                return
            rect = region(start,(event.x,event.y),w,h)
            x,y,bw,bh = rect
            if min(bw,bh) < 1:
                return
            # Copy just the selected rectangle, keeping the frozen screen intact.
            focus.tk.call(str(focus),'copy',str(original),'-from',x,y,x+bw,y+bh,
                          '-to',0,0,'-shrink')
            canvas.coords(inner,x,y)
            canvas.itemconfigure(inner,state='normal')
            for item in (edge,stroke):
                canvas.coords(item,x-1,y-1,x+bw,y+bh)
                canvas.itemconfigure(item,state='normal')
            tx = max(65,min(w-65,x+bw-55))
            ty = y-22 if y>44 else min(h-22,y+bh+22)
            canvas.coords(label,tx,ty)
            canvas.itemconfigure(label,text=f'{bw} × {bh}',state='normal')
            a,b,c,d = canvas.bbox(label)
            canvas.coords(plate,a-9,b-5,c+9,d+5)
            canvas.itemconfigure(plate,state='normal')

        def release(event):
            nonlocal result
            if start is None:
                return
            off = region(start,(event.x,event.y),w,h)
            if off[2]>=5 and off[3]>=4:
                result=off
            root.quit()

        canvas.bind('<ButtonPress-1>',down)
        canvas.bind('<B1-Motion>',drag)
        canvas.bind('<ButtonRelease-1>',release)
        root.bind('<Escape>',lambda event:root.quit())
        root.bind('<Button-3>',lambda event:root.quit())
        root.protocol('WM_DELETE_WINDOW',root.quit)
        root.after(120000,root.quit)
        root.update_idletasks()
        root.deiconify()
        root.update_idletasks()
        hwnd=ancestor(root.winfo_id(),2) or root.winfo_id()
        position(hwnd,-1,left,top,w,h,0x40)
        foreground(hwnd)
        root.focus_force()
        root.mainloop()
        root.withdraw()
        if result is None:
            return None
        return png_crop(rgb,w,result)
    finally:
        if root is not None:
            try:
                root.destroy()
            except tk.TclError:
                pass
        if result or was_front:
            restore(app)
        elif prior:
            foreground(prior)

