# VideoPro handoff

For whoever works on VideoPro next. `README.md` says what the app does, what it doesn't, and how to build it; this file says where it stands, how it works inside and what to watch out for. Last updated 2026-12-25.

## Where it stands

- Version 1.0.0 is on the repository's Releases page: `VideoPro-Setup.exe` and `VideoPro.apk`.
- **Version 1.1 is on the branch `fix/linux-hosting-and-bugs`, not released.** It adds hosting for Linux and browsers, backups of projects, the file list and copy and paste on the phone, and corrects about 60 mistakes that were found by reading the whole code again. The most important ones have a check in `tests\fixes.js`.
- **Windows:** all 19 test jobs passed in the real app on 2026-12-25, a few at a time, on one Windows 11 PC with Intel graphics. Installing 1.1 over 1.0.0 and removing it were tried as well. Not tried on Windows 10, or on AMD or NVIDIA graphics.
- **Android: never run on a real phone.** Only a stand-in on a PC was used.
- **Linux: never run on a Linux machine.** The package, its server and exports without AAC were tested on Windows. `nginx.conf` and `videopro.service` have not been tried at all.

## Do first

1. **Back up the Android signing key.** Versions 1.0.0 and 1.1 are signed with `%USERPROFILE%\.android\debug.keystore` of the PC that built it. Without that file nobody can make an update that installs over it. It is not in this repository and must never be.
2. **Try the Android app on a phone** (Android 10 or newer):
   - [ ] it installs and starts
   - [ ] choosing videos, photos and music
   - [ ] playing a project smoothly, with sound
   - [ ] exporting, and the video appears in the gallery
   - [ ] an export goes on while another app is in front, with its notification
   - [ ] recording a voice
   - [ ] text read aloud with the phone's voices
   - [ ] captions from speech and background removal: speed and memory
   - [ ] sharing, the back button, turning the phone
   - [ ] projects are still there after closing the app

## Set up

After cloning, run `tools\get-ai.ps1` once (see the README). To try the editor in a browser without building:

```powershell
python tools\serve.py 8770
```

Then open http://localhost:8770. The browser version can't read text aloud, and its projects are separate from those of the Windows app.

There is no Node, Gradle, Visual Studio or package manager. `windows\build.ps1` uses the C# compiler that is part of Windows, which only knows **C# 5**. `android\build.ps1` calls the Android SDK's tools directly.

## How it works

