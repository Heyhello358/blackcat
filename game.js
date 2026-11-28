(() => {
  'use strict';
  const Cards = window.BJ.Cards;
  const hand = document.getElementById('card-hand');
  const drawButton = document.getElementById('btn-draw');
  const clearButton = document.getElementById('btn-clear');
  const newButton = document.getElementById('btn-new');
  const status = document.getElementById('status');
  const count = document.getElementById('draw-count');
  const remaining = document.getElementById('remaining');
  const collected = document.getElementById('collected');
  let deck = [];
  let drawn = [];

  function update() {
    count.textContent = drawn.length + ' / 52';
    remaining.textContent = deck.length;
    collected.textContent = drawn.length;
    drawButton.disabled = deck.length === 0;
    drawButton.textContent = deck.length ? 'Draw a card' : 'Deck complete';
  }

  function draw() {
    if (!deck.length) return;
    const card = deck.pop();
    drawn.push(card);
    hand.appendChild(Cards.createCardElement(card, false));
    hand.dataset.n = String(drawn.length);
    status.textContent = Cards.cardName(card) + ' — ' + deck.length + ' cards left in the deck.';
    update();
    if (!deck.length) status.textContent = 'You explored all 52 cards. Start a new deck to explore again!';
  }

  function clearCollection() {
    drawn = [];
    hand.replaceChildren();
    hand.dataset.n = '0';
    status.textContent = 'Collection cleared. The remaining deck is unchanged.';
    update();
  }

  function newDeck() {
    deck = Cards.shuffle(Cards.createDeck());
    drawn = [];
    hand.replaceChildren();
    hand.dataset.n = '0';
    status.textContent = 'A fresh deck is shuffled. Draw your first card!';
    update();
  }

  drawButton.addEventListener('click', draw);
  clearButton.addEventListener('click', clearCollection);
  newButton.addEventListener('click', newDeck);
  newDeck();
})();