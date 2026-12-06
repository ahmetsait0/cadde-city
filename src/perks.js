(function (CC) {
  'use strict';

  // Every PERK_INTERVAL_SCORE points the run pauses and the driver picks 1 of 3 run-only perks.
  // Perks reset when a new run starts. Effects are read by main.js through PerkSystem.mod.
  const PERKS = [
    {
      id: 'tamir', icon: '🔧', name: 'Yol Tamiri', max: 99,
      desc: () => '1 can geri kazan.',
      available: (ctx) => ctx.mode === 'overtake' && ctx.hp < ctx.maxHp
    },
    {
      id: 'kalkan', icon: '🛡️', name: 'Darbe Kalkanı', max: 2,
      desc: () => 'Bir sonraki kazada can ve kombo kaybetmezsin.',
      available: (ctx) => ctx.shield < 2
    },
    { id: 'nitroTasarruf', icon: '⚡', name: 'Verimli Nitro', max: 3, desc: () => 'Nitro %20 daha yavaş biter.' },
    { id: 'nitroSarj', icon: '🔋', name: 'Hızlı Şarj', max: 3, desc: () => 'Nitro %35 daha hızlı dolar (makaslarda da).' },
    { id: 'hiz', icon: '🚀', name: 'Hız Aşırtma', max: 3, desc: () => 'Azami hız +%5.' },
    { id: 'ivme', icon: '🏎️', name: 'Atak Motor', max: 3, desc: () => 'Hızlanma +%10.' },
    { id: 'makas', icon: '✂️', name: 'Makas Ustası', max: 3, desc: () => 'Yakın geçiş puanları +%25.' },
    { id: 'kombo', icon: '⏱️', name: 'Uzun Kombo', max: 3, desc: () => 'Kombo süresi +%30 uzar.' },
    { id: 'esnaf', icon: '💰', name: 'Bereketli Yol', max: 3, desc: () => 'Kazandığın para +%25.' },
    { id: 'radar', icon: '📡', name: 'Radar Dedektörü', max: 2, desc: () => 'EDS radarı seni +12 km/h daha geç yakalar.' },
    { id: 'torpil', icon: '🚓', name: 'Torpil', max: 2, desc: () => 'Polis cezası yarıya iner, kaçış ödülü +%50.' },
    { id: 'hayalet', icon: '👻', name: 'Hayalet Mod', max: 2, desc: () => 'Kazadan sonraki dokunulmazlık +%60 uzar.' }
  ];

  class PerkSystem {
    constructor(opts) {
      this.cfg = opts.cfg;
      this.onOpen = opts.onOpen || function () {};
      this.onClose = opts.onClose || function () {};
      this.levels = {};
      this.shield = 0;
      this.nextScore = this.interval();
      this.isOpen = false;
      this.choices = [];
      this.mod = {};
      this._recompute();
      this._buildDom();
    }

    interval() { return Math.max(1, Number(this.cfg.PERK_INTERVAL_SCORE) || 100000); }

    reset() {
      this.levels = {};
      this.shield = 0;
      this.nextScore = this.interval();
      this._recompute();
      this.close(true);
      this.renderHud(0);
    }

    level(id) { return this.levels[id] || 0; }

    _recompute() {
      const L = (id) => this.level(id);
      this.mod = {
        nitroDrainMult: Math.pow(0.8, L('nitroTasarruf')),
        nitroGainMult: 1 + 0.35 * L('nitroSarj'),
        speedMult: 1 + 0.05 * L('hiz'),
        accelMult: 1 + 0.10 * L('ivme'),
        nearMissMult: 1 + 0.25 * L('makas'),
        comboMult: 1 + 0.30 * L('kombo'),
        cashMult: 1 + 0.25 * L('esnaf'),
        radarBonus: 12 * L('radar'),
        policeFineMult: Math.pow(0.5, L('torpil')),
        policeRewardMult: 1 + 0.5 * L('torpil'),
        invulnMult: 1 + 0.6 * L('hayalet')
      };
    }

    // Call every frame while driving; returns true when the panel was opened
    check(score, ctx) {
      if (this.isOpen || score < this.nextScore) return false;
      this.nextScore += this.interval();
      this.open(ctx);
      return true;
    }

    _roll(ctx) {
      const full = Object.assign({ shield: this.shield }, ctx);
      const pool = PERKS.filter(p => this.level(p.id) < p.max && (!p.available || p.available(full)));
      const picks = [];
      while (picks.length < 3 && pool.length) {
        picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      return picks;
    }

    open(ctx) {
      this.choices = this._roll(ctx);
      if (!this.choices.length) return; // everything maxed out
      this.isOpen = true;
      this._ctx = ctx;
      this.cardsEl.innerHTML = '';
      this.choices.forEach((p, i) => {
        const lvl = this.level(p.id);
        const btn = document.createElement('button');
        btn.className = 'perk-card';
        btn.type = 'button';
        const lvlTxt = p.max >= 99 ? '' : `<div class="perk-lvl">Seviye ${lvl} → ${lvl + 1} / ${p.max}</div>`;
        btn.innerHTML = `<div class="perk-key">${i + 1}</div><div class="perk-icon">${p.icon}</div>` +
          `<div class="perk-name">${p.name}</div><div class="perk-desc">${p.desc(lvl)}</div>${lvlTxt}`;
        btn.addEventListener('click', () => this.choose(i));
        this.cardsEl.appendChild(btn);
      });
      this.titleEl.textContent = `🎁 ${Math.round(this.nextScore - this.interval()).toLocaleString('tr-TR')} PUAN ÖDÜLÜ`;
      this.root.classList.remove('hidden');
      this.onOpen();
    }

    choose(i) {
      if (!this.isOpen) return;
      const p = this.choices[i];
      if (!p) return;
      if (p.id === 'kalkan') this.shield = Math.min(2, this.shield + 1);
      if (p.id !== 'tamir') this.levels[p.id] = this.level(p.id) + 1;
      this._recompute();
      this.close(false);
      this.onClose(p);
    }

    close(silent) {
      this.isOpen = false;
      if (this.root) this.root.classList.add('hidden');
      if (silent) this.choices = [];
    }

    // Returns true if a shield charge absorbed the crash
    consumeShield() {
      if (this.shield <= 0) return false;
      this.shield--;
      return true;
    }

    renderHud(score) {
      if (!this.hudEl) return;
      const parts = [];
      PERKS.forEach(p => {
        const l = this.level(p.id);
        if (p.id === 'kalkan') {
          if (this.shield > 0) parts.push(`<span class="perk-chip" title="${p.name}">${p.icon}${this.shield > 1 ? '×' + this.shield : ''}</span>`);
        } else if (l > 0) {
          parts.push(`<span class="perk-chip" title="${p.name}">${p.icon}${l > 1 ? l : ''}</span>`);
        }
      });
      const left = Math.max(0, Math.ceil(this.nextScore - score));
      parts.push(`<span class="perk-next">🎁 ${left.toLocaleString('tr-TR')} puan</span>`);
      const html = parts.join('');
      if (html !== this._lastHud) {
        this._lastHud = html;
        this.hudEl.innerHTML = html;
      }
    }

    _buildDom() {
      this.hudEl = document.getElementById('hud-perks');
      const root = document.createElement('div');
      root.id = 'perk-screen';
      root.className = 'modal-backdrop perk-backdrop hidden';
      root.innerHTML = '<div class="perk-modal"><div class="fiat-pill perk-pill">YETENEK SEÇ</div>' +
        '<h2 class="perk-title"></h2><p class="perk-sub">Bu sürüş boyunca geçerli bir yetenek seç (1 / 2 / 3)</p>' +
        '<div class="perk-cards"></div></div>';
      document.body.appendChild(root);
      this.root = root;
      this.titleEl = root.querySelector('.perk-title');
      this.cardsEl = root.querySelector('.perk-cards');
      window.addEventListener('keydown', (e) => {
        if (!this.isOpen || e.repeat) return;
        const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
        if (n !== undefined) { e.preventDefault(); this.choose(n); }
      });
    }
  }

  CC.PerkSystem = PerkSystem;
  CC.PERKS = PERKS;
})(window.CaddeCity = window.CaddeCity || {});
