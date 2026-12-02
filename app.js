/* =========================================================
   Protótipo — Sistema de Gestão de Aluguer de Andaimes e Cofragem
   Versão 2: vários armazéns, Balcão e Armazém separados.

   Fluxo (como numa ferragem):
   BALCÃO   Cotação → Aprovação (interessado passa a cliente)
            → Proforma → Pagamento → Fatura + senha de levantamento
   ARMAZÉM  Fila de levantamento → Chamada do cliente
            → Entrega do material (guia) → Devolução (acerto, danos, perdas)

   Os dados ficam no navegador (localStorage).
   ========================================================= */

const KEY = 'andaimes-prototipo-v2';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mt = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MT';
const nf = n => Number(n).toLocaleString('pt-PT');
const dt = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const hora = iso => iso && iso.length > 10 ? iso.slice(11, 16) : '';
const pad = (n, l = 4) => String(n).padStart(l, '0');
const utc = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
/* RF20 — não se contam o dia de levantamento nem o de devolução */
const diasCobrados = (lev, dev) => Math.max(0, diasEntre(lev, dev) - 1);
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`; };
const agora = () => { const d = new Date(); return `${hoje()}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`; };

let S;   // estado da aplicação
let M;   // estado do formulário aberto no modal

/* ---------------- Persistência ---------------- */
function guardar() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* sem armazenamento: continua em memória */ } }
function carregar() {
  try { const raw = localStorage.getItem(KEY); if (raw) { S = JSON.parse(raw); return; } } catch (e) {}
  S = dadosExemplo();
  guardar();
}

const NOME_PERFIL = { admin: 'Administrador', balcao: 'Balcão', apontador: 'Apontador' };
const DESC_PERFIL = {
  admin: 'Acesso total, em todos os armazéns.',
  balcao: 'Funcionário do balcão: cotações, pagamentos, faturas e relatórios do seu armazém.',
  apontador: 'Trabalha no armazém: chama os clientes, entrega o material e regista as devoluções.'
};
const METODOS = ['Numerário', 'M-Pesa', 'e-Mola', 'POS / cartão', 'Transferência bancária'];

function estadoVazio() {
  return {
    versao: 2,
    empresa: { nome: 'Ferragem, Lda', nuit: '400987654', morada: 'Av. de Moçambique, 1234, Maputo', contactos: '+258 84 000 0000 · geral@ferragem.co.mz' },
    diasPrevPadrao: 30,
    armazens: [
      { id: 'AR-MAC', sigla: 'MC', nome: 'Armazém da Machava', local: 'Maputo — Machava, Av. de Moçambique km 9', contactos: '+258 84 000 0001' },
      { id: 'AR-MAT', sigla: 'MT', nome: 'Armazém da Matola', local: 'Matola — Av. União Africana, 320', contactos: '+258 84 000 0002' },
      { id: 'AR-XAI', sigla: 'XX', nome: 'Armazém de Xai-Xai', local: 'Gaza — Xai-Xai, Bairro 5', contactos: '+258 84 000 0003' }
    ],
    artigos: [
      { cod: 'PR-200', cat: 'Prumo', medida: '2,00 m', desc: 'Prumo metálico regulável 2,00 m', preco: 15 },
      { cod: 'PR-250', cat: 'Prumo', medida: '2,50 m', desc: 'Prumo metálico regulável 2,50 m', preco: 18 },
      { cod: 'TR-100', cat: 'Travessa', medida: '1,00 m', desc: 'Travessa de andaime 1,00 m', preco: 8 },
      { cod: 'TR-250', cat: 'Travessa', medida: '2,50 m', desc: 'Travessa de andaime 2,50 m', preco: 12 },
      { cod: 'CH-120', cat: 'Chapa de cofragem', medida: '1,20 m', desc: 'Chapa de cofragem 1,20 × 0,60 m', preco: 25 },
      { cod: 'CH-150', cat: 'Chapa de cofragem', medida: '1,50 m', desc: 'Chapa de cofragem 1,50 × 0,60 m', preco: 30 },
      { cod: 'BR-FIX', cat: 'Braçadeira', medida: 'Fixa', desc: 'Braçadeira fixa 48 mm', preco: 3 },
      { cod: 'BR-GIR', cat: 'Braçadeira', medida: 'Giratória', desc: 'Braçadeira giratória 48 mm', preco: 4 }
    ],
    // Quantidade de cada artigo que pertence a cada armazém
    stock: {
      'AR-MAC': { 'PR-200': 250, 'PR-250': 200, 'TR-100': 300, 'TR-250': 200, 'CH-120': 120, 'CH-150': 120, 'BR-FIX': 600, 'BR-GIR': 300 },
      'AR-MAT': { 'PR-200': 150, 'PR-250': 60, 'TR-100': 150, 'TR-250': 100, 'CH-120': 130, 'CH-150': 50, 'BR-FIX': 300, 'BR-GIR': 200 },
      'AR-XAI': { 'PR-200': 120, 'PR-250': 40, 'TR-100': 200, 'TR-250': 50, 'CH-120': 0, 'CH-150': 30, 'BR-FIX': 100, 'BR-GIR': 100 }
    },
    utilizadores: [
      { user: 'admin', pass: 'admin123', nome: 'Ana Macuácua', perfil: 'admin', armazemId: null, activo: true },
      { user: 'balcao', pass: 'balcao123', nome: 'Célia Nhantumbo', perfil: 'balcao', armazemId: 'AR-MAC', activo: true },
      { user: 'apontador', pass: 'apont123', nome: 'Rui Sitoe', perfil: 'apontador', armazemId: 'AR-MAC', activo: true },
      { user: 'balcao.matola', pass: 'balcao123', nome: 'Ivone Chirindza', perfil: 'balcao', armazemId: 'AR-MAT', activo: true },
      { user: 'apontador.matola', pass: 'apont123', nome: 'Félix Cumbe', perfil: 'apontador', armazemId: 'AR-MAT', activo: true }
    ],
    sessao: null, armazemAdmin: 'todos', tourVisto: {},
    cotacoes: [], clientes: [], obras: [], guias: [], faturas: [], lotes: [], chamadas: [],
    seq: { COT: 0, GE: 0, GD: 0, FT: 0, CL: 0, OB: 0 }
  };
}
const nextId = k => { S.seq[k]++; return `${k}-${pad(S.seq[k])}`; };

/* ---------------- Consultas ---------------- */
const artigo = cod => S.artigos.find(a => a.cod === cod);
const armazem = id => S.armazens.find(a => a.id === id);
const nomeArm = id => armazem(id)?.nome ?? '—';
const cliente = id => S.clientes.find(c => c.id === id);
const obra = id => S.obras.find(o => o.id === id);
const obrasDe = cid => S.obras.filter(o => o.clienteId === cid);
const nomeCliente = id => cliente(id)?.nome ?? '—';
const cotacao = id => S.cotacoes.find(c => c.id === id);
const fatura = num => S.faturas.find(f => f.num === num);
const totalFat = f => f.linhas.reduce((s, l) => s + l.valor, 0);
const totalCot = c => c.linhas.reduce((s, l) => s + l.qtd * artigo(l.cod).preco * c.dias, 0);
const somaLinhas = ls => ls.reduce((s, l) => s + l.qtd, 0);

/* Stock de um armazém (arm = id) ou de todos (arm = null) */
const lista = arm => arm ? [arm] : S.armazens.map(a => a.id);
const stockTotal = (arm, cod) => lista(arm).reduce((s, a) => s + (S.stock[a]?.[cod] || 0), 0);
const alugado = (arm, cod) => S.lotes.filter(l => l.cod === cod && (!arm || l.armazemId === arm)).reduce((s, l) => s + l.rest, 0);
const noArmazem = (arm, cod) => stockTotal(arm, cod) - alugado(arm, cod);
/* Reservado = já pago no balcão, à espera de levantamento */
const pendentes = arm => S.faturas.filter(f => f.tipo === 'Aluguer' && f.estadoLev !== 'Levantado' && (!arm || f.armazemId === arm));
const reservado = (arm, cod, excepto) => pendentes(arm).filter(f => f.num !== excepto).reduce((s, f) => s + f.linhas.filter(l => l.cod === cod).reduce((a, l) => a + l.qtd, 0), 0);
const disponivel = (arm, cod, excepto) => noArmazem(arm, cod) - reservado(arm, cod, excepto);

function saldoObra(oid) {
  const r = {};
  S.lotes.filter(l => l.obraId === oid && l.rest > 0).forEach(l => r[l.cod] = (r[l.cod] || 0) + l.rest);
  return r;
}
const pecasNaObra = oid => Object.values(saldoObra(oid)).reduce((a, b) => a + b, 0);
function senhaSeguinte(arm, data) {
  const n = S.faturas.filter(f => f.tipo === 'Aluguer' && f.armazemId === arm && f.data === data).length + 1;
  return `${armazem(arm).sigla}-${pad(n, 3)}`;
}

/* ---------------- Regras de negócio ---------------- */

/* RF05 — cotação só com o nome; o armazém de levantamento é, por omissão, o da cotação */
function criarCotacao({ nome, contacto, local, dias, data, linhas, armazemOrigem, armazemLevantamento, por }) {
  if (!nome || !nome.trim()) throw new Error('Indique o nome do interessado.');
  if (!armazem(armazemOrigem)) throw new Error('Indique o armazém onde é feita a cotação.');
  const ls = (linhas || []).filter(l => l.cod && +l.qtd > 0).map(l => ({ cod: l.cod, qtd: +l.qtd }));
  if (!ls.length) throw new Error('Adicione pelo menos um artigo com quantidade.');
  const c = {
    id: nextId('COT'), nome: nome.trim(), contacto: contacto || '', local: local || '', dias: +dias || S.diasPrevPadrao, data,
    armazemOrigem, armazemLevantamento: armazemLevantamento || armazemOrigem,
    linhas: ls, estado: 'Pendente', por: por || ''
  };
  S.cotacoes.unshift(c);
  return c;
}
function rejeitarCotacao(id) {
  const c = cotacao(id);
  if (c.estado !== 'Pendente') throw new Error('Só se rejeitam cotações pendentes.');
  c.estado = 'Rejeitada';
}

function criarCliente(d) {
  if (!d.nome || !d.nome.trim()) throw new Error('Indique o nome do cliente.');
  if (d.tipo === 'Empresa' && !/^\d{9}$/.test(d.nuit || '')) throw new Error('O NUIT deve ter 9 dígitos.');
  const c = { id: nextId('CL'), tipo: d.tipo, nome: d.nome.trim(), nuit: d.nuit || '', morada: d.morada || '', alvara: d.alvara || '', contactos: d.contactos || '' };
  S.clientes.push(c);
  return c;
}
function criarObra(clienteId, nome, local) {
  if (!nome || !nome.trim()) throw new Error('Indique o nome da obra.');
  const o = { id: nextId('OB'), clienteId, nome: nome.trim(), local: local || '' };
  S.obras.push(o);
  return o;
}

/* RF06 — ao aprovar, o interessado passa a cliente e a cotação fica ligada a uma obra */
function aprovarCotacao(id, { clienteId, novoCliente, obraId, novaObra }) {
  const c = cotacao(id);
  if (c.estado !== 'Pendente') throw new Error('Esta cotação já não está pendente.');
  const cl = clienteId ? cliente(clienteId) : criarCliente(novoCliente);
  if (!cl) throw new Error('Seleccione o cliente.');
  const ob = obraId ? obra(obraId) : criarObra(cl.id, novaObra.nome, novaObra.local || c.local);
  if (!ob || ob.clienteId !== cl.id) throw new Error('Seleccione uma obra deste cliente.');
  Object.assign(c, { estado: 'Aprovada', clienteId: cl.id, obraId: ob.id });
  return { c, cl, ob };
}

/* Pagamento no balcão: a cotação passa a fatura e vai para a fila do armazém de levantamento.
   O material fica reservado nesse armazém até ser levantado. */
function registarPagamento(id, { metodo, ref, quando, armazemLevantamento, por }) {
  const c = cotacao(id);
  if (c.estado !== 'Aprovada') throw new Error('Só se registam pagamentos de cotações aprovadas.');
  const arm = armazemLevantamento || c.armazemLevantamento;
  if (!armazem(arm)) throw new Error('Indique o armazém de levantamento.');
  for (const l of c.linhas) {
    const d = disponivel(arm, l.cod);
    if (l.qtd > d) throw new Error(`${nomeArm(arm)} só tem ${d} unidades de ${l.cod} disponíveis. Escolha outro armazém de levantamento.`);
  }
  if (!METODOS.includes(metodo)) throw new Error('Indique o método de pagamento.');
  const data = quando.slice(0, 10);
  c.armazemLevantamento = arm;
  const f = {
    num: nextId('FT'), tipo: 'Aluguer', cotacaoId: c.id, obraId: c.obraId, armazemId: arm, armazemOrigem: c.armazemOrigem,
    data, pagoEm: quando, senha: senhaSeguinte(arm, data), estadoLev: 'Aguarda', diasPrev: c.dias,
    pagamento: { metodo, ref: ref || '', por: por || '' },
    linhas: c.linhas.map(l => { const a = artigo(l.cod); return { cod: l.cod, desc: `${a.desc} — ${c.dias} dias previstos`, qtd: l.qtd, dias: c.dias, preco: a.preco, valor: l.qtd * c.dias * a.preco }; })
  };
  S.faturas.push(f);
  Object.assign(c, { estado: 'Paga', faturaNum: f.num });
  return f;
}

/* Armazém: chamar o cliente pelo nome */
function chamarCliente(num, quando) {
  const f = fatura(num);
  if (!f || f.estadoLev === 'Levantado') throw new Error('Esta fatura já não está na fila.');
  f.estadoLev = 'Chamado'; f.chamadoEm = quando;
  S.chamadas.unshift({ fatura: num, armazemId: f.armazemId, quando });
  S.chamadas = S.chamadas.slice(0, 40);
  return f;
}
function naoCompareceu(num) { const f = fatura(num); if (f && f.estadoLev === 'Chamado') f.estadoLev = 'Aguarda'; }

/* RF10–RF12 — entrega do material: guia de entrega a partir da fatura paga */
function entregarMaterial(num, { data, matricula, motorista, apontador }) {
  const f = fatura(num);
  if (!f || f.tipo !== 'Aluguer') throw new Error('Fatura não encontrada.');
  if (f.estadoLev === 'Levantado') throw new Error(`O material desta fatura já foi levantado (${f.guia}).`);
  if (!matricula || !motorista || !apontador) throw new Error('Preencha matrícula, motorista e apontador.');
  for (const l of f.linhas) {
    const d = noArmazem(f.armazemId, l.cod);
    if (l.qtd > d) throw new Error(`No armazém só há ${d} unidades de ${l.cod}.`);
  }
  const g = { num: nextId('GE'), tipo: 'Entrega', obraId: f.obraId, armazemId: f.armazemId, data, fatura: f.num, cotacaoId: f.cotacaoId,
    linhas: f.linhas.map(l => ({ cod: l.cod, qtd: l.qtd })), matricula, motorista, apontador };
  S.guias.push(g);
  g.linhas.forEach(l => S.lotes.push({ obraId: f.obraId, armazemId: f.armazemId, cod: l.cod, data, qtd: l.qtd, rest: l.qtd, guia: g.num, diasPrev: f.diasPrev, preco: artigo(l.cod).preco }));
  Object.assign(f, { estadoLev: 'Levantado', guia: g.num, levantadoEm: data });
  const c = cotacao(f.cotacaoId); if (c) c.estado = 'Levantada';
  return g;
}

/* RF13, RF16, RF21, RF26, RF27 — devolução num armazém (pode ser outro que não o de saída) */
function registarDevolucao({ obraId, armazemId, data, linhas, matricula, motorista, apontador, danos, obs }) {
  if (!obraId) throw new Error('Indique a obra de origem.');
  if (!armazem(armazemId)) throw new Error('Indique o armazém que recebe o material.');
  const saldo = saldoObra(obraId);
  const ls = linhas.map(l => ({ cod: l.cod, qtd: +l.qtd || 0, danif: +l.danif || 0, perd: +l.perd || 0 })).filter(l => l.qtd + l.perd > 0);
  if (!ls.length) throw new Error('Indique as quantidades devolvidas.');
  for (const l of ls) {
    if (l.qtd + l.perd > (saldo[l.cod] || 0)) throw new Error(`${l.cod}: a obra só tem ${saldo[l.cod] || 0} peças.`);
    if (l.danif > l.qtd) throw new Error(`${l.cod}: as danificadas não podem ser mais que as devolvidas.`);
    const primeiro = S.lotes.filter(x => x.obraId === obraId && x.cod === l.cod && x.rest > 0).map(x => x.data).sort()[0];
    if (primeiro && primeiro > data) throw new Error('A data de devolução é anterior ao levantamento.');
  }
  const g = { num: nextId('GD'), tipo: 'Devolução', obraId, armazemId, data, linhas: ls, matricula: matricula || '', motorista: motorista || '', apontador: apontador || '', danos: +danos || 0, obs: obs || '' };
  S.guias.push(g);

  const acertos = [];
  ls.forEach(l => {
    let devolver = l.qtd, perder = l.perd;
    const lotes = S.lotes.filter(x => x.obraId === obraId && x.cod === l.cod && x.rest > 0 && x.data <= data).sort((a, b) => a.data.localeCompare(b.data));
    for (const lote of lotes) {
      if (!devolver && !perder) break;
      const t = Math.min(devolver + perder, lote.rest);
      const tp = Math.min(perder, t), td = t - tp;   // perdidas primeiro, depois devolvidas
      lote.rest -= t; perder -= tp; devolver -= td;
      // As peças devolvidas ficam no armazém que as recebe; as perdidas saem do stock do armazém de origem
      if (td && lote.armazemId !== armazemId) {
        S.stock[lote.armazemId][l.cod] -= td;
        S.stock[armazemId][l.cod] = (S.stock[armazemId][l.cod] || 0) + td;
      }
      if (tp) S.stock[lote.armazemId][l.cod] -= tp;
      const reais = diasCobrados(lote.data, data), dif = reais - lote.diasPrev;
      if (dif !== 0) acertos.push({ cod: l.cod, desc: `Acerto ${lote.guia}: ${reais} dias reais − ${lote.diasPrev} previstos`, qtd: t, dias: dif, preco: lote.preco, valor: t * dif * lote.preco });
    }
  });
  if (g.danos) acertos.push({ cod: '', desc: 'Danos e perdas — valor acordado com o cliente', qtd: 1, dias: null, preco: g.danos, valor: g.danos });
  let f = null;
  if (acertos.length) {
    f = { num: nextId('FT'), tipo: 'Acerto de devolução', obraId, armazemId, data, guia: g.num, linhas: acertos };
    S.faturas.push(f);
  }
  return { g, f };
}

/* ---------------- Dados de exemplo ---------------- */
function dadosExemplo() {
  S = estadoVazio();
  const h = hoje();
  const c1 = criarCliente({ tipo: 'Empresa', nome: 'Construtora Limpopo, Lda', nuit: '401234567', morada: 'Av. Julius Nyerere, 850, Maputo', alvara: 'Alvará de 3.ª classe n.º 1234/2024', contactos: '+258 84 123 4567 · obras@limpopo.co.mz' });
  const c2 = criarCliente({ tipo: 'Particular', nome: 'João Mabunda', morada: 'Bairro da Liberdade, Matola', contactos: '+258 82 765 4321' });
  const o1 = criarObra(c1.id, 'Edifício Sommerschield', 'Maputo — Rua da Kaswende, Sommerschield');
  const o2 = criarObra(c1.id, 'Ponte do Limpopo', 'Gaza — Xai-Xai');
  const o3 = criarObra(c1.id, 'Escola Primária da Maxixe', 'Inhambane — Maxixe');
  const o4 = criarObra(c2.id, 'Moradia Mabunda', 'Matola — Bairro da Liberdade');

  const t = { matricula: 'AFG 123 MC', motorista: 'Carlos Muianga' };
  // Ciclo completo: cotação → aprovação → pagamento → levantamento
  const ciclo = (dados, cli, ob, pagoEm, metodo, apontador, levantar = true) => {
    const c = criarCotacao({ ...dados, data: dados.data || pagoEm.slice(0, 10) });
    aprovarCotacao(c.id, { clienteId: cli.id, obraId: ob.id });
    const f = registarPagamento(c.id, { metodo, ref: metodo === 'Numerário' ? '' : 'REF' + c.id.slice(4), quando: pagoEm });
    if (levantar) entregarMaterial(f.num, { ...t, data: pagoEm.slice(0, 10), apontador });
    return { c, f };
  };
  ciclo({ nome: 'Construtora Limpopo', local: 'Sommerschield, Maputo', dias: 30, data: '2026-09-28', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'PR-250', qtd: 120 }, { cod: 'TR-250', qtd: 80 }, { cod: 'CH-150', qtd: 60 }], por: 'Célia Nhantumbo' }, c1, o1, '2026-10-01T08:20', 'Transferência bancária', 'Rui Sitoe');
  ciclo({ nome: 'Construtora Limpopo', local: 'Xai-Xai, Gaza', dias: 30, data: '2026-10-08', armazemOrigem: 'AR-MAC', armazemLevantamento: 'AR-XAI', linhas: [{ cod: 'PR-200', qtd: 100 }, { cod: 'TR-100', qtd: 150 }], por: 'Célia Nhantumbo' }, c1, o2, '2026-10-10T09:05', 'Transferência bancária', 'Abel Mondlane');
  registarDevolucao({ ...t, obraId: o1.id, armazemId: 'AR-MAC', data: '2026-10-25', apontador: 'Rui Sitoe', linhas: [{ cod: 'PR-250', qtd: 40 }, { cod: 'TR-250', qtd: 18, perd: 2 }], danos: 1200, obs: '2 travessas perdidas em obra' });
  ciclo({ nome: 'Construtora Limpopo', local: 'Maxixe, Inhambane', dias: 20, data: '2026-10-30', armazemOrigem: 'AR-MAT', linhas: [{ cod: 'CH-120', qtd: 80 }, { cod: 'PR-200', qtd: 60 }], por: 'Ivone Chirindza' }, c1, o3, '2026-11-03T10:40', 'POS / cartão', 'Félix Cumbe');
  ciclo({ nome: 'João Mabunda', contacto: '+258 82 765 4321', local: 'Matola', dias: 15, data: '2026-11-04', armazemOrigem: 'AR-MAT', linhas: [{ cod: 'PR-200', qtd: 20 }, { cod: 'TR-100', qtd: 30 }], por: 'Ivone Chirindza' }, c2, o4, '2026-11-05T11:15', 'M-Pesa', 'Félix Cumbe');
  ciclo({ nome: 'Construtora Limpopo', local: 'Sommerschield, Maputo', dias: 30, data: '2026-11-09', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'BR-FIX', qtd: 300 }, { cod: 'PR-250', qtd: 30 }], por: 'Célia Nhantumbo' }, c1, o1, '2026-11-10T08:45', 'Transferência bancária', 'Rui Sitoe');
  registarDevolucao({ ...t, obraId: o2.id, armazemId: 'AR-XAI', data: '2026-11-12', apontador: 'Abel Mondlane', linhas: [{ cod: 'TR-100', qtd: 50 }] });
  // Devolvido na Matola, embora uma parte tenha saído da Matola: material volta ao armazém que recebe
  registarDevolucao({ ...t, obraId: o4.id, armazemId: 'AR-MAT', data: '2026-11-18', apontador: 'Félix Cumbe', linhas: [{ cod: 'PR-200', qtd: 20 }, { cod: 'TR-100', qtd: 30, danif: 2 }], danos: 800, obs: '2 travessas dobradas' });

  // Clientes de hoje: pagos e à espera na fila do armazém
  const c3 = criarCliente({ tipo: 'Particular', nome: 'Armando Cossa', morada: 'Marracuene', contactos: '+258 84 555 1020' });
  const o5 = criarObra(c3.id, 'Casa Cossa', 'Marracuene — Bairro Agostinho Neto');
  ciclo({ nome: 'Armando Cossa', contacto: '+258 84 555 1020', local: 'Marracuene', dias: 10, data: h, armazemOrigem: 'AR-MAC', linhas: [{ cod: 'PR-200', qtd: 30 }, { cod: 'CH-120', qtd: 20 }], por: 'Célia Nhantumbo' }, c3, o5, `${h}T08:15`, 'M-Pesa', '', false);
  const c4 = criarCliente({ tipo: 'Empresa', nome: 'Muchanga Construções, EI', nuit: '402998877', morada: 'Av. 24 de Julho, 1500, Maputo', contactos: '+258 86 300 4400' });
  const o6 = criarObra(c4.id, 'Armazém do Zimpeto', 'Maputo — Zimpeto');
  // Cotação feita no balcão da Matola, levantamento na Machava
  ciclo({ nome: 'Muchanga Construções', local: 'Zimpeto', dias: 21, data: h, armazemOrigem: 'AR-MAT', armazemLevantamento: 'AR-MAC', linhas: [{ cod: 'TR-250', qtd: 40 }, { cod: 'BR-GIR', qtd: 120 }, { cod: 'PR-250', qtd: 24 }], por: 'Ivone Chirindza' }, c4, o6, `${h}T09:40`, 'Numerário', '', false);
  ciclo({ nome: 'João Mabunda', local: 'Matola', dias: 7, data: h, armazemOrigem: 'AR-MAT', linhas: [{ cod: 'PR-200', qtd: 12 }], por: 'Ivone Chirindza' }, c2, o4, `${h}T10:05`, 'e-Mola', '', false);

  // Aprovada, à espera de pagamento
  const cp = criarCotacao({ nome: 'Pedro Langa', contacto: '+258 87 220 3311', local: 'Boane', dias: 21, data: h, armazemOrigem: 'AR-MAC', linhas: [{ cod: 'TR-100', qtd: 60 }, { cod: 'BR-GIR', qtd: 120 }], por: 'Célia Nhantumbo' });
  aprovarCotacao(cp.id, { novoCliente: { tipo: 'Particular', nome: 'Pedro Langa', morada: 'Boane', contactos: '+258 87 220 3311' }, novaObra: { nome: 'Moradia Langa', local: 'Boane — Campoane' } });
  // Pendentes e rejeitada
  const cr = criarCotacao({ nome: 'Hotel Costa Azul', local: 'Vilankulo', dias: 45, data: '2026-11-12', armazemOrigem: 'AR-MAC', linhas: [{ cod: 'TR-250', qtd: 200 }, { cod: 'BR-FIX', qtd: 400 }] }); rejeitarCotacao(cr.id);
  criarCotacao({ nome: 'Construções Nhamatanda', contacto: '+258 84 777 0101', local: 'Chókwè', dias: 30, data: h, armazemOrigem: 'AR-MAT', armazemLevantamento: 'AR-XAI', linhas: [{ cod: 'PR-200', qtd: 80 }, { cod: 'TR-100', qtd: 100 }], por: 'Ivone Chirindza' });
  criarCotacao({ nome: 'Samuel Tembe', contacto: '+258 82 100 2030', local: 'Costa do Sol', dias: 14, data: h, armazemOrigem: 'AR-MAC', linhas: [{ cod: 'CH-150', qtd: 30 }, { cod: 'PR-250', qtd: 40 }], por: 'Célia Nhantumbo' });
  return S;
}

/* =========================================================
   Interface — base, sessão, menu
   ========================================================= */
const utilizadorActual = () => S.sessao && S.utilizadores.find(u => u.user === S.sessao && u.activo);
const perfil = () => utilizadorActual()?.perfil;
/* Armazém em que o utilizador está a trabalhar (null = todos, só para o administrador) */
function armAtivo() {
  const u = utilizadorActual(); if (!u) return null;
  if (u.perfil !== 'admin') return u.armazemId;
  return S.armazemAdmin === 'todos' ? null : S.armazemAdmin;
}
const armPadrao = () => armAtivo() || S.armazens[0].id;

/* Menu dividido por área. [rota, rótulo, perfis, área, escondido do menu] */
const MENU = [
  ['painel', 'Painel', ['admin', 'balcao', 'apontador'], 'Geral'],
  ['clientes', 'Clientes e obras', ['admin', 'balcao', 'apontador'], 'Geral'],
  ['cotacoes', 'Cotações', ['admin', 'balcao'], 'Balcão'],
  ['faturas', 'Faturas', ['admin', 'balcao'], 'Balcão'],
  ['relatorios', 'Relatórios', ['admin', 'balcao'], 'Balcão'],
  ['fila', 'Fila de levantamento', ['admin', 'apontador'], 'Armazém'],
  ['chamada', 'Ecrã de chamada', ['admin', 'apontador'], 'Armazém', true],
  ['guias', 'Guias e devoluções', ['admin', 'apontador'], 'Armazém'],
  ['stock', 'Stock', ['admin', 'balcao', 'apontador'], 'Armazém'],
  ['config', 'Configurações', ['admin'], 'Administração']
];
const pode = acc => ({
  cotacao: ['admin', 'balcao'], pagamento: ['admin', 'balcao'], cliente: ['admin', 'balcao'],
  armazem: ['admin', 'apontador'], artigo: ['admin']
}[acc] || []).includes(perfil());

function toast(msg) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 3600);
}
const PILL = {
  Activo: 'p-ok', Pendente: 'p-warn', Aprovada: 'p-info', Paga: 'p-ok', Levantada: 'p-mute', Rejeitada: 'p-mute',
  Entrega: 'p-info', 'Devolução': 'p-ok', Aluguer: 'p-info', 'Acerto de devolução': 'p-warn', Empresa: 'p-info', Particular: 'p-mute',
  Aguarda: 'p-warn', Chamado: 'p-call', Levantado: 'p-ok'
};
const ROTULO = { Aguarda: 'Aguarda levantamento', Chamado: 'Chamado', Levantado: 'Levantado', Paga: 'Paga — na fila do armazém' };
const pill = (estado, rotulo) => `<span class="pill ${PILL[estado] || 'p-mute'}">${esc(rotulo || ROTULO[estado] || estado)}</span>`;
const armTag = id => `<span class="arm-tag">${esc(armazem(id)?.sigla || '?')}</span>`;

function modal(titulo, corpo, rodape = '', wide = false) {
  $('#modalRoot').innerHTML = `<div class="modal-bg" onclick="if(event.target===this)fecharModal()"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <div class="modal-h"><h2>${esc(titulo)}</h2><button class="x" onclick="fecharModal()" aria-label="Fechar">×</button></div>
    <div class="modal-b" id="mb">${corpo}</div>
    <div class="modal-f">${rodape}</div></div></div>`;
}
function fecharModal() { $('#modalRoot').innerHTML = ''; M = null; }
function imprimir() {
  try { window.print(); } catch (e) {}
  toast('Se a impressão não abrir aqui, abra o index.html no navegador do computador.');
}
const tentar = fn => { try { return fn(); } catch (e) { toast(e.message); return null; } };

const optArtigos = sel => S.artigos.map(a => `<option value="${a.cod}" ${a.cod === sel ? 'selected' : ''}>${a.cod} — ${esc(a.desc)}</option>`).join('');
const optArmazens = (sel, todos) => (todos ? `<option value="todos" ${sel === 'todos' ? 'selected' : ''}>Todos os armazéns</option>` : '') +
  S.armazens.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.nome)}</option>`).join('');