`web\` is the whole editor, as JavaScript modules without a build step. The two apps are thin shells around it: they serve `web\` from inside the package and add what a page can't do.

| Folder in `web\js\` | |
|---|---|
| `core\` | the project, everything that changes it, playing, storage, the link to the shells |
| `media\` | reading video and sound files, exact pictures, stabilizer, beats, pauses, speech to text |
| `render\` | the picture: layers, filters, effects, transitions, text, stickers (WebGL2) |
| `audio\` | mixing, voice effects, the built-in music and sounds |
| `export\` | writing MP4, GIF, sound and single pictures |
| `ui\` | screens and panels |

Every file starts with a comment that says what it is for. Good places to begin:

- `core\project.js`: the shape of a project, described at the top.
- `core\editor.js`: the only place that changes a project. It also does undo, so screens must go through it.
- `render\compositor.js`: draws one moment. Preview and export both use it, so they look the same. `audio\mixer.js` does this for sound.
- `core\host.js`: everything that differs between Windows, Android and a browser. The other side is `windows\src\MainWindow.cs` and `android\src\app\videopro\editor\MainActivity.java`. A new call has to be added on both.
- `ui\screen.js`: the two layouts, `Desk` from 960 pixels wide and `Phone` below. Both use the panels in `ui\props.js` and `ui\library.js`.

Projects live in the browser engine's database (`core\store.js`) and point to the original media files. The Windows app keeps its data in `%LOCALAPPDATA%\VideoPro`. `VideoPro.exe --data <folder>` uses another folder; the other switches are listed at the top of `windows\src\Program.cs`.

## Watch out for

- **Export hands pictures to the encoder from main memory** (NV12, `render\film.js`). Handing them over straight from the graphics card looks faster, but Intel Arc's H.264 encoder then damaged pictures. Don't "optimise" this away.
- **No network.** The Android app has no internet permission, and the page's security policy blocks outside addresses in all versions. Anything new has to be packed into the app. The policy is written out in `windows\src\Content.cs`, `android\...\Content.java`, `tools\serve.py`, `linux\serve.py` and `linux\nginx.conf`: keep the five the same.
- **Rebuild all packages after any change in `web\`.** They carry their own copy.
- **Windows makes no AAC with more than 192 kbps.** `audioConfig` in `export\exporter.js` tries less before it falls back to Opus. Without that, every M4A had Opus in it.
- **One tab for one project.** In a browser, `hold` in `core\host.js` locks a project, so that two tabs can't save over each other. Files that no project uses are only tidied away when no other tab holds one.
- **`ed.on('step')`** comes after an undo, a redo or a replaced clip. Panels are rebuilt then, because their controls may belong to things that are gone.
- **Comments at the end of a line swallow what is added after them.** The lines are long; look twice.
- **`.gitattributes` turns off line-ending conversion** because `tools\get-ai.ps1` compares files with their publishers' checksums. Leave it.
- **Transformers.js is not in the repository**, because GitHub's secret scanner takes one of its class names for an API key. If a push is blocked for that reason, the file was added by mistake.
- **`tools\get-ai.ps1` asks for the current version of the Whisper model.** If its publisher changes it, the script replaces the files here with the new ones. Run the `ai:captions` test before committing that.
- **InShot's filters, stickers and music must not be copied in.** Everything built in was made for VideoPro.

## Tests

`tests\windows.ps1` runs the checks inside the real Windows app, off the screen, so build first. Without `-Jobs` it runs all 19 jobs at once. That is heavy, and a job may run out of time on a slower PC: use fewer at a time, or a larger `-Seconds`.

| Job | Parts |
|---|---|
| `host`, `files` | what the Windows shell provides |
| `edit:` | edit, touch, play, seek, photos, loss, jobs, export, save |
| `more:` | split, exact, blend, big, turned, colours, beats, listen, german, drops, sizes, full |
| `ai:` | follow, cut, captions |
| `added:` | steady, shaky, calmer, light, pauses, split, area, sound |
| `say:` | voice, captions, script, panel |
| `keep:` | backup, opus (exports as on Linux) |
| `fixes:` | saving, files, sound, ducks, letters, chip, hands, panels, voice; one check for each mistake corrected in 1.1. `pocket` needs a window less than 960 wide, so run it in a browser |

Join parts with `+`, as in `edit:edit+touch`. `edit:play` and `more:big` measure speed, are not among the 19, and only mean something when run alone. So do the timings in `more:split`, `more:sizes` and `more:blend`: if one of them fails next to other jobs, run it alone before looking for a mistake. Reports go to `%TEMP%\videopro-tests`.

`tests\reach.js` opens every panel of the phone's layout and reports buttons that can't be reached. Run it in a browser at a width of 320 and 360 after changing the layout: start `tools\serve.py`, open `/tests/app.html` and type `(await import('/tests/reach.js')).run()` in the console. `fixes.js`, `edit.js` and the others work there too.

For the stand-in phone, run `tests\android.ps1`, open http://localhost:8771/tests/android.html in the browser's phone view, and type this in its console. The parts are files, save, around, chip and sound; the other test files work there too.

```js
console.log(await (await import('/tests/android.js')).run('files', 'save'))
```

## Make a new version

1. Change the version in all of these: `web\js\ui\about.js`, `windows\src\Program.cs` (twice), `windows\src\Setup.cs`, `windows\src\app.manifest`, `android\AndroidManifest.xml` (`versionName`, and raise `versionCode` by one).
2. Run both build scripts and `linux\build.py`, then the tests.
3. Commit, and attach the files from `dist\` to a **new** GitHub release. `dist\` itself is not committed.

## Open points

- A moved media file has to be replaced by hand.
- Desktop Linux browsers can't make AAC, so exports have Opus sound there. An own AAC encoder in `web\` would solve that.
- Play can take a moment, and much memory, when a very long clip has changed sound: the work starts at the beginning of the clip.
- Of a MOV file whose edit list has several pieces, only the beginning is honoured.
- The phone's layout doesn't show whether everything is saved; it only speaks up when saving failed.
- Imported colour tables (LUT) can't be removed again.
- The mask made of letters (`MASKS`, `text`) is unfinished and not offered.
- On a touch screen, cards from the library can't be dragged onto the timeline; a tap adds them.
- Windows: files with paths of 260 or more letters are refused with an explanation.
- Android: another app can only share one file at a time with VideoPro, except for pictures and videos.
- The Windows installer has no code-signing certificate, so Windows warns about it on other PCs.
- The Play Store needs an App Bundle, a newer target level than 34 and a proper signing key.
- A spoken text doesn't move along when only its text is moved in the timeline.
- Steadying a clip after something was made to follow in it shifts that following slightly.
- In a split screen, only the main clip takes part in a transition.
- Left out because they need further AI models or a server: removing objects, sharpening photos, face retouching, AI writing, AI voices.
