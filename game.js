/* Royal 21 Practice — game.js
   Game rules, UI, statistics and persistence. Depends on cards.js and audio.js. */
(function () {
  'use strict';

  const { createDeck, shuffle, handValue, isBlackjack, createCardElement, setFaceDown } = BJ.Cards;
  const Sound = BJ.Sound;

  /* =====================  constants  ===================== */
  const START_BALANCE = 1000;
  const MIN_BET = 5;
  const MAX_HANDS = 4;            // a hand can be split up to 3 times
  const RESHUFFLE_BELOW = 20;     // reshuffle a fresh deck when fewer cards remain
  const STORAGE_KEY = 'royal21.blackjack.v1';
  const CHIPS = [
    { value: 5, color: '#d64545' },
    { value: 25, color: '#2f9e5b' },
    { value: 50, color: '#2f6fdc' },
    { value: 100, color: '#2b2f36' },
    { value: 500, color: '#8b4bd8' }
  ];

  /* =====================  persistence  ===================== */
  function defaults() {
    return {
      balance: START_BALANCE,
      lastBet: 25,
      stats: { played: 0, wins: 0, losses: 0, pushes: 0, blackjacks: 0, net: 0, bestBalance: START_BALANCE },
      settings: { sfx: true, music: false, volume: 0.7, hitSoft17: false, fast: false }
    };
  }

  function num(v, fallback, min) {
    return (typeof v === 'number' && isFinite(v) && (min === undefined || v >= min)) ? v : fallback;
  }

  function load() {
    const d = defaults();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return d;
      const p = JSON.parse(raw) || {};
      d.balance = num(p.balance, d.balance, 0);
      d.lastBet = num(p.lastBet, d.lastBet, MIN_BET);
      const s = p.stats || {};
      Object.keys(d.stats).forEach((k) => { d.stats[k] = num(s[k], d.stats[k]); });
      const t = p.settings || {};
      ['sfx', 'music', 'hitSoft17', 'fast'].forEach((k) => { if (typeof t[k] === 'boolean') d.settings[k] = t[k]; });
      d.settings.volume = Math.max(0, Math.min(1, num(t.volume, d.settings.volume)));
    } catch (e) { /* storage unavailable or corrupt: use defaults */ }
    if (d.balance < MIN_BET) d.balance = START_BALANCE;
    return d;
  }

  const S = load();
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) { /* ignore */ }
  }

  /* =====================  DOM  ===================== */
  const $ = (id) => document.getElementById(id);
  const els = {
    table: $('table'), shoe: $('shoe'), shoeCount: $('shoe-count'),
    dealerHand: $('dealer-hand'), dealerValue: $('dealer-value'), playerHands: $('player-hands'),
    status: $('status'), balance: $('balance'), bet: $('bet'), fx: $('fx'), toast: $('toast'), artRule: $('art-rule'),
    betPanel: $('bet-panel'), actionPanel: $('action-panel'), chips: $('chips'),
    clear: $('btn-clear'), deal: $('btn-deal'), hit: $('btn-hit'), stand: $('btn-stand'), double: $('btn-double'), split: $('btn-split'),
    btnSound: $('btn-sound'), btnMusic: $('btn-music'), btnStats: $('btn-stats'), btnSettings: $('btn-settings'), btnNew: $('btn-new'),
    dlgSettings: $('dlg-settings'), dlgStats: $('dlg-stats'), dlgConfirm: $('dlg-confirm'),
    setSfx: $('set-sfx'), setMusic: $('set-music'), setVolume: $('set-volume'), setSoft17: $('set-soft17'), setFast: $('set-fast'),
    btnReset: $('btn-reset'), rateBar: $('rate-bar'), statNet: $('stat-net'),
    confirmTitle: $('confirm-title'), confirmText: $('confirm-text'), confirmOk: $('confirm-ok'), confirmCancel: $('confirm-cancel')
  };
  const chipButtons = [];

  /* =====================  game state  ===================== */
  const G = {
    phase: 'betting',      // betting | dealing | player | dealer | resolving
    busy: false,           // true while animations / async steps run
    bet: 0,                // staged bet for the next round
    deck: shuffle(createDeck()),
    dealer: null,
    hands: [],
    active: 0
  };

  const newDealer = () => ({ cards: [], holeHidden: true, handEl: els.dealerHand });
  const newHand = (bet) => ({
    cards: [], bet, doubled: false, done: false, fromSplit: false, splitAces: false, bust: false, result: null,
    wrap: null, handEl: null, valueEl: null, betEl: null, tagEl: null
  });
  G.dealer = newDealer();

  /* =====================  helpers  ===================== */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const T = () => (S.settings.fast
    ? { deal: 170, fly: 150, flip: 350, dealer: 380, beat: 200 }
    : { deal: 340, fly: 320, flip: 620, dealer: 700, beat: 380 });

  function fmt(n) {
    const v = Math.round(n * 100) / 100;
    return v.toLocaleString('en-US') + ' pts'; /* virtual practice points */
    /*return '
      ? v.toLocaleString('en-US')
      : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));*/
  }

  const isNatural = (h) => !h.fromSplit && isBlackjack(h.cards);
  const cur = () => G.hands[G.active];
  const displayBet = () => (G.phase === 'betting' ? G.bet : G.hands.reduce((a, h) => a + h.bet, 0));

  function stageBet() {
    let b = Math.min(S.lastBet, S.balance);
    b = Math.floor(b / MIN_BET) * MIN_BET;
    G.bet = b >= MIN_BET ? b : 0;
  }

  /* =====================  UI updates  ===================== */
  function setText(el, txt) {
    if (el.textContent === txt) return;
    el.textContent = txt;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  function updateHUD() {
    setText(els.balance, fmt(S.balance));
    setText(els.bet, fmt(displayBet()));
  }

  function setStatus(text, kind) {
    els.status.textContent = text;
    els.status.className = 'status ' + (kind || 'info');
    void els.status.offsetWidth;
    els.status.classList.add('swap');
  }

  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
  }

  function updateShoe() { els.shoeCount.textContent = G.deck.length; }

  function describeHand(cards, natural) {
    const v = handValue(cards);
    if (natural) return { text: 'Blackjack', cls: 'bj' };
    if (v.total > 21) return { text: 'Bust ' + v.total, cls: 'bust' };
    return { text: (v.soft ? 'Soft ' : '') + v.total, cls: '' };
  }

  function updateDealerUI() {
    const d = G.dealer;
    const badge = els.dealerValue;
    if (!d.cards.length) { badge.textContent = ''; badge.className = 'value-badge'; return; }
    let text, cls = '';
    if (d.holeHidden) {
      text = String(d.cards[0].value);
    } else {
      const r = describeHand(d.cards, isBlackjack(d.cards));
      text = r.text; cls = r.cls;
    }
    badge.textContent = text;
    badge.className = 'value-badge ' + cls;
  }

  const TAGS = {
    win: ['Win', 'win'], blackjack: ['Blackjack!', 'bj'], lose: ['Lose', 'lose'], bust: ['Bust', 'lose'], push: ['Push', 'push']
  };

  function updateHandUI(h) {
    if (!h.wrap) return;
    if (h.cards.length) {
      const r = describeHand(h.cards, isNatural(h));
      h.valueEl.textContent = r.text;
      h.valueEl.className = 'value-badge ' + r.cls;
    } else {
      h.valueEl.textContent = '';
      h.valueEl.className = 'value-badge';
    }
    h.betEl.textContent = fmt(h.bet);
    h.handEl.dataset.n = h.cards.length;
    h.wrap.classList.toggle('active', G.phase === 'player' && G.hands[G.active] === h);
    if (h.result) {
      h.tagEl.hidden = false;
      h.tagEl.textContent = TAGS[h.result][0];
      h.tagEl.className = 'result-tag ' + TAGS[h.result][1];
    } else {
      h.tagEl.hidden = true;
    }
  }

  function updateAll() {
    updateDealerUI();
    G.hands.forEach(updateHandUI);
  }

  function canAct() { return G.phase === 'player' && !G.busy && !!cur(); }
  function canDouble() {
    if (!canAct()) return false;
    const h = cur();
    return h.cards.length === 2 && !h.splitAces && S.balance >= h.bet;
  }
  function canSplit() {
    if (!canAct()) return false;
    const h = cur();
    return h.cards.length === 2 && !h.splitAces && h.cards[0].value === h.cards[1].value &&
      S.balance >= h.bet && G.hands.length < MAX_HANDS;
  }

  function updateControls() {
    const betting = G.phase === 'betting';
    document.body.dataset.phase = G.phase;
    els.betPanel.hidden = !betting;
    els.actionPanel.hidden = betting;
    chipButtons.forEach((b) => { b.disabled = G.busy || !betting || G.bet + Number(b.dataset.value) > S.balance; });
    els.clear.disabled = G.busy || !betting || G.bet === 0;
    els.deal.disabled = G.busy || !betting || G.bet < MIN_BET || G.bet > S.balance;
    const playing = canAct();
    els.hit.disabled = !playing;
    els.stand.disabled = !playing;
    els.double.disabled = !canDouble();
    els.split.disabled = !canSplit();
    els.btnNew.disabled = G.busy;
  }

  /* =====================  card & hand DOM  ===================== */
  function buildHandWrap(h) {
    const wrap = document.createElement('div');
    wrap.className = 'hand-wrap';
    wrap.innerHTML =
      '<div class="hand-head"><span class="value-badge"></span>' +
      '<span class="bet-pill"><i class="mini-chip"></i><b></b></span></div>' +
      '<div class="hand" data-n="0"></div><div class="result-tag" hidden></div>';
    h.wrap = wrap;
    h.valueEl = wrap.querySelector('.value-badge');
    h.betEl = wrap.querySelector('.bet-pill b');
    h.handEl = wrap.querySelector('.hand');
    h.tagEl = wrap.querySelector('.result-tag');
  }

  function layoutHands() {
    els.playerHands.dataset.count = Math.max(1, G.hands.length);
    G.hands.forEach((h, i) => {
      if (els.playerHands.children[i] !== h.wrap) {
        els.playerHands.insertBefore(h.wrap, els.playerHands.children[i] || null);
      }
    });
  }

  /** Runs a DOM change and smoothly animates every card from its old position to its new one (FLIP). */
  function withFlip(mutate) {
    if (reduceMotion.matches) { mutate(); return; }
    const cards = Array.from(els.table.querySelectorAll('.card'));
    const first = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
    mutate();
    cards.forEach((c) => {
      if (!c.isConnected) return;
      const a = first.get(c), b = c.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: S.settings.fast ? 200 : 320, easing: 'cubic-bezier(.2,.8,.25,1)' });
    });
  }

  function flyFromShoe(el) {
    if (reduceMotion.matches) return;
    const s = els.shoe.getBoundingClientRect(), t = el.getBoundingClientRect();
    const dx = (s.left + s.width / 2) - (t.left + t.width / 2);
    const dy = (s.top + s.height / 2) - (t.top + t.height / 2);
    el.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(-18deg) scale(.55)', opacity: 0.2 },
      { transform: 'none', opacity: 1 }
    ], { duration: T().fly, easing: 'cubic-bezier(.2,.85,.3,1)', fill: 'backwards' });
  }

  function placeCard(handEl, el, fromShoe) {
    withFlip(() => {
      handEl.appendChild(el);
      handEl.dataset.n = handEl.children.length;
    });
    if (fromShoe) flyFromShoe(el);
  }

  function clearTable() {
    els.dealerHand.innerHTML = '';
    els.dealerHand.dataset.n = 0;
    els.playerHands.innerHTML = '';
    els.playerHands.dataset.count = 1;
    G.hands = [];
    G.dealer = newDealer();
    G.active = 0;
    updateDealerUI();
  }

  async function sweepTable() {
    const cards = Array.from(els.table.querySelectorAll('.card'));
    if (!cards.length) { clearTable(); return; }
    if (!reduceMotion.matches) {
      const s = els.shoe.getBoundingClientRect();
      cards.forEach((c, i) => {
        const t = c.getBoundingClientRect();
        const dx = (s.left + s.width / 2) - (t.left + t.width / 2);
        const dy = (s.top + s.height / 2) - (t.top + t.height / 2);
        c.animate([
          { transform: 'none', opacity: 1 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(14deg) scale(.5)', opacity: 0 }
        ], { duration: 320, delay: i * 18, easing: 'ease-in', fill: 'forwards' });
      });
      document.querySelectorAll('.result-tag, .hand-head').forEach((e) => { e.style.opacity = '0'; });
      await sleep(320 + cards.length * 18 + 40);
    }
    clearTable();
  }

  /* =====================  dealing  ===================== */
  function drawCard() {
    if (G.deck.length === 0) {
      const inPlay = new Set(G.dealer.cards.concat.apply(G.dealer.cards, G.hands.map((h) => h.cards)).map((c) => c.id));
      G.deck = shuffle(createDeck().filter((c) => !inPlay.has(c.id)));
      toast('Deck reshuffled');
    }
    const c = G.deck.pop();
    updateShoe();
    return c;
  }

  async function dealTo(target, faceDown) {
    const card = drawCard();
    card.el = createCardElement(card, !!faceDown);
    target.cards.push(card);
    placeCard(target.handEl, card.el, true);
    Sound.play('deal');
    updateAll();
    await sleep(T().deal);
    return card;
  }

  async function revealHole() {
    const d = G.dealer;
    if (!d.holeHidden) return;
    d.holeHidden = false;
    setFaceDown(d.cards[1].el, false);
    Sound.play('flip');
    updateDealerUI();
    await sleep(T().flip);
  }

  /* =====================  round flow  ===================== */
  async function startRound() {
    if (G.busy || G.phase !== 'betting') return;
    if (G.bet < MIN_BET || G.bet > S.balance) return;
    Sound.unlock();
    G.busy = true;
    G.phase = 'dealing';
    updateControls();

    await sweepTable();
    if (G.deck.length < RESHUFFLE_BELOW) {
      G.deck = shuffle(createDeck());
      updateShoe();
      Sound.play('shuffle');
      toast('Fresh deck shuffled');
      await sleep(500);
    }

    S.lastBet = G.bet;
    S.balance -= G.bet;
    save();
    Sound.play('chip');

    const hand = newHand(G.bet);
    G.hands = [hand];
    G.active = 0;
    G.dealer = newDealer();
    buildHandWrap(hand);
    layoutHands();
    updateAll();
    updateHUD();
    setStatus('Dealing…');

    await dealTo(hand);
    await dealTo(G.dealer);
    await dealTo(hand);
    await dealTo(G.dealer, true);

    const playerBJ = isNatural(hand);
    if (!playerBJ && G.dealer.cards[0].value >= 10) {
      setStatus('Dealer checks for Blackjack…');
      await sleep(750);
    }
    if (playerBJ || isBlackjack(G.dealer.cards)) {
      await revealHole();
      await sleep(250);
      await settle();
      return;
    }
    G.phase = 'player';
    await nextHand();
  }

  /** Moves play to the next unfinished hand, or to the dealer when none are left. */
  async function nextHand() {
    const idx = G.hands.findIndex((h) => !h.done);
    if (idx === -1) { await dealerTurn(); return; }
    G.active = idx;
    const h = G.hands[idx];
    updateAll();
    if (h.splitAces || handValue(h.cards).total === 21) {
      h.done = true;
      await sleep(T().beat + 100);
      await nextHand();
      return;
    }
    setStatus(G.hands.length > 1 ? 'Hand ' + (idx + 1) + ' of ' + G.hands.length + ' — your move' : 'Your move');
    G.busy = false;
    updateControls();
  }

  async function hit() {
    if (!canAct()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    await dealTo(h);
    const total = handValue(h.cards).total;
    if (total > 21) {
      h.bust = true;
      h.done = true;
      Sound.play('bust');
      setStatus('Bust!', 'lose');
      await sleep(T().beat + 250);
      await nextHand();
    } else if (total === 21) {
      h.done = true;
      await sleep(T().beat);
      await nextHand();
    } else {
      G.busy = false;
      updateControls();
    }
  }

  async function stand() {
    if (!canAct()) return;
    G.busy = true;
    updateControls();
    Sound.play('click');
    cur().done = true;
    await nextHand();
  }

  async function doubleDown() {
    if (!canDouble()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    S.balance -= h.bet;
    h.bet *= 2;
    h.doubled = true;
    save();
    Sound.play('chip');
    updateHUD();
    updateHandUI(h);
    await sleep(250);
    await dealTo(h);
    if (handValue(h.cards).total > 21) {
      h.bust = true;
      Sound.play('bust');
      setStatus('Bust!', 'lose');
    }
    h.done = true;
    await sleep(T().beat + 150);
    await nextHand();
  }

  async function split() {
    if (!canSplit()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    const idx = G.active;
    S.balance -= h.bet;
    save();
    Sound.play('chip');

    const nh = newHand(h.bet);
    nh.fromSplit = true;
    h.fromSplit = true;
    const second = h.cards.pop();
    withFlip(() => {
      G.hands.splice(idx + 1, 0, nh);
      buildHandWrap(nh);
      layoutHands();
      nh.handEl.appendChild(second.el);
      nh.cards.push(second);
      nh.handEl.dataset.n = 1;
      h.handEl.dataset.n = h.cards.length;
    });
    updateAll();
    updateHUD();
    setStatus('Split!');
    await sleep(T().deal + 100);

    await dealTo(h);
    await dealTo(nh);
    if (second.rank === 'A') { h.splitAces = true; nh.splitAces = true; }
    await nextHand();
  }

  function dealerShouldHit() {
    const v = handValue(G.dealer.cards);
    if (v.total < 17) return true;
    return v.total === 17 && v.soft && S.settings.hitSoft17;
  }

  async function dealerTurn() {
    G.phase = 'dealer';
    G.busy = true;
    G.active = -1;
    updateAll();
    updateControls();
    const anyLive = G.hands.some((h) => handValue(h.cards).total <= 21);
    await revealHole();
    if (anyLive) {
      setStatus("Dealer's turn");
      while (dealerShouldHit()) {
        await sleep(T().dealer);
        await dealTo(G.dealer);
      }
    }
    await sleep(T().beat + 100);
    await settle();
  }

  async function settle() {
    G.phase = 'resolving';
    G.busy = true;
    const dealerCards = G.dealer.cards;
    const dTotal = handValue(dealerCards).total;
    const dealerBJ = isBlackjack(dealerCards);
    const dealerBust = dTotal > 21;

    let net = 0, wins = 0, losses = 0, pushes = 0, blackjacks = 0;
    G.hands.forEach((h) => {
      const v = handValue(h.cards).total;
      let outcome;
      if (v > 21) outcome = 'bust';
      else if (isNatural(h)) outcome = dealerBJ ? 'push' : 'blackjack';
      else if (dealerBJ) outcome = 'lose';
      else if (dealerBust) outcome = 'win';
      else if (v > dTotal) outcome = 'win';
      else if (v < dTotal) outcome = 'lose';
      else outcome = 'push';

      let payout = 0;
      if (outcome === 'win') payout = h.bet * 2;
      else if (outcome === 'blackjack') payout = h.bet * 2.5;   // 3:2
      else if (outcome === 'push') payout = h.bet;

      S.balance += payout;
      net += payout - h.bet;
      h.result = outcome;
      S.stats.played++;
      if (outcome === 'win' || outcome === 'blackjack') wins++;
      else if (outcome === 'push') pushes++;
      else losses++;
      if (outcome === 'blackjack') blackjacks++;
    });

    S.stats.wins += wins;
    S.stats.losses += losses;
    S.stats.pushes += pushes;
    S.stats.blackjacks += blackjacks;
    S.stats.net += net;
    S.stats.bestBalance = Math.max(S.stats.bestBalance, S.balance);
    save();

    // message + sound
    let msg, kind;
    const single = G.hands.length === 1 ? G.hands[0] : null;
    if (single) {
      switch (single.result) {
        case 'blackjack': msg = 'Blackjack! You win ' + fmt(net); kind = 'win'; break;
        case 'win': msg = (dealerBust ? 'Dealer busts! ' : '') + 'You win ' + fmt(net); kind = 'win'; break;
        case 'push': msg = 'Push — your bet is returned'; kind = 'push'; break;
        case 'bust': msg = 'Bust! You lose ' + fmt(single.bet); kind = 'lose'; break;
        default: msg = (dealerBJ ? 'Dealer has Blackjack. ' : 'Dealer wins. ') + 'You lose ' + fmt(single.bet); kind = 'lose';
      }
    } else {
      const detail = wins + ' won · ' + losses + ' lost' + (pushes ? ' · ' + pushes + ' push' : '');
      if (net > 0) { msg = 'You win ' + fmt(net) + ' overall (' + detail + ')'; kind = 'win'; }
      else if (net < 0) { msg = 'You lose ' + fmt(-net) + ' overall (' + detail + ')'; kind = 'lose'; }
      else { msg = 'Even — ' + detail; kind = 'push'; }
    }
    setStatus(msg, kind);

    const allBust = G.hands.every((h) => h.bust);
    if (blackjacks > 0 && net > 0) Sound.play('blackjack');
    else if (net > 0) Sound.play('win');
    else if (net < 0) { if (!allBust) Sound.play('lose'); }
    else Sound.play('push');
    if (net > 0) burst(blackjacks > 0 ? 40 : 24);

    updateAll();
    updateHUD();
    G.phase = 'betting';
    G.busy = false;
    stageBet();
    updateHUD();
    updateControls();

    if (S.balance < MIN_BET) await outOfChips();
  }

  async function outOfChips() {
    G.busy = true;
    updateControls();
    await sleep(900);
    await ask({
      title: 'Out of chips',
      text: 'You have run out of chips. Here is a fresh ' + fmt(START_BALANCE) + ' bankroll — good luck!',
      ok: 'Continue', cancel: null
    });
    S.balance = START_BALANCE;
    save();
    stageBet();
    G.busy = false;
    setStatus('Fresh bankroll — place your bet');
    updateHUD();
    updateControls();
  }

  /* =====================  betting  ===================== */
  function addChip(v) {
    if (G.busy || G.phase !== 'betting') return;
    if (G.bet + v > S.balance) return;
    G.bet += v;
    Sound.play('chip');
    const btn = chipButtons.find((b) => Number(b.dataset.value) === v);
    if (btn) { btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump'); }
    updateHUD();
    updateControls();
  }

  function clearBet() {
    if (G.busy || G.phase !== 'betting' || G.bet === 0) return;
    G.bet = 0;
    Sound.play('click');
    updateHUD();
    updateControls();
  }

  /* =====================  new game  ===================== */
  async function newGame() {
    if (G.busy) return;
    if (G.phase === 'player') {
      const ok = await ask({
        title: 'Start a new game?',
        text: 'The current hand will be forfeited and your bet will be lost.',
        ok: 'New game', cancel: 'Keep playing', danger: true
      });
      if (!ok || G.busy || G.phase !== 'player') return;
      let lost = 0;
      G.hands.forEach((h) => { lost += h.bet; S.stats.played++; S.stats.losses++; });
      S.stats.net -= lost;
    }
    Sound.play('click');
    clearTable();
    G.phase = 'betting';
    G.busy = false;
    if (S.balance < MIN_BET) { S.balance = START_BALANCE; toast('Fresh bankroll added'); }
    save();
    stageBet();
    setStatus('Place your bet to start');
    updateHUD();
    updateControls();
  }

  /* =====================  dialogs  ===================== */
  function ask(opts) {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = opts.title;
      els.confirmText.textContent = opts.text;
      els.confirmOk.textContent = opts.ok || 'OK';
      els.confirmOk.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      els.confirmCancel.hidden = !opts.cancel;
      if (opts.cancel) els.confirmCancel.textContent = opts.cancel;
      const dlg = els.dlgConfirm;
      const onClose = () => {
        dlg.removeEventListener('close', onClose);
        resolve(dlg.returnValue === 'ok');
      };
      dlg.addEventListener('close', onClose);
      dlg.returnValue = '';
      dlg.showModal();
    });
  }

  function renderStats() {
    const st = S.stats;
    const rate = st.played ? (st.wins / st.played) * 100 : null;
    const sign = st.net > 0 ? '+' : (st.net < 0 ? '−' : '');
    const vals = {
      played: st.played, wins: st.wins, losses: st.losses, pushes: st.pushes, blackjacks: st.blackjacks,
      rate: rate === null ? '—' : rate.toFixed(1) + '%',
      net: sign + fmt(Math.abs(st.net)),
      best: fmt(st.bestBalance)
    };
    document.querySelectorAll('[data-stat]').forEach((el) => { el.textContent = vals[el.dataset.stat]; });
    els.statNet.className = st.net > 0 ? 'pos' : (st.net < 0 ? 'neg' : '');
    els.rateBar.style.width = (rate || 0) + '%';
  }

  /* =====================  settings  ===================== */
  function applySettings() {
    const s = S.settings;
    Sound.setSfx(s.sfx);
    Sound.setVolume(s.volume);
    Sound.setMusic(s.music);
    els.btnSound.classList.toggle('off', !s.sfx);
    els.btnSound.setAttribute('aria-pressed', String(s.sfx));
    els.btnMusic.classList.toggle('on', s.music);
    els.btnMusic.classList.toggle('off', !s.music);
    els.btnMusic.setAttribute('aria-pressed', String(s.music));
    els.setSfx.checked = s.sfx;
    els.setMusic.checked = s.music;
    els.setVolume.value = Math.round(s.volume * 100);
    els.setSoft17.checked = s.hitSoft17;
    els.setFast.checked = s.fast;
    els.artRule.textContent = s.hitSoft17 ? 'DEALER HITS SOFT 17' : 'DEALER STANDS ON ALL 17s';
  }

  function changeSetting(key, value) {
    S.settings[key] = value;
    applySettings();
    save();
  }

  async function resetProgress() {
    if (G.busy) { toast('Finish the current round first'); return; }
    const ok = await ask({
      title: 'Reset progress?',
      text: 'This erases your balance and statistics and starts again with ' + fmt(START_BALANCE) + '. Your settings are kept.',
      ok: 'Reset', cancel: 'Cancel', danger: true
    });
    if (!ok) return;
    S.balance = START_BALANCE;
    S.lastBet = 25;
    S.stats = defaults().stats;
    save();
    clearTable();
    G.phase = 'betting';
    G.busy = false;
    stageBet();
    setStatus('Progress reset — place your bet');
    updateHUD();
    updateControls();
    renderStats();
    els.dlgSettings.close();
  }

  /* =====================  effects  ===================== */
  function burst(count) {
    if (reduceMotion.matches) return;
    const colors = ['#f0cf7a', '#ffffff', '#2fbf71', '#ffd9a0'];
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.className = 'spark';
      const a = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 180;
      p.style.setProperty('--dx', Math.cos(a) * dist + 'px');
      p.style.setProperty('--dy', (Math.sin(a) * dist - 60) + 'px');
      p.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      p.style.setProperty('--c', colors[i % colors.length]);
      p.style.animationDelay = (Math.random() * 0.12) + 's';
      els.fx.appendChild(p);
      p.addEventListener('animationend', () => p.remove());
    }
  }

  /* =====================  wiring  ===================== */
  function buildChips() {
    CHIPS.forEach((c) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.value = c.value;
      b.style.setProperty('--c', c.color);
      b.setAttribute('aria-label', 'Add ' + c.value + ' dollar chip');
      b.innerHTML = '<span>' + c.value + '</span>';
      b.addEventListener('click', () => addChip(c.value));
      els.chips.appendChild(b);
      chipButtons.push(b);
    });
  }

  function bindEvents() {
    els.deal.addEventListener('click', startRound);
    els.clear.addEventListener('click', clearBet);
    els.hit.addEventListener('click', hit);
    els.stand.addEventListener('click', stand);
    els.double.addEventListener('click', doubleDown);
    els.split.addEventListener('click', split);
    els.btnNew.addEventListener('click', newGame);

    els.btnSound.addEventListener('click', () => { changeSetting('sfx', !S.settings.sfx); Sound.play('click'); });
    els.btnMusic.addEventListener('click', () => changeSetting('music', !S.settings.music));
    els.btnStats.addEventListener('click', () => { renderStats(); els.dlgStats.showModal(); Sound.play('click'); });
    els.btnSettings.addEventListener('click', () => { els.dlgSettings.showModal(); Sound.play('click'); });

    els.setSfx.addEventListener('change', () => { changeSetting('sfx', els.setSfx.checked); Sound.play('click'); });
    els.setMusic.addEventListener('change', () => changeSetting('music', els.setMusic.checked));
    els.setVolume.addEventListener('input', () => { S.settings.volume = els.setVolume.value / 100; Sound.setVolume(S.settings.volume); });
    els.setVolume.addEventListener('change', () => { save(); Sound.play('chip'); });
    els.setSoft17.addEventListener('change', () => changeSetting('hitSoft17', els.setSoft17.checked));
    els.setFast.addEventListener('change', () => changeSetting('fast', els.setFast.checked));
    els.btnReset.addEventListener('click', resetProgress);

    // close buttons + click on the backdrop closes a dialog
    document.addEventListener('click', (e) => {
      const c = e.target.closest('[data-close]');
      if (c) { const d = c.closest('dialog'); if (d) d.close(); }
    });
    document.querySelectorAll('dialog.modal').forEach((d) => {
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    });

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const k = e.key.toLowerCase();
      if (k === 'h') hit();
      else if (k === 's') stand();
      else if (k === 'd') doubleDown();
      else if (k === 'p') split();
      else if (k === 'c') clearBet();
      else if (k === 'enter' || k === ' ') {
        if (tag === 'button') return;
        if (G.phase === 'betting') { e.preventDefault(); startRound(); }
      } else if (k.length === 1 && k >= '1' && k <= String(CHIPS.length)) {
        addChip(CHIPS[Number(k) - 1].value);
      }
    });

    window.addEventListener('beforeunload', save);
  }

  function init() {
    buildChips();
    bindEvents();
    applySettings();
    stageBet();
    updateShoe();
    updateHUD();
    updateControls();
    setStatus('Place your bet to start');
  }

  init();
})();
 + (Number.isInteger(v)
      ? v.toLocaleString('en-US')
      : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }

  const isNatural = (h) => !h.fromSplit && isBlackjack(h.cards);
  const cur = () => G.hands[G.active];
  const displayBet = () => (G.phase === 'betting' ? G.bet : G.hands.reduce((a, h) => a + h.bet, 0));

  function stageBet() {
    let b = Math.min(S.lastBet, S.balance);
    b = Math.floor(b / MIN_BET) * MIN_BET;
    G.bet = b >= MIN_BET ? b : 0;
  }

  /* =====================  UI updates  ===================== */
  function setText(el, txt) {
    if (el.textContent === txt) return;
    el.textContent = txt;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  function updateHUD() {
    setText(els.balance, fmt(S.balance));
    setText(els.bet, fmt(displayBet()));
  }

  function setStatus(text, kind) {
    els.status.textContent = text;
    els.status.className = 'status ' + (kind || 'info');
    void els.status.offsetWidth;
    els.status.classList.add('swap');
  }

  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
  }

  function updateShoe() { els.shoeCount.textContent = G.deck.length; }

  function describeHand(cards, natural) {
    const v = handValue(cards);
    if (natural) return { text: 'Blackjack', cls: 'bj' };
    if (v.total > 21) return { text: 'Bust ' + v.total, cls: 'bust' };
    return { text: (v.soft ? 'Soft ' : '') + v.total, cls: '' };
  }

  function updateDealerUI() {
    const d = G.dealer;
    const badge = els.dealerValue;
    if (!d.cards.length) { badge.textContent = ''; badge.className = 'value-badge'; return; }
    let text, cls = '';
    if (d.holeHidden) {
      text = String(d.cards[0].value);
    } else {
      const r = describeHand(d.cards, isBlackjack(d.cards));
      text = r.text; cls = r.cls;
    }
    badge.textContent = text;
    badge.className = 'value-badge ' + cls;
  }

  const TAGS = {
    win: ['Win', 'win'], blackjack: ['Blackjack!', 'bj'], lose: ['Lose', 'lose'], bust: ['Bust', 'lose'], push: ['Push', 'push']
  };

  function updateHandUI(h) {
    if (!h.wrap) return;
    if (h.cards.length) {
      const r = describeHand(h.cards, isNatural(h));
      h.valueEl.textContent = r.text;
      h.valueEl.className = 'value-badge ' + r.cls;
    } else {
      h.valueEl.textContent = '';
      h.valueEl.className = 'value-badge';
    }
    h.betEl.textContent = fmt(h.bet);
    h.handEl.dataset.n = h.cards.length;
    h.wrap.classList.toggle('active', G.phase === 'player' && G.hands[G.active] === h);
    if (h.result) {
      h.tagEl.hidden = false;
      h.tagEl.textContent = TAGS[h.result][0];
      h.tagEl.className = 'result-tag ' + TAGS[h.result][1];
    } else {
      h.tagEl.hidden = true;
    }
  }

  function updateAll() {
    updateDealerUI();
    G.hands.forEach(updateHandUI);
  }

  function canAct() { return G.phase === 'player' && !G.busy && !!cur(); }
  function canDouble() {
    if (!canAct()) return false;
    const h = cur();
    return h.cards.length === 2 && !h.splitAces && S.balance >= h.bet;
  }
  function canSplit() {
    if (!canAct()) return false;
    const h = cur();
    return h.cards.length === 2 && !h.splitAces && h.cards[0].value === h.cards[1].value &&
      S.balance >= h.bet && G.hands.length < MAX_HANDS;
  }

  function updateControls() {
    const betting = G.phase === 'betting';
    document.body.dataset.phase = G.phase;
    els.betPanel.hidden = !betting;
    els.actionPanel.hidden = betting;
    chipButtons.forEach((b) => { b.disabled = G.busy || !betting || G.bet + Number(b.dataset.value) > S.balance; });
    els.clear.disabled = G.busy || !betting || G.bet === 0;
    els.deal.disabled = G.busy || !betting || G.bet < MIN_BET || G.bet > S.balance;
    const playing = canAct();
    els.hit.disabled = !playing;
    els.stand.disabled = !playing;
    els.double.disabled = !canDouble();
    els.split.disabled = !canSplit();
    els.btnNew.disabled = G.busy;
  }

  /* =====================  card & hand DOM  ===================== */
  function buildHandWrap(h) {
    const wrap = document.createElement('div');
    wrap.className = 'hand-wrap';
    wrap.innerHTML =
      '<div class="hand-head"><span class="value-badge"></span>' +
      '<span class="bet-pill"><i class="mini-chip"></i><b></b></span></div>' +
      '<div class="hand" data-n="0"></div><div class="result-tag" hidden></div>';
    h.wrap = wrap;
    h.valueEl = wrap.querySelector('.value-badge');
    h.betEl = wrap.querySelector('.bet-pill b');
    h.handEl = wrap.querySelector('.hand');
    h.tagEl = wrap.querySelector('.result-tag');
  }

  function layoutHands() {
    els.playerHands.dataset.count = Math.max(1, G.hands.length);
    G.hands.forEach((h, i) => {
      if (els.playerHands.children[i] !== h.wrap) {
        els.playerHands.insertBefore(h.wrap, els.playerHands.children[i] || null);
      }
    });
  }

  /** Runs a DOM change and smoothly animates every card from its old position to its new one (FLIP). */
  function withFlip(mutate) {
    if (reduceMotion.matches) { mutate(); return; }
    const cards = Array.from(els.table.querySelectorAll('.card'));
    const first = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
    mutate();
    cards.forEach((c) => {
      if (!c.isConnected) return;
      const a = first.get(c), b = c.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: S.settings.fast ? 200 : 320, easing: 'cubic-bezier(.2,.8,.25,1)' });
    });
  }

  function flyFromShoe(el) {
    if (reduceMotion.matches) return;
    const s = els.shoe.getBoundingClientRect(), t = el.getBoundingClientRect();
    const dx = (s.left + s.width / 2) - (t.left + t.width / 2);
    const dy = (s.top + s.height / 2) - (t.top + t.height / 2);
    el.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(-18deg) scale(.55)', opacity: 0.2 },
      { transform: 'none', opacity: 1 }
    ], { duration: T().fly, easing: 'cubic-bezier(.2,.85,.3,1)', fill: 'backwards' });
  }

  function placeCard(handEl, el, fromShoe) {
    withFlip(() => {
      handEl.appendChild(el);
      handEl.dataset.n = handEl.children.length;
    });
    if (fromShoe) flyFromShoe(el);
  }

  function clearTable() {
    els.dealerHand.innerHTML = '';
    els.dealerHand.dataset.n = 0;
    els.playerHands.innerHTML = '';
    els.playerHands.dataset.count = 1;
    G.hands = [];
    G.dealer = newDealer();
    G.active = 0;
    updateDealerUI();
  }

  async function sweepTable() {
    const cards = Array.from(els.table.querySelectorAll('.card'));
    if (!cards.length) { clearTable(); return; }
    if (!reduceMotion.matches) {
      const s = els.shoe.getBoundingClientRect();
      cards.forEach((c, i) => {
        const t = c.getBoundingClientRect();
        const dx = (s.left + s.width / 2) - (t.left + t.width / 2);
        const dy = (s.top + s.height / 2) - (t.top + t.height / 2);
        c.animate([
          { transform: 'none', opacity: 1 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(14deg) scale(.5)', opacity: 0 }
        ], { duration: 320, delay: i * 18, easing: 'ease-in', fill: 'forwards' });
      });
      document.querySelectorAll('.result-tag, .hand-head').forEach((e) => { e.style.opacity = '0'; });
      await sleep(320 + cards.length * 18 + 40);
    }
    clearTable();
  }

  /* =====================  dealing  ===================== */
  function drawCard() {
    if (G.deck.length === 0) {
      const inPlay = new Set(G.dealer.cards.concat.apply(G.dealer.cards, G.hands.map((h) => h.cards)).map((c) => c.id));
      G.deck = shuffle(createDeck().filter((c) => !inPlay.has(c.id)));
      toast('Deck reshuffled');
    }
    const c = G.deck.pop();
    updateShoe();
    return c;
  }

  async function dealTo(target, faceDown) {
    const card = drawCard();
    card.el = createCardElement(card, !!faceDown);
    target.cards.push(card);
    placeCard(target.handEl, card.el, true);
    Sound.play('deal');
    updateAll();
    await sleep(T().deal);
    return card;
  }

  async function revealHole() {
    const d = G.dealer;
    if (!d.holeHidden) return;
    d.holeHidden = false;
    setFaceDown(d.cards[1].el, false);
    Sound.play('flip');
    updateDealerUI();
    await sleep(T().flip);
  }

  /* =====================  round flow  ===================== */
  async function startRound() {
    if (G.busy || G.phase !== 'betting') return;
    if (G.bet < MIN_BET || G.bet > S.balance) return;
    Sound.unlock();
    G.busy = true;
    G.phase = 'dealing';
    updateControls();

    await sweepTable();
    if (G.deck.length < RESHUFFLE_BELOW) {
      G.deck = shuffle(createDeck());
      updateShoe();
      Sound.play('shuffle');
      toast('Fresh deck shuffled');
      await sleep(500);
    }

    S.lastBet = G.bet;
    S.balance -= G.bet;
    save();
    Sound.play('chip');

    const hand = newHand(G.bet);
    G.hands = [hand];
    G.active = 0;
    G.dealer = newDealer();
    buildHandWrap(hand);
    layoutHands();
    updateAll();
    updateHUD();
    setStatus('Dealing…');

    await dealTo(hand);
    await dealTo(G.dealer);
    await dealTo(hand);
    await dealTo(G.dealer, true);

    const playerBJ = isNatural(hand);
    if (!playerBJ && G.dealer.cards[0].value >= 10) {
      setStatus('Dealer checks for Blackjack…');
      await sleep(750);
    }
    if (playerBJ || isBlackjack(G.dealer.cards)) {
      await revealHole();
      await sleep(250);
      await settle();
      return;
    }
    G.phase = 'player';
    await nextHand();
  }

  /** Moves play to the next unfinished hand, or to the dealer when none are left. */
  async function nextHand() {
    const idx = G.hands.findIndex((h) => !h.done);
    if (idx === -1) { await dealerTurn(); return; }
    G.active = idx;
    const h = G.hands[idx];
    updateAll();
    if (h.splitAces || handValue(h.cards).total === 21) {
      h.done = true;
      await sleep(T().beat + 100);
      await nextHand();
      return;
    }
    setStatus(G.hands.length > 1 ? 'Hand ' + (idx + 1) + ' of ' + G.hands.length + ' — your move' : 'Your move');
    G.busy = false;
    updateControls();
  }

  async function hit() {
    if (!canAct()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    await dealTo(h);
    const total = handValue(h.cards).total;
    if (total > 21) {
      h.bust = true;
      h.done = true;
      Sound.play('bust');
      setStatus('Bust!', 'lose');
      await sleep(T().beat + 250);
      await nextHand();
    } else if (total === 21) {
      h.done = true;
      await sleep(T().beat);
      await nextHand();
    } else {
      G.busy = false;
      updateControls();
    }
  }

  async function stand() {
    if (!canAct()) return;
    G.busy = true;
    updateControls();
    Sound.play('click');
    cur().done = true;
    await nextHand();
  }

  async function doubleDown() {
    if (!canDouble()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    S.balance -= h.bet;
    h.bet *= 2;
    h.doubled = true;
    save();
    Sound.play('chip');
    updateHUD();
    updateHandUI(h);
    await sleep(250);
    await dealTo(h);
    if (handValue(h.cards).total > 21) {
      h.bust = true;
      Sound.play('bust');
      setStatus('Bust!', 'lose');
    }
    h.done = true;
    await sleep(T().beat + 150);
    await nextHand();
  }

  async function split() {
    if (!canSplit()) return;
    G.busy = true;
    updateControls();
    const h = cur();
    const idx = G.active;
    S.balance -= h.bet;
    save();
    Sound.play('chip');

    const nh = newHand(h.bet);
    nh.fromSplit = true;
    h.fromSplit = true;
    const second = h.cards.pop();
    withFlip(() => {
      G.hands.splice(idx + 1, 0, nh);
      buildHandWrap(nh);
      layoutHands();
      nh.handEl.appendChild(second.el);
      nh.cards.push(second);
      nh.handEl.dataset.n = 1;
      h.handEl.dataset.n = h.cards.length;
    });
    updateAll();
    updateHUD();
    setStatus('Split!');
    await sleep(T().deal + 100);

    await dealTo(h);
    await dealTo(nh);
    if (second.rank === 'A') { h.splitAces = true; nh.splitAces = true; }
    await nextHand();
  }

  function dealerShouldHit() {
    const v = handValue(G.dealer.cards);
    if (v.total < 17) return true;
    return v.total === 17 && v.soft && S.settings.hitSoft17;
  }

  async function dealerTurn() {
    G.phase = 'dealer';
    G.busy = true;
    G.active = -1;
    updateAll();
    updateControls();
    const anyLive = G.hands.some((h) => handValue(h.cards).total <= 21);
    await revealHole();
    if (anyLive) {
      setStatus("Dealer's turn");
      while (dealerShouldHit()) {
        await sleep(T().dealer);
        await dealTo(G.dealer);
      }
    }
    await sleep(T().beat + 100);
    await settle();
  }

  async function settle() {
    G.phase = 'resolving';
    G.busy = true;
    const dealerCards = G.dealer.cards;
    const dTotal = handValue(dealerCards).total;
    const dealerBJ = isBlackjack(dealerCards);
    const dealerBust = dTotal > 21;

    let net = 0, wins = 0, losses = 0, pushes = 0, blackjacks = 0;
    G.hands.forEach((h) => {
      const v = handValue(h.cards).total;
      let outcome;
      if (v > 21) outcome = 'bust';
      else if (isNatural(h)) outcome = dealerBJ ? 'push' : 'blackjack';
      else if (dealerBJ) outcome = 'lose';
      else if (dealerBust) outcome = 'win';
      else if (v > dTotal) outcome = 'win';
      else if (v < dTotal) outcome = 'lose';
      else outcome = 'push';

      let payout = 0;
      if (outcome === 'win') payout = h.bet * 2;
      else if (outcome === 'blackjack') payout = h.bet * 2.5;   // 3:2
      else if (outcome === 'push') payout = h.bet;

      S.balance += payout;
      net += payout - h.bet;
      h.result = outcome;
      S.stats.played++;
      if (outcome === 'win' || outcome === 'blackjack') wins++;
      else if (outcome === 'push') pushes++;
      else losses++;
      if (outcome === 'blackjack') blackjacks++;
    });

    S.stats.wins += wins;
    S.stats.losses += losses;
    S.stats.pushes += pushes;
    S.stats.blackjacks += blackjacks;
    S.stats.net += net;
    S.stats.bestBalance = Math.max(S.stats.bestBalance, S.balance);
    save();

    // message + sound
    let msg, kind;
    const single = G.hands.length === 1 ? G.hands[0] : null;
    if (single) {
      switch (single.result) {
        case 'blackjack': msg = 'Blackjack! You win ' + fmt(net); kind = 'win'; break;
        case 'win': msg = (dealerBust ? 'Dealer busts! ' : '') + 'You win ' + fmt(net); kind = 'win'; break;
        case 'push': msg = 'Push — your bet is returned'; kind = 'push'; break;
        case 'bust': msg = 'Bust! You lose ' + fmt(single.bet); kind = 'lose'; break;
        default: msg = (dealerBJ ? 'Dealer has Blackjack. ' : 'Dealer wins. ') + 'You lose ' + fmt(single.bet); kind = 'lose';
      }
    } else {
      const detail = wins + ' won · ' + losses + ' lost' + (pushes ? ' · ' + pushes + ' push' : '');
      if (net > 0) { msg = 'You win ' + fmt(net) + ' overall (' + detail + ')'; kind = 'win'; }
      else if (net < 0) { msg = 'You lose ' + fmt(-net) + ' overall (' + detail + ')'; kind = 'lose'; }
      else { msg = 'Even — ' + detail; kind = 'push'; }
    }
    setStatus(msg, kind);

    const allBust = G.hands.every((h) => h.bust);
    if (blackjacks > 0 && net > 0) Sound.play('blackjack');
    else if (net > 0) Sound.play('win');
    else if (net < 0) { if (!allBust) Sound.play('lose'); }
    else Sound.play('push');
    if (net > 0) burst(blackjacks > 0 ? 40 : 24);

    updateAll();
    updateHUD();
    G.phase = 'betting';
    G.busy = false;
    stageBet();
    updateHUD();
    updateControls();

    if (S.balance < MIN_BET) await outOfChips();
  }

  async function outOfChips() {
    G.busy = true;
    updateControls();
    await sleep(900);
    await ask({
      title: 'Out of chips',
      text: 'You have run out of chips. Here is a fresh ' + fmt(START_BALANCE) + ' bankroll — good luck!',
      ok: 'Continue', cancel: null
    });
    S.balance = START_BALANCE;
    save();
    stageBet();
    G.busy = false;
    setStatus('Fresh bankroll — place your bet');
    updateHUD();
    updateControls();
  }

  /* =====================  betting  ===================== */
  function addChip(v) {
    if (G.busy || G.phase !== 'betting') return;
    if (G.bet + v > S.balance) return;
    G.bet += v;
    Sound.play('chip');
    const btn = chipButtons.find((b) => Number(b.dataset.value) === v);
    if (btn) { btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump'); }
    updateHUD();
    updateControls();
  }

  function clearBet() {
    if (G.busy || G.phase !== 'betting' || G.bet === 0) return;
    G.bet = 0;
    Sound.play('click');
    updateHUD();
    updateControls();
  }

  /* =====================  new game  ===================== */
  async function newGame() {
    if (G.busy) return;
    if (G.phase === 'player') {
      const ok = await ask({
        title: 'Start a new game?',
        text: 'The current hand will be forfeited and your bet will be lost.',
        ok: 'New game', cancel: 'Keep playing', danger: true
      });
      if (!ok || G.busy || G.phase !== 'player') return;
      let lost = 0;
      G.hands.forEach((h) => { lost += h.bet; S.stats.played++; S.stats.losses++; });
      S.stats.net -= lost;
    }
    Sound.play('click');
    clearTable();
    G.phase = 'betting';
    G.busy = false;
    if (S.balance < MIN_BET) { S.balance = START_BALANCE; toast('Fresh bankroll added'); }
    save();
    stageBet();
    setStatus('Place your bet to start');
    updateHUD();
    updateControls();
  }

  /* =====================  dialogs  ===================== */
  function ask(opts) {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = opts.title;
      els.confirmText.textContent = opts.text;
      els.confirmOk.textContent = opts.ok || 'OK';
      els.confirmOk.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      els.confirmCancel.hidden = !opts.cancel;
      if (opts.cancel) els.confirmCancel.textContent = opts.cancel;
      const dlg = els.dlgConfirm;
      const onClose = () => {
        dlg.removeEventListener('close', onClose);
        resolve(dlg.returnValue === 'ok');
      };
      dlg.addEventListener('close', onClose);
      dlg.returnValue = '';
      dlg.showModal();
    });
  }

  function renderStats() {
    const st = S.stats;
    const rate = st.played ? (st.wins / st.played) * 100 : null;
    const sign = st.net > 0 ? '+' : (st.net < 0 ? '−' : '');
    const vals = {
      played: st.played, wins: st.wins, losses: st.losses, pushes: st.pushes, blackjacks: st.blackjacks,
      rate: rate === null ? '—' : rate.toFixed(1) + '%',
      net: sign + fmt(Math.abs(st.net)),
      best: fmt(st.bestBalance)
    };
    document.querySelectorAll('[data-stat]').forEach((el) => { el.textContent = vals[el.dataset.stat]; });
    els.statNet.className = st.net > 0 ? 'pos' : (st.net < 0 ? 'neg' : '');
    els.rateBar.style.width = (rate || 0) + '%';
  }

  /* =====================  settings  ===================== */
  function applySettings() {
    const s = S.settings;
    Sound.setSfx(s.sfx);
    Sound.setVolume(s.volume);
    Sound.setMusic(s.music);
    els.btnSound.classList.toggle('off', !s.sfx);
    els.btnSound.setAttribute('aria-pressed', String(s.sfx));
    els.btnMusic.classList.toggle('on', s.music);
    els.btnMusic.classList.toggle('off', !s.music);
    els.btnMusic.setAttribute('aria-pressed', String(s.music));
    els.setSfx.checked = s.sfx;
    els.setMusic.checked = s.music;
    els.setVolume.value = Math.round(s.volume * 100);
    els.setSoft17.checked = s.hitSoft17;
    els.setFast.checked = s.fast;
    els.artRule.textContent = s.hitSoft17 ? 'DEALER HITS SOFT 17' : 'DEALER STANDS ON ALL 17s';
  }

  function changeSetting(key, value) {
    S.settings[key] = value;
    applySettings();
    save();
  }

  async function resetProgress() {
    if (G.busy) { toast('Finish the current round first'); return; }
    const ok = await ask({
      title: 'Reset progress?',
      text: 'This erases your balance and statistics and starts again with ' + fmt(START_BALANCE) + '. Your settings are kept.',
      ok: 'Reset', cancel: 'Cancel', danger: true
    });
    if (!ok) return;
    S.balance = START_BALANCE;
    S.lastBet = 25;
    S.stats = defaults().stats;
    save();
    clearTable();
    G.phase = 'betting';
    G.busy = false;
    stageBet();
    setStatus('Progress reset — place your bet');
    updateHUD();
    updateControls();
    renderStats();
    els.dlgSettings.close();
  }

  /* =====================  effects  ===================== */
  function burst(count) {
    if (reduceMotion.matches) return;
    const colors = ['#f0cf7a', '#ffffff', '#2fbf71', '#ffd9a0'];
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.className = 'spark';
      const a = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 180;
      p.style.setProperty('--dx', Math.cos(a) * dist + 'px');
      p.style.setProperty('--dy', (Math.sin(a) * dist - 60) + 'px');
      p.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
      p.style.setProperty('--c', colors[i % colors.length]);
      p.style.animationDelay = (Math.random() * 0.12) + 's';
      els.fx.appendChild(p);
      p.addEventListener('animationend', () => p.remove());
    }
  }

  /* =====================  wiring  ===================== */
  function buildChips() {
    CHIPS.forEach((c) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.value = c.value;
      b.style.setProperty('--c', c.color);
      b.setAttribute('aria-label', 'Add ' + c.value + ' dollar chip');
      b.innerHTML = '<span>' + c.value + '</span>';
      b.addEventListener('click', () => addChip(c.value));
      els.chips.appendChild(b);
      chipButtons.push(b);
    });
  }

  function bindEvents() {
    els.deal.addEventListener('click', startRound);
    els.clear.addEventListener('click', clearBet);
    els.hit.addEventListener('click', hit);
    els.stand.addEventListener('click', stand);
    els.double.addEventListener('click', doubleDown);
    els.split.addEventListener('click', split);
    els.btnNew.addEventListener('click', newGame);

    els.btnSound.addEventListener('click', () => { changeSetting('sfx', !S.settings.sfx); Sound.play('click'); });
    els.btnMusic.addEventListener('click', () => changeSetting('music', !S.settings.music));
    els.btnStats.addEventListener('click', () => { renderStats(); els.dlgStats.showModal(); Sound.play('click'); });
    els.btnSettings.addEventListener('click', () => { els.dlgSettings.showModal(); Sound.play('click'); });

    els.setSfx.addEventListener('change', () => { changeSetting('sfx', els.setSfx.checked); Sound.play('click'); });
    els.setMusic.addEventListener('change', () => changeSetting('music', els.setMusic.checked));
    els.setVolume.addEventListener('input', () => { S.settings.volume = els.setVolume.value / 100; Sound.setVolume(S.settings.volume); });
    els.setVolume.addEventListener('change', () => { save(); Sound.play('chip'); });
    els.setSoft17.addEventListener('change', () => changeSetting('hitSoft17', els.setSoft17.checked));
    els.setFast.addEventListener('change', () => changeSetting('fast', els.setFast.checked));
    els.btnReset.addEventListener('click', resetProgress);

    // close buttons + click on the backdrop closes a dialog
    document.addEventListener('click', (e) => {
      const c = e.target.closest('[data-close]');
      if (c) { const d = c.closest('dialog'); if (d) d.close(); }
    });
    document.querySelectorAll('dialog.modal').forEach((d) => {
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    });

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const k = e.key.toLowerCase();
      if (k === 'h') hit();
      else if (k === 's') stand();
      else if (k === 'd') doubleDown();
      else if (k === 'p') split();
      else if (k === 'c') clearBet();
      else if (k === 'enter' || k === ' ') {
        if (tag === 'button') return;
        if (G.phase === 'betting') { e.preventDefault(); startRound(); }
      } else if (k.length === 1 && k >= '1' && k <= String(CHIPS.length)) {
        addChip(CHIPS[Number(k) - 1].value);
      }
    });

    window.addEventListener('beforeunload', save);
  }

  function init() {
    buildChips();
    bindEvents();
    applySettings();
    stageBet();
    updateShoe();
    updateHUD();
    updateControls();
    setStatus('Place your bet to start');
  }

  init();
})();
