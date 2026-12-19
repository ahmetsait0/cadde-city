(function (CC) {
  'use strict';

  // Supabase Realtime (Broadcast + Presence) bağlantı bilgileri.
  // Canlı Online Kapışma için Supabase Dashboard > Project Settings > API bölümündeki
  // Project URL ve anon (public) key değerlerini aşağıya yapıştır.
  // Boş bırakılırsa Tek Oyunculu mod sorunsuz çalışır, Online butonunda bilgilendirme gösterilir.
  const SUPABASE_CONFIG = {
    url: (typeof window !== 'undefined' && typeof window.__SUPABASE_URL__ === 'string' && window.__SUPABASE_URL__)
      ? window.__SUPABASE_URL__
      : '',
    anonKey: (typeof window !== 'undefined' && typeof window.__SUPABASE_ANON_KEY__ === 'string' && window.__SUPABASE_ANON_KEY__)
      ? window.__SUPABASE_ANON_KEY__
      : ''
  };

  function isValidUrl(u) {
    return typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(u.trim());
  }

  function isValidKey(k) {
    return typeof k === 'string' && k.trim().length >= 20 && !k.includes('BURAYA');
  }

  CC.SUPABASE_CONFIG = SUPABASE_CONFIG;
  CC.isSupabaseConfigured = function isSupabaseConfigured() {
    return isValidUrl(SUPABASE_CONFIG.url) && isValidKey(SUPABASE_CONFIG.anonKey);
  };
})(window.CaddeCity = window.CaddeCity || {});
