// The DOM half of the HUD: bounty, bugs, integrity, scans, inventory slots,
// the hunter board and short-lived toasts. The module caches the last value of
// every field so it only touches the DOM when something actually changes.

import { BLOCKS, BUG_ORDER, BUG_TIERS, HOLDABLE, SCAN_CHARGES } from './config.js';

const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const money = (n) => `$${n}`;

export function createHud() {
  const byId = (id) => document.getElementById(id);
  const nodes = {
    hud: byId('hud'),
    bountyValue: byId('bounty-value'),
    bountyTarget: byId('bounty-target-value'),
    bountyLeft: byId('bounty-left'),
    bountyProgress: byId('bounty-progress'),
    bugs: byId('bugs-value'),
    bugsTotal: byId('bugs-total'),
    integrity: byId('integrity-value'),
    integrityPanel: byId('integrity-panel'),
    integrityFill: byId('integrity-fill'),
    scans: byId('scans-value'),
    scanPips: byId('scan-pips'),
    scanBtn: byId('scan-btn'),
    score: byId('score-value'),
    clock: byId('clock'),
    boardProgress: byId('board-progress'),
    boardEmpty: byId('board-empty'),
    boardFoundWrap: byId('board-found-wrap'),
    boardFound: byId('board-found'),
    boardFoundCount: byId('board-found-count'),
    boardSkippedWrap: byId('board-skipped-wrap'),
    boardSkipped: byId('board-skipped'),
    boardSkippedCount: byId('board-skipped-count'),
    boardFoundTotal: byId('board-found-total'),
    boardSkippedTotal: byId('board-skipped-total'),
    inventory: byId('inventory'),
    toast: byId('toast'),
    toastTier: byId('toast').querySelector('.tier'),
    toastMsg: byId('toast').querySelector('.msg'),
    toastPay: byId('toast').querySelector('.pay'),
    claimFlash: byId('claim-flash'),
    integritySub: byId('integrity-sub'),
    bountySkipped: byId('bounty-skipped').querySelector('b'),
    scanLive: byId('scan-live'),
    seedTag: byId('seed-tag'),
  };

  const pips = [];
  for (let i = 0; i < SCAN_CHARGES; i++) {
    const pip = document.createElement('i');
    pip.className = 'pip';
    nodes.scanPips.append(pip);
    pips.push(pip);
  }

  const slots = new Map();
  for (const id of HOLDABLE) {
    const block = BLOCKS[id];
    const root = document.createElement('div');
    root.className = 'slot';
    root.dataset.kind = block.key;
    const swatch = document.createElement('div');
    swatch.className = 'swatch';
    swatch.style.background = block.top ?? block.color;
    const count = document.createElement('div');
    count.className = 'count';
    count.textContent = '0';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = block.name;
    root.append(swatch, count, name);
    nodes.inventory.append(root);
    slots.set(id, { root, count, value: -1 });
  }

  const last = {
    bounty: -1, target: -1, bugs: -1, total: -1, integrity: -1, scans: -1,
    score: -1, clock: '', found: '', skipped: '', spent: -1, claim: -1,
    skippedTotal: -1, scanActive: null, seed: -1,
  };
  let toastTimer = 0;

  const tierClass = (tier) => `tier-${String(tier).toLowerCase()}`;

  function bugRow(bug, skipped = false) {
    const row = document.createElement('div');
    row.className = `bug-row ${tierClass(bug.tier)}${skipped ? ' skipped' : ''}`;
    const tier = document.createElement('span');
    tier.className = 'tier';
    tier.textContent = skipped ? `SKIPPED ${bug.tier}` : bug.tier;
    const depth = document.createElement('span');
    depth.className = 'depth';
    depth.textContent = `depth ${bug.depth}`;
    const pay = document.createElement('span');
    pay.className = 'pay';
    pay.textContent = skipped ? `-$${bug.pay}` : `+$${bug.pay}`;
    row.append(tier, depth, pay);
    return row;
  }

  return {
    nodes,
    formatTime,
    setVisible(visible) {
      nodes.hud.classList.toggle('live', visible);
    },
    bindScan(fn) {
      nodes.scanBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        fn();
      });
    },
    bindMute(fn) {
      nodes.scanBtn.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        fn();
      });
    },
    render(state) {
      if (state.bounty !== undefined && state.bounty !== last.bounty) {
        last.bounty = state.bounty;
        nodes.bountyValue.textContent = money(state.bounty);
      }
      if (state.target !== undefined && state.target !== last.target) {
        last.target = state.target;
        nodes.bountyTarget.textContent = money(state.target);
      }
      if (state.bounty !== undefined) {
        const pct = state.target ? Math.min(100, (state.bounty / state.target) * 100) : 0;
        nodes.bountyProgress.style.width = `${pct}%`;
        nodes.bountyLeft.textContent = `${money(Math.max(0, (state.target ?? 0) - state.bounty))} to go`;
      }
      if (state.bugsFound !== undefined && state.bugsFound !== last.bugs) {
        last.bugs = state.bugsFound;
        nodes.bugs.textContent = String(state.bugsFound);
      }
      if (state.bugsTotal !== undefined && state.bugsTotal !== last.total) {
        last.total = state.bugsTotal;
        nodes.bugsTotal.textContent = String(state.bugsTotal);
      }
      if (state.integrity !== undefined && state.integrity !== last.integrity) {
        last.integrity = state.integrity;
        nodes.integrity.textContent = String(state.integrity);
        nodes.integrityPanel.setAttribute('aria-label', `island integrity ${state.integrity} percent`);
        nodes.integrityFill.style.width = `${state.integrity}%`;
        nodes.integrityPanel.classList.toggle('warning', state.integrity <= 40 && state.integrity > 18);
        nodes.integrityPanel.classList.toggle('critical', state.integrity <= 18);
        nodes.integrityFill.classList.toggle('low', state.integrity <= 40 && state.integrity > 18);
        nodes.integrityFill.classList.toggle('crit', state.integrity <= 18);
        nodes.integrityPanel.classList.toggle('imminent', state.integrity <= 4);
      }
      if (state.skippedTotal !== undefined && state.skippedTotal !== last.skippedTotal) {
        last.skippedTotal = state.skippedTotal;
        nodes.bountySkipped.textContent = money(state.skippedTotal);
      }
      if (state.scanActive !== undefined && state.scanActive !== last.scanActive) {
        last.scanActive = state.scanActive;
        nodes.scanLive.hidden = !state.scanActive;
      }
      if (state.seed !== undefined && state.seed !== last.seed) {
        last.seed = state.seed;
        nodes.seedTag.textContent = `seed ${state.seed}`;
      }
      if (state.blocksSpent !== undefined && state.blocksSpent !== last.spent) {
        last.spent = state.blocksSpent;
        nodes.integritySub.textContent = `${state.blocksSpent} block${state.blocksSpent === 1 ? '' : 's'} spent`;
      }
      if (state.scans !== undefined && state.scans !== last.scans) {
        last.scans = state.scans;
        nodes.scans.textContent = `${state.scans}/${SCAN_CHARGES}`;
        // A pip is lit while its charge is still available; spent once used.
        pips.forEach((pip, i) => pip.classList.toggle('spent', i >= state.scans));
        nodes.scanBtn.disabled = state.scans <= 0;
        nodes.scanBtn.textContent = state.scans > 0 ? 'Q · scan' : 'no scans';
      }
      if (state.clock !== undefined && state.clock !== last.clock) {
        last.clock = state.clock;
        nodes.clock.textContent = state.clock;
      }
      if (state.board) {
        const { found, skipped, target } = state.board;
        const foundKey = found.map((b) => `${b.id}:${b.tier}:${b.depth}`).join('|');
        if (foundKey !== last.found) {
          last.found = foundKey;
          nodes.boardFound.replaceChildren(...found.slice().reverse().map((b) => bugRow(b)));
          nodes.boardFoundCount.textContent = String(found.length);
          nodes.boardFoundWrap.hidden = found.length === 0;
          nodes.boardEmpty.hidden = found.length > 0 || skipped.length > 0;
        }
        const skipKey = skipped.map((b) => `${b.id}:${b.tier}:${b.depth}`).join('|');
        if (skipKey !== last.skipped) {
          last.skipped = skipKey;
          nodes.boardSkipped.replaceChildren(...skipped.map((b) => bugRow(b, true)));
          nodes.boardSkippedCount.textContent = String(skipped.length);
          nodes.boardSkippedWrap.classList.toggle('show', skipped.length > 0);
          nodes.boardEmpty.hidden = found.length > 0 || skipped.length > 0;
        }
        const foundTotal = found.reduce((sum, b) => sum + b.pay, 0);
        const skippedTotal = skipped.reduce((sum, b) => sum + b.pay, 0);
        nodes.boardFoundTotal.textContent = money(foundTotal);
        nodes.boardSkippedTotal.textContent = money(skippedTotal);
        nodes.boardProgress.textContent = `${money(foundTotal)} / ${money(target ?? 0)}`;
      }
      if (state.inventory) {
        for (const [id, slot] of slots) {
          const value = state.inventory[id] ?? 0;
          if (value !== slot.value) {
            slot.value = value;
            slot.count.textContent = String(value);
          }
          slot.root.classList.toggle('held', state.selected === id);
        }
      }
      if (state.toast !== undefined && state.toast !== null) {
        this.showToast(state.toast);
      }
    },
    showToast({ tier = null, message = '', pay = null, ms = 1900, warn = false }) {
      const toast = nodes.toast;
      toast.className = warn ? 'show warn' : 'show';
      nodes.toastTier.textContent = tier ? `${tier} BUG` : '';
      nodes.toastMsg.textContent = message;
      nodes.toastPay.textContent = pay !== null ? `+$${pay}` : '';
      if (tier) toast.classList.add(tierClass(tier));
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.classList.remove('show');
      }, ms);
    },
    toast(text, ms = 1700) {
      this.showToast({ message: text, ms });
    },
    /** A big, short-lived +$N over the crosshair when a bug pays out. Keyed by
     * the claim's id, so two claims of the same value both animate. */
    flash(bug) {
      if (!bug) return;
      const key = bug.id ?? bug.pay;
      if (key === this.lastFlash) return;
      this.lastFlash = key;
      const node = nodes.claimFlash;
      node.textContent = `+$${bug.pay}`;
      node.classList.remove('pop');
      void node.offsetWidth;
      node.classList.add('pop');
    },
    hideToast() {
      nodes.toast.classList.remove('show');
    },
    tierName(tier) { return BUG_TIERS[tier]?.name ?? tier; },
    tierOrder: BUG_ORDER,
    money,
  };
}
