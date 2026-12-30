"""Esper Lens desktop: existing offline UI and capture engine in one native window."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import urllib.request
import urllib.error

ROOT=Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT/'support'))
from app import Session, LocalServer

def install_dir():
    return Path(sys.executable).resolve().parent if getattr(sys,'frozen',False) else ROOT

class RapidChild:
    """Independent optional engine. In-memory PNG via pipe; no idle model process."""
    def __init__(self, base):
        self.python=base/'support'/'engine'/'Scripts'/'python.exe'
        self.script=base/'support'/'second_reader.py'
        self.enabled=(base/'support'/'engine'/'esper-ready').is_file() and self.python.is_file() and self.script.is_file()
        self.lock=threading.Lock()
        self.process_lock=threading.Lock()
        self.process=None
        self.closed=False

    def read(self,data,mode):
        if not self.enabled:
            raise RuntimeError('Optional reader not configured')
        # Decline overlapping OCR rather than accumulating heavy subprocesses.
        if not self.lock.acquire(blocking=False):
            raise RuntimeError('Optional reader is busy')
        try:
            with self.process_lock:
                if self.closed:
                    raise RuntimeError('App closed')
                p=subprocess.Popen([str(self.python),'-E','-s',str(self.script),'read',mode],
                    stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW,cwd=str(self.script.parent))
                self.process=p
            try:
                out,_=p.communicate(data,timeout=48)
                if p.returncode!=0:
                    raise RuntimeError('Optional reader failed')
                result=json.loads(out)
                if not isinstance(result.get('text'),str) or not isinstance(result.get('conf'),(int,float)):
                    raise ValueError('Invalid OCR result')
                return result
            except subprocess.TimeoutExpired:
                p.kill()
                p.communicate()
                raise
            finally:
                with self.process_lock:
                    self.process=None
        finally:
            self.lock.release()

    def close(self):
        with self.process_lock:
            self.closed=True
            if self.process is not None and self.process.poll() is None:
                try:self.process.terminate()
                except OSError:pass

def capture_worker(ready,attached,holder,stop):
    import win_snip
    shortcut=''
    try:
        shortcut=win_snip.shortcut()
        ready.put((shortcut,None))
        while not attached.wait(.1):
            if stop.is_set():return
        session=holder['session']
        while not stop.is_set():
            hot=win_snip.pressed()
            if (hot or session.snip.is_set()) and session.ready:
                session.snip.clear()
                session.snipping=True
                try:
                    crop=win_snip.capture(session.title)
                    if crop and not stop.is_set():session.offer(crop)
                except Exception:
                    session.offer({'error':'Screen capture unavailable. Use Win + Shift + S, then paste the snip here.'})
                    win_snip.restore(win_snip.find_app(session.title))
                finally:
                    session.snipping=False
            stop.wait(.08)
    except Exception as exc:
        try:ready.put_nowait(('',str(exc)))
        except queue.Full:pass
    finally:
        if shortcut:win_snip.remove_shortcut()

def single_instance():
    kernel=ctypes.WinDLL('kernel32',use_last_error=True)
    create=kernel.CreateMutexW
    create.argtypes=[ctypes.c_void_p,wintypes.BOOL,wintypes.LPCWSTR]
    create.restype=wintypes.HANDLE
    close=kernel.CloseHandle
    close.argtypes=[wintypes.HANDLE]
    close.restype=wintypes.BOOL
    handle=create(None,False,'Local\\EsperLensDesktop')
    error=ctypes.get_last_error()
    if not handle:raise ctypes.WinError(error)
    if error==183:
        close(handle)
        import win_snip
        win_snip.restore(win_snip.find_app('Esper Lens - '))
        return None,None
    return handle,close

def run():
    import win_snip
    win_snip.setup_dpi()
    handle,release=single_instance()
    if not handle:return
    stop=threading.Event()
    attached=threading.Event()
    ready=queue.Queue(1)
    holder={}
    rapid=RapidChild(install_dir())
    worker=threading.Thread(target=capture_worker,args=(ready,attached,holder,stop),daemon=True)
    server=None
    serving=None
    try:
        worker.start()
        shortcut,error=ready.get(timeout=10)
        if error:raise RuntimeError(error)
        session=Session(shortcut,rapid.enabled,rapid.read)
        holder['session']=session
        attached.set()
        server=LocalServer(session)
        serving=threading.Thread(target=server.serve_forever,daemon=True)
        serving.start()

        import webview
        webview.settings['ALLOW_DOWNLOADS']=True
        webview.settings['ALLOW_FILE_URLS']=False
        webview.settings['OPEN_EXTERNAL_LINKS_IN_BROWSER']=True
        window=webview.create_window(session.title,server.url,width=810,height=755,min_size=(340,440),
            background_color='#191725')
        # No custom JS API, no filesystem access, no external browser process.
        webview.start(gui='edgechromium',debug=False,private_mode=True)
    finally:
        stop.set()
        attached.set()
        rapid.close()
        if server is not None:
            session.closing=True
            session.offer({'error':'Esper Lens closed.'})
            if serving is not None:server.shutdown()
            server.server_close()
        worker.join(timeout=.5)
        release(handle)

def self_test():
    # Exercised by the Windows runner for the compiled executable, not a GUI test.
    import webview
    import tkinter
    import win_snip
    from pixels import region, png_crop
    assert region((1,1),(3,3),4,4)==(1,1,2,2)
    assert png_crop(bytes([255,0,0]*4),2,(0,0,2,2)).startswith(b'\x89PNG')
    s=Session('Ctrl + Alt + X')
    server=LocalServer(s)
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        with urllib.request.urlopen(server.url,timeout=5) as r:
            page=r.read()
            assert b'const desktop=' in page and s.token.encode() in page
        try:
            urllib.request.urlopen(server.url+'capture',data=b'',timeout=5)
            raise AssertionError('unauthenticated capture accepted')
        except urllib.error.HTTPError as exc:
            assert exc.code==404
        req=urllib.request.Request(server.url+'capture',data=b'',headers={'X-Esper-Session':s.token})
        with urllib.request.urlopen(req,timeout=5) as r:
            assert r.status==204 and s.snip.is_set()
    finally:
        server.shutdown()
        server.server_close()

if __name__=='__main__':
    if sys.stdout is None:sys.stdout=open(os.devnull,'w',encoding='utf-8')
    if sys.stderr is None:sys.stderr=open(os.devnull,'w',encoding='utf-8')
    if '--self-test' in sys.argv:
        try:self_test()
        except Exception:sys.exit(1)
        sys.exit(0)
    try:run()
    except Exception as exc:
        ctypes.windll.user32.MessageBoxW(None,'Esper Lens could not start. Make sure Microsoft Edge WebView2 is installed.\n\n'+str(exc)[:350],'Esper Lens',0x30)
        sys.exit(1)
