Esper Lens Desktop 1.1
=====================

Open EsperLens.exe. The standard offline OCR works without Python, a browser
tab, an account, or an internet connection. Microsoft Edge WebView2 is
required (included on most current Windows 10/11 PCs).

Ctrl+Alt+X (or Ctrl+Alt+L if occupied) opens the same screen snipping overlay.
All of the previous Esper Lens interface, offline OCR passes, language packs,
editable results, history, UID mode and image tools are unchanged.
The native engine keeps selected crops in RAM. The Tesseract worker releases
its model after one minute of inactivity, so the next scan may take longer.
Close the native window when done to stop the local helper.

Optional RapidOCR
-----------------
If you want the second OCR reader, choose Add-RapidOCR.cmd in this folder.
This optional installation requires Windows Python and internet to download
its dependencies/models. When configured, the extra reader appears in
Settings; each optional scan launches the model on demand and releases it
afterward, so it can take longer than the original warm engine. Basic OCR
does not require it.

The standard engine uses the same embedded EsperLens.html and Python
capture code as the original. No OCR image is sent to a remote service.
Language downloads and optional dependencies are user initiated.
The app uses a randomized, authenticated loopback service only.
The executable is unsigned; verify its provenance before running it.
Actual Windows snipping, clipboard, optional OCR and RAM use should be
verified on your PC. The Windows build checks imports, local HTTP access,
PNG cropping and that capture needs the per-session token.

The original Readme.txt contains additional OCR tips and language guidance;
its Start.cmd / browser-launch instructions apply only to the old edition.
