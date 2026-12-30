Esper Lens  1.0
Snip a region, check the text, copy it.

QUICK START ON WINDOWS

1. Choose Extract All. Keep the support folder next to Start.cmd.
2. Double-click Start.cmd. Leave the small Esper Lens window open.
3. In any app, press Ctrl + Alt + X and drag over the text. Release to read.
4. Check the result against the picture. Edit it and press Ctrl + Enter to copy.

If the shortcut is already taken, look at New snip. It may show Ctrl + Alt + L.
You can also click New snip. Escape or right-click cancels the Windows overlay.

This edition uses your existing Python 3 installation, including Tk, and opens
the interface in Edge or Chrome. The built-in reader needs no pip packages.
Use a current 64-bit Windows Python installation, preferably 3.11 through 3.14.
If the helper cannot start, use the standalone file described below.

BROWSER EDITION

Double-click EsperLens.html in a current desktop version of Edge or Chrome.
No installation or account is required. Click Try a sample to check the reader.
The letter S on New snip is a shortcut while this page has focus.

For a screenshot, press Win + Shift + S. Drag over text, return to Esper Lens,
and press Ctrl + V. You can also open or drop an image. New snip uses the
browser's screen picker when available. Pick a window or screen, then drag
over the frozen image. Capture stops after the first frame.

TIPS FOR ACCURACY

Text         Preserves recognized line breaks.
One line     Use for player names, captions and short labels.
UID          Finds whole 9 or 10 digit groups. Check the digits yourself.
Numbers      Returns groups of digits only. Use Text for prices and dates.

Leave a small margin around letters. Avoid including unrelated buttons and
icons. For games, try borderless windowed mode if a snip comes out black.
Use a screen at native resolution and pause videos on a sharp frame.

Click the picture to enlarge it. Scroll to zoom or use the + and - buttons.
Hold Space and drag to pan. Drag a new box to read only that area. Restore
returns to the first image for the current snip. A Windows hotkey snip
retains only the selected area.

Read again tries more filters, including high contrast and an alternate
layout. Open Reading details or Compare readings to inspect alternatives.
Select an alternative to use it. Amber terms are worth checking. Agreement
between passes is a useful clue but the same mistake can repeat. Check names,
punctuation, lookalike characters and important numbers against the picture.

Ctrl + O opens an image. Ctrl + V pastes an image or pastes plain text into
the editor when focused. Ctrl + Enter copies the entire result. You can
select a smaller piece and press Ctrl + C. The download icon saves UTF-8 text.

LANGUAGES AND THE OPTIONAL SECOND READER

English and digits work immediately. For other languages, open Settings,
expand Privacy and languages and follow the link to Tesseract's repository.
Choose the language file and download the raw file. Examples include
chi_sim.traineddata, jpn.traineddata, kor.traineddata, hin.traineddata,
ben.traineddata and rus.traineddata. In Settings click Load .traineddata.
The extra file stays active with English until the window closes. Only use
trusted files. Small symbols, handwriting and decorative names may be missed.

For another independent reading, close the app and run Add-RapidOCR.cmd.
This optional setup needs internet and downloads third-party packages and
models. It creates a separate environment under support\engine. Setup checks
the engine on a generated card. Open Start.cmd again. If the extra reader
is ready, a comparison switch appears in Settings. You can turn it off for
faster scans. The first enhanced read can take longer.

If optional setup fails, check your connection, Python version and available
storage. Some Python releases may lack compatible wheels. The built-in reader
works independently. To remove the optional packages, close the app and delete
only the generated support\engine folder. Reinstall the optional reader if
you move its environment to another directory.

PRIVACY AND LIMITS

Your snips are processed on this device. Start.cmd runs a temporary local
helper on 127.0.0.1. Keep its window open while you use the global shortcut.
The helper receives the crop for RapidOCR if enabled. The standard reader
runs in the local interface. There is no API key or paid service.

Recent snips keeps up to eight results in memory, fewer for large images.
You can disable the list under Settings. Clear list removes those entries,
and the X on the active picture closes the current snip. Closing the window
clears the session. Your system clipboard and exported files are separate.
Preferences and corrections last for this session. Edits do not train a model.

For a browser preview that blocks scripts, download the HTML first, then open
the saved file in your browser. If the global shortcut is unavailable, try
New snip or use the Win + Shift + S and Ctrl + V method.

BUILD CHECKS

The embedded OCR was exercised using generated samples. These included
light and dark backgrounds, small UI text and outlined UIDs. The Windows
overlay was checked with simulated Windows calls on a Linux build machine.
It has not been tested on your PC. Optional RapidOCR and live Windows capture
were not run in this build environment.

The source for the local helper is in support. The complete interface, worker,
English data and third-party notices are in EsperLens.html. View notices in
Settings under Privacy and languages.
