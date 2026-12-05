(function (CC) {
  'use strict';

  // Spotify playlist player (official Spotify Embed iFrame API).
  // Logged-in Spotify users hear full tracks; everyone else hears 30 s previews.
  const DEFAULT_URI = 'spotify:playlist:25LvmrcSqi2iH7SHp7uE3r';
  const API_SRC = 'https://open.spotify.com/embed/iframe-api/v1';
  const TYPES = ['playlist', 'album', 'track', 'artist', 'episode', 'show'];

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
      this.host = document.getElementById('spotify-embed');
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

      // Load Spotify only when the player is about to be seen (drawer opened), not on page load
      ['drawer-btn', 'pause-drawer-btn'].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.addEventListener('click', () => this.ensureLoaded());
      });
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
        IFrameAPI.createController(el, { uri: this.uri, width: '100%', height: 152 }, (ctrl) => {
          this.controller = ctrl;
          this.setStatus('Giriş yapmadıysan şarkılar 30 sn önizleme çalar.');
          ctrl.addListener('playback_update', (e) => {
            const d = e && e.data;
            if (!d) return;
            const playing = !d.isPaused && !d.isBuffering;
            if (playing && !this.isPlaying) this.onPlay();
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
