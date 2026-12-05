(function (CC) {
  'use strict';

  // Spotify playlist player (official Spotify Embed iFrame API).
  // Logged-in Spotify users hear full tracks; everyone else hears 30 s previews.
  const DEFAULT_URI = 'spotify:playlist:25LvmrcSqi2iH7SHp7uE3r';
  const API_SRC = 'https://open.spotify.com/embed/iframe-api/v1';
  const TYPES = ['playlist', 'album', 'track', 'artist', 'episode', 'show'];
  // Compact Spotify embed layout at an exact 16:9 size, matching the car's 16:9 multimedia screen
  const SCREEN_W = 270, SCREEN_H = 152;

  // CSS matrix3d mapping the rect (0,0)-(w,h) onto quad pts [TL, TR, BR, BL] (x,y pairs, CSS px)
  function quadToMatrix3d(w, h, p) {
    const x0 = p[0], y0 = p[1], x1 = p[2], y1 = p[3], x2 = p[4], y2 = p[5], x3 = p[6], y3 = p[7];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-9) return null;
    const g = (dx3 * dy2 - dx2 * dy3) / den;
    const hh = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, c = x0;
    const d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3, f = y0;
    const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, c, f, 0, 1];
    for (let i = 0; i < 16; i++) if (!isFinite(m[i])) return null;
    return 'matrix3d(' + m.map(n => +n.toFixed(6)).join(',') + ')';
  }

  // Accepts open.spotify.com links (with or without /intl-xx/ and ?si=...) or spotify:type:id URIs
  function parseSpotifyUri(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    let m = s.match(/^spotify:([a-z]+):([A-Za-z0-9]{10,40})$/);
    if (m && TYPES.indexOf(m[1]) !== -1) return 'spotify:' + m[1] + ':' + m[2];
    m = s.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?([a-z]+)\/([A-Za-z0-9]{10,40})/i);
    if (m && TYPES.indexOf(m[1].toLowerCase()) !== -1) return 'spotify:' + m[1].toLowerCase() + ':' + m[2];
    return null;
  }

  class SpotifyPlayer {
    constructor(opts) {
      this.store = opts.store;
      this.onPlay = opts.onPlay || function () {};
      this.toast = opts.toast || function () {};
      // The embed lives on the car's 3D multimedia screen: a DOM layer re-projected onto the screen every frame
      this.screenEl = document.getElementById('spotify-screen');
      this.host = document.getElementById('spotify-screen-inner');
      this.screenToggleBtn = document.getElementById('spotify-screen-btn');
      this.onScreen = true;
      this._shown = false;
      this._lastTransform = '';
      this._tmp = new THREE.Vector3();
      this._v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      this.input = document.getElementById('spotify-url');
      this.loadBtn = document.getElementById('spotify-load-btn');
      this.resetBtn = document.getElementById('spotify-reset-btn');
      this.statusEl = document.getElementById('spotify-status');
      this.controller = null;
      this.apiRequested = false;
      this.isPlaying = false;
      this.uri = parseSpotifyUri(this.store.get('spotifyUri')) || DEFAULT_URI;

      if (!this.host) return;
      if (this.input) {
        this.input.value = this.uri === DEFAULT_URI ? '' : this.uri;
        this.input.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); this.applyInput(); }
        });
      }
      if (this.loadBtn) this.loadBtn.addEventListener('click', e => { this.applyInput(); e.currentTarget.blur(); });
      if (this.resetBtn) this.resetBtn.addEventListener('click', e => { this.setUri(DEFAULT_URI, true); e.currentTarget.blur(); });

      if (this.screenToggleBtn) {
        this.screenToggleBtn.addEventListener('click', e => { this.setOnScreen(!this.onScreen); e.currentTarget.blur(); });
      }
      this._syncToggleBtn();
    }

    setStatus(text) {
      if (this.statusEl) this.statusEl.textContent = text;
    }

    ensureLoaded() {
      if (this.apiRequested || !this.host) return;
      this.apiRequested = true;
      this.setStatus('Spotify yükleniyor…');

      const prev = window.onSpotifyIframeApiReady;
      window.onSpotifyIframeApiReady = (IFrameAPI) => {
        if (typeof prev === 'function') { try { prev(IFrameAPI); } catch (e) {} }
        const el = document.createElement('div');
        this.host.appendChild(el);
        IFrameAPI.createController(el, { uri: this.uri, width: SCREEN_W, height: SCREEN_H }, (ctrl) => {
          this.controller = ctrl;
          this.setStatus('Ekrandaki ▶ tuşuna bas. Giriş yapmadıysan şarkılar 30 sn önizleme çalar.');
          ctrl.addListener('playback_update', (e) => {
            const d = e && e.data;
            if (!d) return;
            const playing = !d.isPaused && !d.isBuffering;
            if (playing && !this.isPlaying) {
              this.setOnScreen(true);
              this.onPlay();
            }
            this.isPlaying = playing;
          });
        });
      };

      const s = document.createElement('script');
      s.src = API_SRC;
      s.async = true;
      s.onerror = () => {
        this.apiRequested = false;
        this.setStatus('Spotify yüklenemedi. İnternet bağlantını kontrol edip menüyü tekrar aç.');
      };
      document.head.appendChild(s);
    }

    setOnScreen(on) {
      this.onScreen = !!on;
      this._syncToggleBtn();
    }

    _syncToggleBtn() {
      if (!this.screenToggleBtn) return;
      this.screenToggleBtn.textContent = this.onScreen ? '🖥️ Ekranda: Spotify' : '🖥️ Ekranda: Kaset';
      this.screenToggleBtn.classList.toggle('active', this.onScreen);
    }

    // Pin the embed onto the 3D screen: project the plane's 4 corners and build a CSS homography (matrix3d)
    updateScreen(camera, screenMesh, visible) {
      if (!this.screenEl) return;
      let show = !!(visible && this.onScreen && screenMesh && this.apiRequested);
      if (show) {
        const hw = 0.136, hh = 0.0765; // half size of the 16:9 screen plane (0.272 x 0.153)
        const v = this._v;
        v[0].set(-hw, hh, 0); v[1].set(hw, hh, 0); v[2].set(hw, -hh, 0); v[3].set(-hw, -hh, 0);
        const W = window.innerWidth, H = window.innerHeight;
        const pts = [];
        for (let i = 0; i < 4; i++) {
          v[i].applyMatrix4(screenMesh.matrixWorld);
          // Behind the camera -> hide (projection would flip)
          const camSpaceZ = this._tmp.copy(v[i]).applyMatrix4(camera.matrixWorldInverse).z;
          if (camSpaceZ > -camera.near) { show = false; break; }
          v[i].project(camera);
          pts.push((v[i].x * 0.5 + 0.5) * W, (-v[i].y * 0.5 + 0.5) * H);
        }
        if (show) {
          // Facing away (back side of the screen) -> hide
          const cross = (pts[2] - pts[0]) * (pts[7] - pts[1]) - (pts[3] - pts[1]) * (pts[6] - pts[0]);
          if (cross <= 0) show = false;
        }
        if (show) {
          const t = quadToMatrix3d(SCREEN_W, SCREEN_H, pts);
          if (t && t !== this._lastTransform) {
            this.screenEl.style.transform = t;
            this._lastTransform = t;
          }
          if (!t) show = false;
        }
      }
      if (show !== this._shown) {
        this._shown = show;
        this.screenEl.classList.toggle('on', show);
      }
    }

    applyInput() {
      const raw = this.input ? this.input.value : '';
      if (!raw.trim()) { this.setUri(DEFAULT_URI, true); return; }
      const uri = parseSpotifyUri(raw);
      if (!uri) {
        this.toast('⚠️ Geçerli bir Spotify linki değil');
        this.setStatus('Örnek: https://open.spotify.com/playlist/…');
        return;
      }
      this.setUri(uri, false);
    }

    setUri(uri, isDefault) {
      this.uri = uri;
      this.store.set('spotifyUri', isDefault ? '' : uri);
      if (this.input) this.input.value = isDefault ? '' : uri;
      if (this.controller) {
        this.controller.loadUri(uri);
      } else {
        this.ensureLoaded();
      }
      this.toast(isDefault ? '📻 Varsayılan Spotify listesi yüklendi' : '📻 Spotify listesi yüklendi');
    }

    // Returns true if something was actually playing (so the caller can resume it later)
    pause() {
      if (this.controller && this.isPlaying) {
        try { this.controller.pause(); } catch (e) {}
        return true;
      }
      return false;
    }

    resume() {
      if (this.controller) {
        try { this.controller.resume(); } catch (e) {}
      }
    }
  }

  CC.SpotifyPlayer = SpotifyPlayer;
  CC.parseSpotifyUri = parseSpotifyUri;
})(window.CaddeCity = window.CaddeCity || {});