const optClientes = sel => `<option value="">Seleccione…</option>` + S.clientes.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
const optObras = (cid, sel) => `<option value="">Seleccione a obra…</option>` + obrasDe(cid).map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.nome)} — ${esc(o.local)}</option>`).join('');

/* ---------------- Sessão ---------------- */
function mostrarLogin() {
  $('#app').hidden = true; $('#login').hidden = false; fecharModal(); T = null; desenharTour();
  $('#loginBrand').textContent = S.empresa.nome.replace(/,? ?Lda\.?$/, '');
  $('#demoUsers').innerHTML = S.utilizadores.filter(u => u.activo).map(u =>
    `<button type="button" onclick="preencherLogin('${esc(u.user)}')"><span><b>${esc(NOME_PERFIL[u.perfil])}</b> · ${esc(u.nome)}<br><small class="muted">${u.armazemId ? esc(nomeArm(u.armazemId)) : 'Todos os armazéns'}</small></span><code>${esc(u.user)} / ${esc(u.pass)}</code></button>`).join('');
}
function preencherLogin(user) {
  const u = S.utilizadores.find(x => x.user === user);
  $('#lUser').value = u.user; $('#lPass').value = u.pass; $('#loginErr').textContent = '';
}
function entrar(e) {
  e.preventDefault();
  const user = $('#lUser').value.trim().toLowerCase(), pass = $('#lPass').value;
  const u = S.utilizadores.find(x => x.user === user && x.activo);
  if (!u || u.pass !== pass) { $('#loginErr').textContent = 'Utilizador ou palavra-passe incorrectos.'; $('#lPass').value = ''; $('#lPass').focus(); return; }
  S.sessao = u.user; guardar();
  $('#lPass').value = ''; $('#loginErr').textContent = '';
  location.hash = u.perfil === 'apontador' ? '#fila' : u.perfil === 'balcao' ? '#cotacoes' : '#painel';
  render();
  if (!(S.tourVisto || {})[u.user]) iniciarTutorial(); else toast(`Bem-vindo(a), ${u.nome}.`);
}
function sair() { S.sessao = null; guardar(); history.replaceState(null, '', location.pathname); mostrarLogin(); }
function mudarArmazemAdmin(v) { S.armazemAdmin = v; guardar(); render(); }

/* ---------------- Encaminhamento ---------------- */
const rota = () => (location.hash || '#painel').slice(1);
function render() {
  const eu = utilizadorActual();
  if (!eu) return mostrarLogin();
  $('#login').hidden = true; $('#app').hidden = false;
  $('#userName').textContent = eu.nome;
  $('#userRole').textContent = NOME_PERFIL[eu.perfil];
  $('#brandName').textContent = S.empresa.nome.replace(/,? ?Lda\.?$/, '');
  $('#armBox').innerHTML = eu.perfil === 'admin'
    ? `<label for="armSel">Armazém</label><select id="armSel" onchange="mudarArmazemAdmin(this.value)">${optArmazens(S.armazemAdmin, true)}</select>`
    : `<label>Armazém</label><b>${esc(nomeArm(eu.armazemId))}</b>`;

  const r = rota();
  const base = r.startsWith('obra-') ? 'clientes' : r;
  const item = MENU.find(m => m[0] === base);
  if (!item || !item[2].includes(eu.perfil)) { location.hash = '#painel'; return; }
  document.body.classList.toggle('modo-chamada', base === 'chamada');

  const arm = armAtivo();
  const badges = {
    cotacoes: S.cotacoes.filter(c => (c.estado === 'Pendente' || c.estado === 'Aprovada') && (!arm || c.armazemOrigem === arm)).length,
    fila: pendentes(arm).length
  };
  let area = '';
  $('#nav').innerHTML = MENU.filter(m => m[2].includes(eu.perfil) && !m[4]).map(m => {
    const h = m[3] !== area ? `<div class="nav-sec">${m[3]}</div>` : ''; area = m[3];
    return h + `<a href="#${m[0]}" class="${m[0] === base ? 'on' : ''}">${m[1]}${badges[m[0]] ? `<span class="badge">${badges[m[0]]}</span>` : ''}</a>`;
  }).join('');

  const views = { painel: vPainel, cotacoes: vCotacoes, clientes: vClientes, faturas: vFaturas, relatorios: vRelatorios, fila: vFila, chamada: vChamada, guias: vGuias, stock: vStock, config: vConfig };
  $('#main').innerHTML = r.startsWith('obra-') ? vObra(r.slice(5)) : views[base]();
  $('#main').scrollTop = 0;
  desenharTour();
}
function salvarERender() { guardar(); render(); }
function redesenhar() {
  const b = $('#mb'); if (!b || !M) return;
  b.innerHTML = CORPOS[M.tipo]();
  if (M.foco) { const el = document.getElementById(M.foco); if (el) { el.focus(); if (el.setSelectionRange && el.type !== 'number') el.setSelectionRange(el.value.length, el.value.length); } }
}
const CORPOS = {};

/* =========================================================
   Painel
   ========================================================= */
function vPainel() {
  const arm = armAtivo(), h = hoje(), mes = h.slice(0, 7), p = perfil();
  const cots = S.cotacoes.filter(c => !arm || c.armazemOrigem === arm);
  const fila = pendentes(arm);
  const pecasFora = S.artigos.reduce((s, a) => s + alugado(arm, a.cod), 0);
  const pecasTot = S.artigos.reduce((s, a) => s + stockTotal(arm, a.cod), 0);
  const fatMes = S.faturas.filter(f => f.data.slice(0, 7) === mes && (!arm || f.armazemId === arm)).reduce((s, f) => s + totalFat(f), 0);
  const etapas = [['Pendente', 'Cotações pendentes'], ['Aprovada', 'Aprovadas, por pagar'], ['Paga', 'Pagas, na fila do armazém'], ['Levantada', 'Levantadas']];
  const maxE = Math.max(1, ...etapas.map(e => cots.filter(c => c.estado === e[0]).length));
  const ult = [...S.guias].filter(g => !arm || g.armazemId === arm).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num)).slice(0, 6);
  return `
  <div class="head"><div><h1>Painel</h1><p>${arm ? esc(nomeArm(arm)) : 'Todos os armazéns'} · ${dt(h)}</p></div>
    <div class="actions">
      ${pode('cotacao') ? `<button class="btn pri" onclick="novaCotacao()">Nova cotação</button>` : ''}
      ${pode('armazem') ? `<a class="btn ${pode('cotacao') ? '' : 'pri'}" href="#fila">Abrir fila de levantamento</a>` : ''}
    </div></div>
  <div class="grid g4">
    <div class="card kpi"><span class="lbl">Cotações por tratar</span><span class="val">${cots.filter(c => c.estado === 'Pendente' || c.estado === 'Aprovada').length}</span><span class="sub">${cots.filter(c => c.estado === 'Aprovada').length} aprovadas à espera de pagamento</span></div>
    <div class="card kpi"><span class="lbl">Clientes na fila do armazém</span><span class="val">${fila.length}</span><span class="sub">${fila.filter(f => f.estadoLev === 'Chamado').length} já chamados</span></div>
    <div class="card kpi"><span class="lbl">Peças em obras</span><span class="val">${nf(pecasFora)}</span><span class="sub">${pecasTot ? Math.round(pecasFora / pecasTot * 100) : 0}% de ${nf(pecasTot)} peças</span></div>
    <div class="card kpi"><span class="lbl">Faturado este mês</span><span class="val">${mt(fatMes).replace(' MT', '')}</span><span class="sub">MT, sem IVA</span></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Onde estão as cotações</h3>
      <div class="flow">${etapas.map((e, i) => { const n = cots.filter(c => c.estado === e[0]).length; return `
        <div class="flow-row"><span class="flow-n">${i + 1}</span><span>${e[1]}</span><div class="bar"><span style="width:${n / maxE * 100}%"></span></div><b class="num">${n}</b></div>`; }).join('')}
      </div>
      <p class="muted" style="margin:0;font-size:12.5px">Balcão: cotação → aprovação → pagamento. Armazém: chamada → entrega → devolução.</p>
    </div>
    <div class="card"><h3>Últimos movimentos no armazém</h3>
      <div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Guia</th><th>Obra</th><th class="n">Peças</th></tr></thead><tbody>
      ${ult.map(g => { const o = obra(g.obraId); const q = g.linhas.reduce((s, l) => s + l.qtd + (l.perd || 0), 0); return `<tr><td>${dt(g.data)}</td><td><button class="btn ghost sm" onclick="verGuia('${g.num}')">${g.num}</button> ${pill(g.tipo)} ${arm ? '' : armTag(g.armazemId)}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a><div class="muted" style="font-size:12px">${esc(nomeCliente(o.clienteId))}</div></td><td class="n">${g.tipo === 'Entrega' ? '+' : '−'}${nf(q)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">Sem movimentos.</td></tr>'}
      </tbody></table></div>
    </div>
  </div>`;
}

/* =========================================================
   BALCÃO — Cotações
   ========================================================= */
function vCotacoes() {
  const arm = armAtivo();
  const f = window._fc || 'Por tratar';
  const filtros = { 'Por tratar': c => c.estado === 'Pendente' || c.estado === 'Aprovada', 'Pagas': c => c.estado === 'Paga', 'Levantadas': c => c.estado === 'Levantada', 'Rejeitadas': c => c.estado === 'Rejeitada', 'Todas': () => true };
  const base = S.cotacoes.filter(c => !arm || c.armazemOrigem === arm);
  const cs = base.filter(filtros[f]);
  return `<div class="head"><div><h1>Cotações</h1><p>${arm ? `Feitas no balcão do ${esc(nomeArm(arm))}.` : 'Todos os balcões.'} O interessado só passa a cliente quando a cotação é aprovada.</p></div>
    <div class="actions"><button class="btn pri" onclick="novaCotacao()">Nova cotação</button></div></div>
  <div class="seg">${Object.keys(filtros).map(x => `<button class="${f === x ? 'on' : ''}" onclick="window._fc='${x}';render()">${x} <span class="muted">${base.filter(filtros[x]).length}</span></button>`).join('')}</div>
  <div class="card"><div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Data</th><th>Interessado / cliente</th><th>Feita em</th><th>Levantamento</th><th class="n">Valor</th><th>Estado</th><th></th></tr></thead><tbody>
  ${cs.map(c => { const ft = c.faturaNum && fatura(c.faturaNum); return `<tr>
    <td class="code">${c.id}</td><td>${dt(c.data)}</td>
    <td><b>${esc(c.clienteId ? nomeCliente(c.clienteId) : c.nome)}</b>${c.obraId ? `<div class="muted" style="font-size:12px">${esc(obra(c.obraId).nome)}</div>` : c.contacto ? `<div class="muted" style="font-size:12px">${esc(c.contacto)}</div>` : ''}</td>
    <td>${armTag(c.armazemOrigem)} ${esc(nomeArm(c.armazemOrigem).replace('Armazém d', ''))}</td>
    <td>${armTag(c.armazemLevantamento)} ${esc(nomeArm(c.armazemLevantamento).replace('Armazém d', ''))}${c.armazemLevantamento !== c.armazemOrigem ? ' <span class="pill p-info">outro armazém</span>' : ''}</td>
    <td class="n">${mt(totalCot(c))}</td>
    <td>${c.estado === 'Paga' && ft ? pill(ft.estadoLev, `Paga · senha ${ft.senha}`) : pill(c.estado)}</td>
    <td class="row-act">${acoesCotacao(c)}</td></tr>`; }).join('') || `<tr><td colspan="8" class="empty">Nenhuma cotação neste filtro.</td></tr>`}
  </tbody></table></div></div>`;
}
function acoesCotacao(c) {
  const b = [];
  if (c.estado === 'Pendente') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Ver</button>`, `<button class="btn sm pri" onclick="abrirAprovacao('${c.id}')">Aprovar</button>`, `<button class="btn sm danger" onclick="tentar(()=>{rejeitarCotacao('${c.id}');salvarERender();toast('Cotação rejeitada. O interessado não foi registado como cliente.')})">Rejeitar</button>`);
  if (c.estado === 'Aprovada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Proforma</button>`, `<button class="btn sm pri" onclick="abrirPagamento('${c.id}')">Registar pagamento</button>`);
  if (c.estado === 'Paga' || c.estado === 'Levantada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Proforma</button>`, `<button class="btn sm" onclick="verFatura('${c.faturaNum}')">${c.faturaNum}</button>`);
  if (c.estado === 'Levantada') { const f = fatura(c.faturaNum); if (f?.guia) b.push(`<button class="btn sm ghost" onclick="verGuia('${f.guia}')">${f.guia}</button>`); }
  if (c.estado === 'Rejeitada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Ver</button>`);
  return b.join(' ');
}

/* Editor de linhas com disponibilidade no armazém de levantamento */
function linhasEditor(arm) {
  return `<div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Disponível em ${esc(armazem(arm)?.sigla || '')}</th><th class="n">Preço/dia</th><th class="n">Quantidade</th><th></th></tr></thead><tbody>
  ${M.linhas.map((l, i) => { const a = artigo(l.cod), d = disponivel(arm, l.cod); return `<tr><td><select id="art${i}" aria-label="Artigo" onchange="M.linhas[${i}].cod=this.value;redesenhar()">${optArtigos(l.cod)}</select></td>
    <td class="n">${nf(d)}<div class="muted" style="font-size:11.5px">${nf(disponivel(null, l.cod))} em todos</div></td><td class="n">${mt(a.preco)}</td>
    <td class="n"><input id="qtd${i}" type="number" min="0" value="${l.qtd}" aria-label="Quantidade" oninput="M.linhas[${i}].qtd=+this.value;actTotal()"></td><td><button class="btn sm ghost" onclick="M.linhas.splice(${i},1);redesenhar()">Remover</button></td></tr>`; }).join('')}
  </tbody></table></div><div><button class="btn sm" onclick="M.linhas.push({cod:'${S.artigos[0].cod}',qtd:1});redesenhar()">+ Adicionar artigo</button></div>`;
}
function actTotal() {
  const el = $('#mTotal'); if (!el || !M) return;
  el.textContent = mt(M.linhas.reduce((s, l) => s + (+l.qtd || 0) * artigo(l.cod).preco * (+M.dias || 0), 0));
  const av = $('#mAviso');
  if (av) {
    const falta = M.linhas.filter(l => +l.qtd > disponivel(M.armazemLevantamento, l.cod));
    av.innerHTML = falta.length ? `${esc(nomeArm(M.armazemLevantamento))} não tem quantidade suficiente de ${falta.map(l => l.cod).join(', ')}. Pode gravar a cotação, mas para pagar terá de escolher outro armazém de levantamento.` : '';
    av.hidden = !falta.length;
  }
}
function novaCotacao() {
  const arm = armPadrao();
  M = { tipo: 'cot', nome: '', contacto: '', local: '', dias: S.diasPrevPadrao, data: hoje(), armazemOrigem: arm, armazemLevantamento: arm, linhas: [{ cod: 'PR-200', qtd: 10 }] };
  modal('Nova cotação', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCotacao()">Gravar cotação</button>`, true);
  redesenhar(); actTotal();
}
CORPOS.cot = () => `<div class="form">
    <div class="field"><label for="cNome">Nome do interessado</label><input id="cNome" value="${esc(M.nome)}" oninput="M.nome=this.value" placeholder="Ex.: Samuel Tembe"></div>
    <div class="field"><label for="cCont">Contacto (opcional)</label><input id="cCont" value="${esc(M.contacto)}" oninput="M.contacto=this.value" placeholder="+258 8x xxx xxxx"></div>
    <div class="field"><label for="cOrig">Armazém onde é feita a cotação</label><select id="cOrig" ${perfil() === 'admin' ? '' : 'disabled'} onchange="const mud=M.armazemLevantamento===M.armazemOrigem;M.armazemOrigem=this.value;if(mud)M.armazemLevantamento=this.value;redesenhar();actTotal()">${optArmazens(M.armazemOrigem)}</select></div>
    <div class="field"><label for="cLev">Armazém de levantamento do material</label><select id="cLev" onchange="M.armazemLevantamento=this.value;redesenhar();actTotal()">${optArmazens(M.armazemLevantamento)}</select></div>
    <div class="field"><label for="cLocal">Local previsto da obra</label><input id="cLocal" value="${esc(M.local)}" oninput="M.local=this.value"></div>
    <div class="field"><label for="cDias">Dias de aluguer previstos</label><input id="cDias" type="number" min="1" value="${M.dias}" oninput="M.dias=+this.value;actTotal()"></div>
  </div>
  ${M.armazemLevantamento !== M.armazemOrigem ? `<div class="note">O cliente vai levantar o material no <b>${esc(nomeArm(M.armazemLevantamento))}</b>, não neste armazém.</div>` : ''}
  ${linhasEditor(M.armazemLevantamento)}
  <div class="note bad" id="mAviso" hidden></div>
  <div class="toolbar" style="justify-content:flex-end"><span class="muted">Valor estimado (sem IVA):</span> <b id="mTotal" class="num"></b></div>`;
function gravarCotacao() {
  const c = tentar(() => criarCotacao({ ...M, por: utilizadorActual().nome }));
  if (!c) return;
  fecharModal(); salvarERender(); toast(`Cotação ${c.id} gravada.`); verCotacao(c.id);
}

/* Aprovação — RF06 */
function abrirAprovacao(id) {
  const c = cotacao(id);
  const semLda = s => s.toLowerCase().replace(/,? ?(lda|ei|sa)\.?$/, '').trim();
  const existente = S.clientes.find(x => semLda(x.nome).includes(semLda(c.nome)) || semLda(c.nome).includes(semLda(x.nome)));
  M = { tipo: 'apr', cot: id, modo: existente ? 'existente' : 'novo', clienteId: existente?.id || '', obraModo: 'nova', obraId: '',
    cli: { tipo: 'Particular', nome: c.nome, nuit: '', morada: '', alvara: '', contactos: c.contacto || '' }, obraNome: '', obraLocal: c.local };
  modal(`Aprovar ${id} — ${c.nome}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="confirmarAprovacao()">Aprovar</button>`);
  redesenhar();
}
CORPOS.apr = () => {
  const cli = M.cli, obrasCli = M.clienteId ? obrasDe(M.clienteId) : [];
  const usarObraExist = M.modo === 'existente' && M.obraModo === 'existente' && obrasCli.length;
  return `<div class="note">Ao aprovar, o interessado passa a cliente com os dados completos e a cotação fica ligada a uma obra. A seguir regista-se o pagamento.</div>
  <div class="seg"><button class="${M.modo === 'novo' ? 'on' : ''}" onclick="M.modo='novo';redesenhar()">Novo cliente</button><button class="${M.modo === 'existente' ? 'on' : ''}" onclick="M.modo='existente';redesenhar()">Cliente existente</button></div>
  ${M.modo === 'novo' ? `
  <div class="form">
    <div class="field full"><label>Tipo de cliente</label><div class="seg"><button class="${cli.tipo === 'Particular' ? 'on' : ''}" onclick="M.cli.tipo='Particular';redesenhar()">Particular</button><button class="${cli.tipo === 'Empresa' ? 'on' : ''}" onclick="M.cli.tipo='Empresa';redesenhar()">Empresa</button></div></div>
    <div class="field ${cli.tipo === 'Particular' ? 'full' : ''}"><label for="aNome">Nome${cli.tipo === 'Empresa' ? ' da empresa' : ''}</label><input id="aNome" value="${esc(cli.nome)}" oninput="M.cli.nome=this.value"></div>
    ${cli.tipo === 'Empresa' ? `<div class="field"><label for="aNuit">NUIT</label><input id="aNuit" value="${esc(cli.nuit)}" oninput="M.cli.nuit=this.value" inputmode="numeric" maxlength="9"></div>` : ''}
    <div class="field full"><label for="aMor">Morada</label><input id="aMor" value="${esc(cli.morada)}" oninput="M.cli.morada=this.value"></div>
    ${cli.tipo === 'Empresa' ? `<div class="field"><label for="aAlv">Alvará (quando aplicável)</label><input id="aAlv" value="${esc(cli.alvara)}" oninput="M.cli.alvara=this.value"></div>` : ''}
    <div class="field ${cli.tipo === 'Particular' ? 'full' : ''}"><label for="aCont">Contactos</label><input id="aCont" value="${esc(cli.contactos)}" oninput="M.cli.contactos=this.value" placeholder="Telefone · email"></div>
  </div>` : `<div class="field"><label for="aCli">Cliente</label><select id="aCli" onchange="M.clienteId=this.value;M.obraId='';redesenhar()">${optClientes(M.clienteId)}</select></div>`}
  <h3>Obra de destino</h3>
  ${M.modo === 'existente' && obrasCli.length ? `<div class="seg"><button class="${M.obraModo === 'nova' ? 'on' : ''}" onclick="M.obraModo='nova';redesenhar()">Nova obra</button><button class="${M.obraModo === 'existente' ? 'on' : ''}" onclick="M.obraModo='existente';redesenhar()">Obra existente</button></div>` : ''}
  ${usarObraExist ? `<div class="field"><label for="aObra">Obra</label><select id="aObra" onchange="M.obraId=this.value">${optObras(M.clienteId, M.obraId)}</select></div>` :
  `<div class="form"><div class="field"><label for="oNome">Nome da obra</label><input id="oNome" value="${esc(M.obraNome)}" oninput="M.obraNome=this.value" placeholder="Ex.: Moradia Tembe"></div>
   <div class="field"><label for="oLoc">Local / centro de custo</label><input id="oLoc" value="${esc(M.obraLocal)}" oninput="M.obraLocal=this.value"></div></div>`}`;
};
function confirmarAprovacao() {
  if (M.modo === 'novo' && !M.cli.contactos.trim()) return toast('Indique pelo menos um contacto do cliente.');
  const usarObraExist = M.modo === 'existente' && M.obraModo === 'existente';
  const r = tentar(() => aprovarCotacao(M.cot, {
    clienteId: M.modo === 'existente' ? M.clienteId || null : null,
    novoCliente: M.modo === 'novo' ? M.cli : null,
    obraId: usarObraExist ? M.obraId || null : null,
    novaObra: usarObraExist ? null : { nome: M.obraNome, local: M.obraLocal }
  }));
  if (!r) return;
  guardar(); fecharModal(); render();
  toast(`${r.c.id} aprovada. ${r.cl.nome} é agora cliente.`);
  abrirPagamento(r.c.id);
}

/* Pagamento — a cotação passa a fatura e vai para o armazém */
function abrirPagamento(id) {
  const c = cotacao(id);
  M = { tipo: 'pag', cot: id, armazemLevantamento: c.armazemLevantamento, metodo: 'Numerário', ref: '' };
  modal(`Registar pagamento — ${id}`, '', `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn" onclick="verCotacao('${id}')">Imprimir proforma</button><button class="btn pri" onclick="confirmarPagamento()">Confirmar pagamento e emitir fatura</button>`, true);
  redesenhar();
}
CORPOS.pag = () => {
  const c = cotacao(M.cot), arm = M.armazemLevantamento;
  const falta = c.linhas.filter(l => l.qtd > disponivel(arm, l.cod));
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente</b>${esc(nomeCliente(c.clienteId))}<br><span class="muted">${esc(obra(c.obraId).nome)} · ${esc(obra(c.obraId).local)}</span></div>
    <div class="doc-box"><b>Cotação</b>${c.id} · feita no ${esc(nomeArm(c.armazemOrigem))} · ${c.dias} dias previstos</div></div>
  <div class="form">
    <div class="field"><label for="pArm">Armazém de levantamento</label><select id="pArm" onchange="M.armazemLevantamento=this.value;redesenhar()">${optArmazens(arm)}</select></div>
    <div class="field"><label for="pMet">Método de pagamento</label><select id="pMet" onchange="M.metodo=this.value;redesenhar()">${METODOS.map(m => `<option ${m === M.metodo ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
    ${M.metodo !== 'Numerário' ? `<div class="field full"><label for="pRef">Referência do pagamento</label><input id="pRef" value="${esc(M.ref)}" oninput="M.ref=this.value" placeholder="${M.metodo === 'M-Pesa' || M.metodo === 'e-Mola' ? 'Código da transacção' : 'N.º do talão / comprovativo'}"></div>` : ''}
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Qtd</th><th class="n">Dias</th><th class="n">Preço/dia</th><th class="n">Valor</th><th class="n">Disponível em ${esc(armazem(arm).sigla)}</th></tr></thead><tbody>
  ${c.linhas.map(l => { const a = artigo(l.cod), d = disponivel(arm, l.cod); return `<tr><td><span class="code">${l.cod}</span> ${esc(a.desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${c.dias}</td><td class="n">${mt(a.preco)}</td><td class="n">${mt(l.qtd * c.dias * a.preco)}</td><td class="n ${l.qtd > d ? 'txt-bad' : ''}">${nf(d)}</td></tr>`; }).join('')}
  </tbody><tfoot><tr><td colspan="4">Total a pagar (sem IVA)</td><td class="n">${mt(totalCot(c))}</td><td></td></tr></tfoot></table></div>
  ${falta.length ? `<div class="note bad">${esc(nomeArm(arm))} não tem quantidade suficiente de ${falta.map(l => l.cod).join(', ')}. Escolha outro armazém de levantamento.</div>`
    : `<div class="note">Depois de confirmar, a fatura é emitida, o material fica reservado no ${esc(nomeArm(arm))} e o cliente entra na fila de levantamento com uma senha.</div>`}`;
};
function confirmarPagamento() {
  const f = tentar(() => registarPagamento(M.cot, { metodo: M.metodo, ref: M.ref, quando: agora(), armazemLevantamento: M.armazemLevantamento, por: utilizadorActual().nome }));
  if (!f) return;
  fecharModal(); salvarERender();
  toast(`Fatura ${f.num} emitida. Senha ${f.senha} na fila do ${nomeArm(f.armazemId)}.`);
  verFatura(f.num);
}

/* =========================================================
   Documentos para impressão
   ========================================================= */
function cabecalho(titulo, num, extra = '', armId) {
  const e = S.empresa, a = armId && armazem(armId);
  return `<div class="doc-top"><div><b style="font-size:15px">${esc(e.nome)}</b><br>NUIT ${esc(e.nuit)}<br>${esc(e.morada)}<br>${esc(e.contactos)}${a ? `<br><b>${esc(a.nome)}</b> · ${esc(a.local)}` : ''}</div>
    <div style="text-align:right"><div class="doc-title">${titulo}</div><div class="code" style="font-size:14px">${num}</div>${extra}</div></div>`;
}
function blocoCliente(c, o) {
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente</b>${esc(c.nome)}${c.nuit ? `<br>NUIT ${esc(c.nuit)}` : ''}<br>${esc(c.morada)}${c.alvara ? `<br>${esc(c.alvara)}` : ''}<br>${esc(c.contactos)}</div>
    <div class="doc-box"><b>Obra</b>${esc(o.nome)}<br>${esc(o.local)}<br><span style="color:#666">Ref. ${o.id}</span></div></div>`;
}
function docProforma(c) {
  const levantar = armazem(c.armazemLevantamento);
  const titulo = c.estado === 'Pendente' || c.estado === 'Rejeitada' ? 'Cotação' : 'Fatura proforma';
  return `<div class="paper">${cabecalho(titulo, c.id, `<div>Data: ${dt(c.data)}</div><div>Válida por 15 dias</div>`, c.armazemOrigem)}
    ${c.clienteId ? blocoCliente(cliente(c.clienteId), obra(c.obraId)) : `<div class="doc-cols"><div class="doc-box"><b>Interessado</b>${esc(c.nome)}${c.contacto ? `<br>${esc(c.contacto)}` : ''}</div><div class="doc-box"><b>Local previsto</b>${esc(c.local)}</div></div>`}
    <div class="doc-box"><b>Levantamento do material</b>${esc(levantar.nome)} — ${esc(levantar.local)} · ${esc(levantar.contactos)}</div>
    <table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Preço/dia</th><th class="n">Dias</th><th class="n">Valor</th></tr></thead><tbody>
    ${c.linhas.map(l => { const a = artigo(l.cod); return `<tr><td class="code">${l.cod}</td><td>${esc(a.desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${mt(a.preco)}</td><td class="n">${c.dias}</td><td class="n">${mt(l.qtd * a.preco * c.dias)}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="5">Total ${c.estado === 'Pendente' ? 'estimado' : 'a pagar'}</td><td class="n">${mt(totalCot(c))}</td></tr></tfoot></table>
    <div style="color:#555">Valores sem IVA. O valor final depende dos dias reais em obra: na devolução faz-se o acerto.</div>
    ${titulo === 'Fatura proforma' ? `<div class="doc-box"><b>Como levantar</b>1. Pague no balcão. 2. Apresente esta proforma ou a fatura no ${esc(levantar.nome)}. 3. Aguarde que o seu nome seja chamado.</div>` : ''}
    ${c.estado === 'Paga' || c.estado === 'Levantada' ? `<div class="carimbo">PAGO · ${c.faturaNum}</div>` : ''}
  </div>`;
}
function verCotacao(id) {
  const c = cotacao(id);
  modal(`${c.estado === 'Pendente' || c.estado === 'Rejeitada' ? 'Cotação' : 'Proforma'} ${id}`, docProforma(c),
    `<button class="btn" onclick="fecharModal()">Fechar</button>${c.estado === 'Aprovada' && pode('pagamento') ? `<button class="btn" onclick="abrirPagamento('${id}')">Registar pagamento</button>` : ''}<button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function docFatura(f) {
  const o = obra(f.obraId), c = cliente(o.clienteId), a = armazem(f.armazemId);
  return `<div class="paper">${cabecalho('Fatura', f.num, `<div>Data: ${dt(f.data)}${f.pagoEm ? ' ' + hora(f.pagoEm) : ''}</div>${f.cotacaoId ? `<div>Proforma: ${f.cotacaoId}</div>` : ''}${f.guia ? `<div>Guia: ${f.guia}</div>` : ''}`, f.armazemOrigem || f.armazemId)}
    ${blocoCliente(c, o)}
    <div><b>${esc(f.tipo)}</b>${f.tipo === 'Aluguer' ? ' — paga no balcão, pelos dias previstos' : ' — diferença entre dias reais e dias faturados, e danos/perdas'}</div>
    <table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Dias</th><th class="n">Preço/dia</th><th class="n">Valor</th></tr></thead><tbody>
    ${f.linhas.map(l => `<tr><td class="code">${l.cod || '—'}</td><td>${esc(l.desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${l.dias === null ? '—' : l.dias}</td><td class="n">${mt(l.preco)}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="5">Total</td><td class="n">${mt(totalFat(f))}</td></tr></tfoot></table>
    ${f.pagamento ? `<div>Pago por <b>${esc(f.pagamento.metodo)}</b>${f.pagamento.ref ? ` · ref. ${esc(f.pagamento.ref)}` : ''}${f.pagamento.por ? ` · atendido por ${esc(f.pagamento.por)}` : ''}. Valores sem IVA.</div>` : '<div style="color:#555">Valores sem IVA.</div>'}
  </div>
  ${f.tipo === 'Aluguer' ? `<div class="cut">recortar · talão de levantamento</div>
  <div class="paper talao">
    <div class="talao-senha"><span>Senha</span><b>${f.senha}</b></div>
    <div><b style="font-size:15px">Talão de levantamento</b><br>Fatura ${f.num} · Proforma ${f.cotacaoId}<br>Cliente: <b>${esc(c.nome)}</b><br>Levantar no <b>${esc(a.nome)}</b><br>${esc(a.local)}<br>
      ${f.linhas.map(l => `${nf(l.qtd)} × ${l.cod}`).join(' · ')}<br><span style="color:#555">Apresente este talão no armazém e aguarde que o seu nome seja chamado.</span></div>
    ${f.estadoLev === 'Levantado' ? `<div class="carimbo">LEVANTADO · ${f.guia}</div>` : ''}
  </div>` : ''}`;
}
function verFatura(num) {
  modal(`Fatura ${num}`, docFatura(fatura(num)), `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   BALCÃO — Faturas
   ========================================================= */
function tabelaFaturas(fs, comCliente = true) {
  const tot = fs.reduce((s, f) => s + totalFat(f), 0);
  return `<div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Data</th>${comCliente ? '<th>Cliente</th>' : ''}<th>Obra</th><th>Armazém</th><th>Tipo</th><th>Levantamento</th><th class="n">Valor</th><th></th></tr></thead><tbody>
  ${fs.map(f => { const o = obra(f.obraId); return `<tr><td class="code">${f.num}</td><td>${dt(f.data)}</td>${comCliente ? `<td>${esc(nomeCliente(o.clienteId))}</td>` : ''}<td>${esc(o.nome)}</td><td>${armTag(f.armazemId)}</td><td>${pill(f.tipo)}</td><td>${f.tipo === 'Aluguer' ? pill(f.estadoLev, f.estadoLev === 'Levantado' ? f.guia : `${ROTULO[f.estadoLev]} · ${f.senha}`) : '—'}</td><td class="n">${mt(totalFat(f))}</td><td style="text-align:right"><button class="btn sm" onclick="verFatura('${f.num}')">Ver</button></td></tr>`; }).join('') || `<tr><td colspan="9" class="empty">Sem faturas no filtro escolhido.</td></tr>`}
  </tbody>${fs.length ? `<tfoot><tr><td colspan="${comCliente ? 7 : 6}">Total (${fs.length} faturas)</td><td class="n">${mt(tot)}</td><td></td></tr></tfoot>` : ''}</table></div>`;
}
function vFaturas() {
  const F = window._ff || (window._ff = {});
  const arm = armAtivo();
  let fs = [...S.faturas].filter(f => !arm || f.armazemId === arm || f.armazemOrigem === arm).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num));
  if (F.cli) fs = fs.filter(f => obra(f.obraId).clienteId === F.cli);
  if (F.obra) fs = fs.filter(f => f.obraId === F.obra);
  if (F.de) fs = fs.filter(f => f.data >= F.de);
  if (F.ate) fs = fs.filter(f => f.data <= F.ate);
  const sim = window._sim || (window._sim = { lev: '2026-11-01', dev: '2026-11-05', qtd: 10, cod: 'PR-200' });
  const dSim = diasCobrados(sim.lev, sim.dev);
  return `<div class="head"><div><h1>Faturas</h1><p>A fatura de aluguer é emitida quando o cliente paga no balcão. Na devolução sai a fatura de acerto. Uma fatura por obra, sem IVA.</p></div></div>
  <div class="card"><div class="toolbar">
    <select id="fCli" aria-label="Cliente" onchange="window._ff.cli=this.value;window._ff.obra='';render()"><option value="">Todos os clientes</option>${S.clientes.map(c => `<option value="${c.id}" ${F.cli === c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>
    <select id="fObra" aria-label="Obra" onchange="window._ff.obra=this.value;render()" ${F.cli ? '' : 'disabled'}><option value="">Todas as obras</option>${F.cli ? obrasDe(F.cli).map(o => `<option value="${o.id}" ${F.obra === o.id ? 'selected' : ''}>${esc(o.nome)}</option>`).join('') : ''}</select>
    <label class="muted" for="fDe">De</label><input id="fDe" type="date" value="${F.de || ''}" onchange="window._ff.de=this.value;render()" style="width:auto">
    <label class="muted" for="fAte">até</label><input id="fAte" type="date" value="${F.ate || ''}" onchange="window._ff.ate=this.value;render()" style="width:auto">
    <button class="btn sm ghost" onclick="window._ff={};render()">Limpar filtros</button>
  </div>${tabelaFaturas(fs)}</div>
  <div class="card"><h3>Simulador da regra de dias</h3>
    <div class="toolbar">
      <select id="sCod" aria-label="Artigo" onchange="window._sim.cod=this.value;render()" style="width:auto">${optArtigos(sim.cod)}</select>
      <label class="muted" for="sQ">Qtd</label><input id="sQ" type="number" min="1" value="${sim.qtd}" onchange="window._sim.qtd=+this.value;render()" style="width:80px">
      <label class="muted" for="sL">Levantado</label><input id="sL" type="date" value="${sim.lev}" onchange="window._sim.lev=this.value;render()" style="width:auto">
      <label class="muted" for="sD">Devolvido</label><input id="sD" type="date" value="${sim.dev}" onchange="window._sim.dev=this.value;render()" style="width:auto">
    </div>
    <div>Levantado a ${dt(sim.lev)} e devolvido a ${dt(sim.dev)}: <b>${dSim} dias cobrados</b> (não contam o dia de levantamento nem o de devolução).<br>
    ${nf(sim.qtd)} × ${dSim} dias × ${mt(artigo(sim.cod).preco)} = <b>${mt(sim.qtd * dSim * artigo(sim.cod).preco)}</b></div>
  </div>`;
}

/* =========================================================
   BALCÃO — Relatórios
   ========================================================= */
function vRelatorios() {
  const h = hoje(), arm = armAtivo();
  const R = window._rel || (window._rel = { de: h.slice(0, 8) + '01', ate: h });
  const doArm = f => !arm || f.armazemId === arm;
  const fs = S.faturas.filter(f => f.data >= R.de && f.data <= R.ate && doArm(f));
  const porCli = {};
  fs.forEach(f => { const o = obra(f.obraId), k = o.clienteId; porCli[k] = porCli[k] || { n: 0, v: 0, obras: {} }; porCli[k].n++; porCli[k].v += totalFat(f); porCli[k].obras[o.id] = (porCli[k].obras[o.id] || 0) + totalFat(f); });
  const tot = fs.reduce((s, f) => s + totalFat(f), 0);
  const meses = {}; S.faturas.filter(doArm).forEach(f => { const m = f.data.slice(0, 7); meses[m] = (meses[m] || 0) + totalFat(f); });
  const ms = Object.keys(meses).sort(), mMax = Math.max(1, ...Object.values(meses).map(Math.abs));
  const porArm = S.armazens.map(a => ({ a, v: S.faturas.filter(f => f.data >= R.de && f.data <= R.ate && f.armazemId === a.id).reduce((s, f) => s + totalFat(f), 0) }));
  const aMax = Math.max(1, ...porArm.map(x => Math.abs(x.v)));
  const NM = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `<div class="head"><div><h1>Relatórios de faturação</h1><p>${arm ? esc(nomeArm(arm)) : 'Todos os armazéns'} · por período, cliente e obra.</p></div>
    <div class="actions"><button class="btn" onclick="imprimirRelatorio()">Imprimir relatório</button></div></div>
  <div class="card"><div class="toolbar">
    <label class="muted" for="rDe">Período de</label><input id="rDe" type="date" value="${R.de}" onchange="window._rel.de=this.value;render()" style="width:auto">
    <label class="muted" for="rAte">até</label><input id="rAte" type="date" value="${R.ate}" onchange="window._rel.ate=this.value;render()" style="width:auto">
    ${ms.map(m => `<button class="btn sm" onclick="relMes('${m}')">${NM[+m.slice(5) - 1]} ${m.slice(0, 4)}</button>`).join('')}
  </div></div>
  <div class="grid g2">
    <div class="card"><h3>Clientes faturados no período</h3><div class="tbl-wrap" id="relTabela">${tabelaRelatorio(porCli, tot)}</div></div>
    <div class="card"><h3>Faturação por mês (MT)</h3>
      ${ms.map(m => `<div class="stock-row"><span>${NM[+m.slice(5) - 1]} ${m.slice(0, 4)}</span><div class="bar" style="height:14px"><span style="width:${Math.abs(meses[m]) / mMax * 100}%"></span></div><span class="num">${nf(Math.round(meses[m]))}</span></div>`).join('') || '<div class="empty">Sem faturas.</div>'}
      ${perfil() === 'admin' ? `<h3 style="margin-top:8px">Faturação por armazém no período</h3>
      ${porArm.map(x => `<div class="stock-row"><span>${esc(x.a.nome.replace('Armazém d', ''))}</span><div class="bar" style="height:14px"><span style="width:${Math.abs(x.v) / aMax * 100}%"></span></div><span class="num">${nf(Math.round(x.v))}</span></div>`).join('')}` : ''}
    </div>
  </div>`;
}
function tabelaRelatorio(porCli, tot) {
  return `<table><thead><tr><th>Cliente / obra</th><th class="n">Faturas</th><th class="n">Valor</th></tr></thead><tbody>
  ${Object.entries(porCli).map(([k, x]) => `<tr><td><b>${esc(nomeCliente(k))}</b></td><td class="n">${x.n}</td><td class="n"><b>${mt(x.v)}</b></td></tr>` +
    Object.entries(x.obras).map(([oid, v]) => `<tr><td style="padding-left:24px" class="muted">${esc(obra(oid).nome)}</td><td></td><td class="n muted">${mt(v)}</td></tr>`).join('')).join('') || '<tr><td colspan="3" class="empty">Sem faturas no período.</td></tr>'}
  </tbody><tfoot><tr><td>Total do período</td><td class="n">${Object.values(porCli).reduce((s, x) => s + x.n, 0)}</td><td class="n">${mt(tot)}</td></tr></tfoot></table>`;
}
function relMes(m) {
  const [y, mm] = m.split('-').map(Number);
  window._rel.de = m + '-01'; window._rel.ate = `${m}-${pad(new Date(Date.UTC(y, mm, 0)).getUTCDate(), 2)}`; render();
}
function imprimirRelatorio() {
  const R = window._rel, arm = armAtivo();
  modal('Relatório de faturação', `<div class="paper">${cabecalho('Relatório de faturação', `${dt(R.de)} a ${dt(R.ate)}`, '', arm)}${$('#relTabela').innerHTML}<div style="color:#555">Valores sem IVA.</div></div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   Clientes e obras
   ========================================================= */
function vClientes() {
  const q = (window._qc || '').toLowerCase();
  const cs = S.clientes.filter(c => !q || c.nome.toLowerCase().includes(q) || (c.nuit || '').includes(q));
  return `<div class="head"><div><h1>Clientes e obras</h1><p>Os clientes são comuns a todos os armazéns. Cada obra tem o seu material, saldo e faturas.</p></div>
    <div class="actions"><input id="qCli" type="search" placeholder="Procurar cliente ou NUIT" value="${esc(window._qc || '')}" oninput="window._qc=this.value;render();const e=$('#qCli');e.focus();e.setSelectionRange(e.value.length,e.value.length)" style="width:220px" aria-label="Procurar cliente">
    ${pode('cliente') ? `<button class="btn pri" onclick="novoCliente()">Novo cliente</button>` : ''}</div></div>
  ${cs.map(c => `<div class="card">
    <div class="head"><div><h2>${esc(c.nome)} ${pill(c.tipo)}</h2><p>${c.nuit ? `NUIT ${esc(c.nuit)} · ` : ''}${esc(c.morada)} · ${esc(c.contactos)}${c.alvara ? ` · ${esc(c.alvara)}` : ''}</p></div>
      <div class="actions">${pode('cliente') ? `<button class="btn sm" onclick="novaObra('${c.id}')">+ Nova obra</button>` : ''}${perfil() !== 'apontador' ? `<button class="btn sm" onclick="window._ff={cli:'${c.id}'};location.hash='#faturas'">Faturas do cliente</button>` : ''}</div></div>
    <div class="grid g3">${obrasDe(c.id).map(o => { const p = pecasNaObra(o.id); const fs = S.faturas.filter(f => f.obraId === o.id); return `
      <a href="#obra-${o.id}" class="card obra-card">
        <div><b>${esc(o.nome)}</b><div class="muted" style="font-size:12.5px">${esc(o.local)}</div></div>
        <div class="toolbar" style="justify-content:space-between"><span>${p ? `<span class="pill p-info">${nf(p)} peças no local</span>` : '<span class="pill p-mute">Sem material</span>'}</span>
        <span class="muted" style="font-size:12.5px">${fs.length} faturas · ${mt(fs.reduce((s, f) => s + totalFat(f), 0))}</span></div>
      </a>`; }).join('') || '<div class="empty">Sem obras.</div>'}</div></div>`).join('') || '<div class="card empty">Nenhum cliente encontrado.</div>'}`;
}
function movimentosObra(oid) {
  const gs = S.guias.filter(g => g.obraId === oid).sort((a, b) => a.data.localeCompare(b.data) || a.num.localeCompare(b.num));
  const saldo = {}; let tot = 0; const rows = [];
  gs.forEach(g => g.linhas.forEach(l => {
    const q = g.tipo === 'Entrega' ? l.qtd : -(l.qtd + (l.perd || 0));
    saldo[l.cod] = (saldo[l.cod] || 0) + q; tot += q;
    rows.push({ g, l, q, saldoArt: saldo[l.cod], tot });
  }));
  return rows;
}
function tabelaMapa(oid) {
  const rows = movimentosObra(oid);
  return `<table><thead><tr><th>Data</th><th>Guia</th><th>Tipo</th><th>Armazém</th><th>Código</th><th>Descrição</th><th class="n">Quantidade</th><th class="n">Saldo do artigo</th><th class="n">Saldo total</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${dt(r.g.data)}</td><td class="code">${r.g.num}</td><td>${r.g.tipo}</td><td>${esc(armazem(r.g.armazemId).sigla)}</td><td class="code">${r.l.cod}</td><td>${esc(artigo(r.l.cod).desc)}${r.l.perd ? ` <span class="txt-bad">(${r.l.perd} perdidas)</span>` : ''}</td><td class="n">${r.q > 0 ? '+' : '−'}${nf(Math.abs(r.q))}</td><td class="n">${nf(r.saldoArt)}</td><td class="n"><b>${nf(r.tot)}</b></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Sem movimentos.</td></tr>'}
  </tbody></table>`;
}
function tabelaInventario(oid) {
  const lotes = S.lotes.filter(l => l.obraId === oid && l.rest > 0).sort((a, b) => a.data.localeCompare(b.data)), h = hoje();
  return `<table><thead><tr><th>Código</th><th>Descrição</th><th>Guia</th><th>Saiu de</th><th>Levantado em</th><th class="n">Qtd no local</th><th class="n">Dias decorridos</th><th class="n">Dias faturados</th></tr></thead><tbody>
  ${lotes.map(l => { const d = Math.max(0, diasEntre(l.data, h)); return `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="code">${l.guia}</td><td>${esc(armazem(l.armazemId).sigla)}</td><td>${dt(l.data)}</td><td class="n">${nf(l.rest)}</td><td class="n">${d}</td><td class="n">${l.diasPrev}${d > l.diasPrev ? ' <span class="pill p-warn">excedido</span>' : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Sem material no local.</td></tr>'}
  </tbody>${lotes.length ? `<tfoot><tr><td colspan="5">Total no local</td><td class="n">${nf(lotes.reduce((s, l) => s + l.rest, 0))}</td><td colspan="2"></td></tr></tfoot>` : ''}</table>`;
}
function vObra(oid) {
  const o = obra(oid); if (!o) return `<div class="empty">Obra não encontrada.</div>`;
  const c = cliente(o.clienteId), tab = window._to || 'mapa';
  const fs = S.faturas.filter(f => f.obraId === oid);
  return `<div class="head"><div><a href="#clientes" class="muted">← Clientes e obras</a><h1>${esc(o.nome)}</h1><p>${esc(c.nome)} · ${esc(o.local)} · ${o.id}</p></div>
    <div class="actions">${pode('armazem') && pecasNaObra(oid) ? `<button class="btn" onclick="novaDevolucao('${oid}')">Registar devolução</button>` : ''}${pode('cotacao') ? `<button class="btn pri" onclick="novaCotacaoObra('${oid}')">Nova cotação para esta obra</button>` : ''}</div></div>
  <div class="grid g4">
    <div class="card kpi"><span class="lbl">Peças no local</span><span class="val">${nf(pecasNaObra(oid))}</span></div>
    <div class="card kpi"><span class="lbl">Guias emitidas</span><span class="val">${S.guias.filter(g => g.obraId === oid).length}</span></div>
    <div class="card kpi"><span class="lbl">Faturas</span><span class="val">${fs.length}</span></div>
    <div class="card kpi"><span class="lbl">Total faturado</span><span class="val">${mt(fs.reduce((s, f) => s + totalFat(f), 0)).replace(' MT', '')}</span><span class="sub">MT</span></div>
  </div>
  <div class="tabs">${[['mapa', 'Mapa de movimentos'], ['inv', 'Inventário actual'], ['fat', 'Faturas da obra']].map(t => `<button class="${tab === t[0] ? 'on' : ''}" onclick="window._to='${t[0]}';render()">${t[1]}</button>`).join('')}</div>
  <div class="card">
    ${tab === 'mapa' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Entregas aumentam o saldo; devoluções e perdas reduzem-no.</span><button class="btn sm" onclick="imprimirMapa('${oid}')">Imprimir mapa</button></div><div class="tbl-wrap">${tabelaMapa(oid)}</div>` : ''}
    ${tab === 'inv' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Material que ainda está na obra, por lote levantado.</span><button class="btn sm" onclick="imprimirInventario('${oid}')">Imprimir inventário</button></div><div class="tbl-wrap">${tabelaInventario(oid)}</div>` : ''}
    ${tab === 'fat' ? tabelaFaturas(fs, false) : ''}
  </div>`;
}
function novaCotacaoObra(oid) {
  const o = obra(oid); novaCotacao(); M.nome = nomeCliente(o.clienteId); M.local = o.local; redesenhar(); actTotal();
}
function imprimirMapa(oid) {
  const o = obra(oid);
  modal('Mapa de controlo da obra', `<div class="paper">${cabecalho('Mapa de movimentos', o.id, `<div>Emitido em ${dt(hoje())}</div>`)}${blocoCliente(cliente(o.clienteId), o)}${tabelaMapa(oid)}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function imprimirInventario(oid) {
  const o = obra(oid);
  modal('Inventário da obra', `<div class="paper">${cabecalho('Inventário em obra', o.id, `<div>Em ${dt(hoje())}</div>`)}${blocoCliente(cliente(o.clienteId), o)}${tabelaInventario(oid)}<div class="sigs"><div>O apontador</div><div></div><div>O cliente</div></div></div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function novoCliente() {
  M = { tipo: 'cli', c: { tipo: 'Empresa', nome: '', nuit: '', morada: '', alvara: '', contactos: '' } };
  modal('Novo cliente', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCliente()">Gravar</button>`);
  redesenhar();
}
CORPOS.cli = () => {
  const c = M.c;
  return `<div class="seg"><button class="${c.tipo === 'Particular' ? 'on' : ''}" onclick="M.c.tipo='Particular';redesenhar()">Particular</button><button class="${c.tipo === 'Empresa' ? 'on' : ''}" onclick="M.c.tipo='Empresa';redesenhar()">Empresa</button></div>
  <div class="form"><div class="field full"><label for="nN">Nome</label><input id="nN" value="${esc(c.nome)}" oninput="M.c.nome=this.value"></div>
  ${c.tipo === 'Empresa' ? `<div class="field"><label for="nU">NUIT</label><input id="nU" value="${esc(c.nuit)}" oninput="M.c.nuit=this.value" maxlength="9"></div><div class="field"><label for="nA">Alvará</label><input id="nA" value="${esc(c.alvara)}" oninput="M.c.alvara=this.value"></div>` : ''}
  <div class="field full"><label for="nM">Morada</label><input id="nM" value="${esc(c.morada)}" oninput="M.c.morada=this.value"></div>
  <div class="field full"><label for="nC">Contactos</label><input id="nC" value="${esc(c.contactos)}" oninput="M.c.contactos=this.value"></div></div>`;
};
function gravarCliente() { if (tentar(() => criarCliente(M.c))) { fecharModal(); salvarERender(); toast('Cliente registado.'); } }
function novaObra(cid) {
  M = { tipo: 'ob', cid, nome: '', local: '' };
  modal(`Nova obra — ${cliente(cid).nome}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarObra()">Gravar</button>`);
  redesenhar();
}
CORPOS.ob = () => `<div class="form"><div class="field"><label for="obN">Nome da obra</label><input id="obN" value="${esc(M.nome)}" oninput="M.nome=this.value"></div>
  <div class="field"><label for="obL">Local / centro de custo</label><input id="obL" value="${esc(M.local)}" oninput="M.local=this.value" placeholder="Província — cidade"></div></div>`;
function gravarObra() {
  if (!M.local.trim()) return toast('Indique o local da obra.');
  if (tentar(() => criarObra(M.cid, M.nome, M.local))) { fecharModal(); salvarERender(); toast('Obra criada.'); }
}

/* =========================================================
   ARMAZÉM — Fila de levantamento
   ========================================================= */
function vFila() {
  const arm = armAtivo(), q = (window._qf || '').trim().toLowerCase();
  const fila = pendentes(arm).sort((a, b) => a.pagoEm.localeCompare(b.pagoEm));
  const casa = f => !q || [f.num, f.cotacaoId, f.senha, nomeCliente(obra(f.obraId).clienteId)].some(x => x.toLowerCase().includes(q));
  const vis = fila.filter(casa);
  // Proforma / fatura procurada que não está nesta fila
  let aviso = '';
  if (q && !vis.length) {
    const c = S.cotacoes.find(x => x.id.toLowerCase() === q || x.faturaNum?.toLowerCase() === q);
    const f = c?.faturaNum ? fatura(c.faturaNum) : S.faturas.find(x => x.num.toLowerCase() === q);
    if (c && c.estado === 'Aprovada') aviso = `A proforma ${c.id} ainda <b>não foi paga</b>. O cliente deve pagar primeiro no balcão.`;
    else if (c && c.estado === 'Pendente') aviso = `A cotação ${c.id} ainda não foi aprovada nem paga.`;
    else if (f && f.estadoLev === 'Levantado') aviso = `O material da fatura ${f.num} já foi levantado a ${dt(f.levantadoEm)} (guia ${f.guia}).`;
    else if (f && arm && f.armazemId !== arm) aviso = `A fatura ${f.num} é para levantar no <b>${esc(nomeArm(f.armazemId))}</b>, não neste armazém.`;
    else aviso = 'Nenhuma proforma, fatura ou cliente encontrado com esse texto.';
  }
  const hojeLev = S.faturas.filter(f => f.tipo === 'Aluguer' && f.estadoLev === 'Levantado' && f.levantadoEm === hoje() && (!arm || f.armazemId === arm));
  return `<div class="head"><div><h1>Fila de levantamento</h1><p>${arm ? esc(nomeArm(arm)) : 'Todos os armazéns'} · clientes que já pagaram no balcão, por ordem de pagamento.</p></div>
    <div class="actions"><a class="btn" href="#chamada">Abrir ecrã de chamada</a></div></div>
  <div class="card"><div class="toolbar">
    <input id="qFila" type="search" placeholder="N.º da proforma, da fatura, senha ou nome do cliente" value="${esc(window._qf || '')}" oninput="window._qf=this.value;render();const e=$('#qFila');e.focus();e.setSelectionRange(e.value.length,e.value.length)" aria-label="Procurar na fila" style="flex:1;min-width:220px">
    <span class="muted">${fila.length} na fila · ${fila.filter(f => f.estadoLev === 'Chamado').length} chamados</span>
  </div>${aviso ? `<div class="note">${aviso}</div>` : ''}</div>
  <div class="fila">${vis.map(cartaoFila).join('') || (!q ? '<div class="card empty">Ninguém na fila. Quando o balcão registar um pagamento, o cliente aparece aqui.</div>' : '')}</div>
  ${hojeLev.length ? `<div class="card"><h3>Levantados hoje</h3><div class="tbl-wrap"><table><thead><tr><th>Senha</th><th>Cliente</th><th>Fatura</th><th>Guia</th><th class="n">Peças</th></tr></thead><tbody>
    ${hojeLev.map(f => `<tr><td class="code">${f.senha}</td><td>${esc(nomeCliente(obra(f.obraId).clienteId))}</td><td class="code">${f.num}</td><td><button class="btn ghost sm" onclick="verGuia('${f.guia}')">${f.guia}</button></td><td class="n">${nf(somaLinhas(f.linhas))}</td></tr>`).join('')}
  </tbody></table></div></div>` : ''}`;
}
function cartaoFila(f) {
  const o = obra(f.obraId), c = cliente(o.clienteId), arm = armAtivo();
  const falta = f.linhas.filter(l => l.qtd > noArmazem(f.armazemId, l.cod));
  return `<div class="card fila-card ${f.estadoLev === 'Chamado' ? 'chamado' : ''}">
    <div class="fila-top"><div class="senha">${f.senha}</div><div style="min-width:0"><b class="fila-nome">${esc(c.nome)}</b><div class="muted" style="font-size:12.5px">${esc(o.nome)} · ${esc(o.local)}</div><div style="margin-top:4px">${pill(f.estadoLev)}</div></div></div>
    <div class="fila-info">Fatura <b class="code">${f.num}</b> · Proforma <span class="code">${f.cotacaoId}</span> · pago às ${hora(f.pagoEm)} (${esc(f.pagamento.metodo)})
      ${f.armazemOrigem !== f.armazemId ? `<br><span class="pill p-info">Cotação feita no ${esc(nomeArm(f.armazemOrigem))}</span>` : ''}${arm ? '' : ` ${armTag(f.armazemId)}`}</div>
    <div class="fila-itens">${f.linhas.map(l => `<span><b>${nf(l.qtd)}</b> × ${l.cod}</span>`).join('')}</div>
    ${falta.length ? `<div class="note bad">Falta no armazém: ${falta.map(l => l.cod).join(', ')}</div>` : ''}
    <div class="actions">
      ${f.estadoLev === 'Aguarda' ? `<button class="btn pri" onclick="chamar('${f.num}')">Chamar cliente</button>` : `<button class="btn" onclick="chamar('${f.num}')">Chamar de novo</button><button class="btn ghost" onclick="naoCompareceu('${f.num}');salvarERender()">Não compareceu</button>`}
      <button class="btn ${f.estadoLev === 'Chamado' ? 'pri' : ''}" onclick="abrirEntrega('${f.num}')">Entregar material</button>
      <button class="btn ghost" onclick="verFatura('${f.num}')">Ver fatura</button>
    </div></div>`;
}
function falar(texto) {
  try {
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(texto); u.lang = 'pt-PT'; u.rate = 0.95;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  } catch (e) {}
}
function chamar(num) {
  const f = tentar(() => chamarCliente(num, agora())); if (!f) return;
  const nome = nomeCliente(obra(f.obraId).clienteId);
  salvarERender();
  falar(`Senha ${f.senha.split('-').join(' ')}. ${nome}. Dirija-se ao balcão de levantamento.`);
  toast(`${nome} chamado (senha ${f.senha}).`);
}

/* Ecrã de chamada — para um televisor no armazém */
function vChamada() {
  const arm = armAtivo();
  const ch = S.chamadas.filter(c => !arm || c.armazemId === arm);
  const actual = ch[0] && fatura(ch[0].fatura);
  const espera = pendentes(arm).filter(f => f.estadoLev === 'Aguarda').sort((a, b) => a.pagoEm.localeCompare(b.pagoEm));
  return `<div class="ecra">
    <div class="ecra-top"><span>${esc(S.empresa.nome)} · ${arm ? esc(nomeArm(arm)) : 'Todos os armazéns'}</span>
      <span class="actions"><button class="btn sm" onclick="try{document.documentElement.requestFullscreen()}catch(e){}">Ecrã inteiro</button><a class="btn sm" href="#fila">Voltar à fila</a></span></div>
    ${actual ? `<div class="ecra-actual ${actual.estadoLev === 'Chamado' ? '' : 'antigo'}">
      <div class="ecra-lbl">${actual.estadoLev === 'Chamado' ? 'A ser atendido' : 'Última chamada'}</div>
      <div class="ecra-senha">${actual.senha}</div>
      <div class="ecra-nome">${esc(nomeCliente(obra(actual.obraId).clienteId))}</div>
      <div class="ecra-sub">Dirija-se ao balcão de levantamento · ${hora(ch[0].quando)}</div></div>`
    : `<div class="ecra-actual antigo"><div class="ecra-nome">Aguarde a sua vez</div><div class="ecra-sub">Os nomes aparecem aqui quando forem chamados</div></div>`}
    <div class="ecra-cols">
      <div><h3>Chamados anteriormente</h3>${ch.slice(1, 6).map(c => { const f = fatura(c.fatura); return `<div class="ecra-linha"><b>${f.senha}</b><span>${esc(nomeCliente(obra(f.obraId).clienteId))}</span><span>${hora(c.quando)}</span></div>`; }).join('') || '<div class="ecra-linha">—</div>'}</div>
      <div><h3>Em espera (${espera.length})</h3>${espera.slice(0, 6).map(f => `<div class="ecra-linha"><b>${f.senha}</b><span>${esc(nomeCliente(obra(f.obraId).clienteId))}</span><span></span></div>`).join('') || '<div class="ecra-linha">Ninguém em espera</div>'}</div>
    </div></div>`;
}

/* Entrega do material ao cliente chamado */
function abrirEntrega(num) {
  const f = fatura(num);
  M = { tipo: 'ent', num, data: hoje(), matricula: '', motorista: '', apontador: perfil() === 'apontador' ? utilizadorActual().nome : '' };
  modal(`Entregar material — senha ${f.senha}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="confirmarEntrega()">Confirmar entrega e emitir guia</button>`, true);
  redesenhar();
}
CORPOS.ent = () => {
  const f = fatura(M.num), o = obra(f.obraId);
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente</b>${esc(nomeCliente(o.clienteId))}<br><span class="muted">Fatura ${f.num} · paga ${dt(f.pagoEm)} ${hora(f.pagoEm)}</span></div>
    <div class="doc-box"><b>Obra de destino</b>${esc(o.nome)}<br><span class="muted">${esc(o.local)}</span></div></div>
  <div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th><th class="n">A entregar</th><th class="n">No armazém</th></tr></thead><tbody>
  ${f.linhas.map(l => { const d = noArmazem(f.armazemId, l.cod); return `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="n"><b>${nf(l.qtd)}</b></td><td class="n ${l.qtd > d ? 'txt-bad' : ''}">${nf(d)}</td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="form">
    <div class="field"><label for="eData">Data de carregamento</label><input id="eData" type="date" value="${M.data}" oninput="M.data=this.value"></div>
    <div class="field"><label for="eMat">Matrícula da viatura</label><input id="eMat" value="${esc(M.matricula)}" oninput="M.matricula=this.value" placeholder="AAA 000 MC"></div>
    <div class="field"><label for="eMot">Motorista</label><input id="eMot" value="${esc(M.motorista)}" oninput="M.motorista=this.value"></div>
    <div class="field"><label for="eApo">Apontador</label><input id="eApo" value="${esc(M.apontador)}" oninput="M.apontador=this.value"></div>
  </div>
  <div class="note">Confira as peças antes de confirmar. A guia sai do stock do ${esc(nomeArm(f.armazemId))} e o material passa a contar na obra.</div>`;
};
function confirmarEntrega() {
  const g = tentar(() => entregarMaterial(M.num, M)); if (!g) return;
  fecharModal(); salvarERender(); toast(`${g.num} emitida. Material entregue.`); verGuia(g.num);
}

/* =========================================================
   ARMAZÉM — Guias e devoluções
   ========================================================= */
function vGuias() {
  const arm = armAtivo(), f = window._fg || 'Todas';
  const gs = S.guias.filter(g => (!arm || g.armazemId === arm) && (f === 'Todas' || g.tipo === f)).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num));
  return `<div class="head"><div><h1>Guias de entrega e devolução</h1><p>${arm ? esc(nomeArm(arm)) : 'Todos os armazéns'}. As guias de entrega saem da fila de levantamento; as devoluções registam-se aqui.</p></div>
    <div class="actions"><button class="btn pri" onclick="novaDevolucao()">Registar devolução</button></div></div>
  <div class="seg">${['Todas', 'Entrega', 'Devolução'].map(x => `<button class="${f === x ? 'on' : ''}" onclick="window._fg='${x}';render()">${x}</button>`).join('')}</div>
  <div class="card"><div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Tipo</th><th>Data</th><th>Armazém</th><th>Cliente</th><th>Obra</th><th class="n">Peças</th><th>Apontador</th><th></th></tr></thead><tbody>
  ${gs.map(g => { const o = obra(g.obraId); return `<tr><td class="code">${g.num}</td><td>${pill(g.tipo)}</td><td>${dt(g.data)}</td><td>${armTag(g.armazemId)}</td><td>${esc(nomeCliente(o.clienteId))}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a></td><td class="n">${nf(g.linhas.reduce((s, l) => s + l.qtd + (l.perd || 0), 0))}</td><td>${esc(g.apontador)}</td><td style="text-align:right"><button class="btn sm" onclick="verGuia('${g.num}')">Ver / imprimir</button></td></tr>`; }).join('') || `<tr><td colspan="9" class="empty">Sem guias.</td></tr>`}
  </tbody></table></div></div>`;
}
function novaDevolucao(obraId) {
  const o = obraId ? obra(obraId) : null;
  M = { tipo: 'dev', clienteId: o?.clienteId || '', obraId: obraId || '', armazemId: armPadrao(), data: hoje(), matricula: '', motorista: '', apontador: perfil() === 'apontador' ? utilizadorActual().nome : '', danos: 0, obs: '', linhas: {} };
  modal('Registar devolução', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarDevolucao()">Registar devolução</button>`, true);
  redesenhar();
}
CORPOS.dev = () => {
  const saldo = M.obraId ? saldoObra(M.obraId) : {}, cods = Object.keys(saldo);
  const clientesComMaterial = S.clientes.filter(c => obrasDe(c.id).some(o => pecasNaObra(o.id) > 0));
  return `<div class="form">
    <div class="field"><label for="dCli">Cliente</label><select id="dCli" onchange="M.clienteId=this.value;M.obraId='';M.linhas={};redesenhar()"><option value="">Seleccione…</option>${clientesComMaterial.map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="dObra">Obra de origem</label><select id="dObra" onchange="M.obraId=this.value;M.linhas={};redesenhar()" ${M.clienteId ? '' : 'disabled'}><option value="">Seleccione a obra…</option>${M.clienteId ? obrasDe(M.clienteId).filter(o => pecasNaObra(o.id)).map(o => `<option value="${o.id}" ${o.id === M.obraId ? 'selected' : ''}>${esc(o.nome)} — ${nf(pecasNaObra(o.id))} peças</option>`).join('') : ''}</select></div>
    <div class="field"><label for="dArm">Armazém que recebe</label><select id="dArm" ${perfil() === 'admin' ? '' : 'disabled'} onchange="M.armazemId=this.value;redesenhar()">${optArmazens(M.armazemId)}</select></div>
    <div class="field"><label for="dData">Data de devolução</label><input id="dData" type="date" value="${M.data}" oninput="M.data=this.value"></div>
    <div class="field"><label for="dMat">Matrícula da viatura</label><input id="dMat" value="${esc(M.matricula)}" oninput="M.matricula=this.value"></div>
    <div class="field"><label for="dMot">Motorista</label><input id="dMot" value="${esc(M.motorista)}" oninput="M.motorista=this.value"></div>
    <div class="field"><label for="dApo">Apontador</label><input id="dApo" value="${esc(M.apontador)}" oninput="M.apontador=this.value"></div>
  </div>
  ${M.obraId ? `<div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Na obra</th><th class="n">Devolvidas</th><th class="n">Das quais danificadas</th><th class="n">Perdidas</th><th></th></tr></thead><tbody>
    ${cods.map(cod => { const l = M.linhas[cod] || (M.linhas[cod] = { cod, qtd: 0, danif: 0, perd: 0 }); return `<tr><td><span class="code">${cod}</span> ${esc(artigo(cod).desc)}</td><td class="n">${nf(saldo[cod])}</td>
      <td class="n"><input id="dq-${cod}" aria-label="Devolvidas ${cod}" type="number" min="0" max="${saldo[cod]}" value="${l.qtd}" oninput="M.linhas['${cod}'].qtd=+this.value"></td>
      <td class="n"><input id="dd-${cod}" aria-label="Danificadas ${cod}" type="number" min="0" value="${l.danif}" oninput="M.linhas['${cod}'].danif=+this.value"></td>
      <td class="n"><input id="dp-${cod}" aria-label="Perdidas ${cod}" type="number" min="0" value="${l.perd}" oninput="M.linhas['${cod}'].perd=+this.value"></td>
      <td><button class="btn sm ghost" onclick="M.linhas['${cod}'].qtd=${saldo[cod]};redesenhar()">Tudo</button></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="form"><div class="field"><label for="dDan">Valor a cobrar por danos e perdas (MT, acordado com o cliente)</label><input id="dDan" type="number" min="0" value="${M.danos}" oninput="M.danos=+this.value"></div>
    <div class="field"><label for="dObs">Observações</label><input id="dObs" value="${esc(M.obs)}" oninput="M.obs=this.value" placeholder="Ex.: 2 chapas empenadas"></div></div>
    <div class="note">O material devolvido entra no stock do ${esc(nomeArm(M.armazemId))}, mesmo que tenha saído de outro armazém. O acerto é calculado peça a peça e lote a lote: dias reais menos dias já faturados.</div>`
    : `<div class="empty">Seleccione o cliente e a obra para ver o material no local.</div>`}`;
};
function gravarDevolucao() {
  const r = tentar(() => registarDevolucao({ ...M, linhas: Object.values(M.linhas) })); if (!r) return;
  fecharModal(); salvarERender();
  toast(r.f ? `${r.g.num} registada. Fatura de acerto ${r.f.num}: ${mt(totalFat(r.f))}.` : `${r.g.num} registada. Sem acerto a faturar.`);
  verGuia(r.g.num);
}
function docGuia(g, via) {
  const o = obra(g.obraId), c = cliente(o.clienteId), ent = g.tipo === 'Entrega';
  return `<div class="paper">${cabecalho(ent ? 'Guia de entrega' : 'Guia de devolução', g.num, `<div style="margin-top:4px"><span class="via">${via}</span></div>${g.fatura ? `<div>Fatura ${g.fatura}</div>` : ''}`, g.armazemId)}
    ${blocoCliente(c, o)}
    <div class="doc-cols"><div class="doc-box"><b>${ent ? 'Data de carregamento' : 'Data de devolução'}</b>${dt(g.data)}</div>
      <div class="doc-box"><b>Transporte</b>Viatura ${esc(g.matricula)} · Motorista ${esc(g.motorista)} · Apontador ${esc(g.apontador)}</div></div>
    <table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Quantidade</th>${ent ? '' : '<th class="n">Danificadas</th><th class="n">Perdidas</th>'}</tr></thead><tbody>
    ${g.linhas.map(l => `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="n">${nf(l.qtd)}</td>${ent ? '' : `<td class="n">${l.danif || '—'}</td><td class="n">${l.perd || '—'}</td>`}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="2">Total de peças</td><td class="n">${nf(somaLinhas(g.linhas))}</td>${ent ? '' : `<td></td><td class="n">${nf(g.linhas.reduce((s, l) => s + (l.perd || 0), 0)) || '—'}</td>`}</tr></tfoot></table>
    ${g.obs ? `<div><b>Observações:</b> ${esc(g.obs)}</div>` : ''}
    <div class="sigs"><div>O motorista</div><div>O apontador</div><div>O cliente / recebedor</div></div></div>`;
}
function verGuia(num) {
  const g = S.guias.find(x => x.num === num);
  modal(`${g.tipo === 'Entrega' ? 'Guia de entrega' : 'Guia de devolução'} ${g.num}`,
    docGuia(g, 'ORIGINAL — CLIENTE') + `<div class="cut">recortar · 2.ª via</div>` + docGuia(g, 'DUPLICADO — EMPRESA'),
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir 2 vias</button>`, true);
}

/* =========================================================
   Stock por armazém
   ========================================================= */
function vStock() {
  const arm = armAtivo(), cat = window._cat || 'Todas';
  const cats = [...new Set(S.artigos.map(a => a.cat))];
  const as = S.artigos.filter(a => cat === 'Todas' || a.cat === cat);
  const soma = fn => as.reduce((s, a) => s + fn(a.cod), 0);
  const tabArm = arm ? `<div class="card"><h3>${esc(nomeArm(arm))}</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Preço/dia</th><th class="n">Total do armazém</th><th class="n">Em obras</th><th class="n">No armazém</th><th class="n">Reservado</th><th class="n">Disponível</th><th class="n">Total em todos</th></tr></thead><tbody>
    ${as.map(a => { const t = stockTotal(arm, a.cod), d = disponivel(arm, a.cod); return `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td><td class="n">${mt(a.preco)}</td><td class="n">${nf(t)}</td><td class="n">${nf(alugado(arm, a.cod))}</td><td class="n">${nf(noArmazem(arm, a.cod))}</td><td class="n">${nf(reservado(arm, a.cod)) || '—'}</td><td class="n"><b>${nf(d)}</b> ${t && d < t * 0.2 ? '<span class="pill p-bad">baixo</span>' : ''}</td><td class="n muted">${nf(stockTotal(null, a.cod))}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="3">Totais</td><td class="n">${nf(soma(c => stockTotal(arm, c)))}</td><td class="n">${nf(soma(c => alugado(arm, c)))}</td><td class="n">${nf(soma(c => noArmazem(arm, c)))}</td><td class="n">${nf(soma(c => reservado(arm, c)))}</td><td class="n">${nf(soma(c => disponivel(arm, c)))}</td><td class="n">${nf(soma(c => stockTotal(null, c)))}</td></tr></tfoot></table></div>
    <p class="muted" style="margin:0;font-size:12.5px"><b>Reservado</b>: já pago no balcão, à espera de levantamento. <b>Disponível</b>: o que ainda se pode vender (no armazém menos reservado).</p></div>` : '';
  const matriz = `<div class="card"><h3>Total de cada artigo em cada armazém</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th>${S.armazens.map(x => `<th class="n">${esc(x.nome.replace('Armazém d', '').replace(/^[ae] /, ''))}<div class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">total · disponível</div></th>`).join('')}<th class="n">Total geral</th>${pode('artigo') ? '<th></th>' : ''}</tr></thead><tbody>
    ${as.map(a => `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td>${S.armazens.map(x => `<td class="n ${x.id === arm ? 'col-on' : ''}">${nf(stockTotal(x.id, a.cod))} · <span class="${disponivel(x.id, a.cod) ? '' : 'txt-bad'}">${nf(disponivel(x.id, a.cod))}</span></td>`).join('')}<td class="n"><b>${nf(stockTotal(null, a.cod))}</b> · ${nf(disponivel(null, a.cod))}</td>${pode('artigo') ? `<td><button class="btn sm" onclick="editarArtigo('${a.cod}')">Editar</button></td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="2">Totais</td>${S.armazens.map(x => `<td class="n">${nf(soma(c => stockTotal(x.id, c)))} · ${nf(soma(c => disponivel(x.id, c)))}</td>`).join('')}<td class="n">${nf(soma(c => stockTotal(null, c)))} · ${nf(soma(c => disponivel(null, c)))}</td>${pode('artigo') ? '<td></td>' : ''}</tr></tfoot></table></div></div>`;
  return `<div class="head"><div><h1>Stock</h1><p>Cada armazém tem o seu material. Cada medida é um artigo próprio, com código e preço diário.</p></div>
    <div class="actions">${pode('artigo') ? `<button class="btn" onclick="novoArmazem()">Novo armazém</button><button class="btn pri" onclick="editarArtigo()">Novo artigo</button>` : ''}</div></div>
  <div class="seg">${['Todas', ...cats].map(c => `<button class="${cat === c ? 'on' : ''}" onclick="window._cat='${c}';render()">${c}</button>`).join('')}</div>
  ${tabArm}${matriz}`;
}
function editarArtigo(cod) {
  const a = cod ? artigo(cod) : null;
  M = { tipo: 'art', orig: cod || null, a: a ? { ...a } : { cod: '', cat: 'Prumo', medida: '', desc: '', preco: 0 },
    st: Object.fromEntries(S.armazens.map(x => [x.id, a ? stockTotal(x.id, cod) : 0])) };
  modal(a ? `Editar ${cod}` : 'Novo artigo', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarArtigo()">Gravar</button>`);
  redesenhar();
}
CORPOS.art = () => {
  const a = M.a, cats = [...new Set(S.artigos.map(x => x.cat))];
  return `<div class="form">
    <div class="field"><label for="aC">Código</label><input id="aC" value="${esc(a.cod)}" oninput="M.a.cod=this.value.toUpperCase()" ${M.orig ? 'disabled' : ''} placeholder="Ex.: PR-300"></div>
    <div class="field"><label for="aK">Categoria</label><input id="aK" list="cats" value="${esc(a.cat)}" oninput="M.a.cat=this.value"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="field"><label for="aMd">Medida</label><input id="aMd" value="${esc(a.medida)}" oninput="M.a.medida=this.value" placeholder="Ex.: 3,00 m"></div>
    <div class="field"><label for="aP">Preço de aluguer diário (MT)</label><input id="aP" type="number" min="0" step="0.5" value="${a.preco}" oninput="M.a.preco=+this.value"></div>
    <div class="field full"><label for="aD">Descrição</label><input id="aD" value="${esc(a.desc)}" oninput="M.a.desc=this.value"></div>
  </div>
  <h3>Quantidade total em cada armazém</h3>
  <div class="form">${S.armazens.map(x => `<div class="field"><label for="st-${x.id}">${esc(x.nome)}${M.orig ? ` <span class="muted">(${nf(alugado(x.id, M.orig))} em obras, ${nf(reservado(x.id, M.orig))} reservadas)</span>` : ''}</label><input id="st-${x.id}" type="number" min="0" value="${M.st[x.id]}" oninput="M.st['${x.id}']=+this.value"></div>`).join('')}</div>
  ${M.orig ? '<div class="note">Alterar o preço afecta só as novas cotações. Os lotes já levantados mantêm o preço do dia em que saíram.</div>' : ''}`;
};
function gravarArtigo() {
  const a = M.a;
  if (!a.cod || !a.desc || !a.cat) return toast('Preencha código, categoria e descrição.');
  for (const x of S.armazens) {
    const min = M.orig ? alugado(x.id, M.orig) + reservado(x.id, M.orig) : 0;
    if (M.st[x.id] < min) return toast(`${x.nome}: o total não pode ser inferior a ${min} (em obras + reservadas).`);
  }
  if (M.orig) Object.assign(artigo(M.orig), a);
  else { if (artigo(a.cod)) return toast('Já existe um artigo com esse código.'); S.artigos.push(a); }
  S.armazens.forEach(x => { S.stock[x.id] = S.stock[x.id] || {}; S.stock[x.id][a.cod] = M.st[x.id]; });
  fecharModal(); salvarERender(); toast('Artigo gravado.');
}
function novoArmazem() {
  M = { tipo: 'arm', nome: '', sigla: '', local: '', contactos: '' };
  modal('Novo armazém', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarArmazem()">Criar armazém</button>`);
  redesenhar();
}
CORPOS.arm = () => `<div class="form">
  <div class="field"><label for="wN">Nome</label><input id="wN" value="${esc(M.nome)}" oninput="M.nome=this.value" placeholder="Ex.: Armazém da Beira"></div>
  <div class="field"><label for="wS">Sigla (2 letras, usada nas senhas)</label><input id="wS" value="${esc(M.sigla)}" maxlength="2" oninput="M.sigla=this.value.toUpperCase()" placeholder="BR"></div>
  <div class="field full"><label for="wL">Morada</label><input id="wL" value="${esc(M.local)}" oninput="M.local=this.value"></div>
  <div class="field full"><label for="wC">Contactos</label><input id="wC" value="${esc(M.contactos)}" oninput="M.contactos=this.value"></div></div>
  <div class="note">O armazém começa sem material. Depois indique as quantidades em cada artigo (botão Editar).</div>`;
function gravarArmazem() {
  if (!M.nome.trim() || !/^[A-Z]{2}$/.test(M.sigla)) return toast('Indique o nome e uma sigla de 2 letras.');
  if (S.armazens.some(a => a.sigla === M.sigla)) return toast('Já existe um armazém com essa sigla.');
  const id = 'AR-' + M.sigla;
  S.armazens.push({ id, sigla: M.sigla, nome: M.nome.trim(), local: M.local, contactos: M.contactos });
  S.stock[id] = Object.fromEntries(S.artigos.map(a => [a.cod, 0]));
  fecharModal(); salvarERender(); toast('Armazém criado.');
}

/* =========================================================
   Configurações e utilizadores
   ========================================================= */
function vConfig() {
  const e = S.empresa;
  return `<div class="head"><div><h1>Configurações</h1><p>Dados da empresa, armazéns e utilizadores.</p></div></div>
  <div class="grid g2">
    <div class="card"><h3>Dados da empresa</h3><div class="form">
      <div class="field full"><label for="eN">Nome</label><input id="eN" value="${esc(e.nome)}" onchange="S.empresa.nome=this.value;salvarERender()"></div>
      <div class="field"><label for="eU">NUIT</label><input id="eU" value="${esc(e.nuit)}" onchange="S.empresa.nuit=this.value;guardar()"></div>
      <div class="field"><label for="eP">Dias previstos por omissão</label><input id="eP" type="number" min="1" value="${S.diasPrevPadrao}" onchange="S.diasPrevPadrao=+this.value;guardar()"></div>
      <div class="field full"><label for="eM">Sede</label><input id="eM" value="${esc(e.morada)}" onchange="S.empresa.morada=this.value;guardar()"></div>
      <div class="field full"><label for="eC">Contactos</label><input id="eC" value="${esc(e.contactos)}" onchange="S.empresa.contactos=this.value;guardar()"></div>
    </div></div>
    <div class="card"><h3>Armazéns</h3>
      <div class="tbl-wrap"><table><thead><tr><th>Sigla</th><th>Armazém</th><th class="n">Utilizadores</th><th class="n">Peças</th></tr></thead><tbody>
      ${S.armazens.map(a => `<tr><td>${armTag(a.id)}</td><td><b>${esc(a.nome)}</b><div class="muted" style="font-size:12px">${esc(a.local)}</div></td><td class="n">${S.utilizadores.filter(u => u.armazemId === a.id && u.activo).length}</td><td class="n">${nf(S.artigos.reduce((s, x) => s + stockTotal(a.id, x.cod), 0))}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="actions"><button class="btn" onclick="novoArmazem()">Novo armazém</button><a class="btn ghost" href="#stock">Gerir stock</a></div>
      <h3>Regra de faturação</h3>
      <p style="margin:0" class="muted">Fatura-se no balcão, no pagamento, pelos dias previstos. Na devolução emite-se a fatura de acerto pelos dias reais.</p>
      <h3>Dados de demonstração</h3>
      <div><button class="btn danger" onclick="repor()">Repor dados de exemplo</button></div>
    </div>
  </div>
  <div class="card"><div class="head"><div><h3>Utilizadores</h3><p>Funcionários do balcão e apontadores ficam registados num armazém e só trabalham nesse armazém.</p></div>
    <div class="actions"><button class="btn pri" onclick="novoUtilizador()">Novo utilizador</button></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Utilizador</th><th>Perfil</th><th>Armazém</th><th>Estado</th><th></th></tr></thead><tbody>
    ${S.utilizadores.map((u, i) => `<tr><td>${esc(u.nome)}</td><td class="code">${esc(u.user)}</td><td>${esc(NOME_PERFIL[u.perfil])}</td><td>${u.armazemId ? `${armTag(u.armazemId)} ${esc(nomeArm(u.armazemId))}` : '<span class="muted">Todos</span>'}</td><td>${u.activo ? pill('Activo') : '<span class="pill p-mute">Inactivo</span>'}</td>
      <td style="text-align:right">${u.user === S.sessao ? '<span class="muted">sessão actual</span>' : `<button class="btn sm" onclick="S.utilizadores[${i}].activo=!S.utilizadores[${i}].activo;salvarERender()">${u.activo ? 'Desactivar' : 'Activar'}</button>`}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}
function novoUtilizador() {
  M = { tipo: 'usr', u: { nome: '', user: '', pass: '', perfil: 'balcao', armazemId: armPadrao(), activo: true } };
  modal('Novo utilizador', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarUtilizador()">Criar utilizador</button>`);
  redesenhar();
}
CORPOS.usr = () => {
  const u = M.u;
  return `<div class="form">
    <div class="field full"><label for="uN">Nome completo</label><input id="uN" value="${esc(u.nome)}" oninput="M.u.nome=this.value"></div>
    <div class="field"><label for="uU">Utilizador</label><input id="uU" value="${esc(u.user)}" oninput="M.u.user=this.value.trim().toLowerCase()" autocapitalize="none"></div>
    <div class="field"><label for="uP">Palavra-passe</label><input id="uP" value="${esc(u.pass)}" oninput="M.u.pass=this.value"></div>
    <div class="field"><label for="uPf">Perfil</label><select id="uPf" onchange="M.u.perfil=this.value;redesenhar()">${Object.entries(NOME_PERFIL).map(([k, v]) => `<option value="${k}" ${u.perfil === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    ${u.perfil !== 'admin' ? `<div class="field"><label for="uA">Armazém</label><select id="uA" onchange="M.u.armazemId=this.value">${optArmazens(u.armazemId)}</select></div>` : '<div class="field"><label>Armazém</label><input value="Todos" disabled></div>'}
  </div><p class="muted" style="margin:0">${esc(DESC_PERFIL[u.perfil])}</p>`;
};
function gravarUtilizador() {
  const u = M.u;
  if (!u.nome.trim() || !u.user) return toast('Indique o nome e o utilizador.');
  if (u.pass.length < 6) return toast('A palavra-passe deve ter pelo menos 6 caracteres.');
  if (S.utilizadores.some(x => x.user === u.user)) return toast('Já existe um utilizador com esse nome.');
  if (u.perfil === 'admin') u.armazemId = null;
  S.utilizadores.push(u); fecharModal(); salvarERender(); toast(`Utilizador ${u.user} criado.`);
}
function repor() {
  modal('Repor dados de exemplo', '<p style="margin:0">Apaga tudo o que foi criado durante a demonstração e volta aos dados iniciais.</p>',
    `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="const s=S.sessao,t=S.tourVisto;S=dadosExemplo();S.sessao=s;S.tourVisto=t;guardar();fecharModal();render();toast('Dados repostos.')">Repor</button>`);
}

/* =========================================================
   Tutorial do primeiro login
   ========================================================= */
let T = null; // { passos, i }
function passosTutorial() {
  const eu = utilizadorActual(), p = eu.perfil;
  const arm = eu.armazemId ? nomeArm(eu.armazemId) : null;
  const obraEx = S.obras.find(o => pecasNaObra(o.id) > 0) || S.obras[0];
  const todos = [
    { titulo: `Bem-vindo(a), ${esc(eu.nome.split(' ')[0])}`,
      texto: `Este tutorial mostra, tela a tela, o que pode fazer no sistema. Entrou como <b>${NOME_PERFIL[p]}</b>${arm ? ` no <b>${esc(arm)}</b>` : ''}. ${DESC_PERFIL[p]}`,
      itens: ['O sistema está dividido em duas partes: o <b>Balcão</b> e o <b>Armazém</b>.',
        '<b>Balcão</b>: regista a cotação, aprova (o interessado passa a cliente), imprime a proforma e recebe o pagamento. Ao pagar, a cotação passa a fatura e o cliente recebe uma senha.',
        '<b>Armazém</b>: o cliente aparece na fila, é chamado pelo nome, recebe o material com a guia de entrega e, mais tarde, devolve-o.',
        'Cada armazém tem o seu próprio material e a sua própria fila.'],
      dica: 'Use os botões Seguinte e Anterior, ou as setas do teclado. Pode sair a qualquer momento.' },
    { rota: 'painel', alvos: ['#nav'], titulo: 'Menu',
      texto: 'O menu está separado por área: Balcão e Armazém. Só aparecem as telas permitidas para o seu perfil.',
      itens: ['Os números ao lado de Cotações e da Fila mostram o que está por tratar.', 'Em baixo vê o seu nome e perfil, o botão <b>Tutorial</b> para rever este guia e o botão <b>Sair</b>.'] },
    { rota: 'painel', alvos: ['#armBox'], titulo: 'Armazém em que está a trabalhar',
      texto: p === 'admin' ? 'Como administrador, escolhe aqui o armazém que quer ver. Com "Todos os armazéns" vê o conjunto.' : `Está registado no <b>${esc(arm)}</b>. As cotações, a fila, as guias e o stock que vê são deste armazém.`,
      itens: p === 'admin' ? ['Mudar o armazém muda as cotações, a fila, as guias, o stock e os relatórios mostrados.'] : ['Para trabalhar noutro armazém, o administrador tem de mudar o seu registo.'] },
    { rota: 'painel', alvos: ['.main .grid.g4'], titulo: 'Painel',
      texto: 'Resume o dia no armazém: o que está por tratar no balcão, quem está na fila, o material em obras e a faturação do mês.',
      itens: ['<b>Onde estão as cotações</b>: quantas estão pendentes, por pagar, na fila e levantadas.', '<b>Últimos movimentos</b>: as guias mais recentes. Toque numa para a abrir.'] },
    { rota: 'cotacoes', alvos: ['.main .card'], titulo: 'Balcão: Cotações',
      texto: 'Aqui começa tudo. O interessado pede preço e fica registado só pelo nome.',
      itens: ['<b>Nova cotação</b>: nome, contacto, artigos e dias. O armazém da cotação é o seu; o <b>armazém de levantamento</b> é o mesmo por omissão, mas pode escolher outro.',
        'Para cada artigo vê o que está disponível no armazém de levantamento.',
        '<b>Aprovar</b>: preenche os dados do cliente (particular ou empresa, com NUIT e alvará) e a obra.',
        '<b>Proforma</b>: imprima e entregue ao cliente para pagar.',
        '<b>Registar pagamento</b>: escolhe o método (numerário, M-Pesa, e-Mola, POS, transferência). A cotação passa a <b>fatura</b>, o material fica reservado e o cliente recebe a senha.'],
      dica: 'Se o armazém de levantamento não tiver material suficiente, o sistema não deixa pagar e pede para escolher outro armazém.' },
    { rota: 'faturas', alvos: ['.main .card'], titulo: 'Balcão: Faturas',
      texto: 'Todas as faturas, com o estado do levantamento de cada uma.',
      itens: ['<b>Aluguer</b>: emitida no pagamento, pelos dias previstos. Tem o talão com a senha para levar ao armazém.', '<b>Acerto de devolução</b>: diferença entre os dias reais e os faturados, mais danos e perdas.', 'Os dias não contam o dia de levantamento nem o de devolução. Há um simulador no fim da página.'] },
    { rota: 'relatorios', alvos: ['.main .grid.g2'], titulo: 'Balcão: Relatórios',
      texto: 'Quanto foi faturado num período, a quem e em que obras.',
      itens: ['Escolha as datas ou toque num mês.', p === 'admin' ? 'Como administrador, vê também a faturação de cada armazém.' : 'Os valores são do seu armazém.'] },
    { rota: 'clientes', alvos: ['.main .card'], titulo: 'Clientes e obras',
      texto: 'Os clientes são comuns a todos os armazéns. Cada cliente pode ter várias obras, cada uma com o seu material e as suas faturas.',
      itens: ['Toque numa obra para ver o mapa de movimentos, o inventário no local e as faturas.'] },
    obraEx && { rota: 'obra-' + obraEx.id, alvos: ['.tabs'], titulo: 'Página da obra',
      texto: `Exemplo: ${esc(obraEx.nome)}.`,
      itens: ['<b>Mapa de movimentos</b>: entregas e devoluções, de que armazém, com o saldo acumulado.', '<b>Inventário actual</b>: o que ainda está na obra e há quantos dias.', 'O mapa e o inventário podem ser impressos.'] },
    { rota: 'fila', alvos: ['.main .card'], titulo: 'Armazém: Fila de levantamento',
      texto: 'Os clientes que já pagaram no balcão aparecem aqui, por ordem de pagamento, com a senha.',
      itens: ['O cliente chega com a <b>proforma</b> ou o <b>talão</b>: escreva o número na caixa de pesquisa para o encontrar. Se ainda não pagou, o sistema avisa.',
        '<b>Chamar cliente</b>: o nome aparece no ecrã de chamada e é dito em voz alta.',
        '<b>Entregar material</b>: confira as peças, preencha viatura, motorista e apontador, e confirme. Sai a guia de entrega em duas vias.',
        '<b>Não compareceu</b>: o cliente volta para a espera.'],
      dica: p === 'apontador' ? 'Esta é a sua tela principal.' : 'Um cliente pode pagar num balcão e levantar noutro armazém: aparece na fila do armazém de levantamento.' },
    { rota: 'chamada', alvos: ['.ecra-actual'], titulo: 'Armazém: Ecrã de chamada',
      texto: 'Para pôr num televisor na zona de espera do armazém. Mostra a senha e o nome de quem está a ser chamado.',
      itens: ['Em baixo: as últimas chamadas e quem está em espera.', 'O botão <b>Ecrã inteiro</b> esconde o resto do sistema.'] },
    { rota: 'guias', alvos: ['.main .head .actions'], titulo: 'Armazém: Guias e devoluções',
      texto: 'Todas as guias de entrega e devolução do armazém.',
      itens: ['<b>Registar devolução</b>: escolha o cliente e a obra, indique as peças devolvidas, as danificadas, as perdidas e o valor de danos acordado.',
        'O material devolvido entra no stock do armazém que o recebe, mesmo que tenha saído de outro.',
        'Ao registar, o sistema faz o acerto pelos dias reais e emite a fatura de acerto.'] },
    { rota: 'stock', alvos: ['.main .card:last-child'], titulo: 'Stock',
      texto: 'O material de cada armazém e o total de cada artigo em todos os armazéns.',
      itens: ['<b>Total do armazém</b>: tudo o que pertence ao armazém. <b>Em obras</b>: alugado. <b>Reservado</b>: pago, à espera de levantamento. <b>Disponível</b>: o que ainda se pode vender.',
        'A tabela de baixo compara os armazéns lado a lado.'],
      dica: p === 'admin' ? 'Só o administrador cria artigos, armazéns e altera preços e quantidades.' : 'Pode consultar o stock de todos os armazéns, mas só o administrador o altera.' },
    { rota: 'config', alvos: ['.main .card:last-child'], titulo: 'Configurações',
      texto: 'Dados da empresa, armazéns e utilizadores.',
      itens: ['Cada funcionário do balcão e cada apontador fica registado num armazém.', '<b>Repor dados de exemplo</b> recomeça a demonstração.'] },
    { titulo: 'Está pronto para começar',
      texto: 'Pode rever este tutorial quando quiser no botão <b>Tutorial</b>, em baixo no menu.',
      itens: p === 'apontador' ? ['Sugestão: abra a <b>Fila de levantamento</b>, chame um cliente e entregue-lhe o material.']
        : p === 'balcao' ? ['Sugestão: abra a cotação aprovada por pagar, registe o pagamento e imprima o talão.', 'Depois entre como apontador para ver o cliente na fila do armazém.']
        : ['Sugestão: faça uma cotação, aprove, registe o pagamento e depois vá à Fila para chamar e entregar.', 'Por fim, registe a devolução e veja o acerto.'] }
  ].filter(Boolean);
  return todos.filter(x => {
    if (!x.rota) return true;
    const base = x.rota.startsWith('obra-') ? 'clientes' : x.rota;
    return MENU.find(m => m[0] === base)[2].includes(p);
  });
}
function iniciarTutorial() { fecharModal(); T = { passos: passosTutorial(), i: 0 }; irPasso(0); }
function irPasso(i) {
  if (!T) return;
  T.i = Math.max(0, Math.min(i, T.passos.length - 1));
  const p = T.passos[T.i];
  if (p.rota && rota() !== p.rota) location.hash = '#' + p.rota;
  render();
}
function fimTutorial(irPainel) {
  if (!T) return;
  T = null;
  S.tourVisto = S.tourVisto || {}; S.tourVisto[S.sessao] = true; guardar();
  if (irPainel) { const p = perfil(); location.hash = p === 'apontador' ? '#fila' : p === 'balcao' ? '#cotacoes' : '#painel'; }
  render();
}
function desenharTour() {
  document.querySelectorAll('.tour-hl').forEach(e => e.classList.remove('tour-hl'));
  const root = $('#tourRoot');
  if (!T) { root.innerHTML = ''; return; }
  const p = T.passos[T.i], n = T.passos.length, ult = T.i === n - 1;
  const alvos = (p.alvos || []).map(s => document.querySelector(s)).filter(Boolean);
  alvos.forEach(el => { el.classList.add('tour-hl'); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  const navAtivo = p.rota && document.querySelector('#nav a.on');
  if (navAtivo && !alvos.length) navAtivo.classList.add('tour-hl');
  if (navAtivo) navAtivo.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  root.innerHTML = `<div class="tour-backdrop"></div>
  <div class="tour-card ${alvos.length ? '' : 'center'}" role="dialog" aria-modal="true" aria-labelledby="tourTitle">
    <div class="tour-nav"><span class="tour-step">Passo ${T.i + 1} de ${n}</span>${ult ? '' : '<button class="btn sm ghost" onclick="fimTutorial(false)">Saltar tutorial</button>'}</div>
    <h2 id="tourTitle">${p.titulo}</h2>
    <p>${p.texto}</p>
    ${p.itens ? `<ul>${p.itens.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
    ${p.dica ? `<div class="tour-tip">${p.dica}</div>` : ''}
    <div class="tour-nav">
      <div class="tour-dots" aria-hidden="true">${T.passos.map((_, k) => `<span class="${k === T.i ? 'on' : ''}"></span>`).join('')}</div>
      <div class="actions">${T.i > 0 ? '<button class="btn" onclick="irPasso(T.i-1)">Anterior</button>' : ''}
        <button class="btn pri" id="tourNext" onclick="${ult ? 'fimTutorial(true)' : 'irPasso(T.i+1)'}">${ult ? 'Começar a usar' : T.i === 0 ? 'Começar tutorial' : 'Seguinte'}</button></div>
    </div>
  </div>`;
  $('#tourNext').focus({ preventScroll: true });
}

/* ---------------- Arranque ---------------- */
document.addEventListener('keydown', e => {
  if (T) {
    if (e.key === 'ArrowRight') irPasso(T.i + 1);
    else if (e.key === 'ArrowLeft') irPasso(T.i - 1);
    else if (e.key === 'Escape') fimTutorial(false);
    return;
  }
  if (e.key === 'Escape' && $('#modalRoot').innerHTML) fecharModal();
});
$('#loginForm').addEventListener('submit', entrar);
$('#logout').addEventListener('click', sair);
$('#tutorialBtn').addEventListener('click', iniciarTutorial);
window.addEventListener('hashchange', () => { if (!rota().startsWith('obra-')) window._to = 'mapa'; render(); });
// Outro separador (por exemplo o ecrã de chamada num televisor) actualiza-se quando os dados mudam
window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { const s = S.sessao, a = S.armazemAdmin; S = JSON.parse(e.newValue); S.sessao = s; S.armazemAdmin = a; if (!$('#modalRoot').innerHTML) render(); } });
carregar();
render();
