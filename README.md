# VideoPro

A video editor for Windows and Android that can also be hosted for Linux and any other computer with a browser. Everything is done on the device: no account, no upload, no watermark, no adverts.

## Get it

Both files are on this repository's **Releases** page. They are too large to keep in the source tree, so `dist\` only exists after a build.

| | File | How |
|---|---|---|
| Windows | `VideoPro-Setup.exe` | Open it. It installs for the current user, no administrator needed, and adds a Start menu entry. Remove it in Windows Settings, Apps. |
| Android | `VideoPro.apk` | Copy it to the phone, open it there and allow the installation. Needs Android 10 or newer with an up-to-date "Android System WebView". |

**Linux, or any computer in your network:** `python linux/build.py` makes `dist/VideoPro-Linux.tar.gz` with the editor and a small server that only needs Python 3. Unpack it, run `./videopro.sh`, and the editor opens in the browser. `linux/README.txt` explains how to open it to other computers, with the small server or with nginx.

- Browsers only allow video editing on `localhost` or over **https**, so other computers need a certificate.
- Use Google Chrome or another browser made from Chromium. On Linux these can't write AAC sound, so exports get Opus sound there, which some players and phones don't know. H.265 is often missing, and there is no reading aloud.
- The files a visitor edits stay in their browser. The server never receives them.
- This was tested on Windows with a browser that was made to behave like the ones on Linux, not on a Linux machine.

- The installer carries no paid certificate, so other PCs may show "Windows protected your PC". Choose *More info*, then *Run anyway*. Android's Play Protect may ask as well.
- Windows 11 has everything the app needs. Windows 10 needs Microsoft's WebView2 runtime, and VideoPro has not been tried there.
- **The Android app has not been run on a real phone yet.** Its screens and tools were tested on this PC in a stand-in for a phone. The parts that talk to Android itself (choosing files, saving to the gallery, the phone's voices, exporting in the background) are built and pass Android's checker, but need a first try on a phone.

## What it does

**Cutting:** split, trim, join, reverse, freeze, crop, rotate, mirror, replace, unlimited layers, snapping, markers, undo. Speed from 0.1× to 100×, speed curves, smooth slow motion. Cuts out silent pauses by itself. Cuts to the beat of the music.

**Picture:** 40 filters, 17 adjustments, 8 single colours, curves, LUT files, automatic light and colour, stabilizer with tripod mode, 75 effects, 57 transitions, 15 blend modes, masks, green screen, background removal for people, borders and shadows. Blur, pixelate or magnify one area.

**Movement:** keyframes, 25 animations in and out, 16 looping ones. Text, stickers, overlays and blurred areas can follow something in the video.

**Split screen:** 63 arrangements for 2 to 9 videos or photos.

**Text:** 28 styles, 12 moving titles, 17 letter animations, every font on the device plus your own font files. Captions made from speech, 8 caption looks with word highlighting, SRT files in and out. Text, captions or a whole script read aloud.

**Sound:** 14 music tracks and 38 sound effects made for VideoPro and free to use, 21 voice effects, noise removal, a one-tap clear voice, 5-band equaliser, fades, recording with your own words on screen, music that gets quieter during speech or repeats until the video ends.

**Stickers:** emoji, 17 shapes, 29 animated stickers, your own pictures and GIFs.

**Export:** 480p to 4K, 24 to 60 pictures a second, H.264 or H.265, also GIF, sound only (M4A, WAV) or a single picture. 11 ready-made shapes for TikTok, Reels, Shorts, YouTube, Instagram and others.

## What it does not do

- **AI features of InShot that need its servers or extra models:** removing objects, sharpening blurry photos, face retouching, writing texts, AI voices.
- InShot's own filters, stickers and music belong to InShot. VideoPro has its own, made to do the same jobs.
- Captions from speech are good in English and the big European languages, weaker in Tamil, Hindi, Arabic and others. They are not translated.
- Background removal finds people only.
- Pauses are found by loudness, so words like "um" stay.
- Reading aloud uses the voices installed on the device. More can be added in the Windows or Android settings.
- Projects stay on the device and point to the original files. A clip whose file was moved or deleted has to be given a new one ("Replace"). To keep a project, or to move it to another device, use *Save a backup* in its menu on the first screen: it puts the project and all its files into one `.videopro` file.

## For developers

One app in two shells. No packages to install, no build step for the shared part. `HANDOFF.md` has the current state, how the code works, what to watch out for and the open points.

| Folder | |
|---|---|
| `web\` | the editor itself, used by both apps |
| `windows\` | the Windows shell (C#, WebView2) |
| `android\` | the Android shell (Java, WebView) |
| `linux\` | a small server, an nginx example and the script that packs them for Linux |
| `tests\` | the checks |
| `tools\` | a small server for trying `web\` in a browser, the icon maker, and the script that fetched the AI parts |
| `dist\` | the finished apps, made by the build scripts (not in the repository) |

After cloning, run this once. It fetches Transformers.js (Hugging Face, about 0.5 MB), the one part that is not kept in the repository, checks it against the publisher's checksum and writes the copy the app uses. The other AI parts are already here, so nothing else is downloaded. Captions from speech do not work without it.

```powershell
powershell -ExecutionPolicy Bypass -File tools\get-ai.ps1
```

Build (the Android one needs a JDK 17 and the Android SDK with platform 34):

```powershell
powershell -ExecutionPolicy Bypass -File windows\build.ps1
```

```powershell
powershell -ExecutionPolicy Bypass -File android\build.ps1
```

```powershell
python linux\build.py
```

Test in the real Windows app, off the screen. A few jobs at a time keep the timings honest:

```powershell
powershell -ExecutionPolicy Bypass -File tests\windows.ps1 -Jobs "edit:edit+touch added:area+sound"
```

`tests\android.ps1` starts the stand-in phone; open `http://localhost:8771/tests/android.html` in a browser.

**Signing the Android app.** `android\build.ps1` uses the debug key in `%USERPROFILE%\.android\debug.keystore`. Keep that file: an update signed with another key can't replace the installed app. Use `-Key` and `-Alias` for a key of your own. The Play Store also asks for an App Bundle and a newer target level than 34, which this script does not make.

**Parts made by others** are listed in `web\licences.txt`: Whisper (OpenAI), ONNX Runtime Web (Microsoft), Transformers.js (Hugging Face), MediaPipe (Google).

## License

VideoPro's own code is released under the MIT License; see `LICENSE`. It comes without warranty of any kind. The parts made by others, in `web\lib\` and `web\models\`, are not covered by it: they keep the licences listed in `web\licences.txt`.
