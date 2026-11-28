/* Royal 21 — cards.js
   Deck creation, unbiased shuffling, hand maths and playing-card rendering. */
(function (global) {
  'use strict';

  const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const SYMBOL_ID = { spades: 's-spade', hearts: 's-heart', diamonds: 's-diamond', clubs: 's-club' };
  const RANK_NAMES = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King' };

  function rankValue(rank) {
    if (rank === 'A') return 11;
    if (rank === 'J' || rank === 'Q' || rank === 'K') return 10;
    return parseInt(rank, 10);
  }

  /** A standard 52-card deck. */
  function createDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        deck.push({ rank, suit, value: rankValue(rank), id: rank + '-' + suit, el: null });
      }
    }
    return deck;
  }

  /** Unbiased random integer in [0, n) using the Web Crypto API when available. */
  function randomInt(n) {
    const c = global.crypto;
    if (c && c.getRandomValues) {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / n) * n;
      let x;
      do { c.getRandomValues(buf); x = buf[0]; } while (x >= limit);
      return x % n;
    }
    return Math.floor(Math.random() * n);
  }

  /** Fisher–Yates shuffle (in place). */
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  /** Best total for a hand. Aces count as 11 unless that would bust, then 1. */
  function handValue(cards) {
    let total = 0, aces = 0;
    for (const c of cards) {
      total += c.value;
      if (c.rank === 'A') aces++;
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, soft: aces > 0 };
  }

  function isBlackjack(cards) {
    return cards.length === 2 && handValue(cards).total === 21;
  }

  function cardName(card) {
    return (RANK_NAMES[card.rank] || card.rank) + ' of ' + card.suit;
  }

  /* ---------- rendering ---------- */

  const L = 0.36, C = 0.5, R = 0.64;
  const PIPS = {
    '2': [[C, .17], [C, .83]],
    '3': [[C, .17], [C, .5], [C, .83]],
    '4': [[L, .17], [R, .17], [L, .83], [R, .83]],
    '5': [[L, .17], [R, .17], [C, .5], [L, .83], [R, .83]],
    '6': [[L, .17], [R, .17], [L, .5], [R, .5], [L, .83], [R, .83]],
    '7': [[L, .17], [R, .17], [C, .335], [L, .5], [R, .5], [L, .83], [R, .83]],
    '8': [[L, .17], [R, .17], [C, .335], [L, .5], [R, .5], [C, .665], [L, .83], [R, .83]],
    '9': [[L, .17], [R, .17], [L, .39], [R, .39], [C, .5], [L, .61], [R, .61], [L, .83], [R, .83]],
    '10': [[L, .17], [R, .17], [C, .28], [L, .39], [R, .39], [L, .61], [R, .61], [C, .72], [L, .83], [R, .83]]
  };

  function suitSvg(suit, cls, style) {
    return '<svg class="suit ' + (cls || '') + '"' + (style ? ' style="' + style + '"' : '') +
      ' viewBox="0 0 100 100" aria-hidden="true"><use href="#' + SYMBOL_ID[suit] + '"/></svg>';
  }

  function faceHTML(card) {
    const { rank, suit } = card;
    const corner = (pos) =>
      '<div class="corner ' + pos + '"><span>' + rank + '</span>' + suitSvg(suit) + '</div>';
    let center = '';
    if (rank === 'A') {
      center = suitSvg(suit, 'pip ace', 'left:50%;top:50%');
    } else if (rank === 'J' || rank === 'Q' || rank === 'K') {
      center = '<div class="court">' + suitSvg(suit, 'court-suit tl') +
        '<span class="court-letter">' + rank + '</span>' + suitSvg(suit, 'court-suit br') + '</div>';
    } else {
      center = PIPS[rank].map(function (p) {
        return suitSvg(suit, 'pip' + (p[1] > 0.5 ? ' flip' : ''),
          'left:' + (p[0] * 100) + '%;top:' + (p[1] * 100) + '%');
      }).join('');
    }
    return corner('tl') + center + corner('br');
  }

  /** Builds the DOM element for a card. Face-down cards keep their face hidden via CSS. */
  function createCardElement(card, faceDown) {
    const el = document.createElement('div');
    const red = card.suit === 'hearts' || card.suit === 'diamonds';
    el.className = 'card ' + (red ? 'red' : 'black') + (faceDown ? ' down' : '');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', faceDown ? 'Face-down card' : cardName(card));
    el.dataset.name = cardName(card);
    el.innerHTML =
      '<div class="card-inner">' +
        '<div class="face front">' + faceHTML(card) + '</div>' +
        '<div class="face back"><div class="back-frame">' + suitSvg('spades', 'back-mark') + '</div></div>' +
      '</div>';
    return el;
  }

  function setFaceDown(el, down) {
    el.classList.toggle('down', down);
    el.setAttribute('aria-label', down ? 'Face-down card' : el.dataset.name);
  }

  global.BJ = global.BJ || {};
  global.BJ.Cards = {
    createDeck, shuffle, handValue, isBlackjack, cardName,
    createCardElement, setFaceDown, rankValue
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.BJ.Cards;
})(typeof window !== 'undefined' ? window : globalThis);
