// Testes das regras de negócio do MozScaff (protótipo v3).
// Correm sem navegador: o app.js é carregado com um DOM simulado.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function elementoFalso() {
  return new Proxy({}, {
    get(alvo, prop) {
      if (prop in alvo) return alvo[prop];
      if (prop === 'classList') return { add() {}, remove() {}, toggle() {}, contains: () => false };
      if (prop === 'style' || prop === 'dataset') return {};
      if (prop === 'selectedOptions') return [{ text: '' }];
      return typeof prop === 'string' && /^[a-z]/.test(prop) && !['innerHTML', 'textContent', 'value', 'hidden'].includes(prop) ? () => {} : '';
    },
    set(alvo, prop, valor) { alvo[prop] = valor; return true; }
  });
}
function carregarApp() {
  const memoria = {};
  const contexto = {
    console, setTimeout, clearTimeout,
    document: { querySelector: () => elementoFalso(), querySelectorAll: () => [], addEventListener() {}, createElement: () => elementoFalso(), body: elementoFalso(), documentElement: elementoFalso() },
    window: { addEventListener() {} }, location: { hash: '', pathname: '/' }, history: { replaceState() {} },
    localStorage: { getItem: k => (k in memoria ? memoria[k] : null), setItem: (k, v) => { memoria[k] = String(v); } }
  };
  vm.createContext(contexto);
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  vm.runInContext(codigo + `
    ;this.__api = {
      estado: () => S, entrarComo: u => { S.sessao = u; }, pode,
      diasCobrados, dadosExemplo, criarCotacao, editarCotacao, aprovarCotacao, rejeitarCotacao, registarPagamento, pagarFatura,
      chamarCliente, entregarMaterial, registarDevolucao, criarCliente, editarCliente,
      calcCotacao, totalCot, baseFat, ivaFat, totalFat, estadoPag, saldoObra, disponivel, stockTotal, noArmazem,
      periodoDe, periodosAte, previsaoPeriodo, processarPeriodo, processarAutomatico,
      passosTutorial, armAtivo, cotacao, fatura, cliente, variosArmazens
    };`, contexto, { filename: 'app.js' });
  return contexto.__api;
}

const app = carregarApp();
const A = 'AR-MPT';
const T = { matricula: 'AAA 000 MC', motorista: 'Motorista', apontador: 'Apontador' };
beforeEach(() => { app.dadosExemplo(); });

// Cotação nova até à entrega
function ciclo({ linhas = [{ cod: 'PR-200', qtd: 10 }], unidade = 'semanas', n = 1, data = '2026-12-01', cobrarPeso = false, entregar = true } = {}) {
  const c = app.criarCotacao({ nome: 'Cliente Teste', unidade, n, data, linhas, armazemOrigem: A, cobrarPeso });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'Cliente Teste', contactos: '84' }, novaObra: { nome: 'Obra', local: 'Maputo' } });
  const f = app.registarPagamento(c.id, { metodo: 'M-Pesa', quando: `${data}T09:00` });
  if (entregar) app.entregarMaterial(f.num, { ...T, data });
  return { c, f };
}

test('RF20 — não conta o dia de levantamento nem o de devolução', () => {
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-05'), 3);
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-02'), 0);
});

test('Um só armazém (Maputo): sem escolha de armazém', () => {
  const S = app.estado();
  assert.equal(S.armazens.length, 1);
  assert.equal(S.armazens[0].nome, 'Maputo');
  assert.equal(app.variosArmazens(), false);
  app.entrarComo('admin');
  assert.equal(app.armAtivo(), A);
});

test('Cotação em semanas: preço semanal × semanas; em dias: preço semanal ÷ 7 × dias', () => {
  // PR-200 = 105 MT/semana
  const s = app.calcCotacao({ unidade: 'semanas', n: 2, cobrarPeso: false, linhas: [{ cod: 'PR-200', qtd: 10 }] });
  assert.equal(s.dias, 14);
  assert.equal(s.subtotal, 10 * 105 * 2);
  const d = app.calcCotacao({ unidade: 'dias', n: 10, cobrarPeso: false, linhas: [{ cod: 'PR-200', qtd: 10 }] });
  assert.equal(d.subtotal, 1500);   // 10 × 15 MT/dia × 10 dias
});

