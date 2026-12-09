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
      chamarCliente, entregarMaterial, registarDevolucao, criarGuia, confirmarGuia, editarGuia, anularGuia, guia, motor,
      criarCliente, editarCliente, ajustarStock,
      calcCotacao, totalCot, baseFat, ivaFat, totalFat, estadoPag, saldoObra, disponivel, stockTotal, noArmazem, danificado, alugado,
      periodoDe, periodosAte, calcFaturaObra, emitirFaturaObra, obrasAFaturar, processarPeriodo, processarAutomatico,
      passosTutorial, armAtivo, cotacao, fatura, cliente, obra, variosArmazens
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

test('Entrega da fila: rascunho não conta; confirmada sai do stock e da fila', () => {
  const { f } = ciclo({ entregar: false, linhas: [{ cod: 'PR-200', qtd: 10 }] });
  const bom = app.noArmazem(A, 'PR-200');
  const g = app.entregarMaterial(f.num, { ...T, data: '2026-12-01' }, { rascunho: true });
  assert.equal(g.estado, 'Rascunho');
  assert.equal(app.noArmazem(A, 'PR-200'), bom);
  assert.equal(f.estadoLev, 'Aguarda');
  app.confirmarGuia(g.num, { por: 'X' });
  assert.equal(app.noArmazem(A, 'PR-200'), bom - 10);
  assert.equal(f.estadoLev, 'Levantado');
  assert.equal(app.saldoObra(f.obraId)['PR-200'], 10);
  assert.ok(g.contrato, 'a guia fica ligada ao contrato');
});

test('Devolução parcial: o saldo baixa e só o material recebido entra no armazém, bom e danificado à parte', () => {
  const { f } = ciclo({ linhas: [{ cod: 'TR-100', qtd: 20 }] });
  const bom = app.noArmazem(A, 'TR-100'), dan = app.danificado(A, 'TR-100');
  app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-05', linhas: [{ cod: 'TR-100', qtd: 8, danif: 3, perd: 2, descricao: '3 tortas' }] });
  assert.equal(app.saldoObra(f.obraId)['TR-100'], 10);       // 20 − 8 − 2 perdidas
  assert.equal(app.noArmazem(A, 'TR-100'), bom + 5);          // 8 recebidas − 3 danificadas
  assert.equal(app.danificado(A, 'TR-100'), dan + 3);
});

test('Devolução acima do saldo é aceite: o saldo fica negativo', () => {
  const { f } = ciclo({ linhas: [{ cod: 'PR-250', qtd: 10 }] });
  const bom = app.noArmazem(A, 'PR-250');
  const g = app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-05', linhas: [{ cod: 'PR-250', qtd: 13 }] });
  assert.equal(g.estado, 'Confirmada');
  assert.equal(app.saldoObra(f.obraId)['PR-250'], -3);
  assert.equal(app.noArmazem(A, 'PR-250'), bom + 13);
  assert.ok(app.motor().excessos.some(x => x.guia === g.num && x.qtd === 3));
});

test('Correcção de uma guia confirmada: exige motivo, guarda a versão anterior e recalcula os saldos', () => {
  const { f } = ciclo({ linhas: [{ cod: 'CH-150', qtd: 10 }] });
  const g = app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-05', linhas: [{ cod: 'CH-150', qtd: 4 }] });
  assert.throws(() => app.editarGuia(g.num, { linhas: [{ cod: 'CH-150', qtd: 6 }] }), /motivo/);
  app.editarGuia(g.num, { linhas: [{ cod: 'CH-150', qtd: 6, descricao: 'recontado' }] }, { motivo: 'Contagem revista', por: 'Rui' });
  assert.equal(g.versoes.length, 1);
  assert.equal(g.versoes[0].antes.linhas[0].qtd, 4);
  assert.equal(app.saldoObra(f.obraId)['CH-150'], 4);
  app.anularGuia(g.num, { motivo: 'Lançada por engano' });
  assert.equal(g.estado, 'Anulada');
  assert.equal(app.saldoObra(f.obraId)['CH-150'], 10);       // deixa de contar, mas o registo fica
  assert.ok(app.guia(g.num));
});

