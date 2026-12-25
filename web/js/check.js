/* If the editor can't start, this says so. It is written for very old web engines, which stop at the first word they don't know. */
(function () {
  var last = '', root = document.documentElement;
  function tell() {
    if (/(^| )ready( |$)/.test(root.className) || document.querySelector('.sorry')) return;
    var droid = /Android/.test(navigator.userAgent), box = document.createElement('div'), text = ['VideoPro could not start', location.protocol === 'http:' && !/^(localhost|127\.|\[::1\])/.test(location.hostname) ? 'Its address has to begin with https. Ask whoever runs this server to switch it on.' : droid ? 'The web engine of this phone may be too old. Open the Play Store, update “Android System WebView” and “Chrome”, then open VideoPro again.' : /^https?:\/\/videopro\.example/.test(location.href) ? 'The web engine of this PC may be too old. Install the latest Windows updates, then open VideoPro again.' : 'This browser may be too old. Update Google Chrome or Microsoft Edge, then open VideoPro again.', last];
    box.className = 'sorry';
    for (var i = 0; i < 3; i++) { var e = document.createElement(i ? 'p' : 'h1'); e.textContent = text[i]; box.appendChild(e); }
    var a = document.getElementById('app'); a.innerHTML = ''; a.appendChild(box);
  }
  window.addEventListener('error', function (e) { if (e.message) last = e.message; setTimeout(tell, 4000); }, true);
  setTimeout(tell, 30000);
})();