test('Desconto por artigo, custo pelo peso e IVA de 16%', () => {
  const k = app.calcCotacao({ unidade: 'semanas', n: 1, cobrarPeso: true, linhas: [{ cod: 'PR-200', qtd: 10, desc: 10 }, { cod: 'TR-100', qtd: 10 }] });
  assert.equal(k.linhas[0].valor, 945);            // 1050 − 10%
  assert.equal(k.linhas[1].valor, 560);
  assert.equal(k.descontos, 105);
  assert.equal(k.pesoTotal, 10 * 9.5 + 10 * 4.2);   // 137 kg
  assert.equal(k.transporte, 137 * 1.5);
  assert.equal(k.base, 945 + 560 + 205.5);
  assert.equal(k.iva, Math.round(k.base * 0.16 * 100) / 100);
  assert.equal(k.total, Math.round((k.base + k.iva) * 100) / 100);
});

test('RF05 — cotação sem cadastro não cria cliente; ou ligada a um cliente registado', () => {
  const n = app.estado().clientes.length;
  const c = app.criarCotacao({ nome: 'Interessado', unidade: 'semanas', n: 1, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'PR-200', qtd: 1 }] });
  assert.equal(c.clienteId, null);
  assert.equal(app.estado().clientes.length, n);
  const c2 = app.criarCotacao({ clienteId: 'CL-0001', obraId: 'OB-0001', unidade: 'semanas', n: 1, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'PR-200', qtd: 1 }] });
  assert.equal(c2.nome, 'Construtora Limpopo, Lda');
  const r = app.aprovarCotacao(c2.id, {});
  assert.equal(r.cl.id, 'CL-0001');
  assert.equal(r.ob.id, 'OB-0001');
});

test('A cotação pode ser editada até ao pagamento', () => {
  const c = app.criarCotacao({ nome: 'X', unidade: 'semanas', n: 2, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'PR-200', qtd: 5 }] });
  app.editarCotacao(c.id, { unidade: 'dias', n: 10, linhas: [{ cod: 'PR-200', qtd: 8, desc: 5 }], nome: 'X Lda' });
  assert.equal(c.unidade, 'dias');
  assert.equal(c.linhas[0].qtd, 8);
  assert.equal(c.nome, 'X Lda');
  assert.ok(c.editadaEm);
  const { c: paga } = ciclo({ entregar: false });
  assert.throws(() => app.editarCotacao(paga.id, { unidade: 'semanas', n: 1, linhas: [{ cod: 'PR-200', qtd: 1 }] }), /antes do pagamento/);
});

test('Pagamento: fatura com IVA, igual ao total da cotação, e senha do armazém', () => {
  const c = app.criarCotacao({ nome: 'P', unidade: 'semanas', n: 2, data: '2026-12-01', armazemOrigem: A, cobrarPeso: true, linhas: [{ cod: 'CH-150', qtd: 10, desc: 5 }] });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'P', contactos: '84' }, novaObra: { nome: 'O', local: 'M' } });
  const total = app.totalCot(c);
  const f = app.registarPagamento(c.id, { metodo: 'Numerário', quando: '2026-12-01T10:00' });
  assert.equal(app.totalFat(f), total);
  assert.equal(f.iva, 16);
  assert.match(f.senha, /^MP-\d{3}$/);
  assert.equal(app.estadoPag(f), 'Paga');
});

test('Devolução: acerto entre os dias reais e os dias já pagos', () => {
  const { f } = ciclo({ linhas: [{ cod: 'TR-100', qtd: 10 }], unidade: 'semanas', n: 1, data: '2026-12-01' });
  // pagos 7 dias (02 a 08/12); devolvido a 12/12 → últimos dias cobrados 09, 10, 11 = +3
  const { f: ac } = app.registarDevolucao({ ...T, obraId: f.obraId, armazemId: A, data: '2026-12-12', linhas: [{ cod: 'TR-100', qtd: 10, nota: 'ok' }] });
  assert.equal(app.baseFat(ac), 10 * 3 * 8);
  assert.equal(app.estadoPag(ac), 'Por pagar');
  // devolução antecipada gera crédito
  const { f: f2 } = ciclo({ linhas: [{ cod: 'TR-100', qtd: 10 }], unidade: 'semanas', n: 1, data: '2026-12-01' });
  const { f: cr } = app.registarDevolucao({ ...T, obraId: f2.obraId, armazemId: A, data: '2026-12-05', linhas: [{ cod: 'TR-100', qtd: 10 }] });
  assert.equal(app.baseFat(cr), 10 * -4 * 8);
  assert.equal(app.estadoPag(cr), 'Crédito');
});

test('Período de faturação: dia 26 de um mês a 25 do seguinte', () => {
  assert.deepEqual([app.periodoDe('2026-12-03').ini, app.periodoDe('2026-12-03').fim], ['2026-11-26', '2026-12-25']);
  assert.deepEqual([app.periodoDe('2026-12-26').ini, app.periodoDe('2026-12-26').fim], ['2026-12-26', '2027-01-25']);
  assert.deepEqual([app.periodoDe('2026-01-10').ini, app.periodoDe('2026-01-10').fim], ['2025-12-26', '2026-01-25']);
  assert.equal(app.periodoDe('2026-12-25').fim, '2026-12-25');
});

