// Testes das regras de negócio do MozScaff (protótipo v4).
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
      diasCobrados, taxaDia, valorDias, extratoObra, contaObra, fecharConta, adiantamentoDisponivel, faturadoAteObra, estadoVazio,
      vPainel, vCotacoes, vClientes, vFaturas, vPeriodo, vRelatorios, vFila, vChamada, vGuias, vStock, vConfig, vObra, docFatura, docGuia, docProforma, imprimirInventarioCliente,
      dadosExemplo, criarCotacao, editarCotacao, aprovarCotacao, rejeitarCotacao, registarPagamento, pagarFatura,
      chamarCliente, entregarMaterial, registarDevolucao, criarCliente, editarCliente,
      calcCotacao, totalCot, baseFat, ivaFat, totalFat, estadoPag, saldoObra, disponivel, stockTotal, noArmazem,
      periodoDe, periodosAte, previsaoPeriodo, processarPeriodo, processarAutomatico,
      passosTutorial, armAtivo, cotacao, fatura, cliente, variosArmazens
    };`, contexto, { filename: 'app.js' });
  return contexto.__api;
}

const app = carregarApp();
const A = 'AR-MPT';
const T = { matricula: 'MMM-00-00', motorista: 'Quem levanta', apontador: 'Apontador' };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const simples = x => JSON.parse(JSON.stringify(x));   // arrays criados no contexto do app.js
beforeEach(() => { app.dadosExemplo(); });

// Cotação nova até à entrega (DP14X045 = 80 MT/semana → 11,43 MT/dia)
function ciclo({ linhas = [{ cod: 'DP14X045', qtd: 10 }], unidade = 'semanas', n = 1, data = '2026-12-01', cobrarPeso = false, entregar = true } = {}) {
  const c = app.criarCotacao({ nome: 'Cliente Teste', unidade, n, data, linhas, armazemOrigem: A, cobrarPeso });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'Cliente Teste', contactos: '84' }, novaObra: { nome: 'Obra', local: 'Maputo' } });
  const f = app.registarPagamento(c.id, { metodo: 'M-Pesa', quando: `${data}T09:00` });
  if (entregar) app.entregarMaterial(f.num, { ...T, data });
  return { c, f };
}
const devolver = (obraId, data, linhas, extra = {}) => app.registarDevolucao({ ...T, obraId, armazemId: A, data, linhas, ...extra });

test('Contam-se o dia de levantamento e o dia de devolução', () => {
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-05'), 5);
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-01'), 1);
});

test('Taxa diária = preço semanal ÷ 7, arredondada a 2 casas', () => {
  assert.equal(app.taxaDia(80), 11.43);
  assert.equal(app.taxaDia(6.09), 0.87);
  assert.equal(app.valorDias(11.43, 31, 1), 354.33);   // e não 80 × 31 ÷ 7 = 354,29
  assert.equal(app.valorDias(0.57, 31, 275), 4859.25);
});

test('Reproduz ao cêntimo as duas proformas mensais de referência', () => {
  const S = app.estado();
  const precos = { DP14X045: 80, EP09X03: 106, H20X12: 72, HC: 18, HDT: 4, HDWW: 4, HLC: 6.09, HW150: 13, JB: 48, JJ: 48, PSJ: 18, ST4: 72, UL09: 26, UL1: 26, UL2: 38 };
  for (const [cod, p] of Object.entries(precos)) {
    if (!S.artigos.some(a => a.cod === cod)) S.artigos.push({ cod, cat: 'Andaime', medida: '', desc: 'Unistage Ledger 0900', precoSemana: p, peso: 3, reposicao: 780 });
    S.stock[A][cod] = 5000;
  }
  const q = { DP14X045: 1, EP09X03: 1, H20X12: 1, HC: 14, HDT: 275, HDWW: 266, HLC: 200, HW150: 53, JB: 60, JJ: 1, PSJ: 3, ST4: 2, UL09: 2, UL1: 415, UL2: 120 };
  const { f } = ciclo({ linhas: Object.entries(q).map(([cod, qtd]) => ({ cod, qtd, desc: 65 })), data: '2024-07-26' });
  const o = f.obraId, dev = (data, ls) => devolver(o, data, Object.entries(ls).map(([cod, qtd]) => ({ cod, qtd })));
  dev('2024-08-09', { HLC: 35, UL09: 2, UL1: 76, UL2: 15 });
  dev('2024-08-21', { JB: 44, UL1: 221, UL2: 54 });
  dev('2024-09-04', { JB: 5, UL1: 94, UL2: 51 });
  dev('2024-09-24', { JB: 5, ST4: 2, UL1: 7 });
  // Proforma 00028871 — 26/07/2024 a 25/08/2024
  let e = app.extratoObra(o, '2024-07-26', '2024-08-25');
  assert.deepEqual([e.bruto, e.desconto, e.aluguer, r2(e.aluguer * 0.16)], [90195.15, 58626.85, 31568.30, 5050.93]);
  // Proforma Z0004317 — 26/08/2024 a 25/09/2024
  e = app.extratoObra(o, '2024-08-26', '2024-09-25');
  assert.deepEqual([e.bruto, e.desconto, e.aluguer, r2(e.aluguer * 0.16)], [32031.54, 20820.50, 11211.04, 1793.77]);
  assert.equal(r2(e.aluguer + r2(e.aluguer * 0.16)), 13004.81);
  const jb = e.artigos.find(a => a.cod === 'JB');
  assert.deepEqual(simples(jb.linhas.map(l => [l.ref.startsWith('Saldo') ? 'BFWD' : 'RETURN', l.dias, l.saldo, l.valor])), [['BFWD', 10, 16, 1097.60], ['RETURN', 20, 11, 1509.20], ['RETURN', 1, 6, 41.16]]);
  const st4 = e.artigos.find(a => a.cod === 'ST4');
  assert.deepEqual(simples(st4.linhas.map(l => [l.dias, l.saldo, l.valor])), [[30, 2, 617.40], [0, 0, 0]]);
});

test('Um só armazém (Maputo): sem escolha de armazém', () => {
  const S = app.estado();
  assert.equal(S.armazens.length, 1);
  assert.equal(S.armazens[0].nome, 'Maputo');
  assert.equal(app.variosArmazens(), false);
  app.entrarComo('admin');
  assert.equal(app.armAtivo(), A);
});

test('Dados da empresa iguais aos das notas em papel', () => {
  const e = app.estado().empresa;
  assert.equal(e.nuit, '401007458');
  assert.match(e.morada, /Bairro do Aeroporto/);
  assert.match(e.contactos, /mozscaff@mozscaff\.co\.mz/);
});

test('Cotação em semanas: preço semanal × semanas; em dias: taxa diária × dias', () => {
  const s = app.calcCotacao({ unidade: 'semanas', n: 2, cobrarPeso: false, linhas: [{ cod: 'DP14X045', qtd: 10 }] });
  assert.equal(s.dias, 14);
  assert.equal(s.subtotal, 1600);
  const d = app.calcCotacao({ unidade: 'dias', n: 10, cobrarPeso: false, linhas: [{ cod: 'DP14X045', qtd: 10 }] });
  assert.equal(d.subtotal, 1143);   // 11,43 × 10 dias × 10 peças
});

test('Desconto por artigo, custo pelo peso e IVA de 16%', () => {
  const k = app.calcCotacao({ unidade: 'semanas', n: 1, cobrarPeso: true, linhas: [{ cod: 'HC', qtd: 10, desc: 10 }, { cod: 'JB', qtd: 10 }] });
  assert.equal(k.linhas[0].valor, 162);            // 180 − 10%
  assert.equal(k.linhas[1].valor, 480);
  assert.equal(k.descontos, 18);
  assert.equal(k.pesoTotal, 53);                   // 10 × 1 kg + 10 × 4,3 kg
  assert.equal(k.transporte, 79.5);
  assert.equal(k.base, 162 + 480 + 79.5);
  assert.equal(k.iva, r2(k.base * 0.16));
  assert.equal(k.total, r2(k.base + k.iva));
});

test('Linhas repetidas do mesmo artigo juntam-se; o desconto habitual do cliente preenche as linhas', () => {
  const c = app.criarCotacao({ clienteId: 'CL-0001', unidade: 'semanas', n: 1, data: '2026-12-01', armazemOrigem: A,
    linhas: [{ cod: 'HOB2500', qtd: 10 }, { cod: 'TD', qtd: 8 }, { cod: 'HOB2500', qtd: 70 }, { cod: 'TD', qtd: 1, desc: 0 }] });
  const hob = c.linhas.filter(l => l.cod === 'HOB2500');
  assert.equal(hob.length, 1);
  assert.equal(hob[0].qtd, 80);
  assert.equal(hob[0].desc, 10);                                 // Construtora Limpopo tem 10% de desconto habitual
  assert.deepEqual(simples(c.linhas.filter(l => l.cod === 'TD').map(l => [l.qtd, l.desc]).sort()), [[1, 0], [8, 10]]);
});

test('RF05 — cotação sem cadastro não cria cliente; ou ligada a um cliente registado', () => {
  const n = app.estado().clientes.length;
  const c = app.criarCotacao({ nome: 'Interessado', unidade: 'semanas', n: 1, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'JB', qtd: 1 }] });
  assert.equal(c.clienteId, null);
  assert.equal(app.estado().clientes.length, n);
  const c2 = app.criarCotacao({ clienteId: 'CL-0001', obraId: 'OB-0001', unidade: 'semanas', n: 1, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'JB', qtd: 1 }] });
  assert.equal(c2.nome, 'Construtora Limpopo, Lda');
  const r = app.aprovarCotacao(c2.id, {});
  assert.equal(r.cl.id, 'CL-0001');
  assert.equal(r.ob.id, 'OB-0001');
});

test('A cotação pode ser editada até ao pagamento', () => {
  const c = app.criarCotacao({ nome: 'X', unidade: 'semanas', n: 2, data: '2026-12-01', armazemOrigem: A, linhas: [{ cod: 'JB', qtd: 5 }] });
  app.editarCotacao(c.id, { unidade: 'dias', n: 10, linhas: [{ cod: 'JB', qtd: 8, desc: 5 }], nome: 'X Lda' });
  assert.equal(c.unidade, 'dias');
  assert.equal(c.linhas[0].qtd, 8);
  assert.equal(c.nome, 'X Lda');
  assert.ok(c.editadaEm);
  const { c: paga } = ciclo({ entregar: false });
  assert.throws(() => app.editarCotacao(paga.id, { unidade: 'semanas', n: 1, linhas: [{ cod: 'JB', qtd: 1 }] }), /antes do pagamento/);
});

test('Pagamento: fatura com IVA, igual ao total da cotação, e senha do armazém', () => {
  const c = app.criarCotacao({ nome: 'P', unidade: 'semanas', n: 2, data: '2026-12-01', armazemOrigem: A, cobrarPeso: true, linhas: [{ cod: 'EP09X03', qtd: 10, desc: 5 }] });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'P', contactos: '84' }, novaObra: { nome: 'O', local: 'M' } });
  const total = app.totalCot(c);
  const f = app.registarPagamento(c.id, { metodo: 'Numerário', quando: '2026-12-01T10:00' });
  assert.equal(app.totalFat(f), total);
  assert.equal(f.iva, 16);
  assert.match(f.senha, /^MP-\d{3}$/);
  assert.equal(app.estadoPag(f), 'Paga');
});

test('Fatura do período: dias reais menos o adiantamento pago no balcão', () => {
  const { f } = ciclo({ unidade: 'semanas', n: 1, data: '2026-12-01' });   // paga 800 MT (1 semana × 10 peças)
  const p = app.periodoDe('2026-12-10');   // 26/11 a 25/12
  assert.throws(() => app.processarPeriodo(p, '2026-12-20T08:00'), /só termina/);
  const minha = app.processarPeriodo(p, '2026-12-26T08:00').find(x => x.obraId === f.obraId);
  // 01/12 a 25/12 = 25 dias × 11,43 × 10 = 2857,50 − adiantamento 800
  assert.equal(minha.extrato.bruto, 2857.5);
  assert.equal(minha.adiantamento, 800);
  assert.equal(app.baseFat(minha), 2057.5);
  assert.equal(app.totalFat(minha), r2(2057.5 + 329.2));
  assert.equal(app.estadoPag(minha), 'Por pagar');
  assert.equal(app.faturadoAteObra(f.obraId), '2026-12-25');
  assert.throws(() => app.processarPeriodo(p, '2026-12-27T08:00'), /já foi processado/);
  assert.throws(() => devolver(f.obraId, '2026-12-20', [{ cod: 'DP14X045', qtd: 10 }]), /já foram faturados/);
  // devolve tudo a 30/12 e fecha a conta: 26 a 30/12 = 5 dias (conta o dia de devolução)
  devolver(f.obraId, '2026-12-30', [{ cod: 'DP14X045', qtd: 10 }]);
  const fecho = app.fecharConta(f.obraId, '2026-12-30T16:00');
  assert.equal(fecho.tipo, 'Fecho de conta');
  assert.equal(app.baseFat(fecho), 571.5);
  app.pagarFatura(minha.num, { metodo: 'Transferência bancária', quando: '2026-12-28T10:00' });
  assert.equal(app.estadoPag(minha), 'Paga');
});

test('Fecho de conta: devolução antes do fim do adiantamento fica a crédito do cliente', () => {
  const { f } = ciclo({ unidade: 'semanas', n: 2, data: '2026-12-01' });   // paga 1600 MT
  assert.throws(() => app.fecharConta(f.obraId, '2026-12-03T10:00'), /ainda tem material/);
  devolver(f.obraId, '2026-12-05', [{ cod: 'DP14X045', qtd: 10 }]);
  const fecho = app.fecharConta(f.obraId, '2026-12-05T16:00');
  assert.equal(fecho.extrato.bruto, 571.5);           // 01 a 05/12 = 5 dias
  assert.equal(app.baseFat(fecho), 571.5 - 1600);
  assert.equal(app.estadoPag(fecho), 'Crédito');
  assert.equal(app.adiantamentoDisponivel(f.obraId), 0);
  assert.throws(() => app.fecharConta(f.obraId, '2026-12-06T10:00'), /Não há dias/);
});

test('Devolução no próprio dia do levantamento conta 1 dia', () => {
  const { f } = ciclo({ data: '2026-12-01' });
  devolver(f.obraId, '2026-12-01', [{ cod: 'DP14X045', qtd: 10 }]);
  assert.equal(app.extratoObra(f.obraId, '2026-11-26', '2026-12-25').bruto, 114.3);
});

test('Peças em falta: cobradas ao custo de reposição; danificadas pelo valor acordado', () => {
  const { f } = ciclo({ linhas: [{ cod: 'HC', qtd: 10 }], data: '2026-12-01' });
  const { g, f: pd } = devolver(f.obraId, '2026-12-04', [{ cod: 'HC', qtd: 8, danif: 1, perd: 2 }], { danos: 150 });
  assert.equal(pd.tipo, 'Perdas e danos');
  assert.equal(app.baseFat(pd), 2 * 289 + 150);
  assert.equal(g.restoEmUso, false);
  assert.equal(app.saldoObra(f.obraId).HC, undefined);
});

test('Notas continuam a numeração dos blocos em papel', () => {
  assert.equal(app.estadoVazio().seq.NE, 759);
  assert.equal(app.estadoVazio().seq.ND, 744);
  const S = app.estado();
  assert.ok(S.guias.some(g => g.num === 'NE-000760'));
  assert.ok(S.guias.some(g => g.num === 'ND-00745'));
  const { f } = ciclo();
  assert.match(f.guia, /^NE-\d{6}$/);
});

test('Período de faturação: dia 26 de um mês a 25 do seguinte', () => {
  assert.deepEqual([app.periodoDe('2026-12-03').ini, app.periodoDe('2026-12-03').fim], ['2026-11-26', '2026-12-25']);
  assert.deepEqual([app.periodoDe('2026-12-26').ini, app.periodoDe('2026-12-26').fim], ['2026-12-26', '2027-01-25']);
  assert.deepEqual([app.periodoDe('2026-01-10').ini, app.periodoDe('2026-01-10').fim], ['2025-12-26', '2026-01-25']);
  assert.equal(app.periodoDe('2026-12-25').fim, '2026-12-25');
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

test('Clientes: ID próprio, desconto habitual e histórico quando o nome muda', () => {
  const c = app.criarCliente({ tipo: 'Particular', nome: 'Ana', contactos: '84', desconto: 12 });
  assert.match(c.id, /^CL-\d{4}$/);
  assert.equal(c.desconto, 12);
  app.editarCliente(c.id, { tipo: 'Particular', nome: 'Ana Maria', contactos: '84', desconto: 15 }, { quando: '2026-12-01T10:00', por: 'X' });
  assert.equal(c.nome, 'Ana Maria');
  assert.equal(c.desconto, 15);
  assert.equal(c.historico[0].de, 'Ana');
});

test('Perfis: todos registam clientes; só o administrador altera preços', () => {
  for (const u of ['admin', 'balcao', 'apontador']) { app.entrarComo(u); assert.ok(app.pode('cliente'), u); }
  app.entrarComo('balcao'); assert.ok(!app.pode('artigo'));
  app.entrarComo('apontador'); assert.ok(!app.pode('artigo'));
  app.entrarComo('admin'); assert.ok(app.pode('artigo'));
});

test('Notas guardam a descrição de cada peça', () => {
  const { f } = ciclo({ entregar: false });
  const g = app.entregarMaterial(f.num, { ...T, data: '2026-12-01', notas: { DP14X045: 'peças novas' }, obs: 'conferido' });
  assert.equal(g.linhas[0].nota, 'peças novas');
  assert.equal(g.obs, 'conferido');
  assert.equal(g.restoEmUso, true);
});

test('Dados de exemplo coerentes', () => {
  const S = app.estado();
  for (const e of ['Pendente', 'Aprovada', 'Paga', 'Levantada', 'Rejeitada']) assert.ok(S.cotacoes.some(c => c.estado === e), e);
  for (const t of ['Aluguer', 'Período', 'Fecho de conta', 'Perdas e danos']) assert.ok(S.faturas.some(f => f.tipo === t), t);
  assert.ok(S.faturas.some(f => app.estadoPag(f) === 'Por pagar'));
  assert.ok(S.faturas.some(f => app.estadoPag(f) === 'Crédito'));
  for (const a of S.artigos) assert.ok(app.disponivel(A, a.cod) >= 0, a.cod);
  // a nota com linhas repetidas no papel sai com uma linha por artigo
  const g = S.guias.find(x => x.linhas.some(l => l.cod === 'TD'));
  assert.equal(g.linhas.filter(l => l.cod === 'HOB2500').length, 1);
});

test('Todas as telas e documentos abrem sem erros', () => {
  const S = app.estado();
  for (const u of ['admin', 'balcao', 'apontador']) {
    app.entrarComo(u);
    for (const v of ['vPainel', 'vCotacoes', 'vClientes', 'vFaturas', 'vPeriodo', 'vRelatorios', 'vFila', 'vChamada', 'vGuias', 'vStock', 'vConfig']) assert.ok(app[v]().length > 100, `${u} ${v}`);
    for (const o of S.obras) assert.ok(app.vObra(o.id).length > 100);
  }
  for (const f of S.faturas) assert.ok(app.docFatura(f).includes(f.num));
  for (const g of S.guias) assert.ok(app.docGuia(g, 'ORIGINAL').includes(g.num.split('-')[1]));
  for (const c of S.cotacoes) assert.ok(app.docProforma(c).length > 100);
  for (const c of S.clientes) app.imprimirInventarioCliente(c.id);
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
