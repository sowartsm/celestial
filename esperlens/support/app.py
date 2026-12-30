"""Esper Lens. Serve the bundled UI on loopback and manage the Windows hotkey."""
import json
import os
from pathlib import Path
import queue
import secrets
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
HTML = Path(getattr(sys, '_MEIPASS', ROOT))/'EsperLens.html'


class Session:
    def __init__(self, hotkey, rapid=False, rapid_reader=None):
        self.title = 'Esper Lens - '+secrets.token_hex(3).upper()
        self.base = '/'+secrets.token_urlsafe(28)+'/'
        self.token = secrets.token_urlsafe(32)
        cfg = {"title":self.title,"hotkey":hotkey,"token":self.token,"rapid":rapid}
        template=HTML.read_bytes()
        if template.count(b'const desktop=null;')!=1:
            raise ValueError('Please extract all the files together.')
        self.page=template.replace(b'const desktop=null;',b'const desktop='+json.dumps(cfg).encode('ascii')+b';',1)
        self.rapid=rapid
        self.rapid_reader=rapid_reader
        self.shots=queue.Queue(2)
        self.snip=threading.Event()
        self.last_seen=time.monotonic()
        self.snipping=False
        self.closing=False
        self.ready=False
        self.close_after=None

    def offer(self,item):
        try:
            self.shots.put_nowait(item)
        except queue.Full:
            try:
                self.shots.get_nowait()
            except queue.Empty:
                pass
            self.shots.put_nowait(item)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(25)

    def send_bytes(self,code,data=b'',kind='text/plain; charset=utf-8'):
        try:
            self.send_response(code)
            self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(data)))
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('X-Frame-Options','DENY')
            self.send_header('Cross-Origin-Resource-Policy','same-origin')
            self.send_header('Content-Security-Policy',"frame-ancestors 'none'")
            self.end_headers()
            if data:
                self.wfile.write(data)
        except OSError:
            pass

    def allowed(self, page=False):
        s=self.server.state
        if self.client_address[0]!='127.0.0.1' or self.headers.get('Host')!=self.server.local_host:
            return False
        if self.headers.get('Origin') not in (None, 'http://'+self.server.local_host):
            return False
        if self.headers.get('Sec-Fetch-Site','none') not in ('none','same-origin'):
            return False
        return page or secrets.compare_digest(self.headers.get('X-Esper-Session','').encode('utf-8'),s.token.encode('ascii'))

    def do_GET(self):
        s=self.server.state
        if self.path==s.base and self.allowed(page=True):
            s.close_after=None
            s.last_seen=time.monotonic()
            return self.send_bytes(200,s.page,'text/html; charset=utf-8')
        if self.path!=s.base+'events' or not self.allowed():
            return self.send_bytes(404)
        if s.closing:
            return self.send_bytes(410)
        s.ready=True
        s.last_seen=time.monotonic()
        try:
            msg=s.shots.get(timeout=12)
        except queue.Empty:
            return self.send_bytes(204)
        if isinstance(msg,bytes):
            return self.send_bytes(200,msg,'image/png')
        self.send_bytes(200,json.dumps(msg).encode('utf-8'),'application/json')

    def do_POST(self):
        s=self.server.state
        if not self.allowed():
            return self.send_bytes(404)
        if self.path==s.base+'close':
            s.close_after=time.monotonic()+2.5
            return self.send_bytes(204)
        if self.path==s.base+'capture':
            s.last_seen=time.monotonic()
            if not s.snipping:
                s.snip.set()
            return self.send_bytes(204)
        prefix=s.base+'recognize/'
        if s.rapid and self.path.startswith(prefix):
            mode=self.path[len(prefix):]
            if mode not in {'text','line','uid','number'}:
                return self.send_bytes(404)
            if self.headers.get('Content-Type','').split(';')[0]!='image/png':
                return self.send_bytes(415)
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 24<=length<=19000000:
                    return self.send_bytes(413)
                data=self.rfile.read(length)
                if len(data)!=length:
                    return self.send_bytes(400)
                if s.rapid_reader is not None:
                    result=s.rapid_reader(data,mode)
                else:
                    from second_reader import recognize
                    result=recognize(data,mode)
                return self.send_bytes(200,json.dumps(result).encode('utf-8'),'application/json')
            except Exception:
                return self.send_bytes(503)
        self.send_bytes(404)


class LocalServer(ThreadingHTTPServer):
    daemon_threads=True
    allow_reuse_address=False

    def __init__(self, session):
        super().__init__(('127.0.0.1',0),Handler)
        self.state=session
        self.local_host='127.0.0.1:'+str(self.server_address[1])
        self.url='http://'+self.local_host+session.base


def open_window(url):
    # Use Edge or Chrome's normal standalone window. No extension or new profile.
    from webbrowser import open_new
    for rel in ('Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'):
        for key in ('ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA'):
            prefix=os.environ.get(key)
            if not prefix:
                continue
            exe=Path(prefix)/rel
            if exe.is_file():
                try:
                    subprocess.Popen([str(exe),'--app='+url,'--window-size=810,755'],cwd=str(ROOT))
                    return
                except OSError:
                    pass
    if not open_new(url):
        raise RuntimeError('Open EsperLens.html in your browser.')


def run():
    if sys.stdout is None:
        sys.stdout=open(os.devnull,'w',encoding='utf-8')
    if sys.stderr is None:
        sys.stderr=open(os.devnull,'w',encoding='utf-8')
    import win_snip
    win_snip.setup_dpi()
    shortcut=win_snip.shortcut()
    session=Session(shortcut,(Path(sys.prefix)/'esper-ready').is_file())
    server=LocalServer(session)
    thread=threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        open_window(server.url)
        next_check=time.monotonic()+5
        app_visible=False
        while True:
            now=time.monotonic()
            if session.close_after and now>=session.close_after:
                break
            if now-session.last_seen>125 and not app_visible:
                break
            if now>next_check:
                next_check=now+2.0
                app_visible=bool(win_snip.find_app(session.title))
            hot=win_snip.pressed()
            if (hot or session.snip.is_set()) and session.ready and not session.close_after:
                session.snip.clear()
                session.snipping=True
                try:
                    crop=win_snip.capture(session.title)
                    if crop:
                        session.offer(crop)
                    crop=None
                except Exception:
                    session.offer({'error':'Screen capture unavailable. Use Win + Shift + S, then paste the snip here.'})
                    win_snip.restore(win_snip.find_app(session.title))
                finally:
                    session.snipping=False
                    session.last_seen=time.monotonic()
            time.sleep(.035)
    finally:
        session.closing=True
        if shortcut:
            win_snip.remove_shortcut()
        server.shutdown()
        server.server_close()


def launch():
    # Spawn with pythonw to avoid leaving a command prompt open.
    base=Path(sys.executable).parent
    detached=base/'pythonw.exe'
    if not detached.exists():
        detached=Path(sys.executable)
    subprocess.Popen([str(detached),'-E','-s',str(Path(__file__).resolve()),'run'],
                     creationflags=subprocess.CREATE_NO_WINDOW,cwd=str(ROOT))


if __name__=='__main__':
    if sys.platform!='win32':
        print('Open EsperLens.html directly for the browser edition.')
        sys.exit(1)
    if 'launch' in sys.argv:
        launch()
    else:
        try:
            run()
        except Exception as exc:
            import ctypes
            ctypes.windll.user32.MessageBoxW(None,'The Windows helper could not start. Opening the browser edition.\n\n'+str(exc)[:280], 'Esper Lens',0x30)
            os.startfile(str(HTML))

