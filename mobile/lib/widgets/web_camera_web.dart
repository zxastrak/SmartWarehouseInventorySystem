import 'dart:async';
import 'dart:js_interop';

@JS('eval')
external JSAny? _eval(String code);

int _activeWebCameras = 0;

void acquireWebCameraSlot() {
  _activeWebCameras++;
}

void releaseWebCameraSlot() {
  if (_activeWebCameras > 0) {
    _activeWebCameras--;
  }
  if (_activeWebCameras == 0) {
    stopWebMediaTracks();
    // Tangani stream getUserMedia yang baru selesai terbuka sesaat setelah widget kamera ditutup.
    Future<void>.delayed(const Duration(milliseconds: 120), stopWebMediaTracksIfIdle);
    Future<void>.delayed(const Duration(milliseconds: 450), stopWebMediaTracksIfIdle);
  }
}

void stopWebMediaTracksIfIdle() {
  if (_activeWebCameras == 0) {
    stopWebMediaTracks();
  }
}

void stopWebMediaTracks() {
  try {
    _eval(r'''
      (function() {
        function stopInRoot(root) {
          if (!root || !root.querySelectorAll) return;
          root.querySelectorAll('video').forEach(function(v) {
            if (v && v.srcObject && v.srcObject.getTracks) {
              v.srcObject.getTracks().forEach(function(t) {
                try { t.stop(); } catch(e) {}
              });
              try { v.pause(); } catch(e) {}
              v.srcObject = null;
            }
          });
          root.querySelectorAll('*').forEach(function(el) {
            if (el.shadowRoot) stopInRoot(el.shadowRoot);
          });
        }
        stopInRoot(document);
      })();
    ''');
  } catch (_) {}
}