test('Guia histórica: número e data do livro, marcada como histórica, entra nos saldos', () => {
  const c = app.criarCliente({ tipo: 'Particular', nome: 'Antigo', contactos: '84' });
  const o = app.estado().obras[0];
  const g = app.criarGuia({ tipo: 'Entrega', historico: true, numOriginal: 'L-0500', obraId: o.id, armazemId: A, data: '2026-06-10', linhas: [{ cod: 'BR-FIX', qtd: 50 }] });
  assert.equal(g.num, 'L-0500');
  assert.equal(g.historico, true);
  assert.equal(g.data, '2026-06-10');
  assert.throws(() => app.criarGuia({ tipo: 'Entrega', historico: true, numOriginal: 'L-0500', obraId: o.id, armazemId: A, data: '2026-06-11', linhas: [{ cod: 'BR-FIX', qtd: 1 }] }), /Já existe/);
  assert.ok(c);
});

test('Ciclo de faturação: mês civil por omissão, 26 a 25 como opção', () => {
  const S = app.estado();
  assert.equal(S.config.ciclo, 'mes');
  assert.deepEqual([app.periodoDe('2026-12-09').ini, app.periodoDe('2026-12-09').fim], ['2026-12-01', '2026-12-31']);
  assert.equal(app.periodoDe('2027-02-10').fim, '2027-02-28');
  S.config.ciclo = '26-25';
  assert.deepEqual([app.periodoDe('2026-12-03').ini, app.periodoDe('2026-12-03').fim], ['2026-11-26', '2026-12-25']);
  assert.deepEqual([app.periodoDe('2026-12-26').ini, app.periodoDe('2026-12-26').fim], ['2026-12-26', '2027-01-25']);
  S.config.ciclo = 'mes';
});

test('Faturação por obra: dias em obra, devoluções parciais e dias já pagos na cotação', () => {
  // 10 TR-100 pagos 1 semana: dias 02 a 08/12 já pagos
  const { f } = ciclo({ linhas: [{ cod: 'TR-100', qtd: 10 }], unidade: 'semanas', n: 1, data: '2026-12-01' });
  app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-12', linhas: [{ cod: 'TR-100', qtd: 4 }] });
  const k = app.calcFaturaObra(f.obraId, '2026-12-31');
  // 4 devolvidas a 12/12: dias 09, 10, 11 = 3; 6 em obra: 09 a 31/12 = 23 dias; 8 MT/dia
  assert.equal(k.base, 4 * 3 * 8 + 6 * 23 * 8);
  const ft = app.emitirFaturaObra(f.obraId, '2026-12-31', { quando: '2027-01-01T08:00', origem: 'Processamento' });
  assert.deepEqual({ ...ft.cobrado }, { de: '2026-12-02', ate: '2026-12-31' });
  assert.equal(app.obra(f.obraId).faturadoAte, '2026-12-31');
  // não fatura duas vezes a mesma obra e período
  assert.throws(() => app.emitirFaturaObra(f.obraId, '2026-12-31', {}), /já está faturada/);
});

test('Devolução antes do fim dos dias pagos dá crédito na fatura seguinte', () => {
  const { f } = ciclo({ linhas: [{ cod: 'TR-100', qtd: 10 }], unidade: 'semanas', n: 1, data: '2026-12-01' });
  app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-05', linhas: [{ cod: 'TR-100', qtd: 10 }] });
  const k = app.calcFaturaObra(f.obraId, '2026-12-31');
  assert.equal(k.base, 10 * -4 * 8);    // usados 02 a 04/12; pagos até 08/12
});

