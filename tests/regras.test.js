// Testes das regras de negócio do protótipo (versão 2: vários armazéns, Balcão e Armazém).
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
  const corpo = elementoFalso();
  const contexto = {
    console, setTimeout, clearTimeout,
    document: {
      querySelector: () => elementoFalso(), querySelectorAll: () => [], addEventListener() {},
      createElement: () => elementoFalso(), body: corpo, documentElement: elementoFalso()
    },
    window: { addEventListener() {} },
    location: { hash: '', pathname: '/' },
    history: { replaceState() {} },
    localStorage: { getItem: k => (k in memoria ? memoria[k] : null), setItem: (k, v) => { memoria[k] = String(v); } }
  };
  vm.createContext(contexto);
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  vm.runInContext(codigo + `
    ;this.__api = {
      estado: () => S, entrarComo: u => { S.sessao = u; },
      diasCobrados, dadosExemplo, criarCotacao, aprovarCotacao, rejeitarCotacao, registarPagamento,
      chamarCliente, naoCompareceu, entregarMaterial, registarDevolucao,
      saldoObra, alugado, noArmazem, reservado, disponivel, stockTotal, totalFat, totalCot, pendentes,
      passosTutorial, armAtivo, artigo, cotacao, fatura
    };`, contexto, { filename: 'app.js' });
  return contexto.__api;
}

const app = carregarApp();
beforeEach(() => { app.dadosExemplo(); });

// Faz uma cotação nova até ao pagamento
function cotacaoPaga({ origem = 'AR-MAC', levantamento, linhas = [{ cod: 'PR-200', qtd: 10 }], dias = 10, data = '2026-12-01' } = {}) {
  const c = app.criarCotacao({ nome: 'Cliente Teste', local: 'Maputo', dias, data, linhas, armazemOrigem: origem, armazemLevantamento: levantamento });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'Cliente Teste', contactos: '84' }, novaObra: { nome: 'Obra Teste', local: 'Maputo' } });
  const f = app.registarPagamento(c.id, { metodo: 'M-Pesa', ref: 'X1', quando: `${data}T09:00` });
  return { c, f };
}
const transporte = { matricula: 'AAA 000 MC', motorista: 'Motorista', apontador: 'Apontador' };

test('RF20 — não conta o dia de levantamento nem o de devolução', () => {
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-05'), 3);
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-02'), 0);
  assert.equal(app.diasCobrados('2026-11-01', '2026-11-01'), 0);
  assert.equal(app.diasCobrados('2026-01-30', '2026-03-02'), 30);
});

test('Cada armazém tem o seu stock e o total soma todos os armazéns', () => {
  const S = app.estado();
  for (const a of S.artigos) {
    const soma = S.armazens.reduce((s, x) => s + app.stockTotal(x.id, a.cod), 0);
    assert.equal(app.stockTotal(null, a.cod), soma, a.cod);
    for (const x of S.armazens) {
      assert.equal(app.noArmazem(x.id, a.cod) + app.alugado(x.id, a.cod), app.stockTotal(x.id, a.cod), `${x.id} ${a.cod}`);
      assert.ok(app.disponivel(x.id, a.cod) >= 0, `${x.id} ${a.cod}`);
    }
  }
});

test('RF05 — a cotação não cria cliente; levantamento por omissão no armazém da cotação', () => {
  const n = app.estado().clientes.length;
  const c = app.criarCotacao({ nome: 'Interessado', local: 'Matola', dias: 5, data: '2026-12-01', armazemOrigem: 'AR-MAT', linhas: [{ cod: 'PR-200', qtd: 4 }] });
  assert.equal(c.estado, 'Pendente');
  assert.equal(c.armazemLevantamento, 'AR-MAT');
  assert.equal(app.estado().clientes.length, n);
  assert.equal(app.totalCot(c), 4 * 15 * 5);
});

test('A cotação pode ser levantada noutro armazém', () => {
  const c = app.criarCotacao({ nome: 'X', dias: 5, data: '2026-12-01', armazemOrigem: 'AR-MAT', armazemLevantamento: 'AR-XAI', linhas: [{ cod: 'TR-100', qtd: 4 }] });
  assert.equal(c.armazemOrigem, 'AR-MAT');
  assert.equal(c.armazemLevantamento, 'AR-XAI');
});

test('RF06 — aprovar converte o interessado em cliente com obra', () => {
  const c = app.criarCotacao({ nome: 'Nova Lda', dias: 5, data: '2026-12-01', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'PR-200', qtd: 1 }] });
  const n = app.estado().clientes.length;
  const r = app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Empresa', nome: 'Nova Lda', nuit: '400111222', contactos: '84' }, novaObra: { nome: 'Obra', local: 'Maputo' } });
  assert.equal(app.estado().clientes.length, n + 1);
  assert.equal(r.c.estado, 'Aprovada');
  assert.equal(r.ob.clienteId, r.cl.id);
  assert.throws(() => app.aprovarCotacao(app.criarCotacao({ nome: 'Y', dias: 1, data: '2026-12-01', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'PR-200', qtd: 1 }] }).id,
    { novoCliente: { tipo: 'Empresa', nome: 'Y', nuit: '12' }, novaObra: { nome: 'O' } }), /NUIT/);
});