test('Faturação do período: fatura os dias não pagos de quem continua com material', () => {
  const { f } = ciclo({ linhas: [{ cod: 'PR-200', qtd: 10 }], unidade: 'semanas', n: 1, data: '2026-12-01' });
  const p = app.periodoDe('2026-12-10');   // 26/11 a 25/12
  assert.throws(() => app.processarPeriodo(p, '2026-12-20T08:00'), /só termina/);
  const fs = app.processarPeriodo(p, '2026-12-26T08:00');
  const minha = fs.find(x => x.obraId === f.obraId);
  // pagos até 08/12 → período fatura 09/12 a 25/12 = 17 dias × 10 × 15 MT
  assert.equal(app.baseFat(minha), 17 * 10 * 15);
  assert.equal(app.estadoPag(minha), 'Por pagar');
  assert.throws(() => app.processarPeriodo(p, '2026-12-27T08:00'), /já foi processado/);
  // depois do período, a devolução só cobra os dias a partir de 26/12
  const { f: ac } = app.registarDevolucao({ ...T, obraId: f.obraId, armazemId: A, data: '2026-12-30', linhas: [{ cod: 'PR-200', qtd: 10 }] });
  assert.equal(app.baseFat(ac), 4 * 10 * 15);   // 26, 27, 28, 29
  app.pagarFatura(minha.num, { metodo: 'Transferência bancária', quando: '2026-12-28T10:00' });
  assert.equal(app.estadoPag(minha), 'Paga');
});

test('Processamento automático dos clientes com material', () => {
  const r = app.processarAutomatico('2027-01-05T08:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].p.fim, '2026-12-25');
  assert.ok(r[0].fs.length >= 1);
  assert.equal(app.processarAutomatico('2027-01-06T08:00').length, 0);   // não repete
  app.estado().config.autoProcessar = false;
  assert.equal(app.processarAutomatico('2027-02-10T08:00').length, 0);
});

test('Clientes: ID próprio e histórico quando o nome muda', () => {
  const c = app.criarCliente({ tipo: 'Particular', nome: 'Ana', contactos: '84' });
  assert.match(c.id, /^CL-\d{4}$/);
  app.editarCliente(c.id, { tipo: 'Particular', nome: 'Ana Maria', contactos: '84' }, { quando: '2026-12-01T10:00', por: 'X' });
  assert.equal(c.nome, 'Ana Maria');
  assert.equal(c.historico[0].de, 'Ana');
});

test('Perfis: todos registam clientes; só o administrador altera preços', () => {
  for (const u of ['admin', 'balcao', 'apontador']) { app.entrarComo(u); assert.ok(app.pode('cliente'), u); }
  app.entrarComo('balcao'); assert.ok(!app.pode('artigo'));
  app.entrarComo('apontador'); assert.ok(!app.pode('artigo'));
  app.entrarComo('admin'); assert.ok(app.pode('artigo'));
});

test('Guias guardam a descrição de cada peça', () => {
  const { f } = ciclo({ entregar: false });
  const g = app.entregarMaterial(f.num, { ...T, data: '2026-12-01', notas: { 'PR-200': 'peças novas' }, obs: 'conferido' });
  assert.equal(g.linhas[0].nota, 'peças novas');
  assert.equal(g.obs, 'conferido');
});

test('Dados de exemplo coerentes', () => {
  const S = app.estado();
  for (const e of ['Pendente', 'Aprovada', 'Paga', 'Levantada', 'Rejeitada']) assert.ok(S.cotacoes.some(c => c.estado === e), e);
  assert.ok(S.faturas.some(f => f.tipo === 'Período'));
  assert.ok(S.faturas.some(f => app.estadoPag(f) === 'Por pagar'));
  for (const a of S.artigos) assert.ok(app.disponivel(A, a.cod) >= 0, a.cod);
});

test('Tutorial mostra só as telas de cada perfil', () => {
  app.entrarComo('apontador');
  let t = app.passosTutorial().map(p => p.titulo);
  assert.ok(t.includes('Armazém: Fila de levantamento'));
  assert.ok(!t.includes('Balcão: Faturação mensal'));
  app.entrarComo('balcao');
  t = app.passosTutorial().map(p => p.titulo);
  assert.ok(t.includes('Balcão: Faturação mensal'));
  assert.ok(!t.includes('Armazém: Fila de levantamento'));
});
