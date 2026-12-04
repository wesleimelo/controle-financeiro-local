/* Meu Dinheiro — interface. Toda a matemática fica em logic.js; aqui só tela, eventos e armazenamento. */
(function () {
  'use strict';
  const L = FinLogic;
  const VERSION = '1.3.0';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fm = (c) => L.formatMoney(c);

  let S = null; // estado do app (carregado do IndexedDB)
  const UI = { tab: 'home', ym: L.ymOf(L.todayStr()), q: '', type: '', status: '', cat: '', method: '', acc: '', scope: 'month', shortcuts: [], planMode: 'month' };

  // ---------- ícones ----------
  const I = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    left: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  };

  // ---------- persistência ----------
  let saving = Promise.resolve();
  function persist() {
    saving = saving.then(() => DB.set('state', S)).catch((e) => toast('Não consegui salvar os dados: ' + (e && e.message ? e.message : e), { err: true, ms: 9000 }));
    return saving;
  }
  const refreshers = new Set();
  function bindLive(layer, draw) { layer._refresh = draw; refreshers.add(draw); draw(); }
  function commit() { persist(); render(); refreshers.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }

  // ---------- datas ----------
  const shortDate = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const fullDate = (d) => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
  function dayLabel(date) {
    const t = L.todayStr();
    if (date === t) return 'Hoje';
    if (date === L.addDays(t, -1)) return 'Ontem';
    if (date === L.addDays(t, 1)) return 'Amanhã';
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
  }
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const shortMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', ''); };
  const dateTimeBR = (iso) => { const d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
  const dueText = (m, today) => {
    const n = L.daysBetween(today, m.date);
    if (n === 0) return 'vence hoje'; if (n === 1) return 'vence amanhã'; if (n === -1) return 'venceu ontem';
    return n < 0 ? `atrasado há ${-n} dias` : `vence em ${n} dias`;
  };

  // ---------- avisos, folhas e diálogos ----------
  let toastTimer = null;
  function toast(msg, { action, onAction, err, ms = 5500 } = {}) {
    const root = $('#toast-root');
    clearTimeout(toastTimer);
    root.innerHTML = `<div class="toast ${err ? 'err' : ''}" role="status"><span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}</div>`;
    const btn = $('button', root);
    if (btn) btn.onclick = () => { root.innerHTML = ''; clearTimeout(toastTimer); onAction && onAction(); };
    toastTimer = setTimeout(() => { root.innerHTML = ''; }, ms);
  }

  const layers = [];
  function syncViewport() {
    const vv = window.visualViewport, root = $('#sheet-root');
    if (!vv || !root) return;
    root.style.top = vv.offsetTop + 'px';
    root.style.height = vv.height + 'px';
    root.style.bottom = 'auto';
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', syncViewport); visualViewport.addEventListener('scroll', syncViewport); }

  function openLayer(html) {
    const layer = document.createElement('div');
    layer.className = 'layer';
    layer.innerHTML = html;
    clearTimeout(toastTimer); $('#toast-root').innerHTML = '';
    $('#sheet-root').appendChild(layer);
    layers.push(layer);
    document.body.style.overflow = 'hidden';
    syncViewport();
    requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('open')));
    return layer;
  }
  function closeLayer(layer) {
    if (!layer || !layer.isConnected) return;
    layer.classList.remove('open');
    if (layer._refresh) refreshers.delete(layer._refresh);
    const i = layers.indexOf(layer);
    if (i > -1) layers.splice(i, 1);
    if (!layers.length) document.body.style.overflow = '';
    setTimeout(() => layer.remove(), 230);
  }
  const closeAllLayers = () => layers.slice().forEach(closeLayer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && layers.length) { const top = layers[layers.length - 1]; if (top.dataset.locked !== '1') closeLayer(top); } });

  function sheet({ title, body, foot = '', full = false, locked = false }) {
    const layer = openLayer(`<div class="scrim"></div><div class="sheet ${full ? 'full' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grab"></div><div class="head"><h3>${esc(title)}</h3>${locked ? '' : '<button type="button" class="icon-btn" data-close aria-label="Fechar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>'}</div>
      <div class="body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</div>`);
    if (locked) layer.dataset.locked = '1';
    layer.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]') || (!locked && e.target.classList.contains('scrim'))) closeLayer(layer);
    });
    return layer;
  }

  function ask({ title, text, ok = 'Confirmar', danger = false, cancel = 'Cancelar' }) {
    return new Promise((resolve) => {
      const layer = openLayer(`<div class="scrim"></div><div class="dialog"><div class="box" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <h4>${esc(title)}</h4><p>${esc(text)}</p><div class="btns"><button type="button" class="btn" data-r="0">${esc(cancel)}</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button></div></div></div>`);
      layer.dataset.locked = '1';
      layer.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (b) { closeLayer(layer); resolve(b.dataset.r === '1'); }
        else if (e.target.classList.contains('scrim')) { closeLayer(layer); resolve(false); }
      });
    });
  }

  async function saveFile(name, text, mimes) {
    for (const mime of mimes) {
      try {
        const file = new File([text], name, { type: mime });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name });
          return 'shared';
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(new Blob([text], { type: mimes[0] }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'downloaded';
  }

  // ---------- peças de tela ----------
  const tcls = (t) => (t === 'card' ? 'cc' : t);
  const sign = (m) => (m.type === 'in' ? '+' : m.type === 'out' || m.type === 'card' ? '−' : '');
  const amtClass = (m) => (m.type === 'in' ? 'green' : m.type === 'out' ? 'red' : m.type === 'card' ? 'purple' : 'blue');

  function movInfo(m) {
    const c = L.getCategory(S, m.categoryId), a = L.getAccount(S, m.accountId), to = m.toAccountId ? L.getAccount(S, m.toAccountId) : null;
    if (m.type === 'card') {
      const cd = L.getCard(S, m.cardId), inv = cd ? L.invoiceInfo(cd, m.date) : null;
      return { icon: c ? c.emoji : '💳', sub: `${c ? c.name : 'Outros'} · 💳 ${cd ? cd.name : 'Cartão'}${inv ? ' · fatura ' + shortDate(inv.dueDate) : ''}` };
    }
    if (m.cardPayment) { const cd = L.getCard(S, m.cardId); return { icon: '💳', sub: `Cartão ${cd ? cd.name : ''} · fatura de ${cap(shortMonth(m.invoiceYm))}` }; }
    const icon = m.type === 'transfer' ? '↔️' : (c ? c.emoji : '📦');
    let sub = m.type === 'transfer'
      ? `${a ? a.name : '?'} → ${to ? to.name : '?'}`
      : `${c ? c.name : 'Outros'} · ${a ? a.name : '?'}${m.method && m.method !== 'Outro' ? ' · ' + m.method : ''}`;
    if (m.debtId) { const d = L.getDebt(S, m.debtId); if (d) sub = `${d.creditor ? d.creditor + ' · ' : ''}parcela ${m.debtNo}/${d.total} · ${a ? a.name : '?'}`; }
    return { icon, sub };
  }

  function movRow(m, { showDate = false } = {}) {
    const { icon, sub } = movInfo(m);
    const today = L.todayStr();
    const planned = m.status === 'planned';
    const late = planned && m.date < today;
    return `<button type="button" class="row" data-act="edit" data-id="${esc(m.id)}">
      <span class="ic">${icon}</span>
      <span class="mid"><span class="t">${esc(m.desc)}${planned ? `<span class="pill ${late ? 'late' : ''}">${late ? 'atrasado' : 'previsto'}</span>` : ''}</span><span class="s">${esc(sub)}</span></span>
      <span class="amt num ${amtClass(m)}">${sign(m)}${esc(fm(m.amount))}${(() => { const parts = []; if (showDate) parts.push(shortDate(m.date)); if (m.plannedAmount != null && m.plannedAmount !== m.amount) parts.push('previsto ' + fm(m.plannedAmount)); return parts.length ? `<small>${esc(parts.join(' · '))}</small>` : ''; })()}</span></button>`;
  }

  function pendRow(m, today) {
    const { icon, sub } = movInfo(m);
    const late = m.date < today;
    return `<div class="row"><button type="button" class="grow" data-act="edit" data-id="${esc(m.id)}">
      <span class="ic">${icon}</span>
      <span class="mid"><span class="t">${esc(m.desc)}</span><span class="s ${late ? 'red' : ''}">${esc(dueText(m, today))} · ${shortDate(m.date)} · ${esc(sub)}</span></span>
      <span class="amt num ${amtClass(m)}">${sign(m)}${esc(fm(m.amount))}</span></button>
      <button type="button" class="ok-btn" data-act="done" data-id="${esc(m.id)}" aria-label="${m.type === 'in' ? 'Marcar como recebido' : 'Marcar como pago'}">${I.check}</button></div>`;
  }

  function monthNav() {
    const cur = L.ymOf(L.todayStr());
    return `<div class="month-nav"><button type="button" class="icon-btn" data-act="month" data-d="-1" aria-label="Mês anterior">${I.left}</button>
      <button type="button" class="lbl" data-act="month-now" aria-label="Voltar ao mês atual">${esc(cap(L.monthLabel(UI.ym)))}</button>
      <button type="button" class="icon-btn" data-act="month" data-d="1" aria-label="Próximo mês">${I.right}</button></div>`;
  }

  function lineChart(points) {
    if (points.length < 2) return '';
    const W = 320, H = 110, vals = points.map((p) => p.balance);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min -= 1; max += 1; }
    const x = (i) => (i / (points.length - 1)) * W;
    const y = (v) => H - 8 - ((v - min) / (max - min)) * (H - 20);
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
    return `<svg class="line-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Evolução do saldo no mês">
      <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".35"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient>
      <linearGradient id="ls" x1="0" x2="1"><stop offset="0" stop-color="#4f8cff"/><stop offset="1" stop-color="#9b72ff"/></linearGradient></defs>
      <path d="${d} L${W},${H} L0,${H} Z" fill="url(#lg)"/><path d="${d}" fill="none" stroke="url(#ls)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      </svg>`;
  }

  function barsChart(series, curYm) {
    const max = Math.max(1, ...series.flatMap((r) => [r.in, r.out]));
    return `<div class="bars">${series.map((r) => `<div class="col ${r.ym === curYm ? 'cur' : ''}"><div class="pair">
      <div class="b in" style="height:${Math.max(r.in ? 3 : 0, (r.in / max) * 100)}%" title="Entradas ${esc(fm(r.in))}"></div>
      <div class="b out" style="height:${Math.max(r.out ? 3 : 0, (r.out / max) * 100)}%" title="Saídas ${esc(fm(r.out))}"></div></div>
      <div class="m">${esc(shortMonth(r.ym))}</div></div>`).join('')}</div>
      <div class="legend"><span><i class="dot" style="background:var(--green)"></i> Entradas</span><span><i class="dot" style="background:var(--red)"></i> Saídas</span></div>`;
  }

  // ---------- telas ----------
  const STARTERS = [
    { type: 'out', desc: 'Gasolina', categoryId: 'cat-carro', emoji: '⛽' },
    { type: 'out', desc: 'Alimentação', categoryId: 'cat-alimentacao', emoji: '🍽️' },
    { type: 'out', desc: 'Transporte', categoryId: 'cat-transporte', emoji: '🚌' },
    { type: 'in', desc: 'Serviço extra', categoryId: 'cat-extras', emoji: '🛠️' },
  ];

  function banners() {
    const out = [];
    const today = L.todayStr();
    if (DB.degraded) out.push(`<div class="banner warn"><span>⚠️</span><div><b>Armazenamento limitado.</b> O navegador não liberou o banco de dados (aba privada?). Seus dados podem ser apagados — faça backup com frequência.</div></div>`);
    const last = S.settings.lastBackupAt;
    const days = last ? L.daysBetween(L.todayStr(new Date(last)), today) : null;
    const snooze = localStorage.getItem('fin-snooze-backup');
    if (S.movements.length >= 3 && (days === null || days >= 7) && snooze !== today) {
      out.push(`<div class="banner warn"><span>💾</span><div><b>${days === null ? 'Você ainda não fez backup.' : `Seu último backup foi há ${days} dias.`}</b>
        Os dados ficam só neste celular. Salve uma cópia para não perder nada.<br><button type="button" class="btn primary sm" data-act="backup-now">Fazer backup agora</button></div><button type="button" class="x" data-act="snooze-backup" aria-label="Lembrar amanhã">×</button></div>`);
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
    if (ios && !localStorage.getItem('fin-hide-install') && S.movements.length >= 1) {
      out.push(`<div class="banner info"><span>📲</span><div><b>Instale na tela de início.</b> No Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. Assim o iPhone protege melhor seus dados.</div><button type="button" class="x" data-act="hide-install" aria-label="Dispensar">×</button></div>`);
    }
    return out.join('');
  }

  function homeView() {
    const today = L.todayStr(), curYm = L.ymOf(today), ym = UI.ym;
    const isCur = ym === curYm, isPast = ym < curYm;
    const sm = L.monthSummary(S, ym, today);
    const act = L.activeAccounts(S);
    let h = banners();
    h += `<div class="top stack"><h1>Meu Dinheiro</h1>${monthNav()}</div>`;

    const subs = [];
    if (isCur) { subs.push(['Livre após contas', sm.canSpend, sm.canSpend < 0 ? 'red' : '']); subs.push(['Previsto p/ fim do mês', sm.projected, sm.projected < 0 ? 'red' : '']); }
    else if (isPast) subs.push(['Resultado do mês', sm.net, sm.net < 0 ? 'red' : 'green']);
    else subs.push([`Previsto até o fim de ${shortMonth(ym)}`, sm.projected, sm.projected < 0 ? 'red' : '']);
    h += `<div class="card hero"><div class="lbl">Saldo ${isCur ? 'disponível' : 'atual (hoje)'}</div>
      <div class="big num ${sm.balance < 0 ? 'red' : ''}">${esc(fm(sm.balance))}</div>
      <div class="sub">${subs.map(([k, v, c]) => `<span>${esc(k)}<br><b class="num ${c}">${esc(fm(v))}</b></span>`).join('')}</div></div>`;

    if (act.length > 1) {
      h += `<div class="chips scroll">${act.map((a) => `<span class="chip sm">${a.type === 'dinheiro' ? '💵' : '🏦'} ${esc(a.name)} · <b class="num">${esc(fm(L.accountBalance(S, a.id)))}</b></span>`).join('')}</div>`;
    }

    // alertas
    const al = [];
    if (sm.overdueOutCount) al.push(`<button type="button" class="alert bad" data-act="pend"><span class="ico">🚨</span><span class="t"><b>${sm.overdueOutCount} ${sm.overdueOutCount > 1 ? 'contas atrasadas' : 'conta atrasada'}</b>Total ${esc(fm(sm.overdueOut))} para pagar</span><span class="go">ver ›</span></button>`);
    const soon = L.alerts(S, today, 3).filter((a) => a.kind === 'soon' && a.movement.type === 'out');
    if (soon.length) { const tot = soon.reduce((t, a) => t + a.movement.amount, 0); al.push(`<button type="button" class="alert warn" data-act="pend"><span class="ico">⏰</span><span class="t"><b>${soon.length} ${soon.length > 1 ? 'contas vencem' : 'conta vence'} em até 3 dias</b>${esc(soon.map((a) => a.movement.desc).slice(0, 2).join(', '))}${soon.length > 2 ? '…' : ''} · ${esc(fm(tot))}</span><span class="go">ver ›</span></button>`); }
    const lateIn = L.alerts(S, today, 0).filter((a) => a.kind === 'overdue' && a.movement.type === 'in');
    if (lateIn.length) al.push(`<button type="button" class="alert info" data-act="pend"><span class="ico">📥</span><span class="t"><b>${lateIn.length} ${lateIn.length > 1 ? 'recebimentos previstos' : 'recebimento previsto'} sem confirmação</b>Só entra no saldo quando você confirmar</span><span class="go">ver ›</span></button>`);
    h += al.join('');
    if (isCur) h += insightsHtml(today);

    // atalhos
    UI.shortcuts = L.topShortcuts(S, 6, today);
    const sc = UI.shortcuts.length ? UI.shortcuts.map((s) => ({ ...s, emoji: (L.getCategory(S, s.categoryId) || { emoji: '📦' }).emoji })) : STARTERS;
    UI.shortcuts = sc;
    h += `<div class="chips scroll" aria-label="Atalhos de lançamento rápido">${sc.map((s, i) => `<button type="button" class="chip" data-act="shortcut" data-i="${i}">${s.emoji} ${esc(s.desc)}${s.amount ? ` · ${esc(fm(s.amount))}` : ''}</button>`).join('')}</div>`;

    if (!S.movements.some((m) => !m.deletedAt)) {
      h += `<div class="card empty"><span class="e">✨</span><b>Tudo pronto para começar</b><br>Toque no botão <b>+</b> e lance seu primeiro gasto ou entrada. Leva uns 5 segundos.</div>`;
    }

    h += `<div class="grid2">
      <div class="card stat"><div class="k"><i class="dot" style="background:var(--green)"></i>Recebido</div><div class="v num green">${esc(fm(sm.received))}</div><div class="d">entradas no mês</div></div>
      <div class="card stat"><div class="k"><i class="dot" style="background:var(--red)"></i>Gasto</div><div class="v num red">${esc(fm(sm.spent))}</div><div class="d">${sm.paidOutCount} ${sm.paidOutCount === 1 ? 'saída paga' : 'saídas pagas'}${sm.cardSpent ? ` + ${esc(fm(sm.cardSpent))} no cartão` : ''}</div></div>
      <div class="card stat"><div class="k"><i class="dot" style="background:var(--purple)"></i>A pagar</div><div class="v num purple">${esc(fm(sm.toPay))}</div><div class="d">${sm.pendingOutCount} ${sm.pendingOutCount === 1 ? 'conta pendente' : 'contas pendentes'}</div></div>
      <div class="card stat"><div class="k"><i class="dot" style="background:var(--blue)"></i>A receber</div><div class="v num blue">${esc(fm(sm.toReceive))}</div><div class="d">previsto, ainda não entrou</div></div></div>`;

    h += homeCardsDebts(today);
    h += homeGoals(today);

    const evo = L.balanceEvolution(S, ym, today);
    if (evo.length > 1) h += `<div class="card"><h2>Evolução do saldo</h2>${lineChart(evo)}<div class="legend"><span>dia 1</span><span style="margin-left:auto">${isCur ? 'hoje' : 'fim do mês'}: <b class="num" style="color:var(--text)">${esc(fm(evo[evo.length - 1].balance))}</b></span></div></div>`;

    const series = L.monthlySeries(S, ym, 6);
    if (series.some((r) => r.in || r.out)) h += `<div class="card"><h2>Entradas × saídas</h2>${barsChart(series, ym)}</div>`;

    const cats = L.byCategory(S, ym, 'out');
    if (cats.length) {
      const top = cats.slice(0, 6), rest = cats.slice(6).reduce((t, c) => t + c.amount, 0);
      const rows = top.map((c) => ({ ...c })).concat(rest ? [{ emoji: '…', name: 'Outras', amount: rest, pct: rest / cats.reduce((t, c) => t + c.amount, 0) }] : []);
      h += `<div class="card"><h2>Gastos por categoria</h2>${rows.map((c) => `<div class="hbar"><div class="h"><span>${c.emoji} ${esc(c.name)}</span><span class="num">${esc(fm(c.amount))} <span class="muted">· ${Math.round(c.pct * 100)}%</span></span></div><div class="track"><div class="fill" style="width:${Math.max(3, c.pct * 100)}%"></div></div></div>`).join('')}</div>`;
    }

    const recent = L.filterMovements(S, { status: 'done' }).slice(0, 5);
    if (recent.length) h += `<div class="top" style="margin:18px 0 8px"><div class="section-t" style="margin:0 4px">Últimos lançamentos</div><button type="button" class="link" data-act="tab" data-tab="movs">Ver todos</button></div><div class="list">${recent.map((m) => movRow(m, { showDate: true })).join('')}</div>`;
    return h;
  }

  function movFilter() {
    const f = { q: UI.q, type: UI.type || null, status: UI.status || null, categoryId: UI.cat || null, method: UI.method || null, accountId: UI.acc || null };
    if (UI.scope === 'month') { f.from = UI.ym + '-01'; f.to = L.lastDayOfMonth(UI.ym); }
    return f;
  }
  function movList() {
    const list = L.filterMovements(S, movFilter());
    if (!list.length) return `<div class="empty"><span class="e">🔎</span>${UI.q || UI.type || UI.status || UI.cat || UI.method || UI.acc ? 'Nada encontrado com esses filtros.' : 'Nenhum lançamento neste período.'}</div>`;
    let inn = 0, out = 0;
    list.forEach((m) => { if (m.status === 'done') { if (m.type === 'in') inn += m.amount; else if ((m.type === 'out' && !m.cardPayment) || m.type === 'card') out += m.amount; } });
    let h = `<div class="totals"><span>${list.length} ${list.length === 1 ? 'lançamento' : 'lançamentos'}</span><span class="green">Entradas ${esc(fm(inn))}</span><span class="red">Saídas ${esc(fm(out))}</span></div>`;
    let cur = null, buf = [];
    const flush = () => { if (cur) h += `<div class="day"><span>${esc(dayLabel(cur))}</span></div><div class="list">${buf.join('')}</div>`; buf = []; };
    for (const m of list) { if (m.date !== cur) { flush(); cur = m.date; } buf.push(movRow(m)); }
    flush();
    return h;
  }
  function advCount() { return [UI.cat, UI.method, UI.acc].filter(Boolean).length; }
  function movsView() {
    const chip = (label, on, attrs) => `<button type="button" class="chip ${on ? 'on' : ''}" ${attrs}>${label}</button>`;
    const n = advCount();
    return `<div class="top ${UI.scope === 'month' ? 'stack' : ''}"><h1>Movimentos</h1>${UI.scope === 'month' ? monthNav() : ''}</div>
      <div class="search">${I.search}<input id="q" type="search" inputmode="search" enterkeyhint="search" placeholder="Buscar descrição, categoria, valor…" value="${esc(UI.q)}" autocomplete="off" aria-label="Buscar movimentações"></div>
      <div class="chips scroll">
        ${chip('Tudo', !UI.type && !UI.status, 'data-act="ftype" data-v=""')}${chip('Entradas', UI.type === 'in', 'data-act="ftype" data-v="in"')}${chip('Saídas', UI.type === 'out', 'data-act="ftype" data-v="out"')}${chip('Transf.', UI.type === 'transfer', 'data-act="ftype" data-v="transfer"')}${chip('Cartão', UI.type === 'card', 'data-act="ftype" data-v="card"')}${chip('Previstos', UI.status === 'planned', 'data-act="fstatus"')}
        ${chip(UI.scope === 'month' ? '📅 Só este mês' : '♾️ Todos os meses', UI.scope === 'all', 'data-act="scope"')}${chip(`⚙️ Filtros${n ? ' (' + n + ')' : ''}`, n > 0, 'data-act="filters"')}</div>
      <div id="mov-list">${movList()}</div>`;
  }

  function pendList() {
    const today = L.todayStr();
    const pend = L.filterMovements(S, { status: 'planned' }).reverse(); // mais antigos primeiro
    const toPay = pend.filter((m) => m.type === 'out').reduce((t, m) => t + m.amount, 0);
    const toRec = pend.filter((m) => m.type === 'in').reduce((t, m) => t + m.amount, 0);
    let h = `<div class="grid2"><div class="card stat"><div class="k"><i class="dot" style="background:var(--purple)"></i>A pagar (tudo)</div><div class="v num purple">${esc(fm(toPay))}</div></div>
      <div class="card stat"><div class="k"><i class="dot" style="background:var(--blue)"></i>A receber (tudo)</div><div class="v num blue">${esc(fm(toRec))}</div></div></div>`;
    if (!pend.length) return h + `<div class="empty"><span class="e">🎉</span><b>Nada pendente</b><br>Contas futuras aparecem aqui quando você lança algo como <b>previsto</b> ou cadastra uma <b>despesa fixa</b>.</div>`;
    const groups = [['Atrasados', (m) => m.date < today], ['Próximos 7 dias', (m) => m.date >= today && m.date <= L.addDays(today, 7)], ['Mais adiante', (m) => m.date > L.addDays(today, 7)]];
    for (const [name, fn] of groups) {
      const items = pend.filter(fn);
      if (!items.length) continue;
      const tot = items.reduce((t, m) => t + (m.type === 'in' ? m.amount : -m.amount), 0);
      h += `<div class="day"><span class="${name === 'Atrasados' ? 'red' : ''}">${name}</span><span class="num">${tot >= 0 ? '+' : '−'}${esc(fm(Math.abs(tot)))}</span></div><div class="list">${items.map((m) => pendRow(m, today)).join('')}</div>`;
    }
    return h + `<p class="note" style="padding:4px 6px">Toque no ✓ quando pagar ou receber. O valor só muda o saldo depois disso.</p>`;
  }

  function moreView() {
    const live = L.live(S).length;
    const last = S.settings.lastBackupAt;
    const item = (ic, t, s, act) => `<button type="button" class="row" data-act="${act}"><span class="ic">${ic}</span><span class="mid"><span class="t">${t}</span><span class="s">${s}</span></span><span class="arrow muted">›</span></button>`;
    return `<div class="top"><h1>Mais</h1></div>
      <div class="list menu">
        ${item('🏦', 'Contas e saldos', `${L.activeAccounts(S).length} ${L.activeAccounts(S).length === 1 ? 'conta' : 'contas'} ativas`, 'm-accounts')}
        ${item('🔁', 'Despesas fixas', S.recurring.length ? `${L.recurringTotals(S).count} ativas · ${fm(L.recurringTotals(S).out)} por mês` : 'Internet, faculdade, assinaturas…', 'm-rules')}
        ${item('💳', 'Cartões de crédito', L.activeCards(S).length ? `${L.activeCards(S).length} ${L.activeCards(S).length === 1 ? 'cartão' : 'cartões'} · usado ${fm(L.committedInstallments(S).card)}` : 'Faturas, limite e compras parceladas', 'm-cards')}
        ${item('🧾', 'Dívidas e parcelas', S.debts.length ? `${S.debts.length} ${S.debts.length === 1 ? 'dívida' : 'dívidas'} · faltam ${fm(L.committedInstallments(S).debts)}` : 'Embreagem, empréstimos, acordos…', 'm-debts')}
        ${item('🎯', 'Metas', (S.goals || []).length ? `${L.goalsTotals(S).count} ${L.goalsTotals(S).count === 1 ? 'meta' : 'metas'} · guardado ${fm(L.goalsTotals(S).saved)}` : 'Reserva, viagem, moto, o que você quiser juntar', 'm-goals')}
        ${item('📊', 'Relatórios', 'Resumo do período, PDF e Excel', 'm-reports')}
        ${item('🏷️', 'Categorias', `${S.categories.length} categorias`, 'm-cats')}
        ${item('💾', 'Backup e restauração', last ? 'Último backup: ' + dateTimeBR(last) : 'Nenhum backup feito ainda', 'm-backup')}
        ${item('📤', 'Exportar planilha (CSV)', 'Abre no Excel e no Planilhas', 'm-csv')}
        ${item('🕘', 'Histórico de alterações', 'Quem mudou o quê e quando', 'm-log')}
        ${item('ℹ️', 'Como funciona e instalação', 'Guardar dados, iPhone, privacidade', 'm-about')}</div>
      <p class="note" style="padding:4px 8px">${live} ${live === 1 ? 'lançamento guardado' : 'lançamentos guardados'} neste aparelho · versão ${VERSION}</p>`;
  }

  function renderTabbar() {
    const today = L.todayStr();
    const late = L.alerts(S, today, 0).filter((a) => a.kind === 'overdue' && a.movement.type === 'out').length;
    const t = (id, label, ic, badge = 0) => `<button type="button" class="tab ${UI.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}" aria-label="${label}" ${UI.tab === id ? 'aria-current="page"' : ''}>${I[ic]}<span>${label}</span>${badge ? `<span class="badge">${badge}</span>` : ''}</button>`;
    $('#tabbar').innerHTML = t('home', 'Início', 'home') + t('movs', 'Movimentos', 'list') +
      `<button type="button" class="fab" data-act="new" aria-label="Nova movimentação">+</button>` +
      t('plan', 'Planejar', 'cal', late) + t('more', 'Mais', 'more');
  }

  function render(resetScroll = false) {
    if (!S) return;
    autoGenerate();
    const y = window.scrollY;
    renderTabbar();
    try {
      $('#view').innerHTML = { home: homeView, movs: movsView, plan: planView, more: moreView }[UI.tab]();
    } catch (e) {
      console.error(e);
      $('#view').innerHTML = `<div class="card"><b>Algo deu errado ao montar a tela.</b><p class="note">${esc(e.message || e)}</p><p class="note">Seus dados estão salvos. Tente fechar e abrir o app.</p></div>`;
    }
    window.scrollTo(0, resetScroll ? 0 : y);
  }

  // ---------- formulário de movimentação ----------
  function lastMatching(desc, type) {
    const d = L.norm(desc);
    return L.filterMovements(S, { type }).find((m) => L.norm(m.desc) === d) || null;
  }

  function openMovementForm(opts = {}) {
    const ed = opts.id ? L.getMovement(S, opts.id) : null;
    if (opts.id && (!ed || ed.deletedAt)) return;
    if (ed && ed.type === 'card') { openPurchase(ed.purchaseId); return; }
    if (ed && ed.cardPayment) { openInvoice(ed.cardId, ed.invoiceYm); return; }
    const act = L.activeAccounts(S);
    const pre = opts.prefill || {};
    const validAcc = (id) => act.find((a) => a.id === id);
    const F = {
      type: ed ? ed.type : pre.type || 'out',
      categoryId: ed ? ed.categoryId : pre.categoryId || null,
      catTouched: !!(ed || pre.categoryId),
      method: ed ? ed.method : pre.method || S.settings.lastMethod || 'Pix',
      accountId: ed ? ed.accountId : (validAcc(pre.accountId) || validAcc(S.settings.lastAccountId) || act[0]).id,
      toAccountId: ed ? ed.toAccountId : null,
      status: ed ? ed.status : opts.planned ? 'planned' : 'done',
      statusTouched: !!(ed || opts.planned),
      date: ed ? ed.date : (L.isValidDate(pre.date) ? pre.date : L.todayStr()),
      repeat: 1,
      cardId: (L.getCard(S, pre.cardId) && !L.getCard(S, pre.cardId).archived ? pre.cardId : (L.activeCards(S)[0] || {}).id) || null,
      installments: pre.installments > 1 ? pre.installments : 1,
    };
    if (F.method === 'Transferência') F.method = 'Pix';
    if (!F.toAccountId) F.toAccountId = (act.find((a) => a.id !== F.accountId) || {}).id || null;
    const today = L.todayStr();

    const accOpts = (sel, includeId) => {
      const list = S.accounts.filter((a) => !a.archived || a.id === includeId);
      return list.map((a) => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} — ${esc(fm(L.accountBalance(S, a.id)))}</option>`).join('');
    };

    const body = `<form id="mf" novalidate autocomplete="off">
      ${ed ? '' : `<div class="quick"><input class="inp" id="f-quick" placeholder="⚡ Ou digite: gasolina 25 ontem" enterkeyhint="go" autocomplete="off" autocapitalize="none" aria-label="Digite o lançamento em uma linha"><button type="button" class="btn sm" id="q-go">Preencher</button></div><div class="hint" id="q-hint" style="margin:-4px 0 12px"></div>`}
      <div class="seg seg4" role="tablist" aria-label="Tipo"><button type="button" data-t="out" class="out">Saída</button><button type="button" data-t="in" class="in">Entrada</button><button type="button" data-t="transfer" class="transfer">Transf.</button><button type="button" data-t="card" class="cc">Cartão</button></div>
      <div class="amount-wrap" id="aw"><span>R$</span><input id="f-amount" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor" value="${ed ? esc(L.plainMoney(ed.amount)) : pre.amount ? esc(L.plainMoney(pre.amount)) : ''}"></div>
      <div class="field" id="fld-desc"><label for="f-desc">Descrição</label><input class="inp" id="f-desc" maxlength="80" autocomplete="off" autocapitalize="sentences" placeholder="Ex.: Gasolina" value="${esc(ed ? ed.desc : pre.desc || '')}"><div class="chips scroll" id="sugg" style="margin:8px -16px 0"></div></div>
      <div class="field" id="fld-cat"><div class="lab">Categoria</div><div class="chips" id="cats"></div></div>
      <div class="field"><label for="f-date">Data</label><div class="two"><input type="date" class="inp" id="f-date" value="${esc(F.date)}"><div class="chips" id="dayq" style="align-content:center"><button type="button" class="chip" data-d="0">Hoje</button><button type="button" class="chip" data-d="-1">Ontem</button></div></div></div>
      <div class="field" id="fld-acc"></div>
      <div class="field hidden" id="fld-inst"></div>
      <div class="field" id="fld-method"><div class="lab">Forma de pagamento</div><div class="chips" id="methods"></div></div>
      <div class="field" id="fld-status"><div class="lab">Situação</div><div class="seg two" id="status-seg"></div><div class="hint" id="status-hint"></div></div>
      <div class="field"><label for="f-note">Observações (opcional)</label><textarea class="inp" id="f-note" rows="2" maxlength="300">${esc(ed ? ed.note : '')}</textarea></div>
      ${ed ? '' : `<div class="field" id="fld-repeat"><label for="f-repeat">Repetir todo mês</label><select class="inp" id="f-repeat">${[[1, 'Não repetir'], [2, '2 meses'], [3, '3 meses'], [4, '4 meses'], [6, '6 meses'], [8, '8 meses'], [12, '12 meses'], [24, '24 meses']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><div class="hint">Os meses seguintes entram como <b>previstos</b> e não mexem no saldo até você confirmar.</div></div>`}
      ${ed && ed.seriesId ? '<p class="note">Este lançamento faz parte de uma série mensal. Mudanças aqui valem só para este mês.</p>' : ''}
      ${ed && ed.ruleId && L.getRule(S, ed.ruleId) ? `<p class="note">Vem da despesa fixa “${esc(L.getRule(S, ed.ruleId).name)}”. Mudanças aqui valem só para este mês.</p><button type="button" class="btn" id="open-rule" style="width:100%;margin-bottom:12px">🔁 Editar a despesa fixa</button>` : ''}
      ${ed && ed.debtId && L.getDebt(S, ed.debtId) ? `<p class="note">Parcela ${ed.debtNo} de ${L.getDebt(S, ed.debtId).total} da dívida “${esc(L.getDebt(S, ed.debtId).name)}”. Mudanças aqui valem só para esta parcela. Para mudar as outras, edite a dívida.</p><button type="button" class="btn" id="open-debt" style="width:100%;margin-bottom:12px">🧾 Abrir a dívida</button>` : ''}
      ${ed && ed.status === 'planned' ? `<button type="button" class="btn" id="mark-done" style="width:100%;margin-bottom:12px">✓ Marcar como ${ed.type === 'in' ? 'recebido' : 'pago'}</button>` : ''}
      <p class="err" id="err" role="alert"></p></form>`;
    const foot = ed
      ? `${ed.debtId ? '' : '<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button>'}<button type="button" class="btn primary" id="save">Salvar</button>`
      : `<button type="button" class="btn primary" id="save">Salvar</button>`;
    const layer = sheet({ title: ed ? 'Editar movimentação' : 'Nova movimentação', body, foot });
    const q = (s) => $(s, layer);
    const setErr = (t) => { q('#err').textContent = t || ''; };

    const catsFor = () => S.categories.filter((c) => c.kind === (F.type === 'card' ? 'out' : F.type) || c.kind === 'both');
    function renderCats() {
      if (F.categoryId && !catsFor().some((c) => c.id === F.categoryId)) { const cur = L.getCategory(S, F.categoryId); if (!(ed && cur)) F.categoryId = null; }
      q('#cats').innerHTML = catsFor().map((c) => `<button type="button" class="chip ${tcls(F.type)} ${c.id === F.categoryId ? 'on' : ''}" data-c="${esc(c.id)}">${c.emoji} ${esc(c.name)}</button>`).join('') + `<button type="button" class="chip dashed" data-newcat>＋ Nova</button>`;
    }
    function renderSugg() {
      const txt = L.norm(q('#f-desc').value);
      let list = L.descSuggestions(S, F.type, 30).filter((d) => !txt || L.norm(d).includes(txt)).filter((d) => L.norm(d) !== txt).slice(0, 8);
      q('#sugg').innerHTML = list.map((d) => `<button type="button" class="chip sm" data-s="${esc(d)}" style="margin-right:8px">${esc(d)}</button>`).join('');
      q('#sugg').style.display = list.length ? '' : 'none';
    }
    function renderPreview() {
      const pv = q('#inst-preview'); if (!pv) return;
      const card = L.getCard(S, F.cardId), date = q('#f-date').value;
      if (!card || !L.isValidDate(date)) { pv.textContent = ''; return; }
      const inv = L.invoiceInfo(card, date), total = L.parseMoney(q('#f-amount').value);
      let t = `Entra na fatura que fecha ${shortDate(inv.closingDate)} e vence ${shortDate(inv.dueDate)}.`;
      if (total && total > 0) {
        const parts = L.splitAmount(total, F.installments);
        if (F.installments > 1) t = `${F.installments}x de ${fm(parts[parts.length - 1])}${parts[0] !== parts[parts.length - 1] ? ` (a 1ª de ${fm(parts[0])})` : ''}. ` + t;
        const avail = L.cardSummary(S, card.id).available;
        if (total > avail) t += ` ⚠️ Passa do limite disponível (${fm(avail)}).`;
      }
      pv.textContent = t;
    }
    function renderInst() {
      const el = q('#fld-inst'); if (!el) return;
      if (F.type !== 'card') { el.innerHTML = ''; return; }
      if (!L.activeCards(S).length) { el.innerHTML = `<div class="banner info"><span>💳</span><div>Você ainda não cadastrou nenhum cartão.<br><button type="button" class="btn primary sm" data-newcard>＋ Cadastrar cartão</button></div></div>`; return; }
      const opts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 24, 36, 48];
      el.innerHTML = `<label for="f-inst">Parcelas</label><select class="inp" id="f-inst">${opts.map((n) => `<option value="${n}" ${n === F.installments ? 'selected' : ''}>${n === 1 ? 'À vista (1x)' : n + 'x'}</option>`).join('')}</select><div class="hint" id="inst-preview"></div>`;
      renderPreview();
    }
    function renderAcc() {
      if (F.type === 'card') {
        const cards = L.activeCards(S);
        q('#fld-acc').innerHTML = cards.length ? `<label for="f-card">No cartão</label><select class="inp" id="f-card">${cards.map((c) => `<option value="${esc(c.id)}" ${c.id === F.cardId ? 'selected' : ''}>${esc(c.name)} — disponível ${esc(fm(L.cardSummary(S, c.id).available))}</option>`).join('')}</select>` : '';
        return;
      }
      if (F.type === 'transfer') {
        q('#fld-acc').innerHTML = `<div class="two"><div><label for="f-acc">De</label><select class="inp" id="f-acc">${accOpts(F.accountId, ed && ed.accountId)}</select></div><div><label for="f-to">Para</label><select class="inp" id="f-to">${accOpts(F.toAccountId, ed && ed.toAccountId)}</select></div></div>`;
      } else {
        q('#fld-acc').innerHTML = `<label for="f-acc">${F.type === 'in' ? 'Entrou na conta' : 'Saiu da conta'}</label><select class="inp" id="f-acc">${accOpts(F.accountId, ed && ed.accountId)}</select>`;
      }
    }
    function renderStatus() {
      const inc = F.type === 'in';
      q('#status-seg').innerHTML = `<button type="button" data-st="done" class="${F.status === 'done' ? 'on done' : ''}">${inc ? '✓ Já recebi' : '✓ Já paguei'}</button><button type="button" data-st="planned" class="${F.status === 'planned' ? 'on planned' : ''}">⏳ Previsto</button>`;
      q('#status-hint').textContent = F.status === 'planned' ? `Fica em “Pendentes” e só entra no saldo quando você confirmar ${inc ? 'o recebimento' : 'o pagamento'}.` : '';
    }
    function renderMethods() {
      q('#methods').innerHTML = L.METHODS.map((m) => `<button type="button" class="chip ${m === F.method ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('');
    }
    function renderType() {
      $$('.seg:not(.two) button', layer).forEach((b) => b.classList.toggle('on', b.dataset.t === F.type));
      $$('.seg:not(.two) button', layer).forEach((b) => { if (b.dataset.t === F.type) b.classList.add(tcls(F.type)); });
      q('#aw').className = 'amount-wrap ' + tcls(F.type);
      const tr = F.type === 'transfer', cd = F.type === 'card';
      { const el = q('#fld-cat'); if (el) el.classList.toggle('hidden', tr); }
      ['#fld-method', '#fld-status', '#fld-repeat'].forEach((s) => { const el = q(s); if (el) el.classList.toggle('hidden', tr || cd); });
      q('#fld-inst').classList.toggle('hidden', !cd);
      q('#fld-desc').classList.toggle('hidden', false);
      q('#f-desc').placeholder = tr ? 'Ex.: Saque para o caixa (opcional)' : cd ? 'Ex.: Notebook' : F.type === 'in' ? 'Ex.: Salário' : 'Ex.: Gasolina';
      renderCats(); renderSugg(); renderAcc(); renderInst(); renderStatus(); renderMethods();
    }
    renderType();

    if (!ed) {
      const INST = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 18, 24, 36, 48];
      const quickGo = () => {
        const r = L.parseQuick(S, q('#f-quick').value, today);
        if (!r.ok) { q('#q-hint').textContent = r.reason; return; }
        const inst = Math.max(...INST.filter((n) => n <= r.installments));
        closeLayer(layer);
        openMovementForm({ planned: r.status === 'planned', prefill: { type: r.type, amount: r.amount, desc: r.desc, categoryId: r.categoryId, accountId: r.accountId, method: r.method, cardId: r.cardId, date: r.date, installments: inst } });
        if (r.notes.length) toast(r.notes[0]);
      };
      q('#q-go').onclick = quickGo;
      q('#f-quick').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); quickGo(); } });
    }

    layer.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.t) { F.type = t.dataset.t; if (F.type === 'transfer' && F.toAccountId === F.accountId) F.toAccountId = (act.find((a) => a.id !== F.accountId) || {}).id || null; if (!F.catTouched) F.categoryId = L.suggestCategory(S, q('#f-desc').value, F.type); renderType(); }
      else if (t.dataset.c) { F.categoryId = t.dataset.c; F.catTouched = true; renderCats(); }
      else if (t.hasAttribute('data-newcat')) openCategoryEditor({ kind: F.type, onSaved: (c) => { F.categoryId = c.id; F.catTouched = true; renderCats(); } });
      else if (t.dataset.m) { F.method = t.dataset.m; renderMethods(); }
      else if (t.dataset.st) { F.status = t.dataset.st; F.statusTouched = true; renderStatus(); }
      else if (t.hasAttribute('data-newcard')) openCardEditor(null, () => { F.cardId = F.cardId || (L.activeCards(S)[0] || {}).id || null; renderAcc(); renderInst(); });
      else if (t.dataset.d !== undefined) { F.date = L.addDays(today, Number(t.dataset.d)); q('#f-date').value = F.date; syncStatusByDate(); renderPreview(); }
      else if (t.dataset.s !== undefined) {
        q('#f-desc').value = t.dataset.s;
        const last = lastMatching(t.dataset.s, F.type);
        if (last) {
          if (!F.catTouched && last.categoryId) F.categoryId = last.categoryId;
          if (F.type !== 'transfer') { F.method = last.method !== 'Transferência' ? last.method : F.method; if (act.some((a) => a.id === last.accountId)) F.accountId = last.accountId; }
          if (!q('#f-amount').value.trim() && F.type !== 'card') q('#f-amount').value = L.plainMoney(last.amount);
          renderCats(); renderAcc(); renderMethods();
        }
        renderSugg(); q('#f-amount').focus({ preventScroll: true });
      }
    });
    function syncStatusByDate() {
      if (!ed && !F.statusTouched && F.type !== 'transfer' && F.type !== 'card') { F.status = F.date > today ? 'planned' : 'done'; renderStatus(); }
    }
    layer.addEventListener('input', (e) => {
      const id = e.target.id;
      if (id === 'f-amount') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; renderPreview(); }
      else if (id === 'f-desc') {
        if (!F.catTouched) { const sc = L.suggestCategory(S, e.target.value, F.type); if (sc !== F.categoryId) { F.categoryId = sc; renderCats(); } }
        renderSugg();
      }
    });
    layer.addEventListener('change', (e) => {
      const id = e.target.id;
      if (id === 'f-date') { F.date = e.target.value; syncStatusByDate(); renderPreview(); }
      else if (id === 'f-card') { F.cardId = e.target.value; renderPreview(); }
      else if (id === 'f-inst') { F.installments = Number(e.target.value); renderPreview(); }
      else if (id === 'f-acc') { F.accountId = e.target.value; if (F.type === 'transfer' && F.toAccountId === F.accountId) { F.toAccountId = (act.find((a) => a.id !== F.accountId) || {}).id || null; renderAcc(); } }
      else if (id === 'f-to') F.toAccountId = e.target.value;
      else if (id === 'f-repeat') { F.repeat = Number(e.target.value); if (F.repeat > 1 && !F.statusTouched) { /* mantém o status escolhido para o 1º mês */ } }
    });

    let busy = false;
    function submit() {
      if (busy) return;
      const amount = L.parseMoney(q('#f-amount').value);
      if (amount == null || amount <= 0) { setErr('Informe um valor válido. Ex.: 25 ou 25,90'); q('#f-amount').focus(); return; }
      const desc = q('#f-desc').value;
      if (F.type === 'card') {
        busy = true;
        try {
          const list = L.addCardPurchase(S, { cardId: F.cardId, desc, amount, installments: F.installments, date: q('#f-date').value, categoryId: F.categoryId || L.suggestCategory(S, desc, 'out') || 'cat-outros', note: q('#f-note').value });
          commit(); closeLayer(layer);
          toast(`Compra de ${fm(amount)} no cartão salva${F.installments > 1 ? ` em ${F.installments}x` : ''}`, { action: 'Desfazer', onAction: () => { L.deletePurchase(S, list[0].purchaseId); commit(); } });
        } catch (err) {
          busy = false;
          if (err instanceof L.FinError) setErr(err.message); else { console.error(err); setErr('Erro inesperado: ' + err.message); }
        }
        return;
      }
      const input = {
        type: F.type, desc, amount, date: q('#f-date').value, method: F.method, accountId: F.accountId, toAccountId: F.toAccountId,
        categoryId: F.categoryId || L.suggestCategory(S, desc, F.type) || 'cat-outros', status: F.status, note: q('#f-note').value,
      };
      busy = true;
      try {
        const word = { in: 'Entrada', out: 'Saída', transfer: 'Transferência' }[F.type];
        if (ed) {
          const { before } = L.updateMovement(S, ed.id, input);
          commit(); closeLayer(layer);
          toast('Alterações salvas', { action: 'Desfazer', onAction: () => { L.applySnapshot(S, ed.id, before); commit(); } });
        } else {
          const list = F.repeat > 1 && F.type !== 'transfer' ? L.addRecurring(S, input, F.repeat) : [L.addMovement(S, input)];
          commit(); closeLayer(layer);
          const msg = list.length > 1 ? `${list.length} lançamentos mensais criados` : input.status === 'planned' ? `${word} prevista de ${fm(amount)} salva` : `${word} de ${fm(amount)} salva`;
          toast(msg, { action: 'Desfazer', onAction: () => { list.forEach((m) => L.deleteMovement(S, m.id)); commit(); } });
        }
      } catch (err) {
        busy = false;
        if (err instanceof L.FinError) setErr(err.message); else { console.error(err); setErr('Erro inesperado: ' + err.message); }
      }
    }
    q('#save').addEventListener('click', submit);
    q('#mf').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    if (ed) {
      const odb = q('#open-debt');
      if (odb) odb.addEventListener('click', () => { closeLayer(layer); openDebt(ed.debtId); });
      const delBtn = q('#del');
      if (delBtn) delBtn.addEventListener('click', async () => {
        const ok = await ask({ title: 'Excluir este lançamento?', text: `${ed.desc} · ${fm(ed.amount)} em ${fullDate(ed.date)}. Você poderá desfazer logo depois.`, ok: 'Excluir', danger: true });
        if (!ok) return;
        L.deleteMovement(S, ed.id); commit(); closeLayer(layer);
        toast('Lançamento excluído', { action: 'Desfazer', onAction: () => { L.restoreMovement(S, ed.id); commit(); } });
      });
      const orb = q('#open-rule');
      if (orb) orb.addEventListener('click', () => { closeLayer(layer); openRuleEditor(ed.ruleId); });
      const md = q('#mark-done');
      if (md) md.addEventListener('click', () => { closeLayer(layer); openMarkDone(ed.id); });
    } else if (!pre.amount || !pre.desc) {
      q('#f-amount').focus({ preventScroll: true });
    }
    if (!ed && pre.desc && !pre.amount) q('#f-amount').focus({ preventScroll: true });
  }

  function openMarkDone(id, after) {
    const m = L.getMovement(S, id);
    if (!m || m.deletedAt || m.status !== 'planned') return;
    const inc = m.type === 'in';
    const act = L.activeAccounts(S);
    const body = `<div class="card" style="margin-bottom:14px"><div class="muted" style="font-size:13px">${inc ? 'Recebimento previsto' : 'Pagamento previsto'} para ${fullDate(m.date)}</div><div style="font-size:20px;font-weight:700;margin:4px 0">${esc(m.desc)}</div><div class="num ${amtClass(m)}" style="font-size:26px;font-weight:760">${esc(fm(m.amount))}</div></div>
      <div class="field"><label for="d-date">${inc ? 'Data em que recebeu' : 'Data em que pagou'}</label><input type="date" class="inp" id="d-date" value="${esc(L.todayStr())}"></div>
      <div class="field"><label for="d-amount">${inc ? 'Valor recebido' : 'Valor pago'} (R$)</label><input class="inp" id="d-amount" inputmode="decimal" autocomplete="off" value="${esc(L.plainMoney(m.amount))}"><div class="hint">Veio diferente do previsto? Ajuste aqui. O valor previsto fica guardado.</div></div>
      <div class="field"><label for="d-acc">${inc ? 'Entrou na conta' : 'Saiu da conta'}</label><select class="inp" id="d-acc">${act.map((a) => `<option value="${esc(a.id)}" ${a.id === m.accountId ? 'selected' : ''}>${esc(a.name)} — ${esc(fm(L.accountBalance(S, a.id)))}</option>`).join('')}</select></div>
      <p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: m.cardPayment ? 'Pagar fatura' : inc ? 'Confirmar recebimento' : 'Confirmar pagamento', body, foot: `<button type="button" class="btn primary" id="ok">${inc ? 'Confirmar recebimento' : 'Confirmar pagamento'}</button>` });
    $('#d-amount', layer).addEventListener('input', (e) => { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; });
    $('#ok', layer).addEventListener('click', () => {
      try {
        const amt = L.parseMoney($('#d-amount', layer).value);
        if (amt == null || amt <= 0) throw new L.FinError('Informe um valor válido. Ex.: 120 ou 120,50');
        const { before } = L.markDone(S, id, { date: $('#d-date', layer).value, accountId: $('#d-acc', layer).value, amount: amt });
        commit(); closeLayer(layer); after && after();
        toast(m.cardPayment ? 'Fatura paga' : inc ? 'Recebimento confirmado' : 'Pagamento confirmado', { action: 'Desfazer', onAction: () => { L.applySnapshot(S, id, before, undefined, 'Desfez confirmação'); commit(); after && after(); } });
      } catch (e) { if (e instanceof L.FinError) $('#err', layer).textContent = e.message; else throw e; }
    });
  }

  function openFilters() {
    const opt = (v, label, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(label)}</option>`;
    const body = `<div class="field"><label for="x-cat">Categoria</label><select class="inp" id="x-cat">${opt('', 'Todas', UI.cat)}${S.categories.map((c) => opt(c.id, `${c.emoji} ${c.name}`, UI.cat)).join('')}</select></div>
      <div class="field"><label for="x-method">Forma de pagamento</label><select class="inp" id="x-method">${opt('', 'Todas', UI.method)}${L.ALL_METHODS.map((m) => opt(m, m, UI.method)).join('')}</select></div>
      <div class="field"><label for="x-acc">Conta</label><select class="inp" id="x-acc">${opt('', 'Todas', UI.acc)}${S.accounts.map((a) => opt(a.id, a.name + (a.archived ? ' (arquivada)' : ''), UI.acc)).join('')}</select></div>`;
    const layer = sheet({ title: 'Filtros', body, foot: `<button type="button" class="btn" id="clear">Limpar</button><button type="button" class="btn primary" id="apply">Aplicar</button>` });
    $('#apply', layer).onclick = () => { UI.cat = $('#x-cat', layer).value; UI.method = $('#x-method', layer).value; UI.acc = $('#x-acc', layer).value; closeLayer(layer); render(); };
    $('#clear', layer).onclick = () => { UI.cat = UI.method = UI.acc = ''; closeLayer(layer); render(); };
  }

  // ---------- contas ----------
  function openAccounts() {
    const layer = sheet({ title: 'Contas e saldos', body: '', full: true });
    const draw = () => {
      const act = S.accounts.filter((a) => !a.archived), arch = S.accounts.filter((a) => a.archived);
      const row = (a) => `<button type="button" class="row" data-acc="${esc(a.id)}"><span class="ic">${a.type === 'dinheiro' ? '💵' : '🏦'}</span><span class="mid"><span class="t">${esc(a.name)}</span><span class="s">Saldo inicial ${esc(fm(a.initial))}</span></span><span class="amt num ${L.accountBalance(S, a.id) < 0 ? 'red' : ''}">${esc(fm(L.accountBalance(S, a.id)))}</span></button>`;
      $('.body', layer).innerHTML = `<div class="list">${act.map(row).join('')}</div>
        <button type="button" class="btn" data-newacc style="width:100%">＋ Nova conta</button>
        <p class="note" style="margin-top:14px">O saldo de cada conta é o <b>saldo inicial</b> + entradas − saídas já pagas ± transferências. Se o saldo não bater com o do seu banco, corrija o saldo inicial tocando na conta.</p>
        ${arch.length ? `<div class="section-t">Arquivadas</div><div class="list">${arch.map(row).join('')}</div>` : ''}`;
    };
    draw();
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-acc]');
      if (r) openAccountEditor(r.dataset.acc, draw);
      else if (e.target.closest('[data-newacc]')) openAccountEditor(null, draw);
    });
  }

  function openAccountEditor(id, done) {
    const a = id ? L.getAccount(S, id) : null;
    const body = `<div class="field"><label for="a-name">Nome</label><input class="inp" id="a-name" maxlength="30" placeholder="Ex.: Nubank" value="${esc(a ? a.name : '')}"></div>
      ${a ? '' : `<div class="field"><div class="lab">Tipo</div><div class="chips"><button type="button" class="chip on" data-ty="conta">🏦 Conta bancária</button><button type="button" class="chip" data-ty="dinheiro">💵 Dinheiro</button></div></div>`}
      <div class="field"><label for="a-ini">Saldo inicial (ponto de partida)</label><input class="inp" id="a-ini" inputmode="decimal" placeholder="0,00" value="${a ? esc((a.initial < 0 ? '-' : '') + L.plainMoney(a.initial)) : ''}"><div class="hint">Quanto havia nessa conta quando você começou a usar o app. Use negativo (ex.: -50,00) se estava no vermelho.</div></div>
      ${a ? `<div class="kv"><span class="muted">Saldo atual</span><b class="num">${esc(fm(L.accountBalance(S, a.id)))}</b></div>` : ''}
      <p class="err" id="err" role="alert"></p>`;
    const foot = (a ? `<button type="button" class="btn ${a.archived ? '' : 'danger'}" id="arch" style="flex:0 0 auto">${a.archived ? 'Reativar' : 'Arquivar'}</button>` : '') + `<button type="button" class="btn primary" id="save">Salvar</button>`;
    const layer = sheet({ title: a ? 'Editar conta' : 'Nova conta', body, foot });
    let type = 'conta';
    layer.addEventListener('click', (e) => { const t = e.target.closest('[data-ty]'); if (t) { type = t.dataset.ty; $$('[data-ty]', layer).forEach((b) => b.classList.toggle('on', b === t)); } });
    $('#a-ini', layer).addEventListener('input', (e) => { const v = e.target.value.replace(/[^\d.,-]/g, ''); if (v !== e.target.value) e.target.value = v; });
    $('#save', layer).onclick = () => {
      const raw = $('#a-ini', layer).value.trim();
      const neg = raw.startsWith('-');
      const cents = raw === '' ? 0 : L.parseMoney(raw.replace('-', ''));
      if (cents == null) { $('#err', layer).textContent = 'Saldo inicial inválido. Ex.: 1500 ou 1.500,00'; return; }
      try {
        if (a) L.updateAccount(S, a.id, { name: $('#a-name', layer).value, initial: neg ? -cents : cents });
        else L.addAccount(S, { name: $('#a-name', layer).value, type, initial: neg ? -cents : cents });
        commit(); closeLayer(layer); done && done();
      } catch (er) { if (er instanceof L.FinError) $('#err', layer).textContent = er.message; else throw er; }
    };
    if (a) $('#arch', layer).onclick = () => {
      try { L.setAccountArchived(S, a.id, !a.archived); commit(); closeLayer(layer); done && done(); }
      catch (er) { if (er instanceof L.FinError) $('#err', layer).textContent = er.message; else throw er; }
    };
  }

  // ---------- categorias ----------
  const EMOJIS = ['🏠', '🍽️', '🚌', '🚗', '🎓', '💊', '🎮', '🔁', '🧾', '⛪', '💼', '🛠️', '🛒', '👕', '🐶', '📱', '💡', '🎁', '✈️', '🎬', '☕', '🏋️', '💰', '📦'];
  function openCategories() {
    const layer = sheet({ title: 'Categorias', body: '', full: true });
    const draw = () => {
      const group = (title, kinds) => {
        const list = S.categories.filter((c) => kinds.includes(c.kind));
        return list.length ? `<div class="section-t">${title}</div><div class="list">${list.map((c) => `<button type="button" class="row" data-cat="${esc(c.id)}"><span class="ic">${c.emoji}</span><span class="mid"><span class="t">${esc(c.name)}</span></span><span class="muted" style="font-size:13px">${L.categoryUsage(S, c.id)} lanç.</span></button>`).join('')}</div>` : '';
      };
      $('.body', layer).innerHTML = `<button type="button" class="btn" data-newcat style="width:100%">＋ Nova categoria</button>${group('Saídas', ['out'])}${group('Entradas', ['in'])}${group('Servem para os dois', ['both'])}`;
    };
    draw();
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-cat]');
      if (r) openCategoryEditor({ id: r.dataset.cat, onSaved: draw });
      else if (e.target.closest('[data-newcat]')) openCategoryEditor({ onSaved: draw });
    });
  }

  function openCategoryEditor({ id, kind = 'out', onSaved }) {
    const c = id ? L.getCategory(S, id) : null;
    let emoji = c ? c.emoji : '🏷️', k = c ? c.kind : kind === 'transfer' ? 'out' : kind;
    const body = `<div class="field"><label for="c-name">Nome</label><input class="inp" id="c-name" maxlength="30" placeholder="Ex.: Pets" value="${esc(c ? c.name : '')}"></div>
      <div class="field"><div class="lab">Ícone</div><div class="picker" id="picker">${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === emoji ? 'on' : ''}">${e}</button>`).join('')}</div></div>
      ${id === 'cat-outros' ? '' : `<div class="field"><div class="lab">Usar em</div><div class="chips" id="kinds">${[['out', 'Saídas'], ['in', 'Entradas'], ['both', 'Os dois']].map(([v, t]) => `<button type="button" class="chip ${v === k ? 'on' : ''}" data-k="${v}">${t}</button>`).join('')}</div></div>`}
      ${c ? `<div class="hint">${L.categoryUsage(S, c.id)} lançamentos usam esta categoria.</div>` : ''}<p class="err" id="err" role="alert"></p>`;
    const foot = (c && c.id !== 'cat-outros' ? `<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button>` : '') + `<button type="button" class="btn primary" id="save">Salvar</button>`;
    const layer = sheet({ title: c ? 'Editar categoria' : 'Nova categoria', body, foot });
    layer.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.e) { emoji = b.dataset.e; $$('#picker button', layer).forEach((x) => x.classList.toggle('on', x === b)); }
      else if (b.dataset.k) { k = b.dataset.k; $$('#kinds .chip', layer).forEach((x) => x.classList.toggle('on', x === b)); }
    });
    $('#save', layer).onclick = () => {
      try {
        const saved = c ? L.updateCategory(S, c.id, { name: $('#c-name', layer).value, emoji, kind: k }) : L.addCategory(S, { name: $('#c-name', layer).value, emoji, kind: k });
        commit(); closeLayer(layer); onSaved && onSaved(saved);
      } catch (er) { if (er instanceof L.FinError) $('#err', layer).textContent = er.message; else throw er; }
    };
    if (c && c.id !== 'cat-outros') $('#del', layer).onclick = async () => {
      const n = L.categoryUsage(S, c.id);
      const ok = await ask({ title: `Excluir “${c.name}”?`, text: n ? `${n} lançamentos vão para a categoria “Outros”. Nenhum lançamento é apagado.` : 'Nenhum lançamento usa esta categoria.', ok: 'Excluir', danger: true });
      if (!ok) return;
      L.deleteCategory(S, c.id); commit(); closeLayer(layer); onSaved && onSaved(null);
    };
  }


  // ---------- planejamento ----------
  function autoGenerate() {
    const upto = UI.tab === 'plan' || UI.tab === 'home' ? UI.ym : null;
    try { const ch = L.generateRecurring(S, L.todayStr(), upto) + L.syncInvoices(S, L.todayStr()); if (ch) persist(); } catch (e) { console.error(e); }
  }

  function planView() {
    const seg = `<div class="seg two" style="margin-bottom:14px" role="tablist"><button type="button" role="tab" data-act="planmode" data-v="month" class="${UI.planMode === 'month' ? 'on transfer' : ''}">Mês a mês</button><button type="button" role="tab" data-act="planmode" data-v="pend" class="${UI.planMode === 'pend' ? 'on transfer' : ''}">A pagar e receber</button></div>`;
    if (UI.planMode === 'pend') return `<div class="top"><h1>Planejar</h1></div>${seg}${pendList()}`;
    return `<div class="top stack"><h1>Planejar</h1>${monthNav()}</div>${seg}${planMonthView()}`;
  }

  function planMonthView() {
    const today = L.todayStr(), curYm = L.ymOf(today), ym = UI.ym;
    const isPast = ym < curYm;
    const p = L.planMonth(S, ym, today);
    const tot = L.recurringTotals(S);
    const endDay = L.lastDayOfMonth(ym).slice(8, 10) + '/' + ym.slice(5, 7);
    let h = '';

    if (isPast) {
      const res = p.inReceived - p.outPaid;
      h += `<div class="card hero"><div class="lbl">Resultado do mês</div><div class="big num ${res < 0 ? 'red' : 'green'}">${esc(fm(res))}</div>
        <div class="sub"><span>Recebido<br><b class="num green">${esc(fm(p.inReceived))}</b></span><span>Pago<br><b class="num red">${esc(fm(p.outPaid))}</b></span></div></div>`;
    } else {
      h += `<div class="card hero"><div class="lbl">Saldo projetado em ${esc(endDay)}</div><div class="big num ${p.projected < 0 ? 'red' : ''}">${esc(fm(p.projected))}</div>
        <div class="sub"><span>Entradas previstas<br><b class="num green">${esc(fm(p.inExpected))}</b></span><span>Saídas previstas<br><b class="num red">${esc(fm(p.outTotal))}</b></span></div></div>`;
      if (p.carriedOut > 0) h += `<div class="banner info"><span>ℹ️</span><div>A projeção já desconta <b>${esc(fm(p.carriedOut))}</b> de contas de meses anteriores que ainda não foram pagas.</div></div>`;
      if (p.projected < 0) h += `<div class="alert bad"><span class="ico">⚠️</span><span class="t"><b>Mês no vermelho</b>Faltam ${esc(fm(-p.projected))} para cobrir o que está previsto até ${esc(endDay)}</span></div>`;
    }

    h += `<div class="chips" style="margin-bottom:12px"><button type="button" class="chip" data-act="m-rules">🔁 Despesas fixas${tot.count ? ` · ${esc(fm(tot.out))}/mês` : ''}</button></div>`;

    const hasAny = p.planned.length || p.done.length;
    if (!hasAny) {
      h += `<div class="card empty"><span class="e">🗓️</span><b>Nada previsto para este mês</b><br>Cadastre suas contas que se repetem (internet, faculdade, assinaturas…) e elas aparecem aqui sozinhas todo mês.<br><br><button type="button" class="btn primary sm" data-act="m-rules">＋ Cadastrar despesa fixa</button></div>`;
      return h;
    }

    h += `<div class="card"><h2>Entradas</h2>
      <div class="kv"><span>Previstas no mês</span><b class="num">${esc(fm(p.inExpected))}</b></div>
      <div class="kv"><span>Já recebidas</span><b class="num green">${esc(fm(p.inReceived))}</b></div>
      <div class="kv"><span>A receber</span><b class="num blue">${esc(fm(p.inPending))}</b></div></div>`;

    const grp = (label, emoji, g) => {
      const total = g.paid + g.pending;
      if (!total) return '';
      return `<div class="hbar"><div class="h"><span>${emoji} ${label}</span><span class="num">${esc(fm(total))}</span></div><div class="track"><div class="fill" style="width:${Math.round((g.paid / total) * 100)}%"></div></div>
        <div class="note" style="margin-top:4px">${esc(fm(g.paid))} pago · ${esc(fm(g.pending))} a pagar</div></div>`;
    };
    const groups = grp('Despesas fixas', '🔁', p.fixed) + grp('Dívidas e parcelas', '🧾', p.debts) + grp('Faturas do cartão', '💳', p.card) + grp('Séries mensais', '📆', p.series) + grp('Variáveis e avulsas', '🛒', p.other);
    h += `<div class="card"><h2>Despesas</h2>${groups || '<div class="note">Nenhuma despesa neste mês.</div>'}
      <div class="kv"><span>Total de despesas</span><b class="num">${esc(fm(p.outTotal))}</b></div>
      <div class="kv"><span>Sobra prevista do mês</span><b class="num ${p.net < 0 ? 'red' : 'green'}">${esc(fm(p.net))}</b></div>${p.card.paid + p.card.pending ? '<p class="note" style="margin:8px 0 0">As compras no cartão entram aqui quando a fatura é paga.</p>' : ''}</div>`;

    if (p.planned.length) {
      const toPay = p.planned.filter((m) => m.type === 'out').reduce((t, m) => t + m.amount, 0);
      h += `<div class="day"><span>Falta pagar ou receber (${p.planned.length})</span><span class="num">${toPay ? '−' + esc(fm(toPay)) : ''}</span></div><div class="list">${p.planned.map((m) => pendRow(m, today)).join('')}</div>`;
    }
    if (p.done.length) h += `<div class="day"><span>Já realizado (${p.done.length})</span></div><div class="list">${p.done.map((m) => movRow(m, { showDate: true })).join('')}</div>`;
    h += `<p class="note" style="padding:4px 6px">Toque num item para editar só aquele mês. Para mudar de vez, edite a despesa fixa. O que já foi pago nunca é alterado.</p>`;
    return h;
  }

  // ---------- despesas fixas ----------
  function openRules() {
    const layer = sheet({ title: 'Despesas fixas', body: '', full: true });
    const draw = () => {
      const tot = L.recurringTotals(S);
      const rows = S.recurring.slice().sort((a, b) => a.day - b.day || a.name.localeCompare(b.name)).map((r) => {
        const c = L.getCategory(S, r.categoryId);
        return `<button type="button" class="row" data-rule="${esc(r.id)}"><span class="ic">${c ? c.emoji : '🔁'}</span>
          <span class="mid"><span class="t">${esc(r.name)}${r.active ? '' : '<span class="pill">pausada</span>'}</span><span class="s">Todo dia ${r.day} · ${esc(c ? c.name : 'Outros')}${r.endYm ? ' · até ' + esc(ymShort(r.endYm)) : ''}</span></span>
          <span class="amt num ${r.type === 'in' ? 'green' : 'red'}">${r.type === 'in' ? '+' : '−'}${esc(fm(r.amount))}</span></button>`;
      }).join('');
      $('.body', layer).innerHTML = `${S.recurring.length ? `<div class="card"><div class="kv"><span class="muted">Saídas fixas por mês</span><b class="num red">${esc(fm(tot.out))}</b></div><div class="kv"><span class="muted">Entradas fixas por mês</span><b class="num green">${esc(fm(tot.in))}</b></div></div>` : ''}
        <button type="button" class="btn primary" data-newrule style="width:100%;margin-bottom:14px">＋ Nova despesa fixa</button>
        ${rows ? `<div class="list">${rows}</div>` : '<div class="empty"><span class="e">🔁</span>Cadastre aqui o que se repete todo mês: internet, faculdade, dízimo, assinaturas, academia, salário…</div>'}
        <p class="note">Cada fixa gera, sozinha, uma conta <b>prevista</b> por mês nos próximos meses (aba Planejar). Nada muda no saldo até você confirmar o pagamento.</p>`;
    };
    draw();
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-rule]');
      if (r) openRuleEditor(r.dataset.rule, draw);
      else if (e.target.closest('[data-newrule]')) openRuleEditor(null, draw);
    });
  }

  const ymShort = (ym) => `${cap(shortMonth(ym))}/${ym.slice(0, 4)}`;

  function openRuleEditor(id, done) {
    const r = id ? L.getRule(S, id) : null;
    if (id && !r) return;
    const today = L.todayStr(), cur = L.ymOf(today), dayNow = Number(today.slice(8, 10));
    const act = L.activeAccounts(S);
    const F = {
      type: r ? r.type : 'out', categoryId: r ? r.categoryId : null, catTouched: !!r,
      accountId: r ? r.accountId : (act.find((a) => a.id === S.settings.lastAccountId) || act[0]).id,
      method: r ? r.method : 'Pix', startYm: r ? r.startYm : 'auto', endYm: r && r.endYm ? r.endYm : '',
    };
    const range = (from, to) => { const out = []; for (let ym = from; ym <= to; ym = L.addMonthsYM(ym, 1)) out.push(ym); return out; };
    const startOpts = range(r && r.startYm < cur ? r.startYm : cur, L.addMonthsYM(cur, 11));
    const endOpts = range(r && r.endYm && r.endYm < cur ? r.endYm : cur, L.addMonthsYM(cur, 36));
    const accOpts = S.accounts.filter((a) => !a.archived || (r && a.id === r.accountId)).map((a) => `<option value="${esc(a.id)}" ${a.id === F.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    const body = `<form id="rf" novalidate autocomplete="off">
      ${r ? '' : `<div class="seg two" id="rt" style="margin-bottom:14px"><button type="button" data-t="out">Despesa</button><button type="button" data-t="in">Entrada</button></div>`}
      <div class="field"><label for="r-name">Nome</label><input class="inp" id="r-name" maxlength="40" autocapitalize="sentences" placeholder="Ex.: Internet" value="${esc(r ? r.name : '')}"></div>
      <div class="two"><div class="field"><label for="r-amount">Valor (R$)</label><input class="inp" id="r-amount" inputmode="decimal" placeholder="0,00" value="${r ? esc(L.plainMoney(r.amount)) : ''}"></div>
      <div class="field"><label for="r-day">Vence no dia</label><input class="inp" id="r-day" inputmode="numeric" maxlength="2" placeholder="1 a 31" value="${r ? r.day : ''}"></div></div>
      <div class="hint" style="margin:-6px 0 14px">Em meses mais curtos, vale o último dia do mês.</div>
      <div class="field"><div class="lab">Categoria</div><div class="chips" id="rcats"></div></div>
      <div class="field"><label for="r-acc">Conta</label><select class="inp" id="r-acc">${accOpts}</select></div>
      <div class="field"><div class="lab">Forma de pagamento</div><div class="chips" id="rmethods"></div></div>
      <div class="two"><div class="field"><label for="r-start">Começa em</label><select class="inp" id="r-start">${r ? '' : '<option value="auto">Próximo vencimento</option>'}${startOpts.map((ym) => `<option value="${ym}" ${ym === F.startYm ? 'selected' : ''}>${esc(ymShort(ym))}</option>`).join('')}</select></div>
      <div class="field"><label for="r-end">Termina em</label><select class="inp" id="r-end"><option value="">Sem data final</option>${endOpts.map((ym) => `<option value="${ym}" ${ym === F.endYm ? 'selected' : ''}>${esc(ymShort(ym))}</option>`).join('')}</select></div></div>
      ${r ? `<p class="note">Mudanças valem do mês atual em diante. O que já foi pago e os lançamentos que você editou à mão não mudam.${r.active ? '' : ' <b>Esta despesa está pausada.</b>'}</p>` : ''}
      <p class="err" id="err" role="alert"></p></form>`;
    const foot = (r ? `<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button><button type="button" class="btn" id="pause" style="flex:0 0 auto">${r.active ? 'Pausar' : 'Reativar'}</button>` : '') + `<button type="button" class="btn primary" id="save">Salvar</button>`;
    const layer = sheet({ title: r ? 'Editar despesa fixa' : 'Nova despesa fixa', body, foot });
    const q = (x) => $(x, layer);
    const setErr = (t) => { q('#err').textContent = t || ''; };
    const catsFor = () => S.categories.filter((c) => c.kind === F.type || c.kind === 'both');
    const drawCats = () => { q('#rcats').innerHTML = catsFor().map((c) => `<button type="button" class="chip ${F.type} ${c.id === F.categoryId ? 'on' : ''}" data-c="${esc(c.id)}">${c.emoji} ${esc(c.name)}</button>`).join(''); };
    const drawMethods = () => { q('#rmethods').innerHTML = L.METHODS.map((m) => `<button type="button" class="chip ${m === F.method ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join(''); };
    const drawType = () => { $$('#rt button', layer).forEach((b) => { b.className = b.dataset.t === F.type ? 'on ' + F.type : ''; }); if (!F.catTouched) F.categoryId = L.suggestCategory(S, q('#r-name').value, F.type); drawCats(); };
    drawType(); drawMethods();
    layer.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t) { F.type = b.dataset.t; F.catTouched = false; drawType(); }
      else if (b.dataset.c) { F.categoryId = b.dataset.c; F.catTouched = true; drawCats(); }
      else if (b.dataset.m) { F.method = b.dataset.m; drawMethods(); }
    });
    layer.addEventListener('input', (e) => {
      const id = e.target.id;
      if (id === 'r-amount') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; }
      else if (id === 'r-day') { const v = e.target.value.replace(/\D/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; }
      else if (id === 'r-name' && !F.catTouched) { const sc = L.suggestCategory(S, e.target.value, F.type); if (sc !== F.categoryId) { F.categoryId = sc; drawCats(); } }
    });
    layer.addEventListener('change', (e) => {
      if (e.target.id === 'r-acc') F.accountId = e.target.value;
      else if (e.target.id === 'r-start') F.startYm = e.target.value;
      else if (e.target.id === 'r-end') F.endYm = e.target.value;
    });
    q('#save').addEventListener('click', () => {
      const amount = L.parseMoney(q('#r-amount').value);
      if (amount == null || amount <= 0) { setErr('Informe um valor válido. Ex.: 120 ou 120,90'); q('#r-amount').focus(); return; }
      const day = parseInt(q('#r-day').value, 10);
      let startYm = F.startYm;
      if (startYm === 'auto') startYm = day >= dayNow ? cur : L.addMonthsYM(cur, 1);
      const name = q('#r-name').value;
      try {
        const input = { type: F.type, name, amount, day, categoryId: F.categoryId || L.suggestCategory(S, name, F.type) || 'cat-outros', accountId: F.accountId, method: F.method, startYm, endYm: F.endYm || null };
        if (r) L.updateRule(S, r.id, input); else L.addRule(S, input);
        commit(); closeLayer(layer); done && done();
        toast(r ? 'Despesa fixa atualizada' : 'Despesa fixa criada. Os próximos meses já aparecem em Planejar.');
      } catch (er) { if (er instanceof L.FinError) setErr(er.message); else { console.error(er); setErr('Erro inesperado: ' + er.message); } }
    });
    if (r) {
      q('#del').addEventListener('click', async () => {
        const ok = await ask({ title: `Excluir “${r.name}”?`, text: 'Os próximos lançamentos previstos desta despesa serão removidos. O que você já pagou continua no histórico.', ok: 'Excluir', danger: true });
        if (!ok) return;
        L.deleteRule(S, r.id); commit(); closeLayer(layer); done && done(); toast('Despesa fixa excluída');
      });
      q('#pause').addEventListener('click', () => {
        const wasActive = r.active;
        L.setRuleActive(S, r.id, !wasActive); commit(); closeLayer(layer); done && done();
        toast(wasActive ? 'Pausada: os próximos meses saíram do planejamento' : 'Reativada: os próximos meses voltaram');
      });
    }
  }


  // ---------- cartões e dívidas ----------
  const INV_ST = { open: ['Aberta', 'info'], closed: ['Fechada', 'warn'], overdue: ['Vencida', 'late'], paid: ['Paga', 'ok'] };
  const invPill = (st) => `<span class="pill ${INV_ST[st][1]}">${INV_ST[st][0]}</span>`;
  const accNameOf = (m) => (L.getAccount(S, m.accountId) || {}).name || '';

  function homeCardsDebts(today) {
    const cards = L.activeCards(S).map((c) => L.cardSummary(S, c.id, today));
    const debts = S.debts.map((d) => L.debtStats(S, d.id));
    if (!cards.length && !debts.length) return '';
    let h = '<div class="section-t">Cartões e dívidas</div>';
    for (const x of cards) {
      h += `<button type="button" class="card cardbtn" data-act="open-card" data-id="${esc(x.card.id)}">
        <div class="rowline"><b>💳 ${esc(x.card.name)}</b><span class="num ${x.used > 0 ? 'purple' : 'muted'}">${esc(fm(x.used))} usado</span></div>
        <div class="track"><div class="fill" style="width:${Math.round(x.usedPct * 100)}%"></div></div>
        <div class="rowline note"><span>Disponível ${esc(fm(x.available))}</span><span>${x.next ? `Fatura ${esc(fm(x.next.outstanding))} · vence ${esc(shortDate(x.next.dueDate))}` : 'Sem fatura a pagar'}</span></div></button>`;
    }
    if (debts.length) {
      const rem = debts.reduce((t, d) => t + d.remainingAmount, 0);
      const open = debts.filter((d) => !d.finished);
      const next = open.map((d) => d.next).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date))[0];
      h += `<button type="button" class="card cardbtn" data-act="m-debts">
        <div class="rowline"><b>🧾 Dívidas</b><span class="num ${rem > 0 ? 'purple' : 'green'}">${rem > 0 ? esc(fm(rem)) + ' faltam' : 'Tudo quitado'}</span></div>
        <div class="rowline note" style="margin-top:8px"><span>${open.length} em andamento</span><span>${next ? `Próxima: ${esc(next.desc)} · ${esc(shortDate(next.date))}` : ''}</span></div></button>`;
    }
    const cm = L.committedInstallments(S, today);
    if (cm.total > 0) h += `<p class="note" style="margin:-4px 4px 14px">Comprometido em parcelas e faturas: <b class="num" style="color:var(--text)">${esc(fm(cm.total))}</b></p>`;
    return h;
  }

  // ----- cartões -----
  function openCards() {
    const layer = sheet({ title: 'Cartões de crédito', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const act = L.activeCards(S), arch = S.cards.filter((c) => c.archived);
      const row = (c) => { const x = L.cardSummary(S, c.id); return `<button type="button" class="row" data-card="${esc(c.id)}"><span class="ic">💳</span><span class="mid"><span class="t">${esc(c.name)}</span><span class="s">Fecha dia ${c.closingDay} · vence dia ${c.dueDay} · limite ${esc(fm(c.limit))}</span></span><span class="amt num">${esc(fm(x.used))}<small>usado</small></span></button>`; };
      $('.body', layer).innerHTML = `<button type="button" class="btn primary" data-newcard style="width:100%;margin-bottom:14px">＋ Novo cartão</button>
        ${act.length ? `<div class="list">${act.map(row).join('')}</div>` : '<div class="empty"><span class="e">💳</span>Cadastre seu cartão com limite, dia de fechamento e dia de vencimento. As compras viram fatura sozinhas.</div>'}
        ${arch.length ? `<div class="section-t">Arquivados</div><div class="list">${arch.map(row).join('')}</div>` : ''}
        <p class="note">Compra no cartão <b>não</b> tira dinheiro da conta na hora: ela entra na fatura. O dinheiro só sai quando você paga a fatura.</p>`;
    });
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-card]');
      if (r) openCard(r.dataset.card);
      else if (e.target.closest('[data-newcard]')) openCardEditor(null);
    });
  }

  function openCard(id) {
    if (!L.getCard(S, id)) return;
    const layer = sheet({ title: 'Cartão', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const c = L.getCard(S, id);
      if (!c) { closeLayer(layer); return; }
      $('.head h3', layer).textContent = c.name;
      const today = L.todayStr(), x = L.cardSummary(S, id, today);
      const unpaid = x.invoices.filter((i) => i.outstanding > 0), paid = x.invoices.filter((i) => i.outstanding === 0).slice(-3).reverse();
      const invRow = (i) => `<button type="button" class="row" data-inv="${esc(i.key)}"><span class="ic">🧾</span><span class="mid"><span class="t">Vence ${esc(shortDate(i.dueDate))} ${invPill(i.status)}</span><span class="s">Fecha ${esc(shortDate(i.closingDate))} · ${i.charges.length} ${i.charges.length === 1 ? 'compra' : 'compras'}</span></span><span class="amt num">${esc(fm(i.outstanding > 0 ? i.outstanding : i.total))}${i.paid > 0 && i.outstanding > 0 ? `<small>de ${esc(fm(i.total))}</small>` : ''}</span></button>`;
      $('.body', layer).innerHTML = `<div class="card hero"><div class="lbl">Limite disponível</div><div class="big num ${x.available < 0 ? 'red' : ''}">${esc(fm(x.available))}</div>
        <div class="track" style="margin:4px 0 12px"><div class="fill" style="width:${Math.round(x.usedPct * 100)}%"></div></div>
        <div class="sub"><span>Usado<br><b class="num">${esc(fm(x.used))}</b></span><span>Limite<br><b class="num">${esc(fm(c.limit))}</b></span></div></div>
        ${c.archived ? '<div class="banner warn"><span>🗄️</span><div>Cartão arquivado: não aceita novas compras.</div></div>' : ''}
        <div class="two" style="margin-bottom:6px">${c.archived ? '' : '<button type="button" class="btn primary" data-newbuy>＋ Nova compra</button>'}<button type="button" class="btn" data-editcard>✏️ Editar cartão</button></div>
        <div class="section-t">Faturas a pagar</div>
        ${unpaid.length ? `<div class="list">${unpaid.map(invRow).join('')}</div>` : '<div class="empty"><span class="e">🎉</span>Nenhuma fatura em aberto.</div>'}
        ${paid.length ? `<div class="section-t">Pagas recentemente</div><div class="list">${paid.map(invRow).join('')}</div>` : ''}
        <p class="note">Fecha dia ${c.closingDay} e vence dia ${c.dueDay}. Compra feita até o fechamento entra na fatura do mês; depois, na seguinte. A fatura atual (vence ${esc(shortDate(x.current.dueDate))}) está em ${esc(fm(x.current.total))}.</p>`;
    });
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-inv]');
      if (r) openInvoice(id, r.dataset.inv);
      else if (e.target.closest('[data-newbuy]')) openMovementForm({ prefill: { type: 'card', cardId: id } });
      else if (e.target.closest('[data-editcard]')) openCardEditor(id);
    });
  }

  function openInvoice(cardId, key) {
    if (!L.getCard(S, cardId)) return;
    const layer = sheet({ title: 'Fatura', body: '', full: true, foot: '<button type="button" class="btn primary" id="inv-pay">Pagar fatura</button>' });
    const findInv = () => L.cardInvoices(S, cardId, L.todayStr()).find((i) => i.key === key);
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const c = L.getCard(S, cardId);
      if (!c) { closeLayer(layer); return; }
      $('.head h3', layer).textContent = 'Fatura ' + c.name;
      const pay = $('#inv-pay', layer), inv = findInv();
      if (!inv) { $('.body', layer).innerHTML = '<div class="empty"><span class="e">🧾</span>Esta fatura está vazia.</div>'; pay.classList.add('hidden'); return; }
      const planned = inv.payments.find((p) => p.status === 'planned');
      const donePays = inv.payments.filter((p) => p.status === 'done').sort((a, b) => b.date.localeCompare(a.date));
      pay.classList.toggle('hidden', !planned);
      if (planned) pay.textContent = `Pagar fatura · ${fm(planned.amount)}`;
      $('.body', layer).innerHTML = `<div class="card hero"><div class="lbl">Vence em ${esc(fullDate(inv.dueDate))} ${invPill(inv.status)}</div>
        <div class="big num">${esc(fm(inv.outstanding > 0 ? inv.outstanding : inv.total))}</div>
        <div class="sub"><span>Fecha em<br><b>${esc(fullDate(inv.closingDate))}</b></span><span>Total<br><b class="num">${esc(fm(inv.total))}</b></span><span>Pago<br><b class="num green">${esc(fm(inv.paid))}</b></span></div></div>
        ${inv.status === 'open' ? '<p class="note">Fatura aberta: ainda recebe compras até o fechamento.</p>' : ''}
        <div class="section-t">Compras (${inv.charges.length})</div>
        ${inv.charges.length ? `<div class="list">${inv.charges.map((m) => movRow(m, { showDate: true })).join('')}</div>` : '<div class="empty">Sem compras nesta fatura.</div>'}
        ${donePays.length ? `<div class="section-t">Pagamentos</div><div class="list">${donePays.map((p) => `<div class="row"><span class="ic">✅</span><span class="mid"><span class="t">Pago em ${esc(fullDate(p.date))}</span><span class="s">${esc(accNameOf(p))}</span></span><span class="amt num green">${esc(fm(p.amount))}</span><button type="button" class="btn sm" data-undopay="${esc(p.id)}" style="margin-left:6px">Cancelar</button></div>`).join('')}</div>` : ''}`;
    });
    $('#inv-pay', layer).addEventListener('click', () => {
      const inv = findInv(), planned = inv && inv.payments.find((p) => p.status === 'planned');
      if (planned) openMarkDone(planned.id);
    });
    layer.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-undopay]');
      if (!u) return;
      const ok = await ask({ title: 'Cancelar este pagamento?', text: 'O valor volta para a conta e a fatura volta a ficar em aberto.', ok: 'Cancelar pagamento', danger: true, cancel: 'Voltar' });
      if (!ok) return;
      const pid = u.dataset.undopay;
      L.deleteMovement(S, pid); commit();
      toast('Pagamento cancelado', { action: 'Desfazer', onAction: () => { L.restoreMovement(S, pid); commit(); } });
    });
  }

  function openPurchase(pid) {
    const list = L.purchaseMovements(S, pid).filter((m) => !m.deletedAt);
    if (!list.length) return;
    const m0 = list[0], last = list[list.length - 1], card = L.getCard(S, m0.cardId);
    const total = list.reduce((t, m) => t + m.amount, 0);
    const cats = S.categories.filter((c) => c.kind === 'out' || c.kind === 'both');
    const body = `<div class="card" style="margin-bottom:14px"><div class="muted" style="font-size:13px">💳 ${esc(card ? card.name : 'Cartão')} · comprado em ${esc(fullDate(m0.date))}</div>
      <div class="num purple" style="font-size:28px;font-weight:760;margin:4px 0">${esc(fm(total))}</div>
      <div class="note" style="margin:0">${list.length > 1 ? `${list.length}x de ${esc(fm(last.amount))}${m0.amount !== last.amount ? ` (a 1ª de ${esc(fm(m0.amount))})` : ''} · última parcela em ${esc(fullDate(last.date))}` : 'À vista, em uma só fatura'}</div></div>
      <div class="field"><label for="p-desc">Descrição</label><input class="inp" id="p-desc" maxlength="70" value="${esc(m0.baseDesc || m0.desc)}"></div>
      <div class="field"><label for="p-cat">Categoria</label><select class="inp" id="p-cat">${cats.map((c) => `<option value="${esc(c.id)}" ${c.id === m0.categoryId ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="p-note">Observações</label><textarea class="inp" id="p-note" rows="2" maxlength="300">${esc(m0.note || '')}</textarea></div>
      <p class="note">Para mudar valor, data ou número de parcelas, exclua a compra e lance de novo.</p><p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: 'Compra no cartão', body, foot: '<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button><button type="button" class="btn primary" id="save">Salvar</button>' });
    $('#save', layer).onclick = () => {
      try {
        L.updatePurchase(S, pid, { desc: $('#p-desc', layer).value, categoryId: $('#p-cat', layer).value, note: $('#p-note', layer).value });
        commit(); closeLayer(layer); toast('Compra atualizada');
      } catch (e) { if (e instanceof L.FinError) $('#err', layer).textContent = e.message; else throw e; }
    };
    $('#del', layer).onclick = async () => {
      const ok = await ask({ title: 'Excluir esta compra?', text: `${m0.baseDesc || m0.desc} · ${fm(total)}${list.length > 1 ? ` em ${list.length} parcelas` : ''}. As parcelas saem das faturas. Você poderá desfazer logo depois.`, ok: 'Excluir', danger: true });
      if (!ok) return;
      L.deletePurchase(S, pid); commit(); closeLayer(layer);
      toast('Compra excluída', { action: 'Desfazer', onAction: () => { L.restorePurchase(S, pid); commit(); } });
    };
  }

  function openCardEditor(id, done) {
    const c = id ? L.getCard(S, id) : null;
    if (id && !c) return;
    const act = L.activeAccounts(S);
    const accSel = c ? c.accountId : (act.find((a) => a.id === S.settings.lastAccountId) || act[0]).id;
    const body = `<div class="field"><label for="k-name">Nome do cartão</label><input class="inp" id="k-name" maxlength="30" placeholder="Ex.: Nubank" value="${esc(c ? c.name : '')}"></div>
      <div class="field"><label for="k-limit">Limite total (R$)</label><input class="inp" id="k-limit" inputmode="decimal" placeholder="0,00" value="${c ? esc(L.plainMoney(c.limit)) : ''}"></div>
      <div class="two"><div class="field"><label for="k-close">Fecha no dia</label><input class="inp" id="k-close" inputmode="numeric" maxlength="2" placeholder="1 a 31" value="${c ? c.closingDay : ''}"></div>
      <div class="field"><label for="k-due">Vence no dia</label><input class="inp" id="k-due" inputmode="numeric" maxlength="2" placeholder="1 a 31" value="${c ? c.dueDay : ''}"></div></div>
      <div class="hint" style="margin:-6px 0 14px">Compras até o dia do fechamento entram na fatura do mês; as depois, na seguinte. Veja os dois dias no app do seu banco.</div>
      <div class="field"><label for="k-acc">Conta de onde a fatura é paga</label><select class="inp" id="k-acc">${S.accounts.filter((a) => !a.archived || (c && a.id === c.accountId)).map((a) => `<option value="${esc(a.id)}" ${a.id === accSel ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      ${c ? '<p class="note">Mudar o fechamento ou o vencimento vale para todas as faturas, inclusive as já lançadas.</p>' : ''}<p class="err" id="err" role="alert"></p>`;
    const foot = (c ? `<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button><button type="button" class="btn" id="arch" style="flex:0 0 auto">${c.archived ? 'Reativar' : 'Arquivar'}</button>` : '') + '<button type="button" class="btn primary" id="save">Salvar</button>';
    const layer = sheet({ title: c ? 'Editar cartão' : 'Novo cartão', body, foot });
    const q = (x) => $(x, layer), setErr = (t) => { q('#err').textContent = t || ''; };
    layer.addEventListener('input', (e) => {
      const i = e.target.id;
      if (i === 'k-limit') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; }
      else if (i === 'k-close' || i === 'k-due') { const v = e.target.value.replace(/\D/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; }
    });
    q('#save').onclick = () => {
      const limit = L.parseMoney(q('#k-limit').value);
      if (limit == null || limit <= 0) { setErr('Informe o limite do cartão. Ex.: 2500'); q('#k-limit').focus(); return; }
      const input = { name: q('#k-name').value, limit, closingDay: parseInt(q('#k-close').value, 10), dueDay: parseInt(q('#k-due').value, 10), accountId: q('#k-acc').value };
      try {
        if (c) L.updateCard(S, c.id, input); else L.addCard(S, input);
        commit(); closeLayer(layer); done && done();
        toast(c ? 'Cartão atualizado' : 'Cartão criado. Agora é só lançar as compras pelo botão +.');
      } catch (er) { if (er instanceof L.FinError) setErr(er.message); else { console.error(er); setErr('Erro inesperado: ' + er.message); } }
    };
    if (c) {
      q('#arch').onclick = () => {
        try { L.setCardArchived(S, c.id, !c.archived); commit(); closeLayer(layer); done && done(); }
        catch (er) { if (er instanceof L.FinError) setErr(er.message); else throw er; }
      };
      q('#del').onclick = async () => {
        const ok = await ask({ title: `Excluir “${c.name}”?`, text: 'Só é possível excluir um cartão sem compras nem pagamentos no histórico. Caso contrário, arquive.', ok: 'Excluir', danger: true });
        if (!ok) return;
        try { L.deleteCard(S, c.id); commit(); closeLayer(layer); done && done(); toast('Cartão excluído'); }
        catch (er) { if (er instanceof L.FinError) setErr(er.message); else throw er; }
      };
    }
  }

  // ----- dívidas -----
  function openDebts() {
    const layer = sheet({ title: 'Dívidas e parcelas', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const list = S.debts.map((d) => L.debtStats(S, d.id));
      const open = list.filter((d) => !d.finished), fin = list.filter((d) => d.finished);
      const rem = list.reduce((t, d) => t + d.remainingAmount, 0), paid = list.reduce((t, d) => t + d.paidAmount, 0);
      const row = (d) => `<button type="button" class="row" data-debt="${esc(d.debt.id)}"><span class="ic">🧾</span><span class="mid"><span class="t">${esc(d.debt.name)}</span><span class="s">${esc(d.debt.creditor ? d.debt.creditor + ' · ' : '')}${d.paidCount}/${d.total} pagas</span><span class="track" style="display:block;height:5px;margin-top:6px"><span class="fill" style="display:block;width:${Math.round(d.progress * 100)}%"></span></span></span><span class="amt num ${d.finished ? 'green' : ''}">${d.finished ? 'Quitada' : esc(fm(d.remainingAmount)) + '<small>faltam</small>'}</span></button>`;
      $('.body', layer).innerHTML = `${list.length ? `<div class="card"><div class="kv"><span class="muted">Falta pagar</span><b class="num purple">${esc(fm(rem))}</b></div><div class="kv"><span class="muted">Já pago</span><b class="num green">${esc(fm(paid))}</b></div></div>` : ''}
        <button type="button" class="btn primary" data-newdebt style="width:100%;margin-bottom:14px">＋ Nova dívida</button>
        ${open.length ? `<div class="list">${open.map(row).join('')}</div>` : list.length ? '' : '<div class="empty"><span class="e">🧾</span>Cadastre o que você deve em parcelas: empréstimos, acordos, o conserto do carro…</div>'}
        ${fin.length ? `<div class="section-t">Quitadas</div><div class="list">${fin.map(row).join('')}</div>` : ''}
        <p class="note">As parcelas que faltam já aparecem nos meses certos em <b>Planejar</b>. Ao pagar uma (✓), o controle atualiza sozinho.</p>`;
    });
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-debt]');
      if (r) openDebt(r.dataset.debt);
      else if (e.target.closest('[data-newdebt]')) openDebtEditor(null);
    });
  }

  function openDebt(id) {
    if (!L.getDebt(S, id)) return;
    const layer = sheet({ title: 'Dívida', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      if (!L.getDebt(S, id)) { closeLayer(layer); return; }
      const st = L.debtStats(S, id), d = st.debt, today = L.todayStr();
      $('.head h3', layer).textContent = d.name;
      $('.body', layer).innerHTML = `<div class="card hero"><div class="lbl">${st.finished ? 'Dívida quitada 🎉' : 'Falta pagar'}</div><div class="big num ${st.finished ? 'green' : ''}">${esc(fm(st.remainingAmount))}</div>
        <div class="track" style="margin:4px 0 12px"><div class="fill" style="width:${Math.round(st.progress * 100)}%"></div></div>
        <div class="sub"><span>${st.paidCount} de ${st.total} parcelas pagas<br><b class="num green">${esc(fm(st.paidAmount))}</b></span><span>Valor total<br><b class="num">${esc(fm(st.totalAmount))}</b></span></div></div>
        <div class="card">${d.creditor ? `<div class="kv"><span class="muted">Credor</span><b>${esc(d.creditor)}</b></div>` : ''}
          <div class="kv"><span class="muted">Valor da parcela</span><b class="num">${esc(fm(d.installment))}</b></div>
          <div class="kv"><span class="muted">Parcelas restantes</span><b>${st.remainingCount}</b></div>
          ${st.next ? `<div class="kv"><span class="muted">Próximo vencimento</span><b>${esc(fullDate(st.next.date))}</b></div>` : ''}
          ${st.endDate ? `<div class="kv"><span class="muted">Previsão de término</span><b>${esc(cap(L.monthLabel(L.ymOf(st.endDate))))}</b></div>` : ''}</div>
        <button type="button" class="btn" data-editdebt style="width:100%;margin-bottom:6px">✏️ Editar dívida</button>
        ${st.planned.length ? `<div class="day"><span>Próximas parcelas (${st.planned.length})</span></div><div class="list">${st.planned.map((m) => pendRow(m, today)).join('')}</div>` : ''}
        ${st.done.length ? `<div class="day"><span>Pagas pelo app (${st.done.length})</span></div><div class="list">${st.done.map((m) => movRow(m, { showDate: true })).join('')}</div>` : ''}
        ${d.paidBefore ? `<p class="note">${d.paidBefore} ${d.paidBefore === 1 ? 'parcela já estava paga' : 'parcelas já estavam pagas'} antes de você cadastrar.</p>` : ''}`;
    });
    layer.addEventListener('click', (e) => { if (e.target.closest('[data-editdebt]')) openDebtEditor(id); });
  }

  function openDebtEditor(id) {
    const d = id ? L.getDebt(S, id) : null;
    if (id && !d) return;
    const today = L.todayStr(), act = L.activeAccounts(S);
    const accSel = d ? d.accountId : (act.find((a) => a.id === S.settings.lastAccountId) || act[0]).id;
    const doneN = d ? L.debtStats(S, d.id).done.length : 0;
    const body = `<div class="field"><label for="db-name">Nome da dívida</label><input class="inp" id="db-name" maxlength="40" placeholder="Ex.: Embreagem do carro" value="${esc(d ? d.name : '')}"></div>
      <div class="field"><label for="db-cred">Credor (opcional)</label><input class="inp" id="db-cred" maxlength="40" placeholder="Ex.: Mãe" value="${esc(d ? d.creditor : '')}"></div>
      <div class="two"><div class="field"><label for="db-inst">Valor da parcela (R$)</label><input class="inp" id="db-inst" inputmode="decimal" placeholder="0,00" value="${d ? esc(L.plainMoney(d.installment)) : ''}"></div>
      <div class="field"><label for="db-total">Total de parcelas</label><input class="inp" id="db-total" inputmode="numeric" maxlength="3" placeholder="Ex.: 8" value="${d ? d.total : ''}"></div></div>
      ${d ? '' : `<div class="two"><div class="field"><label for="db-paid">Já pagas</label><input class="inp" id="db-paid" inputmode="numeric" maxlength="3" placeholder="0" value="0"></div>
      <div class="field"><label for="db-due">Próximo vencimento</label><input type="date" class="inp" id="db-due" value="${esc(today)}"></div></div>`}
      <div class="field"><label for="db-acc">Pagar com a conta</label><select class="inp" id="db-acc">${S.accounts.filter((a) => !a.archived || (d && a.id === d.accountId)).map((a) => `<option value="${esc(a.id)}" ${a.id === accSel ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="db-cat">Categoria</label><select class="inp" id="db-cat">${S.categories.filter((c) => c.kind === 'out' || c.kind === 'both').map((c) => `<option value="${esc(c.id)}" ${c.id === (d ? d.categoryId : 'cat-dividas') ? 'selected' : ''}>${c.emoji} ${esc(c.name)}</option>`).join('')}</select></div>
      <div class="note" id="db-sum" style="margin-bottom:10px"></div>
      ${d ? '<p class="note">Mudanças valem só para as parcelas ainda não pagas. O que já foi pago continua como está.</p>' : '<p class="note">As parcelas que faltam são criadas já nos meses certos, uma por mês, no mesmo dia do vencimento.</p>'}
      <p class="err" id="err" role="alert"></p>`;
    const foot = (d ? '<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button>' : '') + '<button type="button" class="btn primary" id="save">Salvar</button>';
    const layer = sheet({ title: d ? 'Editar dívida' : 'Nova dívida', body, foot });
    const q = (x) => $(x, layer), setErr = (t) => { q('#err').textContent = t || ''; };
    const sum = () => {
      const inst = L.parseMoney(q('#db-inst').value), tot = parseInt(q('#db-total').value, 10);
      const paid = d ? d.paidBefore + doneN : parseInt(q('#db-paid').value, 10) || 0;
      const el = q('#db-sum');
      if (inst > 0 && tot > 0) { const rest = Math.max(0, tot - paid); el.innerHTML = `Total <b>${esc(fm(inst * tot))}</b> · faltam <b>${rest}</b> ${rest === 1 ? 'parcela' : 'parcelas'} = <b>${esc(fm(inst * rest))}</b>`; } else el.textContent = '';
    };
    layer.addEventListener('input', (e) => {
      const i = e.target.id;
      if (i === 'db-inst') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; }
      else if (i === 'db-total' || i === 'db-paid') { const v = e.target.value.replace(/\D/g, '').slice(0, 3); if (v !== e.target.value) e.target.value = v; }
      sum();
    });
    sum();
    q('#save').onclick = () => {
      const inst = L.parseMoney(q('#db-inst').value);
      if (inst == null || inst <= 0) { setErr('Informe o valor da parcela. Ex.: 170'); q('#db-inst').focus(); return; }
      const input = {
        name: q('#db-name').value, creditor: q('#db-cred').value, installment: inst, total: parseInt(q('#db-total').value, 10),
        paidBefore: d ? undefined : parseInt(q('#db-paid').value, 10) || 0, firstDue: d ? undefined : q('#db-due').value,
        accountId: q('#db-acc').value, categoryId: q('#db-cat').value,
      };
      try {
        if (d) L.updateDebt(S, d.id, input); else L.addDebt(S, input);
        commit(); closeLayer(layer);
        toast(d ? 'Dívida atualizada' : 'Dívida criada. As parcelas que faltam já estão em Planejar.');
      } catch (er) { if (er instanceof L.FinError) setErr(er.message); else { console.error(er); setErr('Erro inesperado: ' + er.message); } }
    };
    if (d) q('#del').onclick = async () => {
      const ok = await ask({ title: `Excluir “${d.name}”?`, text: 'As parcelas ainda não pagas serão removidas. O que você já pagou continua no histórico.', ok: 'Excluir', danger: true });
      if (!ok) return;
      L.deleteDebt(S, d.id); commit(); closeLayer(layer); toast('Dívida excluída');
    };
  }


  // ---------- assistente: avisos ----------
  const GO_LABEL = { plan: 'ver ›', card: 'abrir ›', goals: 'abrir ›', reports: 'ver ›', debts: 'abrir ›' };
  const insightRow = (i) => `<button type="button" class="alert ${i.level === 'good' ? 'good' : i.level}" data-act="insight" data-go="${esc(i.go)}" data-ref="${esc(i.ref || '')}"><span class="ico">${esc(i.icon)}</span><span class="t"><b>${esc(i.title)}</b>${esc(i.text)}</span><span class="go">${GO_LABEL[i.go] || 'ver ›'}</span></button>`;
  function insightsHtml(today) {
    const list = L.insights(S, today);
    if (!list.length) return '';
    return list.slice(0, 3).map(insightRow).join('') + (list.length > 3 ? `<button type="button" class="link" data-act="insights" style="margin:0 4px 12px">Ver todos os avisos (${list.length})</button>` : '');
  }
  function goInsight(go, ref) {
    if (go === 'plan') { UI.tab = 'plan'; UI.planMode = 'pend'; closeAllLayers(); render(true); }
    else if (go === 'card') openCard(ref);
    else if (go === 'goals') ref ? openGoal(ref) : openGoals();
    else if (go === 'reports') openReports();
    else if (go === 'debts') openDebts();
  }
  function openInsights() {
    const layer = sheet({ title: 'Avisos do assistente', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const list = L.insights(S, L.todayStr());
      $('.body', layer).innerHTML = list.length ? list.map(insightRow).join('') : '<div class="empty"><span class="e">✅</span>Nada para avisar agora. Está tudo em ordem.</div>';
    });
  }

  // ---------- metas ----------
  const goalLine = (st) => st.done ? 'Meta alcançada 🎉' : st.status === 'late' ? `Prazo passou · faltam ${fm(st.remaining)}` : st.status === 'ok' ? `Faltam ${fm(st.remaining)} · até ${esc(cap(L.monthLabel(L.ymOf(st.goal.deadline))))}` : `Faltam ${fm(st.remaining)} · sem prazo`;
  function homeGoals() {
    const gs = (S.goals || []).filter((g) => !g.archived).map((g) => L.goalStats(S, g.id, L.todayStr()));
    if (!gs.length) return '';
    const show = gs.filter((x) => !x.done).concat(gs.filter((x) => x.done)).slice(0, 3);
    return '<div class="section-t">Metas</div>' + show.map((x) => `<button type="button" class="card cardbtn" data-act="open-goal" data-id="${esc(x.goal.id)}">
      <div class="rowline"><b>${esc(x.goal.emoji)} ${esc(x.goal.name)}</b><span class="num ${x.done ? 'green' : 'purple'}">${esc(fm(x.saved))} <span class="muted">/ ${esc(fm(x.goal.target))}</span></span></div>
      <div class="track"><div class="fill" style="width:${Math.round(x.progress * 100)}%"></div></div>
      <div class="rowline note"><span>${goalLine(x)}</span><span>${x.status === 'ok' && x.needThisMonth > 0 ? `Guardar ${esc(fm(x.needThisMonth))} no mês` : ''}</span></div></button>`).join('');
  }

  function openGoals() {
    const layer = sheet({ title: 'Metas', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      const list = (S.goals || []).map((g) => L.goalStats(S, g.id, L.todayStr()));
      const open = list.filter((x) => !x.done), fin = list.filter((x) => x.done), tot = L.goalsTotals(S);
      const row = (x) => `<button type="button" class="row" data-goal="${esc(x.goal.id)}"><span class="ic">${esc(x.goal.emoji)}</span><span class="mid"><span class="t">${esc(x.goal.name)}</span><span class="s">${goalLine(x)}</span><span class="track" style="display:block;height:5px;margin-top:6px"><span class="fill" style="display:block;width:${Math.round(x.progress * 100)}%"></span></span></span><span class="amt num ${x.done ? 'green' : ''}">${esc(fm(x.saved))}<small>de ${esc(fm(x.goal.target))}</small></span></button>`;
      $('.body', layer).innerHTML = `${list.length ? `<div class="card"><div class="kv"><span class="muted">Total guardado nas metas</span><b class="num purple">${esc(fm(tot.saved))}</b></div></div>` : ''}
        <button type="button" class="btn primary" data-newgoal style="width:100%;margin-bottom:14px">＋ Nova meta</button>
        ${open.length ? `<div class="list">${open.map(row).join('')}</div>` : list.length ? '' : '<div class="empty"><span class="e">🎯</span>Crie uma meta: reserva de emergência, viagem, peça do carro… O app calcula quanto guardar por mês.</div>'}
        ${fin.length ? `<div class="section-t">Alcançadas</div><div class="list">${fin.map(row).join('')}</div>` : ''}
        <p class="note">O dinheiro guardado <b>continua nas suas contas</b>. A meta só reserva um valor para você não gastar sem querer, então guardar ou retirar não muda o saldo.</p>`;
    });
    layer.addEventListener('click', (e) => {
      const r = e.target.closest('[data-goal]');
      if (r) openGoal(r.dataset.goal);
      else if (e.target.closest('[data-newgoal]')) openGoalEditor(null);
    });
  }

  function openGoal(id) {
    if (!L.getGoal(S, id)) return;
    const layer = sheet({ title: 'Meta', body: '', full: true });
    bindLive(layer, () => {
      if (!layer.isConnected) return;
      if (!L.getGoal(S, id)) { closeLayer(layer); return; }
      const st = L.goalStats(S, id, L.todayStr()), g = st.goal;
      $('.head h3', layer).textContent = `${g.emoji} ${g.name}`;
      $('.body', layer).innerHTML = `<div class="card hero"><div class="lbl">${st.done ? 'Meta alcançada 🎉' : 'Guardado até agora'}</div><div class="big num ${st.done ? 'green' : ''}">${esc(fm(st.saved))}</div>
        <div class="track" style="margin:4px 0 12px"><div class="fill" style="width:${Math.round(st.progress * 100)}%"></div></div>
        <div class="sub"><span>Meta<br><b class="num">${esc(fm(g.target))}</b></span><span>Falta<br><b class="num">${esc(fm(st.remaining))}</b></span><span>Feito<br><b>${Math.round(st.progress * 100)}%</b></span></div></div>
        <div class="two" style="margin-bottom:12px"><button type="button" class="btn primary" data-add>＋ Guardar</button><button type="button" class="btn" data-sub ${st.saved > 0 ? '' : 'disabled'}>− Retirar</button></div>
        <div class="card">
          ${g.deadline ? `<div class="kv"><span class="muted">Prazo</span><b>${esc(fullDate(g.deadline))}</b></div>` : '<div class="kv"><span class="muted">Prazo</span><b>sem prazo</b></div>'}
          ${st.status === 'ok' ? `<div class="kv"><span class="muted">Guardar por mês</span><b class="num">${esc(fm(st.perMonth))}</b></div><div class="kv"><span class="muted">Ainda falta guardar neste mês</span><b class="num ${st.needThisMonth ? 'purple' : 'green'}">${st.needThisMonth ? esc(fm(st.needThisMonth)) : 'nada, já fez a sua parte'}</b></div>` : ''}
          ${st.status === 'late' ? '<div class="kv"><span class="muted">Situação</span><b class="red">Prazo vencido</b></div>' : ''}
          ${g.note ? `<div class="kv"><span class="muted">Observações</span><b>${esc(g.note)}</b></div>` : ''}</div>
        <button type="button" class="btn" data-editgoal style="width:100%;margin-bottom:6px">✏️ Editar meta</button>
        <div class="day"><span>Histórico (${st.contributions.length})</span></div>
        ${st.contributions.length ? `<div class="list">${st.contributions.map((c) => `<div class="row"><span class="ic">${c.amount > 0 ? '⬆️' : '⬇️'}</span><span class="mid"><span class="t">${c.amount > 0 ? 'Guardou' : 'Retirou'}${c.note ? ' · ' + esc(c.note) : ''}</span><span class="s">${esc(fullDate(c.date))}</span></span><span class="amt num ${c.amount > 0 ? 'green' : 'red'}">${c.amount > 0 ? '+' : '−'}${esc(fm(Math.abs(c.amount)))}</span><button type="button" class="btn sm" data-delc="${esc(c.id)}" style="margin-left:6px" aria-label="Apagar">✕</button></div>`).join('')}</div>` : '<div class="empty">Nada guardado ainda. Toque em <b>＋ Guardar</b>.</div>'}`;
    });
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-add]')) openContribution(id, false);
      else if (e.target.closest('[data-sub]')) openContribution(id, true);
      else if (e.target.closest('[data-editgoal]')) openGoalEditor(id);
      else {
        const d = e.target.closest('[data-delc]'); if (!d) return;
        try {
          const c = L.removeContribution(S, id, d.dataset.delc); commit();
          toast('Registro apagado', { action: 'Desfazer', onAction: () => { L.restoreContribution(S, id, c); commit(); } });
        } catch (er) { if (er instanceof L.FinError) toast(er.message, { ms: 6000 }); else throw er; }
      }
    });
  }

  function openContribution(goalId, withdraw) {
    const st = L.goalStats(S, goalId, L.todayStr()), g = st.goal;
    const sug = !withdraw && st.status === 'ok' && st.needThisMonth > 0 ? st.needThisMonth : !withdraw && st.remaining > 0 && st.status !== 'ok' ? 0 : 0;
    const body = `<p class="note" style="margin-top:0">${withdraw ? `Você tem ${esc(fm(st.saved))} guardado em “${esc(g.name)}”.` : `Meta “${esc(g.name)}” · faltam ${esc(fm(st.remaining))}.`} O saldo das suas contas não muda.</p>
      <div class="amount-wrap ${withdraw ? 'out' : 'in'}"><span>R$</span><input id="c-amount" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor"></div>
      ${sug ? `<div class="chips" style="margin-bottom:12px"><button type="button" class="chip" data-sug="${sug}">Sugerido do mês · ${esc(fm(sug))}</button></div>` : ''}
      <div class="field"><label for="c-date">Data</label><input type="date" class="inp" id="c-date" value="${esc(L.todayStr())}"></div>
      <div class="field"><label for="c-note">Observação (opcional)</label><input class="inp" id="c-note" maxlength="120" placeholder="${withdraw ? 'Ex.: usei no mecânico' : 'Ex.: sobra do mês'}"></div><p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: withdraw ? 'Retirar da meta' : 'Guardar na meta', body, foot: `<button type="button" class="btn primary" id="save">${withdraw ? 'Retirar' : 'Guardar'}</button>` });
    const q = (x) => $(x, layer);
    q('#c-amount').focus({ preventScroll: true });
    layer.addEventListener('input', (e) => { if (e.target.id === 'c-amount') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; } });
    layer.addEventListener('click', (e) => { const b = e.target.closest('[data-sug]'); if (b) q('#c-amount').value = L.plainMoney(Number(b.dataset.sug)); });
    q('#save').onclick = () => {
      const amount = L.parseMoney(q('#c-amount').value);
      if (amount == null || amount <= 0) { q('#err').textContent = 'Informe o valor. Ex.: 200'; q('#c-amount').focus(); return; }
      try {
        const c = L.addContribution(S, goalId, { amount, withdraw, date: q('#c-date').value, note: q('#c-note').value });
        commit(); closeLayer(layer);
        const now = L.goalStats(S, goalId, L.todayStr());
        toast(now.done && !withdraw ? 'Meta alcançada! 🎉' : withdraw ? `Retirou ${fm(amount)} da meta` : `Guardou ${fm(amount)}`, { action: 'Desfazer', onAction: () => { L.removeContribution(S, goalId, c.id); commit(); } });
      } catch (er) { if (er instanceof L.FinError) q('#err').textContent = er.message; else throw er; }
    };
  }

  function openGoalEditor(id) {
    const g = id ? L.getGoal(S, id) : null;
    if (id && !g) return;
    const EMOJIS = ['🎯', '🛟', '✈️', '🏍️', '🚗', '🏠', '🎓', '💻', '🎁', '💍', '🔧', '🎮'];
    let emoji = g ? g.emoji : '🎯';
    const body = `<div class="field"><div class="lab">Ícone</div><div class="chips" id="g-em">${EMOJIS.map((e) => `<button type="button" class="chip ${e === emoji ? 'on' : ''}" data-em="${e}">${e}</button>`).join('')}</div></div>
      <div class="field"><label for="g-name">Nome da meta</label><input class="inp" id="g-name" maxlength="40" placeholder="Ex.: Reserva de emergência" value="${esc(g ? g.name : '')}"></div>
      <div class="field"><label for="g-target">Quanto quer juntar (R$)</label><input class="inp" id="g-target" inputmode="decimal" placeholder="0,00" value="${g ? esc(L.plainMoney(g.target)) : ''}"></div>
      <div class="field"><label for="g-date">Até quando (opcional)</label><input type="date" class="inp" id="g-date" value="${esc(g && g.deadline ? g.deadline : '')}"><div class="hint">Com prazo, o app calcula quanto guardar por mês.</div></div>
      <div class="field"><label for="g-note">Observações (opcional)</label><input class="inp" id="g-note" maxlength="300" value="${esc(g ? g.note : '')}"></div><p class="err" id="err" role="alert"></p>`;
    const foot = (g ? '<button type="button" class="btn danger" id="del" style="flex:0 0 auto">Excluir</button>' : '') + '<button type="button" class="btn primary" id="save">Salvar</button>';
    const layer = sheet({ title: g ? 'Editar meta' : 'Nova meta', body, foot });
    const q = (x) => $(x, layer);
    layer.addEventListener('click', (e) => { const b = e.target.closest('[data-em]'); if (!b) return; emoji = b.dataset.em; layer.querySelectorAll('[data-em]').forEach((x) => x.classList.toggle('on', x === b)); });
    layer.addEventListener('input', (e) => { if (e.target.id === 'g-target') { const v = e.target.value.replace(/[^\d.,]/g, ''); if (v !== e.target.value) e.target.value = v; } });
    q('#save').onclick = () => {
      const target = L.parseMoney(q('#g-target').value);
      if (target == null || target <= 0) { q('#err').textContent = 'Informe quanto quer juntar. Ex.: 5000'; q('#g-target').focus(); return; }
      const input = { name: q('#g-name').value, target, deadline: q('#g-date').value || null, emoji, note: q('#g-note').value };
      try {
        if (g) L.updateGoal(S, g.id, input); else L.addGoal(S, input);
        commit(); closeLayer(layer); toast(g ? 'Meta atualizada' : 'Meta criada. Toque em Guardar quando separar um valor.');
      } catch (er) { if (er instanceof L.FinError) q('#err').textContent = er.message; else throw er; }
    };
    if (g) q('#del').onclick = async () => {
      const ok = await ask({ title: `Excluir “${g.name}”?`, text: 'O histórico de valores guardados nessa meta também some. Seu saldo não muda. Você poderá desfazer logo depois.', ok: 'Excluir', danger: true });
      if (!ok) return;
      const removed = L.deleteGoal(S, g.id); commit(); closeAllLayers();
      toast('Meta excluída', { action: 'Desfazer', onAction: () => { L.restoreGoal(S, removed); commit(); } });
    };
  }

  // ---------- relatórios ----------
  const REP_KEYS = [['month', 'Este mês'], ['last', 'Mês passado'], ['m3', '3 meses'], ['m6', '6 meses'], ['year', 'Este ano']];
  function repRange(key) {
    const cur = L.ymOf(L.todayStr());
    if (key === 'last') { const p = L.addMonthsYM(cur, -1); return [p, p]; }
    if (key === 'm3') return [L.addMonthsYM(cur, -2), cur];
    if (key === 'm6') return [L.addMonthsYM(cur, -5), cur];
    if (key === 'year') return [cur.slice(0, 4) + '-01', cur];
    return [cur, cur];
  }
  const repLabel = (a, b) => (a === b ? cap(L.monthLabel(a)) : `${cap(L.monthLabel(a))} a ${cap(L.monthLabel(b))}`);
  function openReports() {
    let key = UI.repKey || 'month';
    const layer = sheet({ title: 'Relatórios', body: '', full: true });
    const hbars = (rows, n = 8) => rows.slice(0, n).map((c) => `<div class="hbar"><div class="h"><span>${c.emoji ? c.emoji + ' ' : ''}${esc(c.name)}</span><span class="num">${esc(fm(c.amount))} <span class="muted">· ${Math.round(c.pct * 100)}%</span></span></div><div class="track"><div class="fill" style="width:${Math.max(3, c.pct * 100)}%"></div></div></div>`).join('');
    const draw = () => {
      const [a, b] = repRange(key), r = L.reportData(S, a, b);
      const empty = !r.received && !r.spent;
      const delta = r.spentDelta == null ? '' : r.spentDelta === 0 ? 'Gasto igual ao período anterior.' : `Você gastou <b>${Math.round(Math.abs(r.spentDelta) * 100)}% ${r.spentDelta > 0 ? 'a mais' : 'a menos'}</b> que no período anterior (${esc(fm(r.prevSpent))}).`;
      $('.body', layer).innerHTML = `<div class="chips scroll" style="margin:0 -16px 12px;padding:0 16px">${REP_KEYS.map(([k, t]) => `<button type="button" class="chip ${k === key ? 'on' : ''}" data-rk="${k}">${t}</button>`).join('')}</div>
        <div class="card hero"><div class="lbl">${esc(repLabel(a, b))} · ${r.net >= 0 ? 'sobrou' : 'faltou'}</div><div class="big num ${r.net < 0 ? 'red' : 'green'}">${esc(fm(Math.abs(r.net)))}</div>
          <div class="sub"><span>Recebido<br><b class="num green">${esc(fm(r.received))}</b></span><span>Gasto<br><b class="num red">${esc(fm(r.spent))}</b></span>${r.monthsCount > 1 ? `<span>Gasto/mês<br><b class="num">${esc(fm(r.avgSpent))}</b></span>` : ''}</div></div>
        ${empty ? '<div class="empty"><span class="e">📭</span>Sem lançamentos pagos neste período.</div>' : `
        ${delta ? `<p class="note" style="margin:0 4px 12px">${delta}</p>` : ''}
        ${r.cardSpent ? `<p class="note" style="margin:0 4px 12px">💳 ${esc(fm(r.cardSpent))} do gasto foi no cartão de crédito (já incluído; pagar a fatura não conta de novo).</p>` : ''}
        ${r.monthsCount > 1 ? `<div class="card"><h2>Mês a mês</h2>${barsChart(r.months, '')}</div>` : ''}
        ${r.categories.length ? `<div class="card"><h2>Gastos por categoria</h2>${hbars(r.categories)}</div>` : ''}
        ${r.incomeCategories.length ? `<div class="card"><h2>Entradas por categoria</h2>${hbars(r.incomeCategories)}</div>` : ''}
        ${r.methods.length ? `<div class="card"><h2>Como você pagou</h2>${hbars(r.methods)}</div>` : ''}
        ${r.top.length ? `<div class="day"><span>Maiores gastos</span></div><div class="list">${r.top.map((m) => movRow(m, { showDate: true })).join('')}</div>` : ''}`}
        <div class="section-t">Exportar</div>
        <button type="button" class="btn primary" data-rx="pdf" style="width:100%;margin-bottom:8px">📄 Salvar em PDF</button>
        <button type="button" class="btn" data-rx="xlsx" style="width:100%;margin-bottom:8px">📊 Baixar Excel (.xlsx)</button>
        <button type="button" class="btn" data-rx="csv" style="width:100%">📤 Baixar CSV</button>
        <p class="note">PDF: na tela de impressão do iPhone, use <b>Compartilhar</b> (ou afaste dois dedos na pré-visualização) e escolha <b>Salvar em Arquivos</b>.</p><p class="err" id="err" role="alert"></p>`;
    };
    bindLive(layer, () => { if (layer.isConnected) draw(); });
    layer.addEventListener('click', async (e) => {
      const k = e.target.closest('[data-rk]');
      if (k) { key = k.dataset.rk; UI.repKey = key; draw(); return; }
      const x = e.target.closest('[data-rx]'); if (!x) return;
      const [a, b] = repRange(key), tag = a === b ? a : `${a}_a_${b}`;
      try {
        if (x.dataset.rx === 'pdf') printReport(L.reportData(S, a, b));
        else if (x.dataset.rx === 'xlsx') {
          const res = await saveFile(`meu-dinheiro-${tag}.xlsx`, L.buildXlsx(L.exportSheets(S, a, b)), ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
          if (res !== 'cancelled') toast('Planilha Excel pronta.');
        } else {
          const list = L.filterMovements(S, { from: a + '-01', to: L.lastDayOfMonth(b) }).reverse();
          if (!list.length) { $('#err', layer).textContent = 'Não há lançamentos nesse período.'; return; }
          const res = await saveFile(`meu-dinheiro-${tag}.csv`, '﻿' + L.toCSV(S, list), ['text/csv', 'text/plain']);
          if (res !== 'cancelled') toast('Planilha exportada.');
        }
      } catch (er) { $('#err', layer).textContent = 'Não consegui exportar: ' + er.message; }
    });
  }

  // PDF: monta uma página clara só para impressão e abre o "Imprimir" do aparelho (que salva em PDF)
  function printReport(r) {
    const old = document.getElementById('print-root'); if (old) old.remove();
    const rows = (list) => list.map((c) => `<tr><td>${c.emoji ? esc(c.emoji) + ' ' : ''}${esc(c.name)}</td><td class="n">${esc(fm(c.amount))}</td><td class="n">${Math.round(c.pct * 100)}%</td></tr>`).join('');
    const el = document.createElement('div');
    el.id = 'print-root';
    el.innerHTML = `<h1>Meu Dinheiro · Relatório</h1><p class="sub">${esc(repLabel(r.fromYm, r.toYm))} · gerado em ${esc(fullDate(L.todayStr()))}</p>
      <table class="kpi"><tr><td>Recebido<b>${esc(fm(r.received))}</b></td><td>Gasto<b>${esc(fm(r.spent))}</b></td><td>${r.net >= 0 ? 'Sobrou' : 'Faltou'}<b>${esc(fm(Math.abs(r.net)))}</b></td>${r.monthsCount > 1 ? `<td>Gasto por mês<b>${esc(fm(r.avgSpent))}</b></td>` : ''}</tr></table>
      ${r.cardSpent ? `<p class="sub">Gasto no cartão de crédito (já incluído no gasto): ${esc(fm(r.cardSpent))}</p>` : ''}
      ${r.monthsCount > 1 ? `<h2>Mês a mês</h2><table><tr><th>Mês</th><th class="n">Entradas</th><th class="n">Saídas</th><th class="n">Saldo</th></tr>${r.months.map((m) => `<tr><td>${esc(cap(L.monthLabel(m.ym)))}</td><td class="n">${esc(fm(m.in))}</td><td class="n">${esc(fm(m.out))}</td><td class="n">${esc(fm(m.in - m.out))}</td></tr>`).join('')}</table>` : ''}
      ${r.categories.length ? `<h2>Gastos por categoria</h2><table><tr><th>Categoria</th><th class="n">Valor</th><th class="n">%</th></tr>${rows(r.categories)}</table>` : ''}
      ${r.incomeCategories.length ? `<h2>Entradas por categoria</h2><table><tr><th>Categoria</th><th class="n">Valor</th><th class="n">%</th></tr>${rows(r.incomeCategories)}</table>` : ''}
      ${r.top.length ? `<h2>Maiores gastos</h2><table><tr><th>Data</th><th>Descrição</th><th class="n">Valor</th></tr>${r.top.map((m) => `<tr><td>${esc(fullDate(m.date))}</td><td>${esc(m.desc)}</td><td class="n">${esc(fm(m.amount))}</td></tr>`).join('')}</table>` : ''}`;
    document.body.appendChild(el);
    const clean = () => { el.remove(); window.removeEventListener('afterprint', clean); };
    window.addEventListener('afterprint', clean);
    setTimeout(() => { try { window.print(); } catch (e) { clean(); } }, 80);
  }

  // ---------- backup, exportação, histórico ----------
  async function doBackup() {
    const name = `meu-dinheiro-backup-${L.todayStr()}.json`;
    const res = await saveFile(name, L.exportBackup(S), ['application/json', 'text/plain']);
    if (res === 'cancelled') { toast('Backup cancelado — nada foi salvo.'); return false; }
    S.settings.lastBackupAt = new Date().toISOString();
    localStorage.removeItem('fin-snooze-backup');
    commit();
    toast(res === 'shared' ? 'Backup pronto. Escolha “Salvar em Arquivos” ou envie para você mesmo.' : 'Backup baixado. Guarde o arquivo em um lugar seguro.', { ms: 8000 });
    return true;
  }

  async function openBackup() {
    const hasPrev = !!(await DB.get('pre-import'));
    const last = S.settings.lastBackupAt;
    const body = `<div class="card"><div class="kv"><span class="muted">Último backup</span><b>${last ? esc(dateTimeBR(last)) : 'nunca'}</b></div>
      <div class="kv"><span class="muted">Lançamentos guardados</span><b>${L.live(S).length}</b></div></div>
      <p class="note">Seus dados ficam <b>somente neste celular</b>. O backup é um arquivo que você guarda no iCloud Drive, no Google Drive ou envia para você mesmo no WhatsApp/e-mail. Se trocar de celular ou limpar os dados do Safari, é com ele que você recupera tudo.</p>
      <button type="button" class="btn primary" id="bk-now" style="width:100%;margin:6px 0 10px">💾 Salvar backup agora</button>
      <button type="button" class="btn" id="bk-restore" style="width:100%">📥 Restaurar de um arquivo…</button>
      <input type="file" id="bk-file" accept=".json,application/json,text/plain" class="hidden">
      ${hasPrev ? `<button type="button" class="btn ghost" id="bk-undo" style="width:100%;margin-top:8px">↩︎ Voltar ao estado de antes da última restauração</button>` : ''}
      <p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: 'Backup e restauração', body });
    $('#bk-now', layer).onclick = async () => { if (await doBackup()) closeLayer(layer); };
    $('#bk-restore', layer).onclick = () => $('#bk-file', layer).click();
    $('#bk-file', layer).onchange = async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      const err = $('#err', layer); err.textContent = '';
      try {
        const next = L.validateBackup(await file.text());
        const ok = await ask({ title: 'Substituir todos os dados?', text: `O backup tem ${next.movements.filter((m) => !m.deletedAt).length} lançamentos e ${next.accounts.length} contas. Isso substitui TUDO que está no app agora (uma cópia do estado atual fica guardada para você voltar atrás).`, ok: 'Restaurar', danger: true });
        if (!ok) return;
        await DB.set('pre-import', S);
        S = next; await persist(); render(true); closeLayer(layer);
        toast('Backup restaurado com sucesso.', { ms: 7000 });
      } catch (er) { err.textContent = er instanceof L.FinError ? er.message : 'Não consegui ler o arquivo: ' + er.message; }
      e.target.value = '';
    };
    const undo = $('#bk-undo', layer);
    if (undo) undo.onclick = async () => {
      const prev = await DB.get('pre-import'); if (!prev) return;
      const ok = await ask({ title: 'Voltar ao estado anterior?', text: 'Os dados atuais serão substituídos pela cópia de antes da última restauração.', ok: 'Voltar', danger: true });
      if (!ok) return;
      try { S = loadState(prev); await DB.set('pre-import', undefined); await persist(); render(true); closeLayer(layer); toast('Estado anterior recuperado.'); }
      catch (er) { $('#err', layer).textContent = 'Não foi possível recuperar: ' + er.message; }
    };
  }

  function openCSV() {
    const body = `<p class="note">O arquivo abre direto no Excel, no Numbers e no Planilhas (separador “;”, valores com vírgula).</p>
      <button type="button" class="btn primary" data-sc="month" style="width:100%;margin:6px 0 10px">Só ${esc(L.monthLabel(UI.ym))}</button>
      <button type="button" class="btn" data-sc="all" style="width:100%">Todos os lançamentos</button><p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: 'Exportar planilha (CSV)', body });
    layer.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-sc]'); if (!b) return;
      const f = b.dataset.sc === 'month' ? { from: UI.ym + '-01', to: L.lastDayOfMonth(UI.ym) } : {};
      const list = L.filterMovements(S, f).reverse();
      if (!list.length) { $('#err', layer).textContent = 'Não há lançamentos nesse período.'; return; }
      const name = b.dataset.sc === 'month' ? `meu-dinheiro-${UI.ym}.csv` : `meu-dinheiro-tudo-${L.todayStr()}.csv`;
      const res = await saveFile(name, '﻿' + L.toCSV(S, list), ['text/csv', 'text/plain']);
      if (res !== 'cancelled') { closeLayer(layer); toast('Planilha exportada.'); }
    });
  }

  function openLog() {
    const items = S.log.slice().reverse().slice(0, 150);
    const body = items.length ? items.map((l) => `<div class="log-item">${esc(l.summary)}${l.extra && l.extra.before ? `<div class="was">Antes: ${esc(l.extra.before)}</div>` : ''}<small>${esc(dateTimeBR(l.at))}</small></div>`).join('') : '<div class="empty">Nada registrado ainda.</div>';
    sheet({ title: 'Histórico de alterações', body: body + (S.log.length > 150 ? '<p class="note">Mostrando as 150 mais recentes.</p>' : ''), full: true });
  }

  function openAbout() {
    const body = `<div class="card"><h2>Seus dados</h2><p class="note" style="margin:0">Tudo o que você lança fica guardado <b>dentro deste celular</b>, no próprio navegador. Nada é enviado para a internet e ninguém mais enxerga seus valores — nem quem tiver o link do site.</p></div>
      <div class="card"><h2>Instalar no iPhone</h2><ol class="note" style="margin:0;padding-left:20px"><li>Abra o site no <b>Safari</b>.</li><li>Toque no botão <b>Compartilhar</b> (quadrado com seta).</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Abra pelo ícone novo. Funciona até sem internet.</li></ol></div>
      <div class="card"><h2>Como as contas fecham</h2><ul class="note" style="margin:0;padding-left:20px"><li><b>Previsto</b> não mexe no saldo. Só vira dinheiro de verdade quando você confirma.</li><li><b>Transferência</b> entre suas contas não conta como renda nem gasto.</li><li><b>Despesas fixas</b> geram previsões dos próximos meses sozinhas. Mudar o valor da fixa só vale daqui para frente; o que já foi pago não muda.</li><li><b>Cartão de crédito:</b> a compra é gasto no dia em que você faz, mas só a <b>fatura</b> tira dinheiro da conta. Pagar a fatura não conta como gasto de novo.</li><li><b>Dívidas:</b> as parcelas que faltam já aparecem nos meses certos. Ao pagar uma, o controle atualiza sozinho.</li><li><b>Metas:</b> o dinheiro guardado continua nas suas contas; a meta só reserva. Guardar ou retirar não muda o saldo nem entra como gasto.</li><li><b>Digite rápido:</b> no formulário, escreva “gasolina 25”, “uber 18,50 ontem”, “tênis 300 em 3x nubank” ou “luz 120 vence dia 25” e toque em Preencher.</li><li>Marcar como pago <b>não cria outro lançamento</b>: o mesmo registro muda de previsto para pago.</li><li>“Livre após contas” = saldo de hoje − tudo que está previsto para pagar até o fim do mês (inclusive atrasadas).</li></ul></div>
      <div class="kv"><span class="muted">Versão</span><b>${VERSION}</b></div>
      <div class="kv"><span class="muted">Armazenamento protegido</span><b>${DB.persisted === true ? 'sim' : DB.persisted === false ? 'não garantido' : 'indisponível'}</b></div>`;
    sheet({ title: 'Como funciona', body, full: true });
  }

  function openOnboarding() {
    const body = `<p class="note" style="margin-top:0">Para começar, diga quanto você tem agora. Dá para mudar depois em <b>Mais › Contas</b>.</p>
      <div class="field"><label for="o-main">Na conta do banco (R$)</label><input class="inp" id="o-main" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
      <div class="field"><label for="o-cash">Em dinheiro / carteira (R$)</label><input class="inp" id="o-cash" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
      <p class="note">Seus dados ficam só neste celular. Faça um backup de vez em quando em <b>Mais › Backup</b>.</p><p class="err" id="err" role="alert"></p>`;
    const layer = sheet({ title: 'Bem-vindo 👋', body, foot: `<button type="button" class="btn primary" id="go">Começar</button>`, locked: true });
    $$('input', layer).forEach((i) => i.addEventListener('input', () => { i.value = i.value.replace(/[^\d.,-]/g, ''); }));
    $('#go', layer).onclick = () => {
      const val = (id) => { const r = $(id, layer).value.trim(); if (!r) return 0; const c = L.parseMoney(r.replace('-', '')); return c == null ? null : (r.startsWith('-') ? -c : c); };
      const a = val('#o-main'), b = val('#o-cash');
      if (a == null || b == null) { $('#err', layer).textContent = 'Valor inválido. Ex.: 1500 ou 1.500,00'; return; }
      L.updateAccount(S, 'acc-principal', { name: 'Conta principal', initial: a });
      L.updateAccount(S, 'acc-dinheiro', { name: 'Dinheiro', initial: b });
      S.settings.onboarded = true;
      commit(); closeLayer(layer);
    };
  }

  // ---------- eventos globais ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !S) return;
    const a = b.dataset.act;
    if (a === 'tab') { UI.tab = b.dataset.tab; render(true); }
    else if (a === 'new') openMovementForm({});
    else if (a === 'month') { UI.ym = L.addMonthsYM(UI.ym, Number(b.dataset.d)); render(); }
    else if (a === 'month-now') { UI.ym = L.ymOf(L.todayStr()); render(); }
    else if (a === 'edit') openMovementForm({ id: b.dataset.id });
    else if (a === 'done') openMarkDone(b.dataset.id);
    else if (a === 'shortcut') { const s = UI.shortcuts[Number(b.dataset.i)]; if (s) openMovementForm({ prefill: s }); }
    else if (a === 'ftype') { UI.type = b.dataset.v; UI.status = ''; render(); }
    else if (a === 'fstatus') { UI.status = UI.status ? '' : 'planned'; UI.type = ''; render(); }
    else if (a === 'scope') { UI.scope = UI.scope === 'month' ? 'all' : 'month'; render(); }
    else if (a === 'filters') openFilters();
    else if (a === 'backup-now') doBackup();
    else if (a === 'snooze-backup') { localStorage.setItem('fin-snooze-backup', L.todayStr()); render(); }
    else if (a === 'hide-install') { localStorage.setItem('fin-hide-install', '1'); render(); }
    else if (a === 'pend') { UI.tab = 'plan'; UI.planMode = 'pend'; render(true); }
    else if (a === 'planmode') { UI.planMode = b.dataset.v; render(); }
    else if (a === 'm-rules') openRules();
    else if (a === 'm-cards') openCards();
    else if (a === 'm-debts') openDebts();
    else if (a === 'm-goals') openGoals();
    else if (a === 'm-reports') openReports();
    else if (a === 'open-goal') openGoal(b.dataset.id);
    else if (a === 'insights') openInsights();
    else if (a === 'insight') goInsight(b.dataset.go, b.dataset.ref);
    else if (a === 'open-card') openCard(b.dataset.id);
    else if (a === 'm-accounts') openAccounts();
    else if (a === 'm-cats') openCategories();
    else if (a === 'm-backup') openBackup();
    else if (a === 'm-csv') openCSV();
    else if (a === 'm-log') openLog();
    else if (a === 'm-about') openAbout();
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'q' && S) {
      UI.q = e.target.value;
      const el = $('#mov-list'); if (el) el.innerHTML = movList();
    }
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden && S && !layers.length) render(); });

  // ---------- início ----------
  function loadState(saved) {
    const st = L.validateBackup({ app: L.APP_ID, schema: saved.schema || 1, data: saved });
    st.settings.onboarded = !!(saved.settings && saved.settings.onboarded);
    return st;
  }

  function fatal(msg, saved) {
    $('#view').innerHTML = `<div class="card"><h2>Não consegui abrir seus dados</h2><p class="note">${esc(msg)}</p>
      <p class="note"><b>Nada foi apagado.</b> Uma cópia dos dados atuais foi preservada. Você pode tentar de novo ou restaurar de um backup.</p>
      <button type="button" class="btn" id="retry" style="width:100%;margin-bottom:8px">Tentar de novo</button>
      <button type="button" class="btn primary" id="restore" style="width:100%">Restaurar de um backup…</button><input type="file" id="rf" accept=".json,application/json,text/plain" class="hidden"><p class="err" id="err"></p></div>`;
    $('#retry').onclick = () => location.reload();
    $('#restore').onclick = () => $('#rf').click();
    $('#rf').onchange = async (e) => {
      try {
        const next = L.validateBackup(await e.target.files[0].text());
        await DB.set('corrupt-state', saved);
        S = next; await persist(); location.reload();
      } catch (er) { $('#err').textContent = er.message; }
    };
  }

  async function init() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
    let saved;
    try { saved = await DB.get('state'); } catch (e) { saved = undefined; }
    if (saved === undefined || saved === null) {
      S = L.newState();
      try { await DB.set('state', S); } catch (e) { /* aviso aparece via DB.degraded */ }
    } else {
      try { S = loadState(saved); }
      catch (e) { console.error(e); try { await DB.set('corrupt-state', saved); } catch (_) {} fatal(e.message || String(e), saved); return; }
    }
    DB.requestPersistence().then(() => { if (UI.tab === 'more') render(); });
    render(true);
    if (!S.settings.onboarded) openOnboarding();
  }

  window.__fin = { get state() { return S; }, UI, render, commit }; // útil para diagnóstico e testes
  init();
})();