test('Não se paga uma cotação que não foi aprovada', () => {
  const c = app.criarCotacao({ nome: 'Z', dias: 5, data: '2026-12-01', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'PR-200', qtd: 1 }] });
  assert.throws(() => app.registarPagamento(c.id, { metodo: 'Numerário', quando: '2026-12-01T10:00' }), /aprovadas/);
});

test('Pagamento: a cotação passa a fatura, recebe senha do armazém e reserva o material', () => {
  const antes = app.disponivel('AR-MAC', 'PR-200');
  const { c, f } = cotacaoPaga({ linhas: [{ cod: 'PR-200', qtd: 10 }] });
  assert.equal(c.estado, 'Paga');
  assert.equal(c.faturaNum, f.num);
  assert.equal(f.armazemId, 'AR-MAC');
  assert.match(f.senha, /^MC-\d{3}$/);
  assert.equal(f.estadoLev, 'Aguarda');
  assert.equal(app.totalFat(f), 10 * 10 * 15);
  assert.equal(app.disponivel('AR-MAC', 'PR-200'), antes - 10);      // reservado
  assert.ok(app.pendentes('AR-MAC').some(x => x.num === f.num));
  assert.ok(!app.pendentes('AR-MAT').some(x => x.num === f.num));
});

test('As senhas são numeradas por armazém e por dia', () => {
  const a = cotacaoPaga({ origem: 'AR-XAI', data: '2026-12-10' }).f;
  const b = cotacaoPaga({ origem: 'AR-XAI', data: '2026-12-10' }).f;
  const c = cotacaoPaga({ origem: 'AR-MAT', data: '2026-12-10' }).f;
  assert.equal(a.senha, 'XX-001');
  assert.equal(b.senha, 'XX-002');
  assert.equal(c.senha, 'MT-001');
});

test('Não deixa pagar se o armazém de levantamento não tiver material disponível', () => {
  const c = app.criarCotacao({ nome: 'Grande', dias: 5, data: '2026-12-01', armazemOrigem: 'AR-XAI', linhas: [{ cod: 'CH-120', qtd: 5 }] });
  app.aprovarCotacao(c.id, { novoCliente: { tipo: 'Particular', nome: 'Grande', contactos: '84' }, novaObra: { nome: 'O', local: 'Gaza' } });
  assert.throws(() => app.registarPagamento(c.id, { metodo: 'Numerário', quando: '2026-12-01T10:00' }), /Xai-Xai só tem 0/);
  // Escolhendo outro armazém, o pagamento passa
  const f = app.registarPagamento(c.id, { metodo: 'Numerário', quando: '2026-12-01T10:00', armazemLevantamento: 'AR-MAT' });
  assert.equal(f.armazemId, 'AR-MAT');
  assert.equal(app.cotacao(c.id).armazemLevantamento, 'AR-MAT');
});

test('Armazém: chamar, não compareceu e entregar', () => {
  const { c, f } = cotacaoPaga();
  app.chamarCliente(f.num, '2026-12-01T09:30');
  assert.equal(f.estadoLev, 'Chamado');
  assert.equal(app.estado().chamadas[0].fatura, f.num);
  app.naoCompareceu(f.num);
  assert.equal(f.estadoLev, 'Aguarda');
  const antesFis = app.noArmazem('AR-MAC', 'PR-200');
  const g = app.entregarMaterial(f.num, { ...transporte, data: '2026-12-01' });
  assert.equal(g.armazemId, 'AR-MAC');
  assert.equal(f.estadoLev, 'Levantado');
  assert.equal(app.cotacao(c.id).estado, 'Levantada');
  assert.equal(app.noArmazem('AR-MAC', 'PR-200'), antesFis - 10);
  assert.equal(app.saldoObra(f.obraId)['PR-200'], 10);
  assert.throws(() => app.entregarMaterial(f.num, { ...transporte, data: '2026-12-01' }), /já foi levantado/);
});

