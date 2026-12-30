"""Optional additional local OCR engine. Setup uses a generated test card."""
import threading
import math
import struct
import sys
from pathlib import Path

_lock = threading.Lock()
_model = None


def _get_model():
    global _model
    if _model is None:
        from rapidocr import RapidOCR
        _model = RapidOCR()
    return _model


def _format(result):
    raw = getattr(result, 'txts', None)
    if raw is None or not len(raw):
        return {"text":"", "conf":0}
    parts=[]
    for item in raw:
        s = str(item[0] if isinstance(item,(tuple,list)) and item else item).strip()
        if s:
            parts.append(s)
    confs=getattr(result,'scores',None)
    if confs is None:
        confs=[]
    elif isinstance(confs,(float,int)):
        confs=[confs]
    numbers=[float(score) for score in confs if math.isfinite(float(score))]
    return {"text":'\n'.join(parts),"conf":round(100*sum(numbers)/len(numbers)) if numbers else 0}


def recognize(data,mode):
    if len(data)<24 or not data.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError("Expected a PNG")
    width,height = struct.unpack('>II',data[16:24])
    if not (0 < width <= 3100 and 0 < height <= 3100 and width*height<=4400000):
        raise ValueError("Image outside the allowed size")
    with _lock:
        import cv2
        import numpy as np
        img = cv2.imdecode(np.frombuffer(data,dtype=np.uint8),cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError('Unreadable pixels')
        if height<60 and width<1700:
            scale=min(3.,70./height,2400./width)
            img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        take_line = mode=='line' or (mode in ('uid','number') and width>3*height)
        result = _get_model()(img, use_det=not take_line, use_cls=False,use_rec=True)
        return _format(result)


def prepare():
    import cv2
    import numpy as np
    # Trigger actual recognition and model preparation without using personal images.
    card = np.full((165,620,3), 255, dtype=np.uint8)
    for y,s in [(62,"Esper Lens"),(128,"823456789")]:
        cv2.putText(card,s,(28,y),cv2.FONT_HERSHEY_SIMPLEX,1.6,(20,20,20),3,cv2.LINE_AA)
    for region,mode in ((card,'text'),(card[75:155],'line')):
        result=recognize(cv2.imencode(".png",region)[1].tobytes(),mode)
        if not result["text"]:
            raise RuntimeError('The sample could not be read.')
        print('Recognized sample:', result["text"].replace('\n',' / '))
    (Path(sys.prefix)/'esper-ready').write_text('1',encoding='ascii')


if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='read':
        import contextlib
        import json
        mode=sys.argv[2]
        if mode not in {'text','line','uid','number'}:
            raise ValueError('Invalid reading mode')
        data=sys.stdin.buffer.read(19000001)
        if len(data)>19000000:
            raise ValueError('Image too large')
        with contextlib.redirect_stdout(sys.stderr):
            result=recognize(data,mode)
        sys.stdout.write(json.dumps(result))
    else:
        prepare()

