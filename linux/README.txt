VideoPro on Linux

VideoPro is a web page that does all its work in the browser. The computer
that hosts it only hands out the page: the videos are never sent to it.
Use Google Chrome or Microsoft Edge, kept up to date. Chromium works if it
was built with H.264.


ON YOUR OWN COMPUTER

    ./videopro.sh

opens VideoPro in a window. It needs Python 3 and nothing else.


FOR OTHER COMPUTERS

Browsers only let a page work with video when it comes over https. So you
need a certificate for the name or address people will type.

With nginx (or another web server): see nginx.conf. serve.py isn't needed.

Without one:

    python3 serve.py --host 0.0.0.0 --cert fullchain.pem --key privkey.pem

Then open https://<name of this computer>:8770. To have it start by itself,
see videopro.service.

VideoPro has no accounts and no passwords. Everybody who can reach the
address can use the editor, but nobody can see what others make: projects
stay in the browser they were made in. "Save a backup" on the first screen
puts a project and its files into one file, to open it somewhere else.


WHAT IS DIFFERENT FROM THE WINDOWS AND ANDROID APPS

- Browsers on Linux can't make AAC sound, so exported videos have Opus sound.
  That plays in browsers, in VLC and on Android, but may be silent on
  iPhones, TVs and some websites. FFmpeg changes it without touching the
  picture:

      ffmpeg -i video.mp4 -c:v copy -c:a aac -b:a 192k video-aac.mp4

- H.265 can often be neither read nor made. iPhones record in it unless
  their camera is set to "Most Compatible".
- Text can't be read aloud.
- Imported files are copied into the browser's storage, so there has to be
  room for them. Clearing the browser's data for this address deletes the
  projects.
