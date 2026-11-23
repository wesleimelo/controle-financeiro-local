/* Lógica financeira pura (sem acesso a tela ou banco). Funciona no navegador e no Node (testes).
 * Dinheiro SEMPRE em centavos inteiros. Datas SEMPRE como texto "AAAA-MM-DD" (horário local).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FinLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCHEMA = 3;
  const APP_ID = 'financas-pessoais';
  const METHODS = ['Pix', 'Dinheiro', 'Débito', 'Boleto', 'Outro'];
  const ALL_METHODS = METHODS.concat(['Transferência', 'Crédito']);
  const MAX_AMOUNT = 99999999999; // R$ 999.999.999,99
  const LOG_LIMIT = 500;

  class FinError extends Error {}

  // ---------- utilidades ----------
  const pad = (n) => String(n).padStart(2, '0');
  const nowISO = () => new Date().toISOString();
  const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().trim().replace(/\s+/g, ' ');
  }

  // "25" "25,5" "1.234,56" "R$ 80" "80.50" -> centavos (ou null se inválido)
  function parseMoney(input) {
    if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null;
    let s = String(input == null ? '' : input).replace(/R\$/gi, '').replace(/\s/g, '');
    if (!s || !/^[\d.,]+$/.test(s)) return null;
    if ((s.match(/,/g) || []).length > 1) return null; // mais de uma vírgula é ambíguo
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    let int = s, dec = '';
    if (lastComma > -1 && lastComma > lastDot) {
      int = s.slice(0, lastComma); dec = s.slice(lastComma + 1);
    } else if (lastComma === -1 && lastDot > -1) {
      const dots = (s.match(/\./g) || []).length;
      const after = s.length - lastDot - 1;
      if (dots === 1 && after <= 2) { int = s.slice(0, lastDot); dec = s.slice(lastDot + 1); }
    }
    int = int.replace(/[.,]/g, '');
    if (/[.,]/.test(dec) || dec.length > 2) return null;
    const cents = parseInt(int || '0', 10) * 100 + parseInt((dec + '00').slice(0, 2), 10);
    return Number.isFinite(cents) ? cents : null;
  }

  const brl = typeof Intl !== 'undefined'
    ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }) : null;
  function formatMoney(cents) {
    const v = (cents || 0) / 100;
    return brl ? brl.format(v) : 'R$ ' + v.toFixed(2).replace('.', ',');
  }
  const plainMoney = (cents) => (Math.abs(cents) / 100).toFixed(2).replace('.', ',');

  // ---------- datas ----------
  function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    if (y < 1990 || y > 2100) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  const ymOf = (s) => s.slice(0, 7);
  function lastDayOfMonth(ym) {
    const [y, m] = ym.split('-').map(Number);
    return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  }
  function addMonthsYM(ym, n) {
    const [y, m] = ym.split('-').map(Number);
    const t = y * 12 + (m - 1) + n;
    return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
  }
  // soma meses preservando o dia (31/jan + 1 mês = 28/fev)
  function addMonthsToDate(dateStr, n) {
    const ym = addMonthsYM(ymOf(dateStr), n);
    const day = Math.min(Number(dateStr.slice(8, 10)), Number(lastDayOfMonth(ym).slice(8, 10)));
    return `${ym}-${pad(day)}`;
  }
  function addDays(dateStr, n) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }
  function daysBetween(a, b) { // b - a, em dias
    const [y1, m1, d1] = a.split('-').map(Number);
    const [y2, m2, d2] = b.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  }
  function monthLabel(ym) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  // ---------- estado inicial ----------
  const DEFAULT_CATEGORIES = [
    { id: 'cat-moradia', name: 'Moradia', emoji: '🏠', kind: 'out' },
    { id: 'cat-alimentacao', name: 'Alimentação', emoji: '🍽️', kind: 'out' },
    { id: 'cat-transporte', name: 'Transporte', emoji: '🚌', kind: 'out' },
    { id: 'cat-carro', name: 'Carro', emoji: '🚗', kind: 'out' },
    { id: 'cat-faculdade', name: 'Faculdade', emoji: '🎓', kind: 'out' },
    { id: 'cat-saude', name: 'Saúde', emoji: '💊', kind: 'out' },
    { id: 'cat-lazer', name: 'Lazer', emoji: '🎮', kind: 'out' },
    { id: 'cat-assinaturas', name: 'Assinaturas', emoji: '🔁', kind: 'out' },
    { id: 'cat-dividas', name: 'Dívidas', emoji: '🧾', kind: 'out' },
    { id: 'cat-igreja', name: 'Igreja', emoji: '⛪', kind: 'out' },
    { id: 'cat-salario', name: 'Salário', emoji: '💼', kind: 'in' },
    { id: 'cat-extras', name: 'Serviços extras', emoji: '🛠️', kind: 'in' },
    { id: 'cat-outros', name: 'Outros', emoji: '📦', kind: 'both' },
  ];

  function newState(now = nowISO()) {
    return {
      app: APP_ID,
      schema: SCHEMA,
      createdAt: now,
      accounts: [
        { id: 'acc-principal', name: 'Conta principal', type: 'conta', initial: 0, archived: false },
        { id: 'acc-dinheiro', name: 'Dinheiro', type: 'dinheiro', initial: 0, archived: false },
      ],
      categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
      movements: [],
      recurring: [],
      cards: [],
      debts: [],
      log: [],
      settings: { onboarded: false, lastBackupAt: null, lastAccountId: null, lastMethod: null },
    };
  }

  const live = (s) => s.movements.filter((m) => !m.deletedAt);
  const getAccount = (s, id) => s.accounts.find((a) => a.id === id);
  const getCategory = (s, id) => s.categories.find((c) => c.id === id);
  const activeAccounts = (s) => s.accounts.filter((a) => !a.archived);
  const getMovement = (s, id) => s.movements.find((m) => m.id === id);

  function pushLog(state, now, action, ref, summary, extra) {
    state.log.push({ id: uid('l_'), at: now, action, ref: ref || null, summary, ...(extra ? { extra } : {}) });
    if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
  }

  const TYPE_LABEL = { in: 'Entrada', out: 'Saída', transfer: 'Transferência', card: 'Cartão' };
  const describe = (m) => `${TYPE_LABEL[m.type]} · ${m.desc} · ${formatMoney(m.amount)} (${m.date.split('-').reverse().join('/')})`;

  // ---------- movimentações ----------
  function cleanMovementInput(state, input, ctx = {}) {
    const ex = ctx.existing || null;
    const type = input.type;
    if (!['in', 'out', 'transfer'].includes(type)) throw new FinError('Escolha entrada, saída ou transferência.');
    const amount = input.amount;
    if (!Number.isInteger(amount) || amount <= 0) throw new FinError('Informe um valor maior que zero.');
    if (amount > MAX_AMOUNT) throw new FinError('Esse valor é alto demais. Confira se digitou certo.');
    if (!isValidDate(input.date)) throw new FinError('Data inválida.');
    const acc = getAccount(state, input.accountId);
    if (!acc || (acc.archived && !(ex && ex.accountId === acc.id))) throw new FinError('Escolha uma conta válida.');

    let toAccountId = null, categoryId = null, method = ALL_METHODS.includes(input.method) ? input.method : 'Outro';
    if (type === 'transfer') {
      const to = getAccount(state, input.toAccountId);
      if (!to || (to.archived && !(ex && ex.toAccountId === to.id))) throw new FinError('Escolha a conta de destino.');
      if (to.id === acc.id) throw new FinError('A conta de origem e a de destino precisam ser diferentes.');
      toAccountId = to.id;
      method = 'Transferência';
    } else {
      categoryId = getCategory(state, input.categoryId) ? input.categoryId : 'cat-outros';
      if (method === 'Transferência') method = 'Outro';
    }
    const status = type === 'transfer' ? 'done' : input.status === 'planned' ? 'planned' : 'done';
    const fallback = type === 'transfer' ? 'Transferência' : getCategory(state, categoryId).name;
    return {
      type, amount, date: input.date, accountId: acc.id, toAccountId, categoryId, method, status,
      desc: String(input.desc || '').trim().slice(0, 80) || fallback,
      note: String(input.note || '').trim().slice(0, 300),
    };
  }

  function addMovement(state, input, now = nowISO(), extra = {}) {
    const f = cleanMovementInput(state, input);
    const m = { id: uid('m_'), ...f, dueDate: null, seriesId: null, ...extra, createdAt: now, updatedAt: now, deletedAt: null };
    state.movements.push(m);
    if (m.type !== 'transfer') { state.settings.lastAccountId = m.accountId; state.settings.lastMethod = m.method; }
    pushLog(state, now, 'create', m.id, 'Criou: ' + describe(m));
    return m;
  }

  // Cria a primeira (com o status escolhido) e as seguintes como "previstas", uma por mês.
  function addRecurring(state, input, months, now = nowISO()) {
    const n = Math.max(1, Math.min(60, Math.floor(months) || 1));
    if (n === 1) return [addMovement(state, input, now)];
    if (input.type === 'transfer') throw new FinError('Transferências não podem ser repetidas.');
    cleanMovementInput(state, input); // valida antes de criar qualquer coisa
    const seriesId = uid('s_');
    const out = [];
    for (let i = 0; i < n; i++) {
      const item = { ...input, date: addMonthsToDate(input.date, i), status: i === 0 ? input.status : 'planned' };
      const f = cleanMovementInput(state, item);
      const m = { id: uid('m_'), ...f, dueDate: null, seriesId, createdAt: now, updatedAt: now, deletedAt: null };
      state.movements.push(m);
      out.push(m);
    }
    state.settings.lastAccountId = out[0].accountId; state.settings.lastMethod = out[0].method;
    pushLog(state, now, 'create', out[0].id, `Criou ${n} lançamentos mensais: ${out[0].desc} · ${formatMoney(out[0].amount)}`);
    return out;
  }

  const SNAP_FIELDS = ['type', 'desc', 'amount', 'categoryId', 'date', 'method', 'accountId', 'toAccountId', 'status', 'note', 'dueDate', 'plannedAmount'];
  const snapshot = (m) => Object.fromEntries(SNAP_FIELDS.map((k) => [k, m[k] == null ? null : m[k]]));

  function updateMovement(state, id, input, now = nowISO()) {
    const m = getMovement(state, id);
    if (!m || m.deletedAt) throw new FinError('Lançamento não encontrado.');
    if (m.type === 'card' || m.cardPayment) throw new FinError('Esse lançamento é controlado pelo cartão. Abra a fatura para mexer nele.');
    const before = snapshot(m);
    const f = cleanMovementInput(state, input, { existing: m });
    Object.assign(m, f, { updatedAt: now });
    if (m.ruleId || m.debtId) m.custom = true; // ajustada à mão: edição da regra/dívida não sobrescreve
    pushLog(state, now, 'update', m.id, 'Editou: ' + describe(m), { before: describe({ ...before, id }) });
    return { movement: m, before };
  }

  function applySnapshot(state, id, snap, now = nowISO(), label = 'Desfez alteração') {
    const m = getMovement(state, id);
    if (!m) throw new FinError('Lançamento não encontrado.');
    Object.assign(m, snap, { updatedAt: now });
    pushLog(state, now, 'update', m.id, `${label}: ${describe(m)}`);
    if (m.cardPayment) syncInvoices(state, todayStr(), now);
    return m;
  }

  function deleteMovement(state, id, now = nowISO()) {
    const m = getMovement(state, id);
    if (!m || m.deletedAt) throw new FinError('Lançamento não encontrado.');
    m.deletedAt = now;
    pushLog(state, now, 'delete', m.id, 'Excluiu: ' + describe(m));
    if (m.cardPayment) syncInvoices(state, todayStr(), now);
    return m;
  }
  function restoreMovement(state, id, now = nowISO()) {
    const m = getMovement(state, id);
    if (!m || !m.deletedAt) throw new FinError('Lançamento não encontrado.');
    m.deletedAt = null; m.updatedAt = now;
    pushLog(state, now, 'restore', m.id, 'Restaurou: ' + describe(m));
    if (m.cardPayment) syncInvoices(state, todayStr(), now);
    return m;
  }

  // Confirma um lançamento previsto como pago/recebido. NÃO cria registro novo (evita duplicar).
  function markDone(state, id, { date, accountId, amount } = {}, now = nowISO()) {
    const m = getMovement(state, id);
    if (!m || m.deletedAt) throw new FinError('Lançamento não encontrado.');
    if (m.status !== 'planned') throw new FinError('Esse lançamento já foi confirmado.');
    const before = snapshot(m);
    const d = date || todayStr();
    if (!isValidDate(d)) throw new FinError('Data inválida.');
    const accId = accountId || m.accountId;
    const acc = getAccount(state, accId);
    if (!acc || acc.archived) throw new FinError('Escolha uma conta válida.');
    if (amount != null) {
      if (!Number.isInteger(amount) || amount <= 0) throw new FinError('Informe um valor maior que zero.');
      if (amount > MAX_AMOUNT) throw new FinError('Esse valor é alto demais. Confira se digitou certo.');
      if (amount !== m.amount) { m.plannedAmount = m.plannedAmount == null ? m.amount : m.plannedAmount; m.amount = amount; }
    }
    if (d !== m.date) m.dueDate = m.dueDate || m.date;
    m.date = d; m.accountId = accId; m.status = 'done'; m.updatedAt = now;
    pushLog(state, now, 'done', m.id, (m.type === 'in' ? 'Recebeu: ' : 'Pagou: ') + describe(m));
    if (m.cardPayment) syncInvoices(state, todayStr(), now);
    return { movement: m, before };
  }

  // ---------- saldos e resumos ----------
  function accountBalance(state, accountId, uptoDate = null) {
    const acc = getAccount(state, accountId);
    if (!acc) return 0;
    let b = acc.initial;
    for (const m of state.movements) {
      if (m.deletedAt || m.status !== 'done') continue;
      if (uptoDate && m.date > uptoDate) continue;
      if (m.type === 'in' && m.accountId === accountId) b += m.amount;
      else if (m.type === 'out' && m.accountId === accountId) b -= m.amount;
      else if (m.type === 'transfer') {
        if (m.accountId === accountId) b -= m.amount;
        if (m.toAccountId === accountId) b += m.amount;
      }
    }
    return b;
  }
  const totalBalance = (state, uptoDate = null) =>
    activeAccounts(state).reduce((t, a) => t + accountBalance(state, a.id, uptoDate), 0);

  function monthSummary(state, ym, today = todayStr()) {
    const end = lastDayOfMonth(ym);
    let received = 0, spent = 0, toReceive = 0, toPay = 0, pendingOutCount = 0, paidOutCount = 0;
    let obligations = 0, expectedIn = 0, overdueOut = 0, overdueOutCount = 0, cardSpent = 0;
    for (const m of live(state)) {
      if (m.type === 'transfer') continue;
      const inMonth = ymOf(m.date) === ym;
      // compra no cartão: é gasto na data da compra, mas não tira dinheiro da conta (só a fatura tira)
      if (m.type === 'card') { if (inMonth) { spent += m.amount; cardSpent += m.amount; } continue; }
      if (m.status === 'done') {
        if (!inMonth) continue;
        if (m.type === 'in') received += m.amount;
        else if (!m.cardPayment) { spent += m.amount; paidOutCount++; } // pagar a fatura não é gasto novo
      } else {
        if (inMonth) { if (m.type === 'in') toReceive += m.amount; else { toPay += m.amount; pendingOutCount++; } }
        if (m.date <= end) { if (m.type === 'in') expectedIn += m.amount; else obligations += m.amount; }
        if (m.type === 'out' && m.date < today) { overdueOut += m.amount; overdueOutCount++; }
      }
    }
    const balance = totalBalance(state);
    return {
      ym, received, spent, cardSpent, net: received - spent, toReceive, toPay, pendingOutCount, paidOutCount,
      balance, obligations, canSpend: balance - obligations, projected: balance + expectedIn - obligations,
      overdueOut, overdueOutCount,
    };
  }

  function byCategory(state, ym, type = 'out') {
    const map = new Map();
    let total = 0;
    for (const m of live(state)) {
      if (m.status !== 'done' || ymOf(m.date) !== ym) continue;
      const match = type === 'in' ? m.type === 'in' : (m.type === 'out' && !m.cardPayment) || m.type === 'card';
      if (!match) continue;
      map.set(m.categoryId, (map.get(m.categoryId) || 0) + m.amount);
      total += m.amount;
    }
    return [...map.entries()].map(([id, amount]) => {
      const c = getCategory(state, id) || getCategory(state, 'cat-outros');
      return { categoryId: id, name: c.name, emoji: c.emoji, amount, pct: total ? amount / total : 0 };
    }).sort((a, b) => b.amount - a.amount);
  }

  function monthlySeries(state, endYm, n = 6) {
    const rows = [];
    for (let i = n - 1; i >= 0; i--) rows.push({ ym: addMonthsYM(endYm, -i), in: 0, out: 0 });
    const idx = new Map(rows.map((r) => [r.ym, r]));
    for (const m of live(state)) {
      if (m.type === 'transfer' || m.status !== 'done' || m.cardPayment) continue;
      const r = idx.get(ymOf(m.date));
      if (r) r[m.type === 'in' ? 'in' : 'out'] += m.amount;
    }
    return rows;
  }

  // saldo no fim de cada dia do mês (apenas até hoje; meses futuros ficam vazios)
  function balanceEvolution(state, ym, today = todayStr()) {
    if (ym > ymOf(today)) return [];
    const last = ym === ymOf(today) ? Number(today.slice(8, 10)) : Number(lastDayOfMonth(ym).slice(8, 10));
    const pts = [];
    for (let d = 1; d <= last; d++) {
      const date = `${ym}-${pad(d)}`;
      pts.push({ date, balance: totalBalance(state, date) });
    }
    return pts;
  }

  function alerts(state, today = todayStr(), soonDays = 3) {
    const out = [];
    for (const m of live(state)) {
      if (m.status !== 'planned') continue;
      if (m.date < today) out.push({ kind: 'overdue', days: daysBetween(m.date, today), movement: m });
      else if (daysBetween(today, m.date) <= soonDays) out.push({ kind: 'soon', days: daysBetween(today, m.date), movement: m });
    }
    return out.sort((a, b) => a.movement.date.localeCompare(b.movement.date));
  }


  // ---------- despesas/entradas fixas (regras mensais) ----------
  const isYM = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s) && Number(s.slice(0, 4)) >= 1990 && Number(s.slice(0, 4)) <= 2100;
  const dateInMonth = (ym, day) => `${ym}-${pad(Math.min(day, Number(lastDayOfMonth(ym).slice(8, 10))))}`;
  const getRule = (state, id) => state.recurring.find((r) => r.id === id);
  const MAX_AHEAD = 36;

  function cleanRule(state, input, ex, today) {
    const type = ex ? ex.type : input.type;
    if (!['in', 'out'].includes(type)) throw new FinError('Escolha se é entrada ou saída.');
    const name = String(input.name || '').trim().slice(0, 40);
    if (!name) throw new FinError('Dê um nome para a despesa fixa.');
    const amount = input.amount;
    if (!Number.isInteger(amount) || amount <= 0) throw new FinError('Informe um valor maior que zero.');
    if (amount > MAX_AMOUNT) throw new FinError('Esse valor é alto demais. Confira se digitou certo.');
    const day = input.day;
    if (!Number.isInteger(day) || day < 1 || day > 31) throw new FinError('O dia do vencimento deve ser de 1 a 31.');
    const acc = getAccount(state, input.accountId);
    if (!acc || (acc.archived && !(ex && ex.accountId === acc.id))) throw new FinError('Escolha uma conta válida.');
    const categoryId = getCategory(state, input.categoryId) ? input.categoryId : 'cat-outros';
    const method = METHODS.includes(input.method) ? input.method : 'Pix';
    const startYm = input.startYm == null ? ymOf(today) : input.startYm;
    if (!isYM(startYm)) throw new FinError('Mês de início inválido.');
    const endYm = input.endYm || null;
    if (endYm && (!isYM(endYm) || endYm < startYm)) throw new FinError('O mês final não pode ser antes do início.');
    return { type, name, amount, day, accountId: acc.id, categoryId, method, startYm, endYm, note: String(input.note || '').trim().slice(0, 300) };
  }

  // Cria, mês a mês, os lançamentos PREVISTOS de cada regra ativa. Nunca duplica: se já existe
  // um lançamento (mesmo apagado) para aquele mês, não cria outro. Nunca mexe no passado.
  function generateRecurring(state, today = todayStr(), uptoYm = null, now = nowISO(), quiet = false) {
    const cur = ymOf(today);
    let end = addMonthsYM(cur, 3);
    if (isYM(uptoYm) && uptoYm > end) end = uptoYm;
    const cap = addMonthsYM(cur, MAX_AHEAD);
    if (end > cap) end = cap;
    let created = 0;
    for (const r of state.recurring) {
      if (!r.active) continue;
      let acc = getAccount(state, r.accountId);
      if (!acc || acc.archived) acc = activeAccounts(state)[0];
      if (!acc) continue;
      const have = new Set(state.movements.filter((m) => m.ruleId === r.id).map((m) => m.ruleYm));
      for (let ym = r.startYm > cur ? r.startYm : cur; ym <= end; ym = addMonthsYM(ym, 1)) {
        if (r.endYm && ym > r.endYm) break;
        if (have.has(ym)) continue;
        state.movements.push({
          id: uid('m_'), type: r.type, desc: r.name, amount: r.amount, date: dateInMonth(ym, r.day), accountId: acc.id, toAccountId: null,
          categoryId: getCategory(state, r.categoryId) ? r.categoryId : 'cat-outros', method: r.method, status: 'planned', note: r.note || '',
          dueDate: null, seriesId: null, ruleId: r.id, ruleYm: ym, createdAt: now, updatedAt: now, deletedAt: null,
        });
        created++;
      }
    }
    if (created && !quiet) pushLog(state, now, 'rule', null, `Gerou ${created} ${created === 1 ? 'lançamento previsto' : 'lançamentos previstos'} das despesas fixas`);
    return created;
  }

  function removePlannedFromRule(state, ruleId, fromYm) {
    state.movements = state.movements.filter((m) => !(m.ruleId === ruleId && m.status === 'planned' && !m.deletedAt && m.ruleYm >= fromYm));
  }

  function addRule(state, input, today = todayStr(), now = nowISO()) {
    const f = cleanRule(state, input, null, today);
    const r = { id: uid('r_'), ...f, active: true, createdAt: now, updatedAt: now };
    state.recurring.push(r);
    pushLog(state, now, 'rule', r.id, `Criou ${r.type === 'in' ? 'entrada' : 'despesa'} fixa: ${r.name} · ${formatMoney(r.amount)} todo dia ${r.day}`);
    generateRecurring(state, today, null, now, true);
    return r;
  }

  // Muda a regra daqui para frente. Pagos/recebidos e lançamentos editados à mão não são tocados.
  function updateRule(state, id, input, today = todayStr(), now = nowISO()) {
    const r = getRule(state, id);
    if (!r) throw new FinError('Despesa fixa não encontrada.');
    const f = cleanRule(state, { ...input, type: r.type }, r, today);
    const was = `${formatMoney(r.amount)} dia ${r.day}`;
    Object.assign(r, f, { updatedAt: now });
    const cur = ymOf(today);
    state.movements = state.movements.filter((m) => !(m.ruleId === r.id && m.status === 'planned' && !m.deletedAt && (m.ruleYm < r.startYm || (r.endYm && m.ruleYm > r.endYm))));
    for (const m of state.movements) {
      if (m.ruleId !== r.id || m.status !== 'planned' || m.deletedAt || m.custom || m.ruleYm < cur) continue;
      Object.assign(m, { desc: r.name, amount: r.amount, categoryId: r.categoryId, accountId: r.accountId, method: r.method, note: r.note, date: dateInMonth(m.ruleYm, r.day), updatedAt: now });
    }
    pushLog(state, now, 'rule', r.id, `Editou fixa: ${r.name} · ${formatMoney(r.amount)} dia ${r.day}`, { before: was });
    generateRecurring(state, today, null, now, true);
    return r;
  }

  function setRuleActive(state, id, active, today = todayStr(), now = nowISO()) {
    const r = getRule(state, id);
    if (!r) throw new FinError('Despesa fixa não encontrada.');
    r.active = !!active; r.updatedAt = now;
    if (!r.active) removePlannedFromRule(state, r.id, ymOf(today));
    else generateRecurring(state, today, null, now, true);
    pushLog(state, now, 'rule', r.id, `${r.active ? 'Reativou' : 'Pausou'} fixa: ${r.name}`);
    return r;
  }

  function deleteRule(state, id, today = todayStr(), now = nowISO()) {
    const r = getRule(state, id);
    if (!r) throw new FinError('Despesa fixa não encontrada.');
    removePlannedFromRule(state, r.id, ymOf(today));
    state.recurring = state.recurring.filter((x) => x.id !== id);
    pushLog(state, now, 'rule', id, `Excluiu fixa: ${r.name} (o que já foi pago continua no histórico)`);
  }

  function recurringTotals(state) {
    const t = { out: 0, in: 0, count: 0 };
    for (const r of state.recurring) if (r.active) { t[r.type] += r.amount; t.count++; }
    return t;
  }

  // Visão do planejamento de um mês (fluxo de caixa): previsto x realizado, por tipo de despesa.
  function planMonth(state, ym, today = todayStr()) {
    const start = ym + '-01';
    const g = () => ({ paid: 0, pending: 0 });
    const r = {
      ym, inReceived: 0, inPending: 0, outPaid: 0, outPending: 0, paidCount: 0, pendingCount: 0, carriedOut: 0, carriedIn: 0,
      fixed: g(), series: g(), debts: g(), card: g(), other: g(), planned: [], done: [],
    };
    for (const m of live(state)) {
      if (m.type === 'transfer' || m.type === 'card') continue; // compra no cartão só entra pelo pagamento da fatura
      const planned = m.status === 'planned';
      if (planned && m.date < start) { if (m.type === 'out') r.carriedOut += m.amount; else r.carriedIn += m.amount; continue; }
      if (ymOf(m.date) !== ym) continue;
      (planned ? r.planned : r.done).push(m);
      if (m.type === 'in') { if (planned) r.inPending += m.amount; else r.inReceived += m.amount; continue; }
      const grp = m.cardPayment ? r.card : m.debtId ? r.debts : m.ruleId ? r.fixed : m.seriesId ? r.series : r.other;
      if (planned) { grp.pending += m.amount; r.outPending += m.amount; r.pendingCount++; } else { grp.paid += m.amount; r.outPaid += m.amount; r.paidCount++; }
    }
    r.inExpected = r.inReceived + r.inPending;
    r.outTotal = r.outPaid + r.outPending;
    r.net = r.inExpected - r.outTotal;
    r.planned.sort((a, b) => a.date.localeCompare(b.date));
    r.done.sort((a, b) => b.date.localeCompare(a.date));
    const sm = monthSummary(state, ym, today);
    r.projected = sm.projected; r.balance = sm.balance;
    return r;
  }

  // ---------- cartões de crédito ----------
  const getCard = (state, id) => state.cards.find((c) => c.id === id);
  const activeCards = (state) => state.cards.filter((c) => !c.archived);
  const dayOk = (n) => Number.isInteger(n) && n >= 1 && n <= 31;

  function cleanCard(state, input, ex) {
    const name = String(input.name || '').trim().slice(0, 30);
    if (!name) throw new FinError('Dê um nome para o cartão.');
    if (state.cards.some((c) => c.id !== (ex && ex.id) && !c.archived && norm(c.name) === norm(name))) throw new FinError('Já existe um cartão com esse nome.');
    const limit = input.limit;
    if (!Number.isInteger(limit) || limit <= 0 || limit > MAX_AMOUNT) throw new FinError('Informe o limite do cartão.');
    if (!dayOk(input.closingDay)) throw new FinError('O dia de fechamento deve ser de 1 a 31.');
    if (!dayOk(input.dueDay)) throw new FinError('O dia de vencimento deve ser de 1 a 31.');
    const acc = getAccount(state, input.accountId);
    if (!acc || (acc.archived && !(ex && ex.accountId === acc.id))) throw new FinError('Escolha a conta de onde a fatura é paga.');
    return { name, limit, closingDay: input.closingDay, dueDay: input.dueDay, accountId: acc.id };
  }

  // Fatura identificada pelo mês de FECHAMENTO. Compra depois do fechamento cai na fatura seguinte.
  function invoiceByKey(card, key) {
    const closingDate = dateInMonth(key, card.closingDay);
    const dueYm = card.dueDay > card.closingDay ? key : addMonthsYM(key, 1);
    return { key, closingDate, dueDate: dateInMonth(dueYm, card.dueDay) };
  }
  function invoiceInfo(card, date) {
    const ym = ymOf(date);
    const closeDay = Math.min(card.closingDay, Number(lastDayOfMonth(ym).slice(8, 10)));
    return invoiceByKey(card, Number(date.slice(8, 10)) <= closeDay ? ym : addMonthsYM(ym, 1));
  }

  function cardInvoices(state, cardId, today = todayStr()) {
    const card = getCard(state, cardId);
    if (!card) return [];
    const map = new Map();
    const get = (key) => {
      let v = map.get(key);
      if (!v) { v = { ...invoiceByKey(card, key), charges: [], payments: [], total: 0, paid: 0 }; map.set(key, v); }
      return v;
    };
    for (const m of live(state)) {
      if (m.cardId !== cardId) continue;
      if (m.type === 'card') { const inv = get(invoiceInfo(card, m.date).key); inv.charges.push(m); inv.total += m.amount; }
      else if (m.cardPayment && m.invoiceYm) { const inv = get(m.invoiceYm); inv.payments.push(m); if (m.status === 'done') inv.paid += m.amount; }
    }
    return [...map.values()].map((inv) => {
      inv.charges.sort((a, b) => a.date.localeCompare(b.date));
      inv.outstanding = Math.max(0, inv.total - inv.paid);
      inv.status = inv.outstanding === 0 ? 'paid' : today <= inv.closingDate ? 'open' : today > inv.dueDate ? 'overdue' : 'closed';
      return inv;
    }).sort((a, b) => a.key.localeCompare(b.key));
  }

  function cardSummary(state, cardId, today = todayStr()) {
    const card = getCard(state, cardId);
    if (!card) throw new FinError('Cartão não encontrado.');
    const invoices = cardInvoices(state, cardId, today);
    const used = invoices.reduce((t, i) => t + i.outstanding, 0);
    const curKey = invoiceInfo(card, today).key;
    const current = invoices.find((i) => i.key === curKey) || { ...invoiceByKey(card, curKey), charges: [], payments: [], total: 0, paid: 0, outstanding: 0, status: 'open' };
    const next = invoices.filter((i) => i.outstanding > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] || null;
    return { card, invoices, used, available: card.limit - used, usedPct: card.limit ? Math.min(1, Math.max(0, used / card.limit)) : 0, current, next };
  }

  // Mantém UMA conta "Fatura <cartão>" prevista por fatura com valor a pagar, sempre igual ao que falta.
  // É assim que a fatura entra em Pendentes/Planejar sem a compra ser contada duas vezes.
  function syncInvoices(state, today = todayStr(), now = nowISO()) {
    let changes = 0;
    for (const card of state.cards) {
      let acc = getAccount(state, card.accountId);
      if (!acc || acc.archived) acc = activeAccounts(state)[0];
      for (const inv of cardInvoices(state, card.id, today)) {
        const planned = inv.payments.filter((p) => p.status === 'planned').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
        if (inv.outstanding > 0 && acc) {
          if (!planned.length) {
            state.movements.push({
              id: uid('m_'), type: 'out', desc: 'Fatura ' + card.name, amount: inv.outstanding, date: inv.dueDate, accountId: acc.id, toAccountId: null,
              categoryId: 'cat-outros', method: 'Outro', status: 'planned', note: '', dueDate: null, seriesId: null,
              cardPayment: true, cardId: card.id, invoiceYm: inv.key, createdAt: now, updatedAt: now, deletedAt: null,
            });
            changes++;
          } else {
            const keep = planned[0];
            if (keep.amount !== inv.outstanding || keep.date !== inv.dueDate || keep.desc !== 'Fatura ' + card.name) {
              keep.amount = inv.outstanding; keep.date = inv.dueDate; keep.desc = 'Fatura ' + card.name; keep.updatedAt = now; changes++;
            }
            if (planned.length > 1) {
              const extra = new Set(planned.slice(1).map((p) => p.id));
              state.movements = state.movements.filter((m) => !extra.has(m.id)); changes++;
            }
          }
        } else if (planned.length) {
          const ids = new Set(planned.map((p) => p.id));
          state.movements = state.movements.filter((m) => !ids.has(m.id)); changes++;
        }
      }
    }
    return changes;
  }

  function addCard(state, input, now = nowISO()) {
    const f = cleanCard(state, input, null);
    const c = { id: uid('cd_'), ...f, archived: false, createdAt: now };
    state.cards.push(c);
    pushLog(state, now, 'card', c.id, `Criou cartão: ${c.name} (limite ${formatMoney(c.limit)}, fecha dia ${c.closingDay}, vence dia ${c.dueDay})`);
    return c;
  }
  function updateCard(state, id, input, now = nowISO()) {
    const c = getCard(state, id);
    if (!c) throw new FinError('Cartão não encontrado.');
    Object.assign(c, cleanCard(state, input, c));
    pushLog(state, now, 'card', c.id, `Editou cartão: ${c.name}`);
    syncInvoices(state, todayStr(), now);
    return c;
  }
  function setCardArchived(state, id, archived, now = nowISO()) {
    const c = getCard(state, id);
    if (!c) throw new FinError('Cartão não encontrado.');
    if (archived && cardSummary(state, id).used > 0) throw new FinError('Esse cartão ainda tem fatura em aberto. Pague antes de arquivar.');
    c.archived = !!archived;
    pushLog(state, now, 'card', c.id, `${archived ? 'Arquivou' : 'Reativou'} cartão: ${c.name}`);
    return c;
  }
  function deleteCard(state, id, now = nowISO()) {
    const c = getCard(state, id);
    if (!c) throw new FinError('Cartão não encontrado.');
    if (live(state).some((m) => m.cardId === id && (m.type === 'card' || (m.cardPayment && m.status === 'done')))) throw new FinError('Esse cartão tem compras ou pagamentos no histórico. Arquive em vez de excluir.');
    state.movements = state.movements.filter((m) => m.cardId !== id);
    state.cards = state.cards.filter((x) => x.id !== id);
    pushLog(state, now, 'card', id, `Excluiu cartão: ${c.name}`);
  }

  // divide o total em parcelas; os centavos que sobram vão para a primeira
  function splitAmount(total, n) {
    const base = Math.floor(total / n), rest = total - base * n;
    return Array.from({ length: n }, (_, i) => base + (i === 0 ? rest : 0));
  }

  function addCardPurchase(state, input, now = nowISO()) {
    const card = getCard(state, input.cardId);
    if (!card || card.archived) throw new FinError('Escolha um cartão válido.');
    const total = input.amount;
    if (!Number.isInteger(total) || total <= 0) throw new FinError('Informe um valor maior que zero.');
    if (total > MAX_AMOUNT) throw new FinError('Esse valor é alto demais. Confira se digitou certo.');
    const n = input.installments == null ? 1 : input.installments;
    if (!Number.isInteger(n) || n < 1 || n > 48) throw new FinError('O número de parcelas deve ser de 1 a 48.');
    if (!isValidDate(input.date)) throw new FinError('Data inválida.');
    const categoryId = getCategory(state, input.categoryId) ? input.categoryId : 'cat-outros';
    const base = String(input.desc || '').trim().slice(0, 70) || getCategory(state, categoryId).name;
    const note = String(input.note || '').trim().slice(0, 300);
    const purchaseId = uid('p_');
    const list = splitAmount(total, n).map((amount, i) => ({
      id: uid('m_'), type: 'card', desc: n > 1 ? `${base} (${i + 1}/${n})` : base, baseDesc: base, amount, date: addMonthsToDate(input.date, i),
      accountId: null, toAccountId: null, categoryId, method: 'Crédito', status: 'done', note, dueDate: null, seriesId: null,
      cardId: card.id, purchaseId, instNo: i + 1, instTotal: n, createdAt: now, updatedAt: now, deletedAt: null,
    }));
    state.movements.push(...list);
    pushLog(state, now, 'card', purchaseId, `Compra no cartão ${card.name}: ${base} · ${formatMoney(total)}${n > 1 ? ` em ${n}x` : ''}`);
    syncInvoices(state, todayStr(), now);
    return list;
  }

  const purchaseMovements = (state, purchaseId) => state.movements.filter((m) => m.type === 'card' && m.purchaseId === purchaseId).sort((a, b) => a.instNo - b.instNo);

  function updatePurchase(state, purchaseId, { desc, categoryId, note }, now = nowISO()) {
    const list = purchaseMovements(state, purchaseId).filter((m) => !m.deletedAt);
    if (!list.length) throw new FinError('Compra não encontrada.');
    const cat = getCategory(state, categoryId) ? categoryId : list[0].categoryId;
    const base = String(desc || '').trim().slice(0, 70) || list[0].baseDesc;
    for (const m of list) {
      m.baseDesc = base; m.desc = m.instTotal > 1 ? `${base} (${m.instNo}/${m.instTotal})` : base;
      m.categoryId = cat; m.note = String(note || '').trim().slice(0, 300); m.updatedAt = now;
    }
    pushLog(state, now, 'card', purchaseId, `Editou compra no cartão: ${base}`);
    return list;
  }
  function deletePurchase(state, purchaseId, now = nowISO()) {
    const list = purchaseMovements(state, purchaseId).filter((m) => !m.deletedAt);
    if (!list.length) throw new FinError('Compra não encontrada.');
    for (const m of list) m.deletedAt = now;
    pushLog(state, now, 'delete', purchaseId, `Excluiu compra no cartão: ${list[0].baseDesc} · ${formatMoney(list.reduce((t, m) => t + m.amount, 0))}`);
    syncInvoices(state, todayStr(), now);
    return list;
  }
  function restorePurchase(state, purchaseId, now = nowISO()) {
    const list = purchaseMovements(state, purchaseId).filter((m) => m.deletedAt);
    for (const m of list) { m.deletedAt = null; m.updatedAt = now; }
    if (list.length) pushLog(state, now, 'restore', purchaseId, `Restaurou compra no cartão: ${list[0].baseDesc}`);
    syncInvoices(state, todayStr(), now);
    return list;
  }

  // ---------- dívidas e parcelas ----------
  const getDebt = (state, id) => state.debts.find((d) => d.id === id);
  const debtMoves = (state, id) => live(state).filter((m) => m.debtId === id);
  const debtLabel = (d, no) => `${d.name} (${no}/${d.total})`;

  function cleanDebt(state, input, ex) {
    const name = String(input.name || '').trim().slice(0, 40);
    if (!name) throw new FinError('Dê um nome para a dívida.');
    const installment = input.installment;
    if (!Number.isInteger(installment) || installment <= 0) throw new FinError('Informe o valor da parcela.');
    if (installment > MAX_AMOUNT) throw new FinError('Esse valor é alto demais. Confira se digitou certo.');
    const total = input.total;
    if (!Number.isInteger(total) || total < 1 || total > 120) throw new FinError('A quantidade de parcelas deve ser de 1 a 120.');
    const paidBefore = ex ? ex.paidBefore : (input.paidBefore == null ? 0 : input.paidBefore);
    if (!Number.isInteger(paidBefore) || paidBefore < 0) throw new FinError('Parcelas já pagas inválidas.');
    if (!ex && paidBefore >= total) throw new FinError('Se todas as parcelas já foram pagas, não há o que controlar.');
    const firstDue = ex ? ex.firstDue : input.firstDue;
    if (!isValidDate(firstDue)) throw new FinError('Informe a data do próximo vencimento.');
    const acc = getAccount(state, input.accountId);
    if (!acc || (acc.archived && !(ex && ex.accountId === acc.id))) throw new FinError('Escolha uma conta válida.');
    const categoryId = getCategory(state, input.categoryId) ? input.categoryId : 'cat-dividas';
    const method = METHODS.includes(input.method) ? input.method : 'Pix';
    return { name, creditor: String(input.creditor || '').trim().slice(0, 40), installment, total, paidBefore, firstDue, accountId: acc.id, categoryId, method };
  }

  function debtMovement(d, no, date, now) {
    return {
      id: uid('m_'), type: 'out', desc: debtLabel(d, no), amount: d.installment, date, accountId: d.accountId, toAccountId: null, categoryId: d.categoryId,
      method: d.method, status: 'planned', note: '', dueDate: null, seriesId: null, debtId: d.id, debtNo: no, createdAt: now, updatedAt: now, deletedAt: null,
    };
  }

  // Cria já TODAS as parcelas que faltam (uma por mês), para comprometer os meses certos.
  function addDebt(state, input, now = nowISO()) {
    const f = cleanDebt(state, input, null);
    const d = { id: uid('d_'), ...f, createdAt: now, updatedAt: now };
    state.debts.push(d);
    for (let i = 0; i < d.total - d.paidBefore; i++) state.movements.push(debtMovement(d, d.paidBefore + i + 1, addMonthsToDate(d.firstDue, i), now));
    pushLog(state, now, 'debt', d.id, `Criou dívida: ${d.name}${d.creditor ? ' (' + d.creditor + ')' : ''} · ${d.total - d.paidBefore} parcelas de ${formatMoney(d.installment)}`);
    return d;
  }

  function debtStats(state, debtId) {
    const d = getDebt(state, debtId);
    if (!d) throw new FinError('Dívida não encontrada.');
    const mv = debtMoves(state, debtId);
    const done = mv.filter((m) => m.status === 'done'), planned = mv.filter((m) => m.status === 'planned').sort((a, b) => a.date.localeCompare(b.date));
    const paidAmount = d.paidBefore * d.installment + done.reduce((t, m) => t + m.amount, 0);
    const remainingAmount = planned.reduce((t, m) => t + m.amount, 0);
    const paidCount = d.paidBefore + done.length;
    return {
      debt: d, paidCount, total: d.total, remainingCount: planned.length, paidAmount, remainingAmount, totalAmount: paidAmount + remainingAmount,
      progress: d.total ? Math.min(1, paidCount / d.total) : 0, next: planned[0] || null, endDate: planned.length ? planned[planned.length - 1].date : null,
      planned, done: done.sort((a, b) => b.date.localeCompare(a.date)), finished: planned.length === 0,
    };
  }

  function updateDebt(state, id, input, now = nowISO()) {
    const d = getDebt(state, id);
    if (!d) throw new FinError('Dívida não encontrada.');
    const f = cleanDebt(state, input, d);
    const mv = debtMoves(state, id);
    const done = mv.filter((m) => m.status === 'done');
    if (f.total < d.paidBefore + done.length) throw new FinError(`Já foram pagas ${d.paidBefore + done.length} parcelas. O total não pode ser menor que isso.`);
    Object.assign(d, f, { updatedAt: now });
    let planned = mv.filter((m) => m.status === 'planned').sort((a, b) => a.date.localeCompare(b.date));
    const want = d.total - d.paidBefore - done.length;
    if (planned.length > want) {
      const drop = new Set(planned.slice(want).map((m) => m.id));
      state.movements = state.movements.filter((m) => !drop.has(m.id));
      planned = planned.slice(0, want);
    }
    for (const m of planned) {
      m.desc = debtLabel(d, m.debtNo); m.updatedAt = now;
      if (m.custom) continue; // parcela ajustada à mão não é sobrescrita
      Object.assign(m, { amount: d.installment, accountId: d.accountId, categoryId: d.categoryId, method: d.method });
    }
    if (planned.length < want) {
      const all = debtMoves(state, id);
      const lastDate = all.map((m) => m.date).sort().pop() || d.firstDue;
      let no = Math.max(d.paidBefore, ...all.map((m) => m.debtNo || 0));
      for (let k = 1; k <= want - planned.length; k++) { no++; state.movements.push(debtMovement(d, no, addMonthsToDate(lastDate, k), now)); }
    }
    pushLog(state, now, 'debt', d.id, `Editou dívida: ${d.name} · ${d.total} parcelas de ${formatMoney(d.installment)}`);
    return d;
  }

  function deleteDebt(state, id, now = nowISO()) {
    const d = getDebt(state, id);
    if (!d) throw new FinError('Dívida não encontrada.');
    state.movements = state.movements.filter((m) => !(m.debtId === id && m.status === 'planned' && !m.deletedAt));
    state.debts = state.debts.filter((x) => x.id !== id);
    pushLog(state, now, 'debt', id, `Excluiu dívida: ${d.name} (o que já foi pago continua no histórico)`);
  }

  // quanto já está comprometido com parcelas futuras (dívidas + faturas ainda não pagas)
  function committedInstallments(state, today = todayStr()) {
    const debts = live(state).filter((m) => m.debtId && m.status === 'planned').reduce((t, m) => t + m.amount, 0);
    const card = state.cards.reduce((t, c) => t + cardSummary(state, c.id, today).used, 0);
    return { debts, card, total: debts + card };
  }

  // ---------- busca, filtros e sugestões ----------
  function sortMovements(list) {
    return list.sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  function filterMovements(state, f = {}) {
    const q = norm(f.q || '');
    const cats = new Map(state.categories.map((c) => [c.id, c.name]));
    const accs = new Map(state.accounts.map((a) => [a.id, a.name]));
    const cds = new Map((state.cards || []).map((c) => [c.id, c.name]));
    return sortMovements(live(state).filter((m) => {
      if (f.type && m.type !== f.type) return false;
      if (f.categoryId && m.categoryId !== f.categoryId) return false;
      if (f.method && m.method !== f.method) return false;
      if (f.accountId && m.accountId !== f.accountId && m.toAccountId !== f.accountId) return false;
      if (f.status && m.status !== f.status) return false;
      if (f.from && m.date < f.from) return false;
      if (f.to && m.date > f.to) return false;
      if (q) {
        const hay = norm([m.desc, m.note, cats.get(m.categoryId), accs.get(m.accountId), cds.get(m.cardId), m.method, plainMoney(m.amount)].join(' '));
        if (!q.split(' ').every((w) => hay.includes(w))) return false;
      }
      return true;
    }));
  }

  const KEYWORDS = [
    [['gasolina', 'combustivel', 'etanol', 'posto', 'estacionamento', 'oleo', 'pneu', 'mecanico', 'embreagem', 'lavagem'], 'cat-carro'],
    [['uber', 'onibus', '99', 'passagem', 'metro', 'taxi'], 'cat-transporte'],
    [['mercado', 'supermercado', 'padaria', 'lanche', 'pizza', 'ifood', 'restaurante', 'almoco', 'janta', 'jantar', 'cafe', 'acougue', 'hamburguer', 'comida', 'alimentacao'], 'cat-alimentacao'],
    [['aluguel', 'condominio', 'luz', 'energia', 'agua', 'internet', 'gas'], 'cat-moradia'],
    [['faculdade', 'mensalidade', 'curso', 'livro'], 'cat-faculdade'],
    [['farmacia', 'remedio', 'consulta', 'dentista', 'exame', 'academia'], 'cat-saude'],
    [['netflix', 'spotify', 'assinatura', 'youtube', 'prime', 'icloud'], 'cat-assinaturas'],
    [['cinema', 'jogo', 'game', 'bar', 'viagem', 'passeio', 'steam', 'playstation'], 'cat-lazer'],
    [['dizimo', 'oferta', 'igreja'], 'cat-igreja'],
    [['salario', 'pagamento', 'holerite', 'adiantamento'], 'cat-salario'],
    [['freela', 'freelance', 'extra', 'servico', 'bico'], 'cat-extras'],
  ];

  // pool de histórico para sugerir descrição/categoria (compra no cartão conta como saída; fatura e parcela de dívida ficam de fora)
  const poolFor = (state, type) => {
    const t = type === 'card' ? 'out' : type;
    return sortMovements(live(state).filter((m) => !m.cardPayment && !m.debtId && (t === 'out' ? m.type === 'out' || m.type === 'card' : m.type === t)));
  };

  function suggestCategory(state, desc, type = 'out') {
    const t = type === 'card' ? 'out' : type;
    const d = norm(desc);
    if (d.length < 2) return null;
    const base = (m) => norm(m.baseDesc || m.desc);
    const pool = poolFor(state, t);
    const exact = pool.find((m) => base(m) === d);
    if (exact && getCategory(state, exact.categoryId)) return exact.categoryId;
    const words = d.split(' ');
    const byWord = pool.find((m) => words.includes(base(m)) || base(m).split(' ').some((w) => w.length > 3 && words.includes(w)));
    if (byWord && getCategory(state, byWord.categoryId)) return byWord.categoryId;
    for (const [keys, cat] of KEYWORDS) {
      const c = getCategory(state, cat);
      if (!c || (c.kind !== 'both' && c.kind !== t)) continue;
      if (words.some((w) => keys.includes(w))) return cat;
    }
    return null;
  }

  function descSuggestions(state, type, limit = 40) {
    const seen = new Set(), out = [];
    for (const m of poolFor(state, type)) {
      const text = m.baseDesc || m.desc;
      const k = norm(text);
      if (seen.has(k)) continue;
      seen.add(k); out.push(text);
      if (out.length >= limit) break;
    }
    return out;
  }

  // atalhos aprendidos: o que você mais lança (2+ vezes nos últimos 120 dias)
  function topShortcuts(state, n = 6, today = todayStr()) {
    const since = addDays(today, -120);
    const groups = new Map();
    for (const m of sortMovements(live(state).filter((x) => x.type !== 'transfer' && x.type !== 'card' && !x.cardPayment && !x.debtId && x.date >= since))) {
      const k = m.type + '|' + norm(m.desc);
      const g = groups.get(k);
      if (g) g.count++; else groups.set(k, { count: 1, last: m });
    }
    return [...groups.values()].filter((g) => g.count >= 2)
      .sort((a, b) => b.count - a.count || b.last.date.localeCompare(a.last.date)).slice(0, n)
      .map(({ last }) => ({ type: last.type, desc: last.desc, categoryId: last.categoryId, accountId: last.accountId, method: last.method, amount: last.amount }));
  }

  // ---------- categorias e contas ----------
  function cleanName(name, what) {
    const n = String(name || '').trim().slice(0, 30);
    if (!n) throw new FinError(`Dê um nome para ${what}.`);
    return n;
  }
  function addCategory(state, { name, emoji, kind }, now = nowISO()) {
    const n = cleanName(name, 'a categoria');
    if (state.categories.some((c) => norm(c.name) === norm(n))) throw new FinError('Já existe uma categoria com esse nome.');
    const c = { id: uid('cat_'), name: n, emoji: (emoji || '🏷️').slice(0, 4), kind: ['in', 'out', 'both'].includes(kind) ? kind : 'out' };
    state.categories.push(c);
    pushLog(state, now, 'category', c.id, `Criou categoria: ${c.name}`);
    return c;
  }
  function updateCategory(state, id, { name, emoji, kind }, now = nowISO()) {
    const c = getCategory(state, id);
    if (!c) throw new FinError('Categoria não encontrada.');
    const n = cleanName(name, 'a categoria');
    if (state.categories.some((x) => x.id !== id && norm(x.name) === norm(n))) throw new FinError('Já existe uma categoria com esse nome.');
    const old = c.name;
    c.name = n; if (emoji) c.emoji = emoji.slice(0, 4);
    if (id !== 'cat-outros' && ['in', 'out', 'both'].includes(kind)) c.kind = kind;
    pushLog(state, now, 'category', c.id, old === n ? `Editou categoria: ${n}` : `Renomeou categoria: ${old} → ${n}`);
    return c;
  }
  function deleteCategory(state, id, now = nowISO()) {
    if (id === 'cat-outros') throw new FinError('A categoria "Outros" não pode ser excluída.');
    const c = getCategory(state, id);
    if (!c) throw new FinError('Categoria não encontrada.');
    let moved = 0;
    for (const m of state.movements) if (m.categoryId === id) { m.categoryId = 'cat-outros'; moved++; }
    state.categories = state.categories.filter((x) => x.id !== id);
    pushLog(state, now, 'category', id, `Excluiu categoria: ${c.name}` + (moved ? ` (${moved} lançamentos foram para "Outros")` : ''));
    return moved;
  }
  const categoryUsage = (state, id) => state.movements.filter((m) => !m.deletedAt && m.categoryId === id).length;

  function addAccount(state, { name, type, initial }, now = nowISO()) {
    const n = cleanName(name, 'a conta');
    if (state.accounts.some((a) => !a.archived && norm(a.name) === norm(n))) throw new FinError('Já existe uma conta com esse nome.');
    const ini = Number.isInteger(initial) ? initial : 0;
    const a = { id: uid('acc_'), name: n, type: type === 'dinheiro' ? 'dinheiro' : 'conta', initial: ini, archived: false };
    state.accounts.push(a);
    pushLog(state, now, 'account', a.id, `Criou conta: ${a.name} (saldo inicial ${formatMoney(ini)})`);
    return a;
  }
  function updateAccount(state, id, { name, initial }, now = nowISO()) {
    const a = getAccount(state, id);
    if (!a) throw new FinError('Conta não encontrada.');
    const n = cleanName(name, 'a conta');
    if (state.accounts.some((x) => x.id !== id && !x.archived && norm(x.name) === norm(n))) throw new FinError('Já existe uma conta com esse nome.');
    const oldIni = a.initial;
    a.name = n;
    if (Number.isInteger(initial)) a.initial = initial;
    pushLog(state, now, 'account', a.id, `Editou conta: ${n}` + (oldIni !== a.initial ? ` (saldo inicial ${formatMoney(oldIni)} → ${formatMoney(a.initial)})` : ''));
    return a;
  }
  function setAccountArchived(state, id, archived, now = nowISO()) {
    const a = getAccount(state, id);
    if (!a) throw new FinError('Conta não encontrada.');
    if (archived) {
      if (accountBalance(state, id) !== 0) throw new FinError('Só dá para arquivar uma conta com saldo zerado. Transfira o saldo antes.');
      if (activeAccounts(state).length <= 1) throw new FinError('Você precisa manter ao menos uma conta ativa.');
      if (live(state).some((m) => m.status === 'planned' && (m.accountId === id || m.toAccountId === id))) throw new FinError('Essa conta tem lançamentos previstos. Mude a conta deles antes de arquivar.');
    }
    a.archived = !!archived;
    pushLog(state, now, 'account', a.id, `${archived ? 'Arquivou' : 'Reativou'} conta: ${a.name}`);
    return a;
  }

  // ---------- exportação e backup ----------
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmulas ao abrir no Excel
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(state, movements) {
    const cats = new Map(state.categories.map((c) => [c.id, c.name]));
    const accs = new Map(state.accounts.map((a) => [a.id, a.name]));
    const cds = new Map((state.cards || []).map((c) => [c.id, c.name]));
    const head = ['Data', 'Tipo', 'Descrição', 'Categoria', 'Valor', 'Conta', 'Conta destino', 'Forma de pagamento', 'Situação', 'Observações'];
    const rows = movements.map((m) => [
      m.date.split('-').reverse().join('/'), TYPE_LABEL[m.type], m.desc, m.type === 'transfer' ? '' : cats.get(m.categoryId) || 'Outros',
      plainMoney(m.amount), m.type === 'card' ? 'Cartão ' + (cds.get(m.cardId) || '') : accs.get(m.accountId) || '', m.toAccountId ? accs.get(m.toAccountId) || '' : '', m.method,
      m.type === 'card' ? 'Compra no cartão' : m.status === 'planned' ? 'Previsto' : m.type === 'in' ? 'Recebido' : m.type === 'out' ? (m.cardPayment ? 'Fatura paga' : 'Pago') : 'Concluída', m.note,
    ]);
    return [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
  }

  function exportBackup(state, now = nowISO()) {
    return JSON.stringify({ app: APP_ID, schema: SCHEMA, exportedAt: now, data: state }, null, 1);
  }

  function ensureBase(state) {
    if (!getCategory(state, 'cat-outros')) state.categories.push({ id: 'cat-outros', name: 'Outros', emoji: '📦', kind: 'both' });
    return state;
  }

  // Valida um arquivo de backup e devolve o estado pronto. Lança FinError se algo estiver errado.
  function validateBackup(input) {
    let obj = input;
    if (typeof input === 'string') {
      try { obj = JSON.parse(input); } catch (e) { throw new FinError('Esse arquivo não é um backup válido (não foi possível ler).'); }
    }
    if (!obj || obj.app !== APP_ID || !obj.data) throw new FinError('Esse arquivo não parece ser um backup deste app.');
    if (obj.schema > SCHEMA) throw new FinError('Esse backup é de uma versão mais nova do app. Atualize o app antes de restaurar.');
    const d = obj.data;
    if (!Array.isArray(d.accounts) || !Array.isArray(d.categories) || !Array.isArray(d.movements)) throw new FinError('Backup incompleto: faltam contas, categorias ou lançamentos.');
    const accIds = new Set();
    d.accounts.forEach((a, i) => {
      if (!a || typeof a.id !== 'string' || !a.name || !Number.isInteger(a.initial)) throw new FinError(`Conta ${i + 1} do backup está inválida.`);
      if (accIds.has(a.id)) throw new FinError('Backup com contas repetidas.');
      accIds.add(a.id); a.archived = !!a.archived; a.type = a.type === 'dinheiro' ? 'dinheiro' : 'conta';
    });
    if (!accIds.size) throw new FinError('Backup sem nenhuma conta.');
    const catIds = new Set();
    d.categories.forEach((c, i) => {
      if (!c || typeof c.id !== 'string' || !c.name) throw new FinError(`Categoria ${i + 1} do backup está inválida.`);
      catIds.add(c.id);
    });
    const cardIds = new Set();
    (Array.isArray(d.cards) ? d.cards : []).forEach((c, i) => {
      const bad = (why) => new FinError(`Cartão ${i + 1} do backup está inválido (${why}).`);
      if (!c || typeof c.id !== 'string' || cardIds.has(c.id) || !c.name) throw bad('nome ou id');
      cardIds.add(c.id);
      if (!Number.isInteger(c.limit) || c.limit <= 0) throw bad('limite');
      if (!dayOk(c.closingDay) || !dayOk(c.dueDay)) throw bad('dia de fechamento ou vencimento');
      if (!accIds.has(c.accountId)) c.accountId = [...accIds][0];
      c.archived = !!c.archived;
    });
    const cards = Array.isArray(d.cards) ? d.cards : [];
    const debts = Array.isArray(d.debts) ? d.debts : [];
    const debtIds = new Set();
    debts.forEach((x, i) => {
      const bad = (why) => new FinError(`Dívida ${i + 1} do backup está inválida (${why}).`);
      if (!x || typeof x.id !== 'string' || debtIds.has(x.id) || !x.name) throw bad('nome ou id');
      debtIds.add(x.id);
      if (!Number.isInteger(x.installment) || x.installment <= 0) throw bad('parcela');
      if (!Number.isInteger(x.total) || x.total < 1) throw bad('quantidade de parcelas');
      if (!Number.isInteger(x.paidBefore) || x.paidBefore < 0) throw bad('parcelas já pagas');
      if (!isValidDate(x.firstDue)) throw bad('vencimento');
      if (!accIds.has(x.accountId)) x.accountId = [...accIds][0];
      if (!catIds.has(x.categoryId)) x.categoryId = 'cat-outros';
      x.creditor = String(x.creditor || ''); x.method = METHODS.includes(x.method) ? x.method : 'Pix';
    });
    const rules = Array.isArray(d.recurring) ? d.recurring : [];
    const ruleIds = new Set();
    rules.forEach((r, i) => {
      const bad = (why) => new FinError(`Despesa fixa ${i + 1} do backup está inválida (${why}).`);
      if (!r || typeof r.id !== 'string' || ruleIds.has(r.id)) throw bad('id');
      ruleIds.add(r.id);
      if (!['in', 'out'].includes(r.type)) throw bad('tipo');
      if (!r.name || !Number.isInteger(r.amount) || r.amount <= 0) throw bad('nome ou valor');
      if (!Number.isInteger(r.day) || r.day < 1 || r.day > 31) throw bad('dia');
      if (!isYM(r.startYm) || (r.endYm && !isYM(r.endYm))) throw bad('mês');
      if (!accIds.has(r.accountId)) throw bad('conta');
      if (!catIds.has(r.categoryId)) r.categoryId = 'cat-outros';
      r.method = METHODS.includes(r.method) ? r.method : 'Pix'; r.active = r.active !== false; r.endYm = r.endYm || null; r.note = String(r.note || '');
    });
    const ids = new Set();
    d.movements.forEach((m, i) => {
      const bad = (why) => new FinError(`Lançamento ${i + 1} do backup está inválido (${why}).`);
      if (!m || typeof m.id !== 'string' || ids.has(m.id)) throw bad('id');
      ids.add(m.id);
      if (!['in', 'out', 'transfer', 'card'].includes(m.type)) throw bad('tipo');
      if (!Number.isInteger(m.amount) || m.amount <= 0) throw bad('valor');
      if (!isValidDate(m.date)) throw bad('data');
      if (m.type !== 'card' && !accIds.has(m.accountId)) throw bad('conta');
      if (m.type === 'transfer' && !accIds.has(m.toAccountId)) throw bad('conta de destino');
      if (!['done', 'planned'].includes(m.status)) throw bad('situação');
      if (m.type !== 'transfer' && !catIds.has(m.categoryId)) m.categoryId = 'cat-outros';
      m.desc = String(m.desc || ''); m.note = String(m.note || ''); m.method = ALL_METHODS.includes(m.method) ? m.method : 'Outro';
      m.deletedAt = m.deletedAt || null; m.dueDate = m.dueDate || null; m.seriesId = m.seriesId || null;
      if (m.type === 'card') {
        if (!cardIds.has(m.cardId)) throw bad('cartão');
        m.accountId = null; m.status = 'done'; m.method = 'Crédito'; m.purchaseId = m.purchaseId || m.id;
        m.instNo = Number.isInteger(m.instNo) ? m.instNo : 1; m.instTotal = Number.isInteger(m.instTotal) ? m.instTotal : 1; m.baseDesc = m.baseDesc || m.desc;
      }
      m.cardPayment = !!m.cardPayment;
      if (m.cardPayment && !cardIds.has(m.cardId)) throw bad('cartão da fatura');
      m.cardId = m.cardId || null; m.invoiceYm = m.invoiceYm || null; m.debtId = m.debtId || null; m.debtNo = Number.isInteger(m.debtNo) ? m.debtNo : null;
      m.ruleId = m.ruleId || null; m.ruleYm = m.ruleYm || null; if (m.plannedAmount != null && !Number.isInteger(m.plannedAmount)) m.plannedAmount = null;
    });
    const st = {
      app: APP_ID, schema: SCHEMA, createdAt: d.createdAt || nowISO(),
      accounts: d.accounts, categories: d.categories, movements: d.movements, recurring: rules, cards, debts,
      log: Array.isArray(d.log) ? d.log.slice(-LOG_LIMIT) : [],
      settings: { onboarded: true, lastBackupAt: null, lastAccountId: null, lastMethod: null, ...(d.settings || {}) },
    };
    st.settings.onboarded = true;
    return ensureBase(st);
  }

  return {
    SCHEMA, APP_ID, METHODS, ALL_METHODS, DEFAULT_CATEGORIES, FinError,
    uid, norm, parseMoney, formatMoney, plainMoney,
    todayStr, isValidDate, ymOf, lastDayOfMonth, addMonthsYM, addMonthsToDate, addDays, daysBetween, monthLabel,
    newState, live, getAccount, getCategory, getMovement, activeAccounts,
    addMovement, addRecurring, updateMovement, applySnapshot, snapshot, deleteMovement, restoreMovement, markDone,
    accountBalance, totalBalance, monthSummary, byCategory, monthlySeries, balanceEvolution, alerts,
    filterMovements, suggestCategory, descSuggestions, topShortcuts,
    addCategory, updateCategory, deleteCategory, categoryUsage, addAccount, updateAccount, setAccountArchived,
    getCard, activeCards, addCard, updateCard, setCardArchived, deleteCard, invoiceInfo, invoiceByKey, cardInvoices, cardSummary, syncInvoices, splitAmount,
    addCardPurchase, purchaseMovements, updatePurchase, deletePurchase, restorePurchase,
    getDebt, addDebt, updateDebt, deleteDebt, debtStats, committedInstallments,
    getRule, addRule, updateRule, setRuleActive, deleteRule, generateRecurring, recurringTotals, planMonth, dateInMonth,
    toCSV, exportBackup, validateBackup, describe,
  };
});