test('Processamento do período: uma fatura por obra; fatura individual antes; sem duplicados', () => {
  const { f: a } = ciclo({ linhas: [{ cod: 'PR-200', qtd: 10 }], unidade: 'dias', n: 1, data: '2026-12-01' });
  const { f: b } = ciclo({ linhas: [{ cod: 'PR-200', qtd: 5 }], unidade: 'dias', n: 1, data: '2026-12-01' });
  const ind = app.emitirFaturaObra(b.obraId, '2026-12-15', { origem: 'Individual' });
  assert.equal(ind.origem, 'Individual');
  const p = app.periodoDe('2026-12-10');
  assert.throws(() => app.processarPeriodo(p, '2026-12-20T08:00'), /só termina/);
  const fs = app.processarPeriodo(p, '2027-01-02T08:00');
  const fa = fs.find(x => x.obraId === a.obraId), fb = fs.find(x => x.obraId === b.obraId);
  assert.equal(app.baseFat(fa), 10 * 29 * 15);             // 03 a 31/12
  assert.deepEqual({ ...fb.cobrado }, { de: '2026-12-16', ate: '2026-12-31' });
  assert.equal(new Set(fs.map(x => x.obraId)).size, fs.length);
  assert.equal(app.obrasAFaturar(p.fim).length, 0);
  assert.throws(() => app.processarPeriodo(p, '2027-01-03T08:00'), /já foi processado/);
});

test('Processamento automático no fim do período', () => {
  const r = app.processarAutomatico('2027-01-05T08:00');
  assert.equal(r.length, 1);
  assert.equal(r[0].p.fim, '2026-12-31');
  assert.ok(r[0].fs.length >= 1);
  assert.equal(app.processarAutomatico('2027-01-06T08:00').length, 0);
  app.estado().config.autoProcessar = false;
  assert.equal(app.processarAutomatico('2027-03-10T08:00').length, 0);
});

test('Danos acordados na devolução geram uma fatura própria', () => {
  const { f } = ciclo({ linhas: [{ cod: 'CH-150', qtd: 5 }] });
  const g = app.registarDevolucao({ obraId: f.obraId, armazemId: A, data: '2026-12-05', danos: 900, linhas: [{ cod: 'CH-150', qtd: 5, danif: 1 }] });
  const fd = app.fatura(g.faturaDanos);
  assert.equal(fd.tipo, 'Danos e perdas');
  assert.equal(app.baseFat(fd), 900);
});

test('Acerto de stock com motivo (reparação de danificadas)', () => {
  const bom = app.noArmazem(A, 'TR-100'), dan = app.danificado(A, 'TR-100');
  assert.throws(() => app.ajustarStock(A, 'TR-100', { bom: 2, danif: -2 }), /motivo/);
  app.ajustarStock(A, 'TR-100', { bom: 2, danif: -2, motivo: 'Reparadas' });
  assert.equal(app.noArmazem(A, 'TR-100'), bom + 2);
  assert.equal(app.danificado(A, 'TR-100'), dan - 2);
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

test('Dados de exemplo coerentes e demonstráveis', () => {
  const S = app.estado();
  for (const e of ['Pendente', 'Aprovada', 'Paga', 'Levantada', 'Rejeitada']) assert.ok(S.cotacoes.some(c => c.estado === e), e);
  assert.ok(S.guias.some(g => g.historico), 'guia do livro');
  assert.ok(S.guias.some(g => g.estado === 'Rascunho'), 'guia em rascunho');
  assert.ok(S.guias.some(g => g.versoes.length), 'guia corrigida');
  assert.ok(S.obras.some(o => Object.values(app.saldoObra(o.id)).some(v => v < 0)), 'saldo negativo');
  assert.ok(S.faturas.some(f => f.tipo === 'Mensal' && f.cobrado), 'fatura por obra');
  for (const a of S.artigos) assert.ok(app.noArmazem(A, a.cod) >= 0, a.cod);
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