test('RF13/RF16/RF21 — devolução reduz o saldo e faz o acerto pelos dias reais, lote a lote', () => {
  const { f } = cotacaoPaga({ linhas: [{ cod: 'TR-100', qtd: 10 }], dias: 5, data: '2026-12-01' });
  app.entregarMaterial(f.num, { ...transporte, data: '2026-12-01' });
  const { f: f2 } = cotacaoPaga({ linhas: [{ cod: 'TR-100', qtd: 10 }], dias: 5, data: '2026-12-05' });
  // a segunda cotação cria outra obra; para testar lotes na mesma obra, entregamos e devolvemos cada uma
  app.entregarMaterial(f2.num, { ...transporte, data: '2026-12-05' });
  // 01/12 → 12/12 = 10 dias reais, faturados 5 → +5 dias × 10 × 8 MT
  const { f: acerto } = app.registarDevolucao({ ...transporte, obraId: f.obraId, armazemId: 'AR-MAC', data: '2026-12-12', linhas: [{ cod: 'TR-100', qtd: 10 }] });
  assert.equal(app.totalFat(acerto), 10 * 5 * 8);
  assert.equal(app.saldoObra(f.obraId)['TR-100'], undefined);
  // devolução antecipada: 05/12 → 08/12 = 2 dias reais, faturados 5 → −3 dias
  const { f: acerto2 } = app.registarDevolucao({ ...transporte, obraId: f2.obraId, armazemId: 'AR-MAC', data: '2026-12-08', linhas: [{ cod: 'TR-100', qtd: 10 }] });
  assert.equal(app.totalFat(acerto2), 10 * -3 * 8);
});

test('Material devolvido noutro armazém passa a pertencer a esse armazém', () => {
  const { f } = cotacaoPaga({ origem: 'AR-MAC', linhas: [{ cod: 'PR-250', qtd: 10 }], dias: 5 });
  app.entregarMaterial(f.num, { ...transporte, data: '2026-12-01' });
  const mac = app.stockTotal('AR-MAC', 'PR-250'), mat = app.stockTotal('AR-MAT', 'PR-250'), total = app.stockTotal(null, 'PR-250');
  app.registarDevolucao({ ...transporte, obraId: f.obraId, armazemId: 'AR-MAT', data: '2026-12-07', linhas: [{ cod: 'PR-250', qtd: 10 }] });
  assert.equal(app.stockTotal('AR-MAC', 'PR-250'), mac - 10);
  assert.equal(app.stockTotal('AR-MAT', 'PR-250'), mat + 10);
  assert.equal(app.stockTotal(null, 'PR-250'), total);
});

test('RF26/RF27 — perdas saem do stock e danos são faturados pelo valor acordado', () => {
  const { f } = cotacaoPaga({ linhas: [{ cod: 'CH-150', qtd: 20 }], dias: 5 });
  app.entregarMaterial(f.num, { ...transporte, data: '2026-12-01' });
  const total = app.stockTotal('AR-MAC', 'CH-150');
  const { f: acerto } = app.registarDevolucao({ ...transporte, obraId: f.obraId, armazemId: 'AR-MAC', data: '2026-12-07', linhas: [{ cod: 'CH-150', qtd: 17, danif: 2, perd: 3 }], danos: 2500 });
  assert.equal(app.stockTotal('AR-MAC', 'CH-150'), total - 3);
  assert.equal(app.saldoObra(f.obraId)['CH-150'], undefined);
  assert.ok(acerto.linhas.some(l => l.valor === 2500 && /Danos/.test(l.desc)));
});

test('Não aceita devolver mais do que a obra tem', () => {
  assert.throws(() => app.registarDevolucao({ obraId: 'OB-0001', armazemId: 'AR-MAC', data: '2026-12-01', linhas: [{ cod: 'CH-150', qtd: 61 }] }), /só tem 60/);
});

test('Dados de exemplo: há clientes na fila do armazém e cotações em todas as etapas', () => {
  const S = app.estado();
  for (const e of ['Pendente', 'Aprovada', 'Paga', 'Levantada', 'Rejeitada']) assert.ok(S.cotacoes.some(c => c.estado === e), e);
  assert.ok(app.pendentes('AR-MAC').length >= 2);
  // uma cotação feita na Matola para levantar na Machava
  assert.ok(app.pendentes('AR-MAC').some(f => f.armazemOrigem === 'AR-MAT'));
});

test('Utilizadores do balcão e apontadores trabalham só no seu armazém', () => {
  app.entrarComo('apontador.matola');
  assert.equal(app.armAtivo(), 'AR-MAT');
  app.entrarComo('balcao');
  assert.equal(app.armAtivo(), 'AR-MAC');
  app.entrarComo('admin');
  assert.equal(app.armAtivo(), null);   // todos os armazéns
});

test('Tutorial mostra só as telas de cada perfil', () => {
  app.entrarComo('apontador');
  let t = app.passosTutorial().map(p => p.titulo);
  assert.ok(t.includes('Armazém: Fila de levantamento'));
  assert.ok(!t.includes('Balcão: Cotações'));
  app.entrarComo('balcao');
  t = app.passosTutorial().map(p => p.titulo);
  assert.ok(t.includes('Balcão: Cotações'));
  assert.ok(!t.includes('Armazém: Fila de levantamento'));
});
