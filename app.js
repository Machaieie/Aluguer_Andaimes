/* =========================================================
   MozScaff — Sistema de Gestão de Aluguer de Andaimes e Cofragem
   Protótipo, versão 4.

   Fluxo (como numa ferragem):
   BALCÃO   Cotação (com ou sem cadastro) → Aprovação → Proforma
            → Pagamento (adiantamento) → Fatura + senha de levantamento
   ARMAZÉM  Fila de levantamento → Chamada do cliente
            → Nota de entrega → Nota de devolução (danificados, em falta)
   MENSAL   Período de faturação de 26 a 25: fatura de cada obra pelos
            dias reais, no formato das proformas mensais de referência.

   Regras de cálculo (confirmadas nas proformas enviadas pelo cliente):
   - taxa diária = preço semanal ÷ 7, arredondada a 2 casas;
   - valor = taxa diária × dias × quantidade em posse;
   - conta-se o dia de levantamento e o dia de devolução
     (no dia da devolução paga-se ainda a quantidade anterior);
   - valor bruto − desconto = total do aluguer; − adiantamento; + IVA 16%.
   Os dados ficam no navegador (localStorage).
   ========================================================= */

const KEY = 'mozscaff-prototipo-v4';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const mt = n => (n < -0.004 ? '−' : '') + Math.abs(n).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MT';
const nf = n => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 2 });
const n2 = n => Number(n).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const hora = iso => iso && iso.length > 10 ? iso.slice(11, 16) : '';
const pad = (n, l = 4) => String(n).padStart(l, '0');
const utc = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoDe = ms => new Date(ms).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
const somarDias = (iso, n) => isoDe(utc(iso) + n * 864e5);
/* Contam-se o dia de levantamento e o dia de devolução ("a factura conta a partir da data
   do levantamento, incluindo a data da devolução", como está impresso nas guias da MozScaff) */
const diasCobrados = (lev, dev) => Math.max(0, diasEntre(lev, dev) + 1);
/* Taxa diária = preço semanal ÷ 7, arredondada a 2 casas */
const taxaDia = precoSemana => r2(precoSemana / 7);
/* taxa × dias × quantidade, calculado em cêntimos para não haver erros de arredondamento */
const valorDias = (taxa, dias, qtd) => Math.round(Math.round(taxa * 100) * dias * qtd) / 100;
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
  admin: 'Acesso total, incluindo preços, armazéns e utilizadores.',
  balcao: 'Funcionário do balcão: cotações, clientes, pagamentos, faturas e relatórios.',
  apontador: 'Trabalha no armazém: chama os clientes, entrega o material e regista as devoluções.'
};
const METODOS = ['Numerário', 'M-Pesa', 'e-Mola', 'POS / cartão', 'Transferência bancária'];

function estadoVazio() {
  return {
    versao: 4,
    // Dados da empresa tal como estão nas notas de entrega e devolução em papel
    empresa: {
      nome: 'MozScaff, Lda', actividade: 'Montagem e inspecção de andaimes · Construção civil · Manutenção · Cofragem',
      nuit: '401007458', morada: 'Av. de Moçambique, Bairro do Aeroporto "B", Maputo — Moçambique',
      contactos: 'Cel. (+258) 87 5050542 / 82 5050544 / 87 8050549 · mozscaff@mozscaff.co.mz',
      // Conta bancária de exemplo: substituir pelos dados reais em Configurações
      banco: 'BCI — Banco Comercial e de Investimentos', titular: 'MozScaff, Lda', conta: '0012 3456 7890 1', nib: '0008 0000 0123 4567 8901 2'
    },
    config: { iva: 16, taxaKg: 1.5, semanasPadrao: 4, autoProcessar: true },
    armazens: [
      { id: 'AR-MPT', sigla: 'MP', nome: 'Maputo', local: 'Av. de Moçambique, Bairro do Aeroporto "B"', contactos: '(+258) 87 5050542' }
    ],
    // Preço por semana, peso por peça (kg) e custo de reposição (cobrado quando a peça falta na devolução).
    // Artigos de cofragem, escoramento, tubos e ledgers: preços, pesos e custos das proformas e do inventário de referência.
    // Hook on board, toe board, trap door e escada: artigos das notas da MozScaff, com valores de exemplo a confirmar.
    artigos: [
      { cod: 'ST4', cat: 'Andaime', medida: '4,0–4,5 m', desc: 'Scaffold Tube 4m – 4.5m', precoSemana: 72, peso: 15.2, reposicao: 2883 },
      { cod: 'UL1', cat: 'Andaime', medida: '1000 mm', desc: 'Unistage Ledger 1000', precoSemana: 26, peso: 3.6, reposicao: 854 },
      { cod: 'UL2', cat: 'Andaime', medida: '2000 mm', desc: 'Unistage Ledger 2000', precoSemana: 38, peso: 6.8, reposicao: 1372 },
      { cod: 'HLC', cat: 'Andaime', medida: '—', desc: 'Light Duty Connector', precoSemana: 6.09, peso: 0.4, reposicao: 148 },
      { cod: 'HOB2500', cat: 'Andaime', medida: '2500 mm', desc: 'Hook on Board 2500', precoSemana: 30, peso: 17, reposicao: 2400 },
      { cod: 'HOB2000', cat: 'Andaime', medida: '2000 mm', desc: 'Hook on Board 2000', precoSemana: 26, peso: 14, reposicao: 2050 },
      { cod: 'TB2500', cat: 'Andaime', medida: '2500 mm', desc: 'Toe Board 2500', precoSemana: 14, peso: 9, reposicao: 900 },
      { cod: 'TBC', cat: 'Andaime', medida: '—', desc: 'Toe Board Clip', precoSemana: 3, peso: 0.5, reposicao: 120 },
      { cod: 'TD', cat: 'Andaime', medida: '—', desc: 'Trap Door', precoSemana: 60, peso: 25, reposicao: 4500 },
      { cod: 'AL2000', cat: 'Andaime', medida: '2000 mm', desc: 'Access Ladder 2000', precoSemana: 45, peso: 12, reposicao: 3200 },
      { cod: 'DP14X045', cat: 'Cofragem', medida: '1425 × 450', desc: 'Deck Panel 1425 x 0450', precoSemana: 80, peso: 21.9, reposicao: 5971 },
      { cod: 'EP09X03', cat: 'Cofragem', medida: '900 × 300', desc: 'E/F Panel 0900 x 0300', precoSemana: 106, peso: 13.5, reposicao: 4140 },
      { cod: 'H20X12', cat: 'Cofragem', medida: 'até 1,2 m', desc: 'H20 Wooden Beam 0m – 1.2m', precoSemana: 72, peso: 5.4, reposicao: 1326 },
      { cod: 'HC', cat: 'Cofragem', medida: '—', desc: 'Clamp C (Complete Set)', precoSemana: 18, peso: 1, reposicao: 289 },
      { cod: 'HW150', cat: 'Cofragem', medida: '150 × 150', desc: 'Form Pad Washer 150 x 150', precoSemana: 13, peso: 1.4, reposicao: 368 },
      { cod: 'JB', cat: 'Escoramento', medida: '—', desc: 'Jack Base', precoSemana: 48, peso: 4.3, reposicao: 1192 },
      { cod: 'JJ', cat: 'Escoramento', medida: '—', desc: 'Jack J Head', precoSemana: 48, peso: 4.9, reposicao: 1318 },
      { cod: 'PSJ', cat: 'Escoramento', medida: '—', desc: 'Prop Spigot J Head', precoSemana: 18, peso: 1.8, reposicao: 700 },
      { cod: 'HDT', cat: 'Escoramento', medida: '—', desc: 'H/D Tee', precoSemana: 4, peso: 0.08, reposicao: 45 },
      { cod: 'HDWW', cat: 'Escoramento', medida: '—', desc: 'H/D Wedge', precoSemana: 4, peso: 0.07, reposicao: 22 }
    ],
    stock: {
      'AR-MPT': { ST4: 300, UL1: 1200, UL2: 600, HLC: 800, HOB2500: 400, HOB2000: 300, TB2500: 300, TBC: 400, TD: 40, AL2000: 30,
        DP14X045: 150, EP09X03: 150, H20X12: 400, HC: 300, HW150: 200, JB: 300, JJ: 150, PSJ: 100, HDT: 1500, HDWW: 1500 }
    },
    utilizadores: [
      { user: 'admin', pass: 'admin123', nome: 'Ana Macuácua', perfil: 'admin', armazemId: null, activo: true },
      { user: 'balcao', pass: 'balcao123', nome: 'Célia Nhantumbo', perfil: 'balcao', armazemId: 'AR-MPT', activo: true },
      { user: 'apontador', pass: 'apont123', nome: 'Rui Sitoe', perfil: 'apontador', armazemId: 'AR-MPT', activo: true }
    ],
    sessao: null, armazemAdmin: 'todos', tourVisto: {},
    cotacoes: [], clientes: [], obras: [], guias: [], faturas: [], lotes: [], chamadas: [], periodos: [],
    // As notas continuam a numeração dos blocos em papel (última nota de entrega 000759, de devolução 00744)
    seq: { COT: 0, NE: 759, ND: 744, FT: 0, CL: 0, OB: 0 }
  };
}
const PAD_SEQ = { NE: 6, ND: 5 };
const nextId = k => { S.seq[k]++; return `${k}-${pad(S.seq[k], PAD_SEQ[k] || 4)}`; };
const numPapel = num => num.replace(/^[A-Z]+-/, '');   // NE-000760 → 000760, como no bloco de papel

/* ---------------- Consultas ---------------- */
const artigo = cod => S.artigos.find(a => a.cod === cod);
const armazem = id => S.armazens.find(a => a.id === id);
const nomeArm = id => armazem(id)?.nome ?? '—';
const variosArmazens = () => S.armazens.length > 1;
const cliente = id => S.clientes.find(c => c.id === id);
const obra = id => S.obras.find(o => o.id === id);
const obrasDe = cid => S.obras.filter(o => o.clienteId === cid);
const nomeCliente = id => cliente(id)?.nome ?? '—';
const cotacao = id => S.cotacoes.find(c => c.id === id);
const fatura = num => S.faturas.find(f => f.num === num);
const somaLinhas = ls => ls.reduce((s, l) => s + l.qtd, 0);
const textoPeriodo = c => c.unidade === 'semanas' ? `${c.n} ${c.n === 1 ? 'semana' : 'semanas'}` : `${c.n} ${c.n === 1 ? 'dia' : 'dias'}`;

/* Cálculo da cotação: em semanas, preço semanal × semanas; em dias, taxa diária × dias.
   Menos o desconto da linha, mais o custo pelo peso, mais IVA */
function calcCotacao(c) {
  const dias = c.unidade === 'semanas' ? c.n * 7 : c.n;
  const linhas = c.linhas.map(l => {
    const a = artigo(l.cod), desc = +l.desc || 0;
    const bruto = c.unidade === 'semanas' ? r2(l.qtd * a.precoSemana * c.n) : valorDias(taxaDia(a.precoSemana), c.n, l.qtd);
    const valor = r2(bruto * (1 - desc / 100));
    return { cod: l.cod, qtd: l.qtd, desc, precoSemana: a.precoSemana, taxaDia: taxaDia(a.precoSemana), peso: r2(l.qtd * a.peso), bruto, valor };
  });
  const subtotal = r2(linhas.reduce((s, l) => s + l.valor, 0));
  const descontos = r2(linhas.reduce((s, l) => s + l.bruto - l.valor, 0));
  const pesoTotal = r2(linhas.reduce((s, l) => s + l.peso, 0));
  const transporte = c.cobrarPeso ? r2(pesoTotal * S.config.taxaKg) : 0;
  const base = r2(subtotal + transporte);
  const iva = r2(base * S.config.iva / 100);
  return { dias, linhas, subtotal, descontos, pesoTotal, transporte, base, iva, total: r2(base + iva) };
}
const totalCot = c => calcCotacao(c).total;

/* Faturas: base (sem IVA), IVA e total */
const baseFat = f => r2(f.linhas.reduce((s, l) => s + l.valor, 0));
const ivaFat = f => r2(baseFat(f) * (f.iva ?? 0) / 100);
const totalFat = f => r2(baseFat(f) + ivaFat(f));
/* Uma fatura a zero (aluguer coberto pelo adiantamento) não tem nada a pagar */
const estadoPag = f => f.pagamento || Math.abs(totalFat(f)) < 0.005 ? 'Paga' : totalFat(f) < 0 ? 'Crédito' : 'Por pagar';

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
const pesoNaObra = oid => r2(Object.entries(saldoObra(oid)).reduce((s, [cod, q]) => s + q * (artigo(cod)?.peso || 0), 0));
const clientesComMaterial = () => S.clientes.filter(c => obrasDe(c.id).some(o => pecasNaObra(o.id) > 0));
function senhaSeguinte(arm, data) {
  const n = S.faturas.filter(f => f.tipo === 'Aluguer' && f.armazemId === arm && f.data === data).length + 1;
  return `${armazem(arm).sigla}-${pad(n, 3)}`;
}

/* ---------------- Período de faturação: dia 26 de um mês a 25 do mês seguinte ---------------- */
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
function periodoDe(iso) {
  let [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (d >= 26) { m += 1; if (m > 12) { m = 1; y += 1; } }            // o período termina no dia 25 do mês m
  const fim = `${y}-${pad(m, 2)}-25`;
  const ini = somarDias(`${m === 1 ? y - 1 : y}-${pad(m === 1 ? 12 : m - 1, 2)}-25`, 1);
  return { ini, fim, id: fim.slice(0, 7), rotulo: `26 ${MESES[+ini.slice(5, 7) - 1]} – 25 ${MESES[m - 1]} ${y}` };
}
function periodosAte(iso, n) {   // os n períodos que terminam até à data indicada (inclui o actual)
  const r = []; let p = periodoDe(iso);
  for (let i = 0; i < n; i++) { r.push(p); p = periodoDe(somarDias(p.ini, -1)); }
  return r;
}
const periodoProcessado = p => S.periodos.find(x => x.id === p.id);

/* ---------------- Regras de negócio ---------------- */
const pct = v => Math.min(100, Math.max(0, +v || 0));
/* O mesmo artigo com o mesmo desconto fica numa só linha (nas guias em papel aparecia repetido) */
function validarLinhas(linhas) {
  const m = new Map();
  (linhas || []).filter(l => l.cod && +l.qtd > 0).forEach(l => {
    const desc = pct(l.desc), k = `${l.cod}|${desc}`;
    if (m.has(k)) m.get(k).qtd += +l.qtd; else m.set(k, { cod: l.cod, qtd: +l.qtd, desc });
  });
  if (!m.size) throw new Error('Adicione pelo menos um artigo com quantidade.');
  return [...m.values()];
}
/* Linhas sem desconto indicado recebem o desconto habitual do cliente */
const comDescontoCliente = (linhas, cl) => (linhas || []).map(l => ({ ...l, desc: l.desc === undefined || l.desc === null || l.desc === '' ? (cl?.desconto || 0) : l.desc }));

/* RF05 — não é preciso cadastro para obter cotação; mas pode ligar-se já a um cliente registado */
function criarCotacao({ nome, contacto, clienteId, obraId, local, unidade, n, data, linhas, armazemOrigem, armazemLevantamento, cobrarPeso, por }) {
  const cl = clienteId ? cliente(clienteId) : null;
  if (!cl && (!nome || !nome.trim())) throw new Error('Indique o nome do interessado ou escolha um cliente.');
  if (!armazem(armazemOrigem)) throw new Error('Indique o armazém onde é feita a cotação.');
  if (!(+n > 0)) throw new Error('Indique o período de aluguer.');
  const c = {
    id: nextId('COT'), nome: cl ? cl.nome : nome.trim(), contacto: cl ? cl.contactos : contacto || '', clienteId: cl?.id || null, obraId: cl && obraId ? obraId : null,
    local: local || '', unidade: unidade === 'dias' ? 'dias' : 'semanas', n: +n, data,
    armazemOrigem, armazemLevantamento: armazemLevantamento || armazemOrigem,
    linhas: validarLinhas(comDescontoCliente(linhas, cl)), cobrarPeso: cobrarPeso !== false, estado: 'Pendente', por: por || ''
  };
  S.cotacoes.unshift(c);
  return c;
}
/* A cotação pode ser editada enquanto não for paga */
function editarCotacao(id, dados) {
  const c = cotacao(id);
  if (!c || !['Pendente', 'Aprovada'].includes(c.estado)) throw new Error('Só se editam cotações pendentes ou aprovadas (antes do pagamento).');
  if (!(+dados.n > 0)) throw new Error('Indique o período de aluguer.');
  const ls = validarLinhas(dados.linhas);
  if (!c.clienteId && dados.nome !== undefined) { if (!dados.nome.trim()) throw new Error('Indique o nome do interessado.'); c.nome = dados.nome.trim(); c.contacto = dados.contacto || ''; }
  Object.assign(c, { linhas: ls, unidade: dados.unidade === 'dias' ? 'dias' : 'semanas', n: +dados.n, local: dados.local ?? c.local, cobrarPeso: dados.cobrarPeso !== false,
    armazemLevantamento: dados.armazemLevantamento || c.armazemLevantamento, editadaEm: dados.quando || agora(), editadaPor: dados.por || '' });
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
  const c = { id: nextId('CL'), tipo: d.tipo, nome: d.nome.trim(), nuit: d.nuit || '', morada: d.morada || '', alvara: d.alvara || '', contactos: d.contactos || '', desconto: pct(d.desconto), historico: [] };
  S.clientes.push(c);
  return c;
}
/* Alteração dos dados do cliente; as mudanças de nome ficam registadas */
function editarCliente(id, d, { quando, por } = {}) {
  const c = cliente(id);
  if (!d.nome || !d.nome.trim()) throw new Error('Indique o nome do cliente.');
  if (d.tipo === 'Empresa' && !/^\d{9}$/.test(d.nuit || '')) throw new Error('O NUIT deve ter 9 dígitos.');
  const novo = d.nome.trim();
  if (novo !== c.nome) {
    (c.historico = c.historico || []).push({ quando: quando || agora(), de: c.nome, para: novo, por: por || '' });
    S.cotacoes.filter(x => x.clienteId === id && ['Pendente', 'Aprovada'].includes(x.estado)).forEach(x => x.nome = novo);
  }
  Object.assign(c, { tipo: d.tipo, nome: novo, nuit: d.nuit || '', morada: d.morada || '', alvara: d.alvara || '', contactos: d.contactos || '', desconto: pct(d.desconto) });
  return c;
}
function criarObra(clienteId, nome, local) {
  if (!nome || !nome.trim()) throw new Error('Indique o nome da obra.');
  const o = { id: nextId('OB'), clienteId, nome: nome.trim(), local: local || '' };
  S.obras.push(o);
  return o;
}

/* RF06 — ao aprovar, a cotação fica ligada a um cliente e a uma obra */
function aprovarCotacao(id, { clienteId, novoCliente, obraId, novaObra }) {
  const c = cotacao(id);
  if (c.estado !== 'Pendente') throw new Error('Esta cotação já não está pendente.');
  const cl = c.clienteId ? cliente(c.clienteId) : clienteId ? cliente(clienteId) : criarCliente(novoCliente);
  if (!cl) throw new Error('Seleccione o cliente.');
  const oid = obraId || c.obraId;
  const ob = oid ? obra(oid) : criarObra(cl.id, novaObra?.nome, novaObra?.local || c.local);
  if (!ob || ob.clienteId !== cl.id) throw new Error('Seleccione uma obra deste cliente.');
  Object.assign(c, { estado: 'Aprovada', clienteId: cl.id, obraId: ob.id, nome: cl.nome });
  return { c, cl, ob };
}

/* Pagamento no balcão: a cotação passa a fatura (com IVA) e vai para a fila do armazém */
function registarPagamento(id, { metodo, ref, quando, armazemLevantamento, por }) {
  const c = cotacao(id);
  if (c.estado !== 'Aprovada') throw new Error('Só se registam pagamentos de cotações aprovadas.');
  const arm = armazemLevantamento || c.armazemLevantamento;
  if (!armazem(arm)) throw new Error('Indique o armazém de levantamento.');
  for (const l of c.linhas) {
    const d = disponivel(arm, l.cod);
    if (l.qtd > d) throw new Error(`O armazém ${nomeArm(arm)} só tem ${d} unidades de ${l.cod} disponíveis.${variosArmazens() ? ' Escolha outro armazém de levantamento.' : ''}`);
  }
  if (!METODOS.includes(metodo)) throw new Error('Indique o método de pagamento.');
  const data = quando.slice(0, 10), k = calcCotacao(c);
  c.armazemLevantamento = arm;
  // Linhas de aluguer: são o adiantamento que depois se desconta na fatura mensal
  const linhas = k.linhas.map(l => ({ cod: l.cod, desc: artigo(l.cod).desc, qtd: l.qtd, dias: k.dias, periodo: textoPeriodo(c), unidade: c.unidade,
    precoSemana: l.precoSemana, descPct: l.desc, valor: l.valor }));
  if (k.transporte) linhas.push({ cod: '', desc: `Transporte e manuseamento: ${nf(k.pesoTotal)} kg × ${mt(S.config.taxaKg)}/kg`, qtd: k.pesoTotal, dias: null, preco: S.config.taxaKg, valor: k.transporte, unid: 'kg', servico: true });
  const f = {
    num: nextId('FT'), tipo: 'Aluguer', cotacaoId: c.id, obraId: c.obraId, armazemId: arm, armazemOrigem: c.armazemOrigem,
    data, pagoEm: quando, senha: senhaSeguinte(arm, data), estadoLev: 'Aguarda', diasPrev: k.dias, iva: S.config.iva,
    pagamento: { metodo, ref: ref || '', por: por || '', quando }, linhas
  };
  S.faturas.push(f);
  Object.assign(c, { estado: 'Paga', faturaNum: f.num });
  return f;
}
/* Pagamento das faturas emitidas depois (período mensal, acerto) */
function pagarFatura(num, { metodo, ref, quando, por }) {
  const f = fatura(num);
  if (!f) throw new Error('Fatura não encontrada.');
  if (f.pagamento || Math.abs(totalFat(f)) < 0.005) throw new Error('Esta fatura já está paga ou não tem valor a pagar.');
  if (totalFat(f) < 0) throw new Error('Esta fatura é um crédito a favor do cliente.');
  if (!METODOS.includes(metodo)) throw new Error('Indique o método de pagamento.');
  f.pagamento = { metodo, ref: ref || '', por: por || '', quando };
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

/* Junta as linhas do mesmo artigo (uma linha por código na nota) */
function juntarPorCodigo(linhas) {
  const m = new Map();
  linhas.forEach(l => { if (m.has(l.cod)) m.get(l.cod).qtd += l.qtd; else m.set(l.cod, { cod: l.cod, qtd: l.qtd, precoSemana: l.precoSemana }); });
  return [...m.values()];
}

/* RF10–RF12 — entrega do material: nota de entrega a partir da fatura paga.
   Cada linha pode ter uma descrição (estado das peças, observações). */
function entregarMaterial(num, { data, matricula, motorista, apontador, obs, notas }) {
  const f = fatura(num);
  if (!f || f.tipo !== 'Aluguer') throw new Error('Fatura não encontrada.');
  if (f.estadoLev === 'Levantado') throw new Error(`O material desta fatura já foi levantado (${f.guia}).`);
  if (!matricula || !motorista || !apontador) throw new Error('Preencha a matrícula, o nome completo de quem levanta e o apontador.');
  const artigos = f.linhas.filter(l => l.cod);
  for (const l of juntarPorCodigo(artigos)) {
    const d = noArmazem(f.armazemId, l.cod);
    if (l.qtd > d) throw new Error(`No armazém só há ${d} unidades de ${l.cod}.`);
  }
  const g = { num: nextId('NE'), tipo: 'Entrega', obraId: f.obraId, armazemId: f.armazemId, data, fatura: f.num, cotacaoId: f.cotacaoId,
    linhas: juntarPorCodigo(artigos).map(l => ({ ...l, nota: (notas || {})[l.cod] || '' })), matricula, motorista, apontador, obs: obs || '', restoEmUso: true };
  S.guias.push(g);
  // Um lote por linha da fatura: guarda o preço e o desconto com que o material saiu
  artigos.forEach(l => S.lotes.push({ obraId: f.obraId, armazemId: f.armazemId, cod: l.cod, data, qtd: l.qtd, rest: l.qtd, guia: g.num,
    precoSemana: l.precoSemana, desc: l.descPct || 0, saidas: [] }));
  Object.assign(f, { estadoLev: 'Levantado', guia: g.num, levantadoEm: data });
  const c = cotacao(f.cotacaoId); if (c) c.estado = 'Levantada';
  return g;
}

/* RF13, RF16, RF26, RF27 — devolução: reduz o saldo da obra e regista danificados e peças em falta.
   Os dias de aluguer não se acertam aqui: entram na fatura do período (26 a 25) ou no fecho de conta.
   As peças em falta cobram-se logo, ao custo de reposição; os danificados, pelo valor acordado. */
function registarDevolucao({ obraId, armazemId, data, linhas, matricula, motorista, apontador, danos, obs }) {
  if (!obraId) throw new Error('Indique a obra de origem.');
  if (!armazem(armazemId)) throw new Error('Indique o armazém que recebe o material.');
  if (!data) throw new Error('Indique a data de devolução.');
  const faturado = faturadoAteObra(obraId);
  if (faturado && data <= faturado) throw new Error(`Os dias até ${dt(faturado)} já foram faturados nesta obra. A data de devolução tem de ser posterior.`);
  const saldo = saldoObra(obraId);
  const ls = linhas.map(l => ({ cod: l.cod, qtd: +l.qtd || 0, danif: +l.danif || 0, perd: +l.perd || 0, nota: l.nota || '' })).filter(l => l.qtd + l.perd > 0);
  if (!ls.length) throw new Error('Indique as quantidades devolvidas.');
  for (const l of ls) {
    if (l.qtd + l.perd > (saldo[l.cod] || 0)) throw new Error(`${l.cod}: a obra só tem ${saldo[l.cod] || 0} peças.`);
    if (l.danif > l.qtd) throw new Error(`${l.cod}: as danificadas não podem ser mais que as devolvidas.`);
    const primeiro = S.lotes.filter(x => x.obraId === obraId && x.cod === l.cod && x.rest > 0).map(x => x.data).sort()[0];
    if (primeiro && primeiro > data) throw new Error('A data de devolução é anterior ao levantamento.');
  }
  const g = { num: nextId('ND'), tipo: 'Devolução', obraId, armazemId, data, linhas: ls, matricula: matricula || '', motorista: motorista || '', apontador: apontador || '', danos: +danos || 0, obs: obs || '' };
  S.guias.push(g);

  ls.forEach(l => {
    let devolver = l.qtd, perder = l.perd;
    const lotes = S.lotes.filter(x => x.obraId === obraId && x.cod === l.cod && x.rest > 0 && x.data <= data).sort((a, b) => a.data.localeCompare(b.data));
    for (const lote of lotes) {   // as primeiras peças a sair da obra são as mais antigas
      if (!devolver && !perder) break;
      const t = Math.min(devolver + perder, lote.rest);
      const tp = Math.min(perder, t), td = t - tp;
      lote.rest -= t; perder -= tp; devolver -= td;
      lote.saidas.push({ data, qtd: t, guia: g.num, perd: tp });
      if (td && lote.armazemId !== armazemId) {
        S.stock[lote.armazemId][l.cod] -= td;
        S.stock[armazemId][l.cod] = (S.stock[armazemId][l.cod] || 0) + td;
      }
      if (tp) S.stock[lote.armazemId][l.cod] -= tp;
    }
  });
  g.restoEmUso = pecasNaObra(obraId) > 0;

  const custos = ls.filter(l => l.perd).map(l => { const a = artigo(l.cod); return { cod: l.cod, desc: `${a.desc} — em falta na devolução (custo de reposição)`, qtd: l.perd, dias: null, preco: a.reposicao || 0, valor: r2(l.perd * (a.reposicao || 0)) }; });
  if (g.danos) custos.push({ cod: '', desc: 'Reparação de peças danificadas — valor acordado com o cliente', qtd: 1, dias: null, preco: g.danos, valor: g.danos });
  let f = null;
  if (custos.length) {
    f = { num: nextId('FT'), tipo: 'Perdas e danos', obraId, armazemId, data, guia: g.num, iva: S.config.iva, linhas: custos, pagamento: null };
    S.faturas.push(f);
    g.fatura = f.num;
  }
  return { g, f };
}

/* ---------------- Extrato de aluguer (formato das proformas mensais de referência) ---------------- */
/* Para cada artigo: saldo anterior, entregas e devoluções, com os dias e o valor de cada troço.
   Quantidade cobrada num dia d = peças levantadas até d − peças que saíram antes de d
   (no dia da devolução ainda se paga a quantidade anterior). */
const saidasAntes = (lote, d) => lote.saidas.reduce((s, x) => x.data < d ? s + x.qtd : s, 0);
function extratoObra(oid, de, ate) {
  const grupos = new Map();
  S.lotes.filter(l => l.obraId === oid && l.data <= ate).forEach(l => {
    const k = `${l.cod}|${l.precoSemana}|${l.desc}`;
    if (!grupos.has(k)) grupos.set(k, { cod: l.cod, precoSemana: l.precoSemana, desc: l.desc, lotes: [] });
    grupos.get(k).lotes.push(l);
  });
  const ordem = cod => { const i = S.artigos.findIndex(a => a.cod === cod); return i < 0 ? 999 : i; };
  const dias = []; for (let d = de; d <= ate; d = somarDias(d, 1)) dias.push(d);
  const artigos = [];
  for (const g of [...grupos.values()].sort((a, b) => ordem(a.cod) - ordem(b.cod) || b.desc - a.desc)) {
    const taxa = taxaDia(g.precoSemana);
    const q = d => g.lotes.reduce((s, l) => l.data > d ? s : s + l.qtd - saidasAntes(l, d), 0);
    const entradas = d => g.lotes.filter(l => l.data === d);
    const saidas = d => g.lotes.flatMap(l => l.saidas.filter(x => x.data === d));
    const qs = dias.map(q);
    const linhas = [];
    let i = 0;
    while (i < dias.length) {
      let j = i; while (j + 1 < dias.length && qs[j + 1] === qs[i]) j++;
      const d = dias[i], n = j - i + 1, saldo = qs[i];
      const ent = entradas(d), sai = i > 0 ? saidas(dias[i - 1]) : [];
      const refs = [], movs = [];
      if (i === 0) {
        const anterior = saldo - ent.reduce((s, l) => s + l.qtd, 0);
        if (anterior > 0) { refs.push('Saldo anterior'); movs.push(anterior); }
      }
      if (sai.length) { refs.push(...new Set(sai.map(x => x.guia))); movs.push(-sai.reduce((s, x) => s + x.qtd, 0)); }
      if (ent.length) { refs.push(...new Set(ent.map(l => l.guia))); movs.push(ent.reduce((s, l) => s + l.qtd, 0)); }
      if (refs.length) {
        linhas.push({ ref: refs.join(' + '), data: sai.length && !ent.length ? dias[i - 1] : d, mov: movs.reduce((a, b) => a + b, 0),
          ate: saldo ? dias[j] : '', dias: saldo ? n : 0, saldo, valor: saldo ? valorDias(taxa, n, saldo) : 0 });
      }
      i = j + 1;
    }
    // Devoluções no último dia: já pagaram esse dia; o saldo baixa para o período seguinte
    const ult = saidas(ate);
    if (ult.length) {
      const qtd = ult.reduce((s, x) => s + x.qtd, 0);
      linhas.push({ ref: [...new Set(ult.map(x => x.guia))].join(' + '), data: ate, mov: -qtd, ate: '', dias: 0, saldo: qs[qs.length - 1] - qtd, valor: 0 });
    }
    if (!linhas.length) continue;
    const a = artigo(g.cod);
    artigos.push({ cod: g.cod, descricao: a ? a.desc : g.cod, precoSemana: g.precoSemana, taxa, desc: g.desc, linhas, subtotal: r2(linhas.reduce((s, l) => s + l.valor, 0)) });
  }
  const bruto = r2(artigos.reduce((s, a) => s + a.subtotal, 0));
  // Desconto calculado sobre o total de cada taxa de desconto (como na proforma: um só desconto sobre o bruto)
  const porTaxa = {}; artigos.forEach(a => porTaxa[a.desc] = (porTaxa[a.desc] || 0) + a.subtotal);
  const desconto = r2(Object.entries(porTaxa).reduce((s, [p, v]) => s + r2(v * p / 100), 0));
  const taxas = Object.keys(porTaxa).map(Number).filter(p => p > 0);
  return { de, ate, artigos, bruto, desconto, descTxt: taxas.length === 1 && Object.keys(porTaxa).length === 1 ? `${nf(taxas[0])}%` : taxas.length ? 'por artigo' : '', aluguer: r2(bruto - desconto) };
}

/* Adiantamento: o que o cliente pagou no balcão pelo aluguer (sem transporte), de material já levantado,
   menos o que já foi descontado em faturas mensais */
function adiantamentoDisponivel(oid, ate) {
  const pago = S.faturas.filter(f => f.tipo === 'Aluguer' && f.obraId === oid && f.estadoLev === 'Levantado' && (!ate || f.levantadoEm <= ate))
    .reduce((s, f) => s + f.linhas.filter(l => !l.servico).reduce((a, l) => a + l.valor, 0), 0);
  const usado = S.faturas.filter(f => f.obraId === oid && f.adiantamento).reduce((s, f) => s + f.adiantamento, 0);
  return Math.max(0, r2(pago - usado));
}
const faturasConta = oid => S.faturas.filter(f => f.obraId === oid && f.extrato);
const faturadoAteObra = oid => faturasConta(oid).map(f => f.ate).sort().pop() || null;
const primeiroLevantamento = oid => S.lotes.filter(l => l.obraId === oid).map(l => l.data).sort()[0] || null;
const ultimaSaida = oid => S.lotes.filter(l => l.obraId === oid).flatMap(l => l.saidas.map(x => x.data)).sort().pop() || null;
/* Peças que ficam na obra no fim do dia d (depois das devoluções desse dia) */
const pecasNoFimDe = (oid, d) => S.lotes.filter(l => l.obraId === oid && l.data <= d).reduce((s, l) => s + l.qtd - l.saidas.reduce((a, x) => x.data <= d ? a + x.qtd : a, 0), 0);

/* Conta de uma obra entre duas datas: extrato, desconto, adiantamento, IVA e total.
   Só conta os dias ainda não faturados. Se a obra fica sem material, desconta todo o adiantamento que sobra
   (se sobrar mais do que o aluguer, a fatura fica a crédito do cliente). */
function contaObra(oid, de, ate) {
  const ja = faturadoAteObra(oid);
  const ini = ja && ja >= de ? somarDias(ja, 1) : de;
  if (ini > ate) return null;
  const e = extratoObra(oid, ini, ate);
  const disp = adiantamentoDisponivel(oid, ate), semMaterial = pecasNoFimDe(oid, ate) === 0;
  if (!e.artigos.length && !(semMaterial && disp > 0)) return null;
  const adiantamento = semMaterial ? disp : Math.min(disp, e.aluguer);
  const base = r2(e.aluguer - adiantamento), iva = r2(base * S.config.iva / 100);
  return { ...e, adiantamento, base, iva, total: r2(base + iva), final: semMaterial };
}
function emitirConta(oid, c, quando, tipo, p) {
  const lote = S.lotes.find(l => l.obraId === oid);
  const linhas = [{ cod: '', desc: `Aluguer de ${dt(c.de)} a ${dt(c.ate)} — valor bruto`, qtd: 1, dias: null, preco: c.bruto, valor: c.bruto }];
  if (c.desconto) linhas.push({ cod: '', desc: `Desconto de aluguer${c.descTxt ? ` (${c.descTxt})` : ''}`, qtd: 1, dias: null, preco: -c.desconto, valor: -c.desconto });
  if (c.adiantamento) linhas.push({ cod: '', desc: 'Adiantamento pago no balcão', qtd: 1, dias: null, preco: -c.adiantamento, valor: -c.adiantamento });
  const f = { num: nextId('FT'), tipo, obraId: oid, armazemId: lote ? lote.armazemId : S.armazens[0].id, data: quando.slice(0, 10), de: c.de, ate: c.ate,
    periodo: p ? p.id : null, periodoRotulo: p ? p.rotulo : `${dt(c.de)} a ${dt(c.ate)}`, iva: S.config.iva, pagamento: null, adiantamento: c.adiantamento,
    extrato: { artigos: c.artigos, bruto: c.bruto, desconto: c.desconto, descTxt: c.descTxt, aluguer: c.aluguer }, linhas };
  S.faturas.push(f);
  return f;
}

/* ---------------- Faturação do período (26 a 25) ---------------- */
/* Para cada obra com material no período (ou adiantamento por acertar), a conta dos dias ainda não faturados */
function previsaoPeriodo(p) {
  const r = {};
  [...new Set(S.lotes.filter(l => l.data <= p.fim).map(l => l.obraId))].forEach(oid => { const c = contaObra(oid, p.ini, p.fim); if (c) r[oid] = c; });
  return r;
}
function processarPeriodo(p, quando) {
  if (periodoProcessado(p)) throw new Error(`O período ${p.rotulo} já foi processado.`);
  if (p.fim >= quando.slice(0, 10)) throw new Error(`O período ${p.rotulo} só termina a ${dt(p.fim)}.`);
  const faturas = Object.entries(previsaoPeriodo(p)).map(([oid, c]) => emitirConta(oid, c, quando, 'Período', p).num);
  S.periodos.push({ id: p.id, rotulo: p.rotulo, ini: p.ini, fim: p.fim, quando, faturas });
  return faturas.map(fatura);
}
/* Fecho de conta: quando a obra devolve todo o material, fatura-se logo até à última devolução,
   sem esperar pelo dia 26 */
function fecharConta(oid, quando) {
  if (pecasNaObra(oid) > 0) throw new Error('A obra ainda tem material. O fecho de conta faz-se depois de devolvido todo o material.');
  const ate = ultimaSaida(oid);
  const c = ate && contaObra(oid, primeiroLevantamento(oid), ate);
  if (!c) throw new Error('Não há dias por faturar nesta obra.');
  return emitirConta(oid, c, quando, 'Fecho de conta');
}
const podeFecharConta = oid => pecasNaObra(oid) === 0 && !!ultimaSaida(oid) && !!contaObra(oid, primeiroLevantamento(oid), ultimaSaida(oid));
/* Processamento automático: no dia 26 (ou na primeira vez que o sistema é aberto depois), processa os períodos terminados */
function processarAutomatico(quando) {
  if (!S.config.autoProcessar) return [];
  const feitos = [];
  const primeiro = S.lotes.map(l => l.data).sort()[0];
  if (!primeiro) return feitos;
  const ps = periodosAte(somarDias(quando.slice(0, 10), -1), 24).filter(p => p.fim < quando.slice(0, 10) && p.fim >= primeiro).reverse();
  for (const p of ps) {
    if (periodoProcessado(p) || !Object.keys(previsaoPeriodo(p)).length) continue;
    const fs = processarPeriodo(p, quando);
    feitos.push({ p, fs });
  }
  return feitos;
}

/* ---------------- Dados de exemplo ---------------- */
function dadosExemplo() {
  S = estadoVazio();
  const h = hoje(), A = 'AR-MPT', por = 'Célia Nhantumbo';
  const c1 = criarCliente({ tipo: 'Empresa', nome: 'Construtora Limpopo, Lda', nuit: '401234567', morada: 'Av. Julius Nyerere, 850, Maputo', alvara: 'Alvará de 3.ª classe n.º 1234/2024', contactos: '+258 84 123 4567 · obras@limpopo.co.mz', desconto: 10 });
  const c2 = criarCliente({ tipo: 'Particular', nome: 'João Mabunda', morada: 'Bairro da Liberdade, Matola', contactos: '+258 82 765 4321' });
  const c5 = criarCliente({ tipo: 'Empresa', nome: 'Matola Engenharia, Lda', nuit: '402556677', morada: 'Av. União Africana, 210, Matola', contactos: '+258 87 410 2200' });
  const o1 = criarObra(c1.id, 'Edifício Sommerschield', 'Maputo — Rua da Kaswende, Sommerschield');
  const o2 = criarObra(c1.id, 'Ponte do Limpopo', 'Gaza — Xai-Xai');
  criarObra(c1.id, 'Escola Primária da Maxixe', 'Inhambane — Maxixe');
  const o4 = criarObra(c2.id, 'Moradia Mabunda', 'Matola — Bairro da Liberdade');
  const o5 = criarObra(c5.id, 'Armazéns da Machava', 'Matola — Machava');
  // Mudança de nome registada no histórico
  editarCliente(c2.id, { ...c2, nome: 'João Carlos Mabunda' }, { quando: '2026-11-20T10:00', por });

  const t = { matricula: 'MMM-12-34', motorista: 'Carlos Muianga' };
  const ciclo = (dados, cli, ob, pagoEm, metodo, levantar = true, dataLev) => {
    const c = criarCotacao({ armazemOrigem: A, cobrarPeso: true, ...dados, clienteId: cli.id, data: dados.data || pagoEm.slice(0, 10), por });
    aprovarCotacao(c.id, { obraId: ob.id });
    const f = registarPagamento(c.id, { metodo, ref: metodo === 'Numerário' ? '' : 'REF' + c.id.slice(4), quando: pagoEm, por });
    if (levantar) entregarMaterial(f.num, { ...t, data: dataLev || pagoEm.slice(0, 10), apontador: 'Rui Sitoe', obs: 'Material conferido no carregamento' });
    return { c, f };
  };
  const pagarTodas = (filtro, quando) => S.faturas.filter(f => estadoPag(f) === 'Por pagar' && filtro(f)).forEach(f => pagarFatura(f.num, { metodo: 'Transferência bancária', ref: 'TRF' + f.num.slice(3), quando, por }));

  // Outubro
  ciclo({ unidade: 'semanas', n: 4, data: '2026-09-28', linhas: [{ cod: 'ST4', qtd: 40 }, { cod: 'UL1', qtd: 400 }, { cod: 'UL2', qtd: 120 }, { cod: 'JB', qtd: 60 }, { cod: 'HDT', qtd: 275 }, { cod: 'HDWW', qtd: 266 }] }, c1, o1, '2026-10-01T08:20', 'Transferência bancária');
  ciclo({ unidade: 'semanas', n: 4, data: '2026-10-08', linhas: [{ cod: 'DP14X045', qtd: 40 }, { cod: 'EP09X03', qtd: 60 }, { cod: 'H20X12', qtd: 120 }, { cod: 'HC', qtd: 80 }, { cod: 'HW150', qtd: 50 }, { cod: 'JJ', qtd: 20 }, { cod: 'PSJ', qtd: 20 }] }, c1, o2, '2026-10-10T09:05', 'Transferência bancária');
  // Pedido com o mesmo artigo em linhas separadas, como na nota em papel: o sistema junta-as
  ciclo({ unidade: 'semanas', n: 3, data: '2026-10-14', cobrarPeso: false, linhas: [{ cod: 'TBC', qtd: 4 }, { cod: 'TB2500', qtd: 25 }, { cod: 'HOB2500', qtd: 10 }, { cod: 'TD', qtd: 8 }, { cod: 'HOB2000', qtd: 4 }, { cod: 'AL2000', qtd: 2 }, { cod: 'TD', qtd: 1 }, { cod: 'HOB2000', qtd: 12 }, { cod: 'HOB2500', qtd: 70 }] }, c5, o5, '2026-10-15T10:30', 'POS / cartão');
  registarDevolucao({ ...t, obraId: o1.id, armazemId: A, data: '2026-10-20', apontador: 'Rui Sitoe', linhas: [{ cod: 'UL1', qtd: 100, nota: 'Em bom estado' }, { cod: 'UL2', qtd: 20 }], obs: 'Devolução parcial' });
  processarPeriodo(periodoDe('2026-10-25'), '2026-10-26T07:00');
  pagarTodas(f => f.periodo === '2026-10', '2026-10-30T09:00');

  // Novembro
  ciclo({ unidade: 'semanas', n: 2, data: '2026-11-04', cobrarPeso: false, linhas: [{ cod: 'ST4', qtd: 20 }, { cod: 'HLC', qtd: 40 }, { cod: 'HOB2000', qtd: 10 }, { cod: 'AL2000', qtd: 1 }] }, c2, o4, '2026-11-05T11:15', 'M-Pesa');
  ciclo({ unidade: 'semanas', n: 4, data: '2026-11-09', linhas: [{ cod: 'TB2500', qtd: 40 }, { cod: 'TBC', qtd: 40 }, { cod: 'HOB2500', qtd: 60 }] }, c1, o1, '2026-11-10T08:45', 'Transferência bancária');
  registarDevolucao({ ...t, obraId: o2.id, armazemId: A, data: '2026-11-12', apontador: 'Rui Sitoe', linhas: [{ cod: 'H20X12', qtd: 40 }, { cod: 'HC', qtd: 28, perd: 2, nota: '2 grampos em falta' }], obs: 'Devolução parcial' });
  registarDevolucao({ ...t, obraId: o4.id, armazemId: A, data: '2026-11-16', apontador: 'Rui Sitoe', linhas: [{ cod: 'ST4', qtd: 20, danif: 2, nota: '2 tubos dobrados' }, { cod: 'HLC', qtd: 39, perd: 1, nota: '1 conector em falta' }, { cod: 'HOB2000', qtd: 10 }, { cod: 'AL2000', qtd: 1 }], danos: 800, obs: 'Devolução total' });
  fecharConta(o4.id, '2026-11-17T09:00');   // devolveu tudo antes do fim do período: sobra adiantamento a favor do cliente
  processarPeriodo(periodoDe('2026-11-25'), '2026-11-26T07:00');
  pagarTodas(f => f.periodo === '2026-11' && f.obraId === o2.id, '2026-11-28T09:00');
  pagarTodas(f => f.tipo === 'Perdas e danos' && f.obraId === o4.id, '2026-11-20T10:00');

  // Clientes de hoje: pagos e à espera na fila do armazém
  const c3 = criarCliente({ tipo: 'Particular', nome: 'Armando Cossa', morada: 'Marracuene', contactos: '+258 84 555 1020' });
  const o6 = criarObra(c3.id, 'Casa Cossa', 'Marracuene — Bairro Agostinho Neto');
  ciclo({ unidade: 'dias', n: 10, data: h, linhas: [{ cod: 'JB', qtd: 30 }, { cod: 'JJ', qtd: 30 }, { cod: 'H20X12', qtd: 40 }] }, c3, o6, `${h}T08:15`, 'M-Pesa', false);
  const c4 = criarCliente({ tipo: 'Empresa', nome: 'Muchanga Construções, EI', nuit: '402998877', morada: 'Av. 24 de Julho, 1500, Maputo', contactos: '+258 86 300 4400' });
  const o7 = criarObra(c4.id, 'Armazém do Zimpeto', 'Maputo — Zimpeto');
  ciclo({ unidade: 'semanas', n: 3, data: h, linhas: [{ cod: 'HOB2500', qtd: 40, desc: 5 }, { cod: 'TB2500', qtd: 40 }, { cod: 'ST4', qtd: 24 }] }, c4, o7, `${h}T09:40`, 'Numerário', false);

  // Aprovada, à espera de pagamento (cliente sem cadastro prévio)
  const cp = criarCotacao({ nome: 'Pedro Langa', contacto: '+258 87 220 3311', local: 'Boane', unidade: 'semanas', n: 3, data: h, armazemOrigem: A, linhas: [{ cod: 'UL1', qtd: 60 }, { cod: 'HLC', qtd: 120 }], por });
  aprovarCotacao(cp.id, { novoCliente: { tipo: 'Particular', nome: 'Pedro Langa', morada: 'Boane', contactos: '+258 87 220 3311' }, novaObra: { nome: 'Moradia Langa', local: 'Boane — Campoane' } });
  // Pendentes (uma sem cadastro, outra de cliente registado) e rejeitada
  const cr = criarCotacao({ nome: 'Hotel Costa Azul', local: 'Vilankulo', unidade: 'semanas', n: 6, data: '2026-11-12', armazemOrigem: A, linhas: [{ cod: 'UL2', qtd: 200 }, { cod: 'HLC', qtd: 400 }] }); rejeitarCotacao(cr.id);
  criarCotacao({ clienteId: c1.id, obraId: o1.id, local: o1.local, unidade: 'semanas', n: 2, data: h, armazemOrigem: A, linhas: [{ cod: 'DP14X045', qtd: 40 }], por });
  criarCotacao({ nome: 'Samuel Tembe', contacto: '+258 82 100 2030', local: 'Costa do Sol', unidade: 'dias', n: 10, data: h, armazemOrigem: A, linhas: [{ cod: 'EP09X03', qtd: 30 }, { cod: 'ST4', qtd: 40 }], por });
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
  if (!variosArmazens()) return S.armazens[0].id;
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
  ['periodo', 'Faturação mensal', ['admin', 'balcao'], 'Balcão'],
  ['relatorios', 'Relatórios', ['admin', 'balcao'], 'Balcão'],
  ['fila', 'Fila de levantamento', ['admin', 'apontador'], 'Armazém'],
  ['chamada', 'Ecrã de chamada', ['admin', 'apontador'], 'Armazém', true],
  ['guias', 'Guias e devoluções', ['admin', 'apontador'], 'Armazém'],
  ['stock', 'Stock', ['admin', 'balcao', 'apontador'], 'Armazém'],
  ['config', 'Configurações', ['admin'], 'Administração']
];
const pode = acc => ({
  cotacao: ['admin', 'balcao'], pagamento: ['admin', 'balcao'], cliente: ['admin', 'balcao', 'apontador'],
  armazem: ['admin', 'apontador'], artigo: ['admin']
}[acc] || []).includes(perfil());

function toast(msg) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 3600);
}
const PILL = {
  Activo: 'p-ok', Pendente: 'p-warn', Aprovada: 'p-info', Paga: 'p-ok', Levantada: 'p-mute', Rejeitada: 'p-mute',
  Entrega: 'p-info', 'Devolução': 'p-ok', Aluguer: 'p-info', 'Período': 'p-mute', 'Fecho de conta': 'p-call', 'Perdas e danos': 'p-warn', Empresa: 'p-info', Particular: 'p-mute',
  Aguarda: 'p-warn', Chamado: 'p-call', Levantado: 'p-ok'
};
const ROTULO = { Aguarda: 'Aguarda levantamento', Chamado: 'Chamado', Levantado: 'Levantado', Paga: 'Paga — na fila do armazém' };
const pill = (estado, rotulo) => `<span class="pill ${PILL[estado] || 'p-mute'}">${esc(rotulo || ROTULO[estado] || estado)}</span>`;
const armTag = id => variosArmazens() ? `<span class="arm-tag">${esc(armazem(id)?.sigla || '?')}</span>` : '';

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
    `<button type="button" onclick="preencherLogin('${esc(u.user)}')"><span><b>${esc(NOME_PERFIL[u.perfil])}</b> · ${esc(u.nome)}<br><small class="muted">${u.armazemId ? 'Armazém ' + esc(nomeArm(u.armazemId)) : variosArmazens() ? 'Todos os armazéns' : 'Armazém ' + esc(S.armazens[0].nome)}</small></span><code>${esc(u.user)} / ${esc(u.pass)}</code></button>`).join('');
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
  autoProcessar();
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
  $('#armBox').innerHTML = eu.perfil === 'admin' && variosArmazens()
    ? `<label for="armSel">Armazém</label><select id="armSel" onchange="mudarArmazemAdmin(this.value)">${optArmazens(S.armazemAdmin, true)}</select>`
    : `<label>Armazém</label><b>${esc(nomeArm(armAtivo()))}</b>`;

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

  const views = { painel: vPainel, cotacoes: vCotacoes, clientes: vClientes, faturas: vFaturas, periodo: vPeriodo, relatorios: vRelatorios, fila: vFila, chamada: vChamada, guias: vGuias, stock: vStock, config: vConfig };
  $('#main').innerHTML = r.startsWith('obra-') ? vObra(r.slice(5)) : views[base]();
  $('#main').scrollTop = 0;
  desenharTour();
}
function salvarERender() { guardar(); render(); }
function redesenhar() {
  const b = $('#mb'); if (!b || !M) return;
  b.innerHTML = CORPOS[M.tipo]();
  if (M.tipo === 'cot') actTotal();
  if (M.foco) { const el = document.getElementById(M.foco); if (el) { el.focus(); if (el.setSelectionRange && el.type !== 'number') el.setSelectionRange(el.value.length, el.value.length); } }
}
const CORPOS = {};

/* Faturação do período feita sozinha quando o sistema é aberto depois do dia 25 */
function autoProcessar() {
  const r = processarAutomatico(agora());
  if (!r.length) return;
  guardar(); render();
  const n = r.reduce((s, x) => s + x.fs.length, 0);
  toast(`Período ${r.map(x => x.p.rotulo).join(', ')} processado automaticamente: ${n} faturas para clientes com material.`);
}

/* =========================================================
   Painel
   ========================================================= */
function vPainel() {
  const arm = armAtivo(), h = hoje(), per = periodoDe(h);
  const cots = S.cotacoes.filter(c => !arm || c.armazemOrigem === arm);
  const fila = pendentes(arm);
  const pecasFora = S.artigos.reduce((s, a) => s + alugado(arm, a.cod), 0);
  const pecasTot = S.artigos.reduce((s, a) => s + stockTotal(arm, a.cod), 0);
  const fatPer = S.faturas.filter(f => f.data >= per.ini && f.data <= per.fim && (!arm || f.armazemId === arm)).reduce((s, f) => s + totalFat(f), 0);
  const porPagar = S.faturas.filter(f => estadoPag(f) === 'Por pagar').reduce((s, f) => s + totalFat(f), 0);
  const etapas = [['Pendente', 'Cotações pendentes'], ['Aprovada', 'Aprovadas, por pagar'], ['Paga', 'Pagas, na fila do armazém'], ['Levantada', 'Levantadas']];
  const maxE = Math.max(1, ...etapas.map(e => cots.filter(c => c.estado === e[0]).length));
  const ult = [...S.guias].filter(g => !arm || g.armazemId === arm).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num)).slice(0, 6);
  return `
  <div class="head"><div><h1>Painel</h1><p>Armazém ${arm ? esc(nomeArm(arm)) : '— todos'} · ${dt(h)} · período de faturação ${per.rotulo}</p></div>
    <div class="actions">
      ${pode('cotacao') ? `<button class="btn pri" onclick="novaCotacao()">Nova cotação</button>` : ''}
      ${pode('armazem') ? `<a class="btn ${pode('cotacao') ? '' : 'pri'}" href="#fila">Abrir fila de levantamento</a>` : ''}
    </div></div>
  <div class="grid g4">
    <div class="card kpi"><span class="lbl">Cotações por tratar</span><span class="val">${cots.filter(c => c.estado === 'Pendente' || c.estado === 'Aprovada').length}</span><span class="sub">${cots.filter(c => c.estado === 'Aprovada').length} aprovadas à espera de pagamento</span></div>
    <div class="card kpi"><span class="lbl">Clientes na fila do armazém</span><span class="val">${fila.length}</span><span class="sub">${fila.filter(f => f.estadoLev === 'Chamado').length} já chamados</span></div>
    <div class="card kpi"><span class="lbl">Peças em obras</span><span class="val">${nf(pecasFora)}</span><span class="sub">${pecasTot ? Math.round(pecasFora / pecasTot * 100) : 0}% de ${nf(pecasTot)} peças · ${clientesComMaterial().length} clientes</span></div>
    <div class="card kpi"><span class="lbl">Faturado no período</span><span class="val">${mt(fatPer).replace(' MT', '')}</span><span class="sub">MT com IVA · ${mt(porPagar)} por receber</span></div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>Onde estão as cotações</h3>
      <div class="flow">${etapas.map((e, i) => { const n = cots.filter(c => c.estado === e[0]).length; return `
        <div class="flow-row"><span class="flow-n">${i + 1}</span><span>${e[1]}</span><div class="bar"><span style="width:${n / maxE * 100}%"></span></div><b class="num">${n}</b></div>`; }).join('')}
      </div>
      <p class="muted" style="margin:0;font-size:12.5px">Balcão: cotação → aprovação → pagamento. Armazém: chamada → entrega → devolução. No dia 26: faturação mensal dos clientes com material.</p>
    </div>
    <div class="card"><h3>Últimos movimentos no armazém</h3>
      <div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Guia</th><th>Obra</th><th class="n">Peças</th></tr></thead><tbody>
      ${ult.map(g => { const o = obra(g.obraId); const q = g.linhas.reduce((s, l) => s + l.qtd + (l.perd || 0), 0); return `<tr><td>${dt(g.data)}</td><td><button class="btn ghost sm" onclick="verGuia('${g.num}')">${g.num}</button> ${pill(g.tipo)} ${armTag(g.armazemId)}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a><div class="muted" style="font-size:12px">${esc(nomeCliente(o.clienteId))}</div></td><td class="n">${g.tipo === 'Entrega' ? '+' : '−'}${nf(q)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">Sem movimentos.</td></tr>'}
      </tbody></table></div>
    </div>
  </div>`;
}

/* =========================================================
   BALCÃO — Cotações
   ========================================================= */
const idCli = id => id ? `<span class="id-chip">${id}</span>` : '';
function vCotacoes() {
  const arm = armAtivo();
  const f = window._fc || 'Por tratar';
  const filtros = { 'Por tratar': c => c.estado === 'Pendente' || c.estado === 'Aprovada', 'Pagas': c => c.estado === 'Paga', 'Levantadas': c => c.estado === 'Levantada', 'Rejeitadas': c => c.estado === 'Rejeitada', 'Todas': () => true };
  const base = S.cotacoes.filter(c => !arm || c.armazemOrigem === arm);
  const cs = base.filter(filtros[f]), v = variosArmazens();
  return `<div class="head"><div><h1>Cotações</h1><p>Não é preciso cadastro para fazer uma cotação. Pode também partir de um cliente já registado. Preços por semana, com IVA de ${S.config.iva}%.</p></div>
    <div class="actions"><button class="btn pri" onclick="novaCotacao()">Nova cotação</button></div></div>
  <div class="seg">${Object.keys(filtros).map(x => `<button class="${f === x ? 'on' : ''}" onclick="window._fc='${x}';render()">${x} <span class="muted">${base.filter(filtros[x]).length}</span></button>`).join('')}</div>
  <div class="card"><div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Data</th><th>Cliente</th><th>Período</th>${v ? '<th>Levantamento</th>' : ''}<th class="n">Total c/ IVA</th><th>Estado</th><th></th></tr></thead><tbody>
  ${cs.map(c => { const ft = c.faturaNum && fatura(c.faturaNum); return `<tr>
    <td class="code">${c.id}${c.editadaEm ? '<div class="muted" style="font-size:11px">editada</div>' : ''}</td><td>${dt(c.data)}</td>
    <td><b>${esc(c.nome)}</b> ${c.clienteId ? idCli(c.clienteId) : '<span class="pill p-mute">sem cadastro</span>'}${c.obraId ? `<div class="muted" style="font-size:12px">${esc(obra(c.obraId).nome)}</div>` : c.contacto ? `<div class="muted" style="font-size:12px">${esc(c.contacto)}</div>` : ''}</td>
    <td>${textoPeriodo(c)}</td>
    ${v ? `<td>${armTag(c.armazemLevantamento)} ${esc(nomeArm(c.armazemLevantamento))}</td>` : ''}
    <td class="n">${mt(totalCot(c))}</td>
    <td>${c.estado === 'Paga' && ft ? pill(ft.estadoLev, `Paga · senha ${ft.senha}`) : pill(c.estado)}</td>
    <td class="row-act">${acoesCotacao(c)}</td></tr>`; }).join('') || `<tr><td colspan="8" class="empty">Nenhuma cotação neste filtro.</td></tr>`}
  </tbody></table></div></div>`;
}
function acoesCotacao(c) {
  const b = [];
  const editar = `<button class="btn sm" onclick="editarCotacaoUI('${c.id}')">Editar</button>`;
  if (c.estado === 'Pendente') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Ver</button>`, editar, `<button class="btn sm pri" onclick="abrirAprovacao('${c.id}')">Aprovar</button>`, `<button class="btn sm danger" onclick="tentar(()=>{rejeitarCotacao('${c.id}');salvarERender();toast('Cotação rejeitada.')})">Rejeitar</button>`);
  if (c.estado === 'Aprovada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Proforma</button>`, editar, `<button class="btn sm pri" onclick="abrirPagamento('${c.id}')">Registar pagamento</button>`);
  if (c.estado === 'Paga' || c.estado === 'Levantada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Proforma</button>`, `<button class="btn sm" onclick="verFatura('${c.faturaNum}')">${c.faturaNum}</button>`);
  if (c.estado === 'Levantada') { const f = fatura(c.faturaNum); if (f?.guia) b.push(`<button class="btn sm ghost" onclick="verGuia('${f.guia}')">${f.guia}</button>`); }
  if (c.estado === 'Rejeitada') b.push(`<button class="btn sm" onclick="verCotacao('${c.id}')">Ver</button>`);
  return b.join(' ');
}

/* Formulário da cotação (nova ou edição) */
function novaCotacao() {
  const arm = armPadrao();
  M = { tipo: 'cot', editId: null, modoCli: 'sem', nome: '', contacto: '', clienteId: '', obraId: '', local: '', unidade: 'semanas', n: S.config.semanasPadrao,
    data: hoje(), armazemOrigem: arm, armazemLevantamento: arm, cobrarPeso: true, linhas: [{ cod: S.artigos[0].cod, qtd: 10, desc: 0 }] };
  modal('Nova cotação', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCotacao()">Gravar cotação</button>`, true);
  redesenhar();
}
function novaCotacaoCliente(cid, oid) {
  novaCotacao();
  Object.assign(M, { modoCli: 'cli', clienteId: cid, obraId: oid || '', local: oid ? obra(oid).local : '' });
  aplicarDescontoCliente();
  redesenhar();
}
/* Desconto habitual do cliente: preenche as linhas sem desconto */
const descontoDoModal = () => (M.modoCli === 'cli' && M.clienteId && cliente(M.clienteId).desconto) || 0;
function aplicarDescontoCliente() { const d = descontoDoModal(); if (d) M.linhas.forEach(l => { if (!+l.desc) l.desc = d; }); }
function novaCotacaoObra(oid) { novaCotacaoCliente(obra(oid).clienteId, oid); }
function editarCotacaoUI(id) {
  const c = cotacao(id);
  M = { tipo: 'cot', editId: id, modoCli: c.clienteId ? 'cli' : 'sem', nome: c.nome, contacto: c.contacto, clienteId: c.clienteId || '', obraId: c.obraId || '', local: c.local,
    unidade: c.unidade, n: c.n, data: c.data, armazemOrigem: c.armazemOrigem, armazemLevantamento: c.armazemLevantamento, cobrarPeso: c.cobrarPeso, linhas: c.linhas.map(l => ({ ...l })) };
  modal(`Editar cotação ${id}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCotacao()">Gravar alterações</button>`, true);
  redesenhar();
}
const cotDoModal = () => ({ unidade: M.unidade, n: +M.n || 0, cobrarPeso: M.cobrarPeso, linhas: M.linhas.filter(l => l.cod && +l.qtd > 0).map(l => ({ cod: l.cod, qtd: +l.qtd, desc: +l.desc || 0 })) });
CORPOS.cot = () => {
  const ligado = M.editId && cotacao(M.editId).clienteId, v = variosArmazens(), arm = M.armazemLevantamento;
  return `${ligado ? '' : `<div class="seg"><button class="${M.modoCli === 'sem' ? 'on' : ''}" onclick="M.modoCli='sem';redesenhar()">Sem cadastro</button><button class="${M.modoCli === 'cli' ? 'on' : ''}" onclick="M.modoCli='cli';redesenhar()">Cliente registado</button></div>`}
  <div class="form">
    ${M.modoCli === 'sem' ? `
    <div class="field"><label for="cNome">Nome do interessado</label><input id="cNome" value="${esc(M.nome)}" oninput="M.nome=this.value" placeholder="Ex.: Samuel Tembe"></div>
    <div class="field"><label for="cCont">Contacto (opcional)</label><input id="cCont" value="${esc(M.contacto)}" oninput="M.contacto=this.value" placeholder="+258 8x xxx xxxx"></div>` : `
    <div class="field"><label for="cCli">Cliente</label><select id="cCli" ${ligado ? 'disabled' : ''} onchange="M.clienteId=this.value;M.obraId='';aplicarDescontoCliente();redesenhar()"><option value="">Seleccione…</option>${S.clientes.map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="cObra">Obra</label><select id="cObra" ${M.clienteId && !ligado ? '' : 'disabled'} onchange="M.obraId=this.value;if(this.value)M.local=obra(this.value).local;redesenhar()"><option value="">Nova obra (escolhe-se na aprovação)</option>${M.clienteId ? obrasDe(M.clienteId).map(o => `<option value="${o.id}" ${o.id === M.obraId ? 'selected' : ''}>${esc(o.nome)}</option>`).join('') : ''}</select></div>`}
    ${v ? `<div class="field"><label for="cOrig">Armazém onde é feita a cotação</label><select id="cOrig" ${perfil() === 'admin' && !M.editId ? '' : 'disabled'} onchange="const mud=M.armazemLevantamento===M.armazemOrigem;M.armazemOrigem=this.value;if(mud)M.armazemLevantamento=this.value;redesenhar()">${optArmazens(M.armazemOrigem)}</select></div>
    <div class="field"><label for="cLev">Armazém de levantamento</label><select id="cLev" onchange="M.armazemLevantamento=this.value;redesenhar()">${optArmazens(M.armazemLevantamento)}</select></div>` : ''}
    <div class="field"><label for="cLocal">Local previsto da obra</label><input id="cLocal" value="${esc(M.local)}" oninput="M.local=this.value"></div>
    <div class="field"><label for="cN">Período de aluguer</label><div class="periodo-in"><input id="cN" type="number" min="1" value="${M.n}" oninput="M.n=+this.value;actTotal()" aria-label="Quantidade"><div class="seg"><button class="${M.unidade === 'semanas' ? 'on' : ''}" onclick="M.unidade='semanas';redesenhar()">Semanas</button><button class="${M.unidade === 'dias' ? 'on' : ''}" onclick="M.unidade='dias';redesenhar()">Dias</button></div></div></div>
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Disponível</th><th class="n">Preço / semana</th><th class="n">Qtd</th><th class="n">Desconto %</th><th class="n">Peso</th><th class="n">Valor</th><th></th></tr></thead><tbody>
  ${M.linhas.map((l, i) => { const a = artigo(l.cod); return `<tr><td><select id="art${i}" aria-label="Artigo" onchange="M.linhas[${i}].cod=this.value;redesenhar()">${optArtigos(l.cod)}</select></td>
    <td class="n">${nf(disponivel(arm, l.cod))}</td><td class="n">${mt(a.precoSemana)}${M.unidade === 'dias' ? `<div class="muted" style="font-size:11.5px">${mt(taxaDia(a.precoSemana))} / dia</div>` : ''}</td>
    <td class="n"><input id="qtd${i}" type="number" min="0" value="${l.qtd}" aria-label="Quantidade" oninput="M.linhas[${i}].qtd=+this.value;actTotal()"></td>
    <td class="n"><input id="dsc${i}" type="number" min="0" max="100" step="0.5" value="${l.desc || 0}" aria-label="Desconto" oninput="M.linhas[${i}].desc=+this.value;actTotal()"></td>
    <td class="n" id="lp${i}"></td><td class="n" id="lv${i}"></td>
    <td><button class="btn sm ghost" onclick="M.linhas.splice(${i},1);redesenhar()">Remover</button></td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="toolbar" style="justify-content:space-between">
    <button class="btn sm" onclick="M.linhas.push({cod:'${S.artigos[0].cod}',qtd:1,desc:descontoDoModal()});redesenhar()">+ Adicionar artigo</button>
    <label class="check"><input type="checkbox" id="cPeso" ${M.cobrarPeso ? 'checked' : ''} onchange="M.cobrarPeso=this.checked;actTotal()"> Cobrar transporte pelo peso (${mt(S.config.taxaKg)}/kg)</label>
  </div>
  <div class="note bad" id="mAviso" hidden></div>
  <div class="totais" id="mTotais"></div>`;
};
function totaisHTML(k) {
  return `<div><span>Subtotal (${k.dias} dias${k.dias % 7 === 0 ? ` = ${k.dias / 7} sem.` : ''})</span><b>${mt(k.subtotal)}</b></div>
    ${k.descontos ? `<div class="muted"><span>Descontos incluídos</span><span>${mt(-k.descontos)}</span></div>` : ''}
    <div><span>Transporte pelo peso (${nf(k.pesoTotal)} kg)</span><b>${mt(k.transporte)}</b></div>
    <div><span>IVA ${S.config.iva}%</span><b>${mt(k.iva)}</b></div>
    <div class="tt"><span>Total</span><b>${mt(k.total)}</b></div>`;
}
function actTotal() {
  if (!M || M.tipo !== 'cot') return;
  const k = calcCotacao({ ...cotDoModal(), linhas: M.linhas.map(l => ({ cod: l.cod, qtd: +l.qtd || 0, desc: +l.desc || 0 })) });
  k.linhas.forEach((l, i) => { const v = $('#lv' + i), p = $('#lp' + i); if (v) v.textContent = mt(l.valor); if (p) p.textContent = nf(l.peso) + ' kg'; });
  const t = $('#mTotais'); if (t) t.innerHTML = totaisHTML(k);
  const av = $('#mAviso');
  if (av) {
    const falta = M.linhas.filter(l => +l.qtd > disponivel(M.armazemLevantamento, l.cod));
    av.innerHTML = falta.length ? `Não há quantidade disponível suficiente de ${falta.map(l => l.cod).join(', ')}. Pode gravar a cotação, mas o pagamento só passa quando houver material.` : '';
    av.hidden = !falta.length;
  }
}
function gravarCotacao() {
  const por = utilizadorActual().nome;
  if (M.modoCli === 'cli' && !M.clienteId) return toast('Escolha o cliente.');
  const dados = { ...M, clienteId: M.modoCli === 'cli' ? M.clienteId : null, obraId: M.modoCli === 'cli' ? M.obraId : null, por };
  const c = tentar(() => M.editId ? editarCotacao(M.editId, { ...dados, nome: M.modoCli === 'sem' ? M.nome : undefined }) : criarCotacao(dados));
  if (!c) return;
  const ed = !!M.editId;
  fecharModal(); salvarERender(); toast(ed ? `Cotação ${c.id} actualizada.` : `Cotação ${c.id} gravada.`); verCotacao(c.id);
}

/* Aprovação — RF06 */
function abrirAprovacao(id) {
  const c = cotacao(id);
  const semLda = s => s.toLowerCase().replace(/,? ?(lda|ei|sa)\.?$/, '').trim();
  const existente = !c.clienteId && S.clientes.find(x => semLda(x.nome).includes(semLda(c.nome)) || semLda(c.nome).includes(semLda(x.nome)));
  M = { tipo: 'apr', cot: id, modo: c.clienteId ? 'ligado' : existente ? 'existente' : 'novo', clienteId: c.clienteId || existente?.id || '', obraModo: c.obraId ? 'existente' : 'nova', obraId: c.obraId || '',
    cli: { tipo: 'Particular', nome: c.nome, nuit: '', morada: '', alvara: '', contactos: c.contacto || '' }, obraNome: '', obraLocal: c.local };
  modal(`Aprovar ${id} — ${c.nome}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="confirmarAprovacao()">Aprovar</button>`);
  redesenhar();
}
CORPOS.apr = () => {
  const cli = M.cli, obrasCli = M.clienteId ? obrasDe(M.clienteId) : [];
  const usarObraExist = M.modo !== 'novo' && M.obraModo === 'existente' && obrasCli.length;
  return `<div class="note">${M.modo === 'ligado' ? 'Esta cotação já está ligada a um cliente registado. Falta escolher a obra.' : 'Ao aprovar, o interessado passa a cliente e a cotação fica ligada a uma obra.'} A seguir regista-se o pagamento.</div>
  ${M.modo === 'ligado' ? `<div class="doc-box"><b>Cliente</b>${esc(nomeCliente(M.clienteId))} ${idCli(M.clienteId)}</div>` : `
  <div class="seg"><button class="${M.modo === 'novo' ? 'on' : ''}" onclick="M.modo='novo';redesenhar()">Novo cliente</button><button class="${M.modo === 'existente' ? 'on' : ''}" onclick="M.modo='existente';redesenhar()">Cliente existente</button></div>
  ${M.modo === 'novo' ? `
  <div class="form">
    <div class="field full"><label>Tipo de cliente</label><div class="seg"><button class="${cli.tipo === 'Particular' ? 'on' : ''}" onclick="M.cli.tipo='Particular';redesenhar()">Particular</button><button class="${cli.tipo === 'Empresa' ? 'on' : ''}" onclick="M.cli.tipo='Empresa';redesenhar()">Empresa</button></div></div>
    <div class="field ${cli.tipo === 'Particular' ? 'full' : ''}"><label for="aNome">Nome${cli.tipo === 'Empresa' ? ' da empresa' : ''}</label><input id="aNome" value="${esc(cli.nome)}" oninput="M.cli.nome=this.value"></div>
    ${cli.tipo === 'Empresa' ? `<div class="field"><label for="aNuit">NUIT</label><input id="aNuit" value="${esc(cli.nuit)}" oninput="M.cli.nuit=this.value" inputmode="numeric" maxlength="9"></div>` : ''}
    <div class="field full"><label for="aMor">Morada</label><input id="aMor" value="${esc(cli.morada)}" oninput="M.cli.morada=this.value"></div>
    ${cli.tipo === 'Empresa' ? `<div class="field"><label for="aAlv">Alvará (quando aplicável)</label><input id="aAlv" value="${esc(cli.alvara)}" oninput="M.cli.alvara=this.value"></div>` : ''}
    <div class="field ${cli.tipo === 'Particular' ? 'full' : ''}"><label for="aCont">Contactos</label><input id="aCont" value="${esc(cli.contactos)}" oninput="M.cli.contactos=this.value" placeholder="Telefone · email"></div>
  </div>` : `<div class="field"><label for="aCli">Cliente</label><select id="aCli" onchange="M.clienteId=this.value;M.obraId='';redesenhar()"><option value="">Seleccione…</option>${S.clientes.map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select></div>`}`}
  <h3>Obra de destino</h3>
  ${M.modo !== 'novo' && obrasCli.length ? `<div class="seg"><button class="${M.obraModo === 'nova' ? 'on' : ''}" onclick="M.obraModo='nova';redesenhar()">Nova obra</button><button class="${M.obraModo === 'existente' ? 'on' : ''}" onclick="M.obraModo='existente';redesenhar()">Obra existente</button></div>` : ''}
  ${usarObraExist ? `<div class="field"><label for="aObra">Obra</label><select id="aObra" onchange="M.obraId=this.value"><option value="">Seleccione…</option>${obrasCli.map(o => `<option value="${o.id}" ${o.id === M.obraId ? 'selected' : ''}>${esc(o.nome)} — ${esc(o.local)}</option>`).join('')}</select></div>` :
  `<div class="form"><div class="field"><label for="oNome">Nome da obra</label><input id="oNome" value="${esc(M.obraNome)}" oninput="M.obraNome=this.value" placeholder="Ex.: Moradia Tembe"></div>
   <div class="field"><label for="oLoc">Local / centro de custo</label><input id="oLoc" value="${esc(M.obraLocal)}" oninput="M.obraLocal=this.value"></div></div>`}`;
};
function confirmarAprovacao() {
  if (M.modo === 'novo' && !M.cli.contactos.trim()) return toast('Indique pelo menos um contacto do cliente.');
  const obrasCli = M.clienteId ? obrasDe(M.clienteId) : [];
  const usarObraExist = M.modo !== 'novo' && M.obraModo === 'existente' && obrasCli.length;
  if (usarObraExist && !M.obraId) return toast('Seleccione a obra.');
  const c0 = cotacao(M.cot); if (c0.obraId && !usarObraExist) c0.obraId = null;
  const r = tentar(() => aprovarCotacao(M.cot, {
    clienteId: M.modo === 'existente' ? M.clienteId || null : null,
    novoCliente: M.modo === 'novo' ? M.cli : null,
    obraId: usarObraExist ? M.obraId : null,
    novaObra: usarObraExist ? null : { nome: M.obraNome, local: M.obraLocal }
  }));
  if (!r) return;
  guardar(); fecharModal(); render();
  toast(`${r.c.id} aprovada para ${r.cl.nome} (${r.cl.id}).`);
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
  const c = cotacao(M.cot), arm = M.armazemLevantamento, k = calcCotacao(c);
  const falta = c.linhas.filter(l => l.qtd > disponivel(arm, l.cod));
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente</b>${esc(nomeCliente(c.clienteId))} ${idCli(c.clienteId)}<br><span class="muted">${esc(obra(c.obraId).nome)} · ${esc(obra(c.obraId).local)}</span></div>
    <div class="doc-box"><b>Cotação</b>${c.id} · ${textoPeriodo(c)} · ${nf(k.pesoTotal)} kg</div></div>
  ${metodoCampos(variosArmazens() ? `<div class="field"><label for="pArm">Armazém de levantamento</label><select id="pArm" onchange="M.armazemLevantamento=this.value;redesenhar()">${optArmazens(arm)}</select></div>` : '')}
  <div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Qtd</th><th class="n">Preço/semana</th><th class="n">Desc.</th><th class="n">Valor</th><th class="n">Disponível</th></tr></thead><tbody>
  ${k.linhas.map(l => { const d = disponivel(arm, l.cod); return `<tr><td><span class="code">${l.cod}</span> ${esc(artigo(l.cod).desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${mt(l.precoSemana)}</td><td class="n">${l.desc ? nf(l.desc) + '%' : '—'}</td><td class="n">${mt(l.valor)}</td><td class="n ${l.qtd > d ? 'txt-bad' : ''}">${nf(d)}</td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="totais">${totaisHTML(k)}</div>
  ${falta.length ? `<div class="note bad">Não há quantidade disponível suficiente de ${falta.map(l => l.cod).join(', ')}${variosArmazens() ? '. Escolha outro armazém de levantamento' : ''}.</div>`
    : `<div class="note">Depois de confirmar, a fatura é emitida, o material fica reservado no armazém e o cliente entra na fila de levantamento com uma senha.</div>`}`;
};
const metodoCampos = (extra = '') => `<div class="form">${extra}
    <div class="field"><label for="pMet">Método de pagamento</label><select id="pMet" onchange="M.metodo=this.value;redesenhar()">${METODOS.map(m => `<option ${m === M.metodo ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
    ${M.metodo !== 'Numerário' ? `<div class="field"><label for="pRef">Referência do pagamento</label><input id="pRef" value="${esc(M.ref)}" oninput="M.ref=this.value" placeholder="${M.metodo === 'M-Pesa' || M.metodo === 'e-Mola' ? 'Código da transacção' : 'N.º do talão / comprovativo'}"></div>` : ''}
  </div>`;
function confirmarPagamento() {
  const f = tentar(() => registarPagamento(M.cot, { metodo: M.metodo, ref: M.ref, quando: agora(), armazemLevantamento: M.armazemLevantamento, por: utilizadorActual().nome }));
  if (!f) return;
  fecharModal(); salvarERender();
  toast(`Fatura ${f.num} emitida. Senha ${f.senha} na fila do armazém.`);
  verFatura(f.num);
}
/* Pagamento de faturas mensais e de acerto */
function abrirPagarFatura(num) {
  M = { tipo: 'pfat', num, metodo: 'Transferência bancária', ref: '' };
  modal(`Registar pagamento — ${num}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="confirmarPagarFatura()">Confirmar pagamento</button>`);
  redesenhar();
}
CORPOS.pfat = () => { const f = fatura(M.num), o = obra(f.obraId);
  return `<div class="doc-box"><b>${esc(f.tipo)}${f.periodoRotulo ? ' · ' + f.periodoRotulo : ''}</b>${esc(nomeCliente(o.clienteId))} · ${esc(o.nome)}<br>Total a pagar: <b>${mt(totalFat(f))}</b> (IVA incluído)</div>${metodoCampos()}`; };
function confirmarPagarFatura() {
  const f = tentar(() => pagarFatura(M.num, { metodo: M.metodo, ref: M.ref, quando: agora(), por: utilizadorActual().nome }));
  if (!f) return; fecharModal(); salvarERender(); toast(`Pagamento da fatura ${f.num} registado.`);
}

/* =========================================================
   Documentos para impressão
   ========================================================= */
function cabecalho(titulo, num, extra = '', armId) {
  const e = S.empresa, a = armId && armazem(armId);
  return `<div class="doc-top"><div><b style="font-size:15px">${esc(e.nome)}</b><br>NUIT ${esc(e.nuit)}<br>${esc(e.morada)}<br>${esc(e.contactos)}${a ? `<br>Armazém <b>${esc(a.nome)}</b> · ${esc(a.local)}` : ''}</div>
    <div style="text-align:right"><div class="doc-title">${titulo}</div><div class="code" style="font-size:14px">${num}</div>${extra}</div></div>`;
}
function blocoCliente(c, o) {
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente · ${c.id}</b>${esc(c.nome)}${c.nuit ? `<br>NUIT ${esc(c.nuit)}` : ''}<br>${esc(c.morada)}${c.alvara ? `<br>${esc(c.alvara)}` : ''}<br>${esc(c.contactos)}</div>
    <div class="doc-box"><b>Obra</b>${esc(o.nome)}<br>${esc(o.local)}<br><span style="color:#666">Ref. ${o.id}</span></div></div>`;
}
function blocoBanco() {
  const e = S.empresa;
  if (!e.conta && !e.nib) return '';
  return `<div class="doc-box"><b>Dados para pagamento</b>${esc(e.banco)} · Titular: ${esc(e.titular || e.nome)}<br>Conta n.º <strong>${esc(e.conta)}</strong>${e.nib ? ` · NIB ${esc(e.nib)}` : ''}</div>`;
}
function totaisDoc(base, ivaV, total, extra = '') {
  return `<table class="doc-tot"><tbody>${extra}<tr><td>Subtotal</td><td class="n">${mt(base)}</td></tr><tr><td>IVA ${S.config.iva}%</td><td class="n">${mt(ivaV)}</td></tr><tr class="tt"><td>Total</td><td class="n">${mt(total)}</td></tr></tbody></table>`;
}
function docProforma(c) {
  const levantar = armazem(c.armazemLevantamento), k = calcCotacao(c);
  const titulo = c.estado === 'Pendente' || c.estado === 'Rejeitada' ? 'Cotação' : 'Fatura proforma';
  const cl = c.clienteId && cliente(c.clienteId);
  return `<div class="paper">${cabecalho(titulo, c.id, `<div>Data: ${dt(c.data)}</div><div>Válida por 15 dias</div>${c.editadaEm ? `<div>Revista a ${dt(c.editadaEm)}</div>` : ''}`, c.armazemOrigem)}
    ${cl && c.obraId ? blocoCliente(cl, obra(c.obraId)) : `<div class="doc-cols"><div class="doc-box"><b>${cl ? `Cliente · ${cl.id}` : 'Interessado'}</b>${esc(c.nome)}${c.contacto ? `<br>${esc(c.contacto)}` : ''}</div><div class="doc-box"><b>Local previsto</b>${esc(c.local)}</div></div>`}
    <div class="doc-box"><b>Período e levantamento</b>${textoPeriodo(c)} (${k.dias} dias) · levantamento no armazém ${esc(levantar.nome)} — ${esc(levantar.local)}</div>
    <table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Preço/semana</th><th class="n">Desc.</th><th class="n">Peso</th><th class="n">Valor</th></tr></thead><tbody>
    ${k.linhas.map(l => `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${mt(l.precoSemana)}</td><td class="n">${l.desc ? nf(l.desc) + '%' : '—'}</td><td class="n">${nf(l.peso)} kg</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    ${k.transporte ? `<tr><td></td><td>Transporte e manuseamento: ${nf(k.pesoTotal)} kg × ${mt(S.config.taxaKg)}/kg</td><td colspan="4"></td><td class="n">${mt(k.transporte)}</td></tr>` : ''}
    </tbody></table>
    ${totaisDoc(k.base, k.iva, k.total, k.descontos ? `<tr><td>Descontos concedidos</td><td class="n">${mt(-k.descontos)}</td></tr>` : '')}
    <div style="color:#555">Preço por unidade e por semana. Em dias, taxa diária = preço semanal ÷ 7, arredondada a 2 casas. Contam-se o dia de levantamento e o dia de devolução.
      O valor pago é um adiantamento: a fatura mensal (26 a 25) cobra os dias reais em obra e desconta-o.</div>
    ${titulo === 'Fatura proforma' ? blocoBanco() + `<div class="doc-box"><b>Como levantar</b>1. Pague no balcão ou por transferência. 2. Apresente esta proforma ou a fatura no armazém. 3. Aguarde que o seu nome seja chamado.</div>` : ''}
    ${c.estado === 'Paga' || c.estado === 'Levantada' ? `<div class="carimbo">PAGO · ${c.faturaNum}</div>` : ''}
  </div>`;
}
function verCotacao(id) {
  const c = cotacao(id);
  modal(`${c.estado === 'Pendente' || c.estado === 'Rejeitada' ? 'Cotação' : 'Proforma'} ${id}`, docProforma(c),
    `<button class="btn" onclick="fecharModal()">Fechar</button>${['Pendente', 'Aprovada'].includes(c.estado) && pode('cotacao') ? `<button class="btn" onclick="editarCotacaoUI('${id}')">Editar</button>` : ''}${c.estado === 'Aprovada' && pode('pagamento') ? `<button class="btn" onclick="abrirPagamento('${id}')">Registar pagamento</button>` : ''}<button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function docFatura(f) {
  const o = obra(f.obraId), c = cliente(o.clienteId), a = armazem(f.armazemId), ep = estadoPag(f);
  const sub = { Aluguer: 'paga no balcão, pelo período da cotação (adiantamento)', 'Período': `aluguer do período de faturação ${f.periodoRotulo}`,
    'Fecho de conta': 'conta final da obra, depois de devolvido todo o material', 'Perdas e danos': 'peças em falta (ao custo de reposição) e reparação de danificadas' }[f.tipo];
  let corpo;
  if (f.extrato) corpo = docExtrato(f.extrato, { adiantamento: f.adiantamento, base: baseFat(f), iva: ivaFat(f), total: totalFat(f), taxaIva: f.iva });
  else if (f.tipo === 'Aluguer') {
    const art = f.linhas.filter(l => l.cod), serv = f.linhas.filter(l => !l.cod);
    corpo = `<table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th>Período</th><th class="n">Preço/semana</th><th class="n">Desc.</th><th class="n">Valor</th></tr></thead><tbody>
    ${art.map(l => `<tr><td class="code">${l.cod}</td><td>${esc(l.desc)}</td><td class="n">${nf(l.qtd)}</td><td>${esc(l.periodo || '')}</td><td class="n">${mt(l.precoSemana)}${l.unidade === 'dias' ? `<div style="color:#666;font-size:11px">${mt(taxaDia(l.precoSemana))}/dia</div>` : ''}</td><td class="n">${l.descPct ? nf(l.descPct) + '%' : '—'}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    ${serv.map(l => `<tr><td>—</td><td colspan="5">${esc(l.desc)}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    </tbody></table>${totaisDoc(baseFat(f), ivaFat(f), totalFat(f))}`;
  } else corpo = `<table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Preço unitário</th><th class="n">Valor</th></tr></thead><tbody>
    ${f.linhas.map(l => `<tr><td class="code">${l.cod || '—'}</td><td>${esc(l.desc)}</td><td class="n">${nf(l.qtd)}${l.unid ? ' ' + l.unid : ''}</td><td class="n">${mt(l.preco)}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    </tbody></table>${totaisDoc(baseFat(f), ivaFat(f), totalFat(f))}`;
  return `<div class="paper">${cabecalho('Fatura', f.num, `<div>Data: ${dt(f.data)}${f.pagoEm ? ' ' + hora(f.pagoEm) : ''}</div>${f.cotacaoId ? `<div>Proforma: ${f.cotacaoId}</div>` : ''}${f.guia ? `<div>Nota: ${f.guia}</div>` : ''}`, f.armazemOrigem || f.armazemId)}
    ${blocoCliente(c, o)}
    <div><b>${esc(f.tipo)}</b> — ${sub}${f.extrato ? `. Aluguer de <b>${dt(f.de)}</b> a <b>${dt(f.ate)}</b>.` : ''}</div>
    ${corpo}
    ${f.pagamento ? `<div>Pago por <b>${esc(f.pagamento.metodo)}</b>${f.pagamento.ref ? ` · ref. ${esc(f.pagamento.ref)}` : ''} a ${dt(f.pagamento.quando)}${f.pagamento.por ? ` · ${esc(f.pagamento.por)}` : ''}.</div>`
      : ep === 'Crédito' ? '<div><b>Crédito a favor do cliente</b>, a descontar numa próxima fatura.</div>' : ep === 'Paga' ? '<div><b>Nada a pagar:</b> o aluguer deste período ficou coberto pelo adiantamento.</div>' : `<div><b>Por pagar.</b></div>${blocoBanco()}`}
    ${f.pagamento ? '<div class="carimbo">PAGO</div>' : ''}
  </div>
  ${f.tipo === 'Aluguer' ? `<div class="cut">recortar · talão de levantamento</div>
  <div class="paper talao">
    <div class="talao-senha"><span>Senha</span><b>${f.senha}</b></div>
    <div><b style="font-size:15px">Talão de levantamento</b><br>Fatura ${f.num} · Proforma ${f.cotacaoId}<br>Cliente: <b>${esc(c.nome)}</b> (${c.id})<br>Levantar no armazém <b>${esc(a.nome)}</b> · ${esc(a.local)}<br>
      ${juntarPorCodigo(f.linhas.filter(l => l.cod)).map(l => `${nf(l.qtd)} × ${l.cod}`).join(' · ')}<br><span style="color:#555">Apresente este talão no armazém e aguarde que o seu nome seja chamado.</span></div>
    ${f.estadoLev === 'Levantado' ? `<div class="carimbo">LEVANTADO · ${f.guia}</div>` : ''}
  </div>` : ''}`;
}
/* Extrato de aluguer por artigo, no formato da proforma mensal: documento, data, movimento, até, dias, saldo, preço/semana, valor */
function docExtrato(e, t) {
  return `<table class="extrato"><thead><tr><th>Documento</th><th>Data</th><th class="n">Mov.</th><th>Até</th><th class="n">Dias</th><th class="n">Saldo</th><th class="n">Preço/semana</th><th class="n">Valor</th></tr></thead><tbody>
    ${e.artigos.map(a => `<tr class="ext-art"><td colspan="8"><span class="code">${a.cod}</span> ${esc(a.descricao)} <span style="color:#666">· ${mt(a.precoSemana)}/semana = ${mt(a.taxa)}/dia${a.desc ? ` · desconto ${nf(a.desc)}%` : ''}</span></td></tr>
      ${a.linhas.map(l => `<tr><td>${esc(l.ref)}</td><td>${dt(l.data)}</td><td class="n">${l.mov > 0 ? '' : '−'}${nf(Math.abs(l.mov))}</td><td>${dt(l.ate)}</td><td class="n">${l.dias || ''}</td><td class="n">${nf(l.saldo)}</td><td class="n">${l.dias ? n2(a.precoSemana) : ''}</td><td class="n">${l.dias ? n2(l.valor) : ''}</td></tr>`).join('')}
      <tr class="ext-sub"><td colspan="7">Subtotal</td><td class="n">${n2(a.subtotal)}</td></tr>`).join('') || '<tr><td colspan="8">Sem material no período.</td></tr>'}
  </tbody></table>
  <table class="doc-tot"><tbody>
    <tr><td>Valor bruto do aluguer</td><td class="n">${mt(e.bruto)}</td></tr>
    ${e.desconto ? `<tr><td>Desconto de aluguer${e.descTxt ? ` (${e.descTxt})` : ''}</td><td class="n">${mt(-e.desconto)}</td></tr>` : ''}
    <tr><td><b>Total do aluguer</b></td><td class="n"><b>${mt(e.aluguer)}</b></td></tr>
    ${t.adiantamento ? `<tr><td>Adiantamento pago no balcão</td><td class="n">${mt(-t.adiantamento)}</td></tr>` : ''}
    <tr><td>Base tributável</td><td class="n">${mt(t.base)}</td></tr>
    <tr><td>IVA ${nf(t.taxaIva ?? S.config.iva)}%</td><td class="n">${mt(t.iva)}</td></tr>
    <tr class="tt"><td>${t.total < 0 ? 'Crédito a favor do cliente' : 'Valor a pagar'}</td><td class="n">${mt(t.total)}</td></tr>
  </tbody></table>
  <div style="color:#555;font-size:11.5px">Nota: o aluguer é por unidade e por semana. Taxa diária = preço semanal ÷ 7, arredondada a 2 casas; valor = taxa diária × dias × saldo.
    Contam-se o dia de levantamento e o dia de devolução. "Saldo anterior": material que já estava na obra no início do período.</div>`;
}
function verFatura(num) {
  const f = fatura(num);
  modal(`Fatura ${num}`, docFatura(f), `<button class="btn" onclick="fecharModal()">Fechar</button>${estadoPag(f) === 'Por pagar' && pode('pagamento') ? `<button class="btn" onclick="abrirPagarFatura('${num}')">Registar pagamento</button>` : ''}<button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   BALCÃO — Faturas
   ========================================================= */
function tabelaFaturas(fs, comCliente = true) {
  const tot = fs.reduce((s, f) => s + totalFat(f), 0), v = variosArmazens();
  const PAG = { Paga: 'p-ok', 'Por pagar': 'p-warn', 'Crédito': 'p-info' };
  return `<div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Data</th>${comCliente ? '<th>Cliente</th>' : ''}<th>Obra</th>${v ? '<th>Armazém</th>' : ''}<th>Tipo</th><th>Pagamento</th><th class="n">Total c/ IVA</th><th></th></tr></thead><tbody>
  ${fs.map(f => { const o = obra(f.obraId), ep = estadoPag(f); return `<tr><td class="code">${f.num}</td><td>${dt(f.data)}</td>${comCliente ? `<td>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</td>` : ''}<td>${esc(o.nome)}</td>${v ? `<td>${armTag(f.armazemId)}</td>` : ''}<td>${pill(f.tipo)}${f.periodoRotulo ? `<div class="muted" style="font-size:11.5px">${f.periodoRotulo}</div>` : f.tipo === 'Aluguer' ? `<div class="muted" style="font-size:11.5px">${f.estadoLev === 'Levantado' ? 'levantado · ' + f.guia : 'senha ' + f.senha}</div>` : ''}</td>
    <td><span class="pill ${PAG[ep]}">${ep}</span></td><td class="n">${mt(totalFat(f))}</td>
    <td class="row-act">${ep === 'Por pagar' && pode('pagamento') ? `<button class="btn sm pri" onclick="abrirPagarFatura('${f.num}')">Registar pagamento</button> ` : ''}<button class="btn sm" onclick="verFatura('${f.num}')">Ver</button></td></tr>`; }).join('') || `<tr><td colspan="9" class="empty">Sem faturas no filtro escolhido.</td></tr>`}
  </tbody>${fs.length ? `<tfoot><tr><td colspan="${(comCliente ? 6 : 5) + (v ? 1 : 0)}">Total (${fs.length} faturas)</td><td class="n">${mt(tot)}</td><td></td></tr></tfoot>` : ''}</table></div>`;
}
const optPeriodos = (sel, todos = true) => (todos ? `<option value="">Todos os períodos</option>` : '') + periodosAte(hoje(), 8).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${p.rotulo}</option>`).join('');
const periodoPorId = id => periodosAte(hoje(), 24).find(p => p.id === id);
function vFaturas() {
  const F = window._ff || (window._ff = {});
  const arm = armAtivo();
  let fs = [...S.faturas].filter(f => !arm || f.armazemId === arm || f.armazemOrigem === arm).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num));
  if (F.cli) fs = fs.filter(f => obra(f.obraId).clienteId === F.cli);
  if (F.obra) fs = fs.filter(f => f.obraId === F.obra);
  if (F.per) { const p = periodoPorId(F.per); fs = fs.filter(f => f.data >= p.ini && f.data <= p.fim); }
  if (F.pag) fs = fs.filter(f => estadoPag(f) === F.pag);
  const sim = window._sim || (window._sim = { lev: '2026-11-01', dev: '2026-11-05', qtd: 10, cod: 'DP14X045' });
  if (!artigo(sim.cod)) sim.cod = S.artigos[0].cod;
  const dSim = diasCobrados(sim.lev, sim.dev), pS = artigo(sim.cod).precoSemana, td = taxaDia(pS), vSim = valorDias(td, dSim, sim.qtd);
  return `<div class="head"><div><h1>Faturas</h1><p><b>Aluguer</b>: paga no balcão, é o adiantamento. <b>Período</b>: emitida no dia 26 com os dias reais de cada obra, descontando o adiantamento. <b>Fecho de conta</b>: quando a obra devolve todo o material. <b>Perdas e danos</b>: na devolução. Todas com IVA de ${S.config.iva}%.</p></div></div>
  <div class="card"><div class="toolbar">
    <select id="fCli" aria-label="Cliente" onchange="window._ff.cli=this.value;window._ff.obra='';render()"><option value="">Todos os clientes</option>${S.clientes.map(c => `<option value="${c.id}" ${F.cli === c.id ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select>
    <select id="fObra" aria-label="Obra" onchange="window._ff.obra=this.value;render()" ${F.cli ? '' : 'disabled'}><option value="">Todas as obras</option>${F.cli ? obrasDe(F.cli).map(o => `<option value="${o.id}" ${F.obra === o.id ? 'selected' : ''}>${esc(o.nome)}</option>`).join('') : ''}</select>
    <select id="fPer" aria-label="Período de faturação" onchange="window._ff.per=this.value;render()">${optPeriodos(F.per)}</select>
    <select id="fPag" aria-label="Pagamento" onchange="window._ff.pag=this.value;render()"><option value="">Pagas e por pagar</option>${['Por pagar', 'Paga', 'Crédito'].map(x => `<option ${F.pag === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
    <button class="btn sm ghost" onclick="window._ff={};render()">Limpar filtros</button>
  </div>${tabelaFaturas(fs)}</div>
  <div class="card"><h3>Simulador da regra de dias</h3>
    <div class="toolbar">
      <select id="sCod" aria-label="Artigo" onchange="window._sim.cod=this.value;render()" style="width:auto">${optArtigos(sim.cod)}</select>
      <label class="muted" for="sQ">Qtd</label><input id="sQ" type="number" min="1" value="${sim.qtd}" onchange="window._sim.qtd=+this.value;render()" style="width:80px">
      <label class="muted" for="sL">Levantado</label><input id="sL" type="date" value="${sim.lev}" onchange="window._sim.lev=this.value;render()" style="width:auto">
      <label class="muted" for="sD">Devolvido</label><input id="sD" type="date" value="${sim.dev}" onchange="window._sim.dev=this.value;render()" style="width:auto">
    </div>
    <div>Levantado a ${dt(sim.lev)} e devolvido a ${dt(sim.dev)}: <b>${dSim} dias cobrados</b> (contam o dia de levantamento e o de devolução).<br>
    Taxa diária = ${mt(pS)} por semana ÷ 7 = ${mt(td)} (arredondada a 2 casas).<br>
    ${mt(td)} × ${dSim} dias × ${nf(sim.qtd)} peças = <b>${mt(vSim)}</b> + IVA ${S.config.iva}% = <b>${mt(r2(vSim + r2(vSim * S.config.iva / 100)))}</b> (antes de descontos e do adiantamento)</div>
  </div>`;
}

/* =========================================================
   BALCÃO — Faturação mensal (período 26 a 25)
   ========================================================= */
function vPeriodo() {
  const h = hoje(), actual = periodoDe(h);
  const ps = periodosAte(h, 6);
  const sel = periodoPorId(window._per) || ps.find(p => p.fim < h && !periodoProcessado(p) && Object.keys(previsaoPeriodo(p)).length) || ps[0];
  const proc = periodoProcessado(sel), terminado = sel.fim < h;
  const linhasPrev = Object.entries(previsaoPeriodo(sel)).map(([oid, c]) => ({ o: obra(oid), c }));
  const soma = k => r2(linhasPrev.reduce((s, x) => s + x.c[k], 0));
  const ccm = clientesComMaterial();
  return `<div class="head"><div><h1>Faturação mensal</h1><p>O período de faturação vai do dia 26 de um mês ao dia 25 do mês seguinte. Cada obra recebe uma fatura com os dias reais de cada artigo (saldo anterior, entregas e devoluções), o desconto, o adiantamento pago no balcão e o IVA.</p></div></div>
  <div class="grid g3">
    <div class="card kpi"><span class="lbl">Período actual</span><span class="val" style="font-size:24px">${actual.rotulo}</span><span class="sub">Termina dentro de ${diasEntre(h, actual.fim)} dias</span></div>
    <div class="card kpi"><span class="lbl">Clientes com material</span><span class="val">${ccm.length}</span><span class="sub">${nf(S.lotes.reduce((s, l) => s + l.rest, 0))} peças em ${S.obras.filter(o => pecasNaObra(o.id)).length} obras</span></div>
    <div class="card kpi"><span class="lbl">Processamento automático</span><span class="val" style="font-size:24px">${S.config.autoProcessar ? 'Ligado' : 'Desligado'}</span><span class="sub">${S.config.autoProcessar ? 'Feito quando o sistema é aberto a partir do dia 26' : 'Processe cada período à mão'}${perfil() === 'admin' ? ' · <a href="#config">alterar</a>' : ''}</span></div>
  </div>
  <div class="card" id="perCard">
    <div class="toolbar" style="justify-content:space-between">
      <div class="toolbar"><label class="muted" for="perSel">Período</label><select id="perSel" onchange="window._per=this.value;render()" style="width:auto">${ps.map(p => `<option value="${p.id}" ${p.id === sel.id ? 'selected' : ''}>${p.rotulo}${periodoProcessado(p) ? ' — processado' : p.fim >= h ? ' — a decorrer' : ''}</option>`).join('')}</select></div>
      ${proc ? `<span class="pill p-ok">Processado a ${dt(proc.quando)} ${hora(proc.quando)} · ${proc.faturas.length} faturas</span>`
        : terminado ? (pode('pagamento') ? `<button class="btn pri" onclick="processarUI('${sel.id}')" ${linhasPrev.length ? '' : 'disabled'}>Processar período e emitir ${linhasPrev.length} faturas</button>` : '')
        : `<span class="pill p-warn">A decorrer — pode processar-se a partir de ${dt(somarDias(sel.fim, 1))}</span>`}
    </div>
    ${proc ? tabelaFaturas(proc.faturas.map(fatura)) : `
    <h3>${terminado ? 'Faturas a emitir' : 'Previsão se o material continuar na obra até ' + dt(sel.fim)}</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Obra</th><th>Dias</th><th class="n">Valor bruto</th><th class="n">Desconto</th><th class="n">Adiantamento</th><th class="n">Total c/ IVA</th><th></th></tr></thead><tbody>
    ${linhasPrev.map(x => `<tr><td>${esc(nomeCliente(x.o.clienteId))} ${idCli(x.o.clienteId)}</td><td><a href="#obra-${x.o.id}">${esc(x.o.nome)}</a></td><td>${dt(x.c.de)} a ${dt(x.c.ate)}</td><td class="n">${mt(x.c.bruto)}</td><td class="n">${x.c.desconto ? mt(-x.c.desconto) : '—'}</td><td class="n">${x.c.adiantamento ? mt(-x.c.adiantamento) : '—'}</td><td class="n"><b>${mt(x.c.total)}</b></td><td><button class="btn sm" onclick="verExtrato('${x.o.id}','${x.c.de}','${x.c.ate}')">Extrato</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">Nenhuma obra com dias por faturar neste período.</td></tr>'}
    </tbody>${linhasPrev.length ? `<tfoot><tr><td colspan="3">Total</td><td class="n">${mt(soma('bruto'))}</td><td class="n">${mt(-soma('desconto'))}</td><td class="n">${mt(-soma('adiantamento'))}</td><td class="n">${mt(soma('total'))}</td><td></td></tr></tfoot>` : ''}</table></div>`}
  </div>
  <div class="card"><h3>Clientes com material em obra</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Obras com material</th><th class="n">Peças</th><th class="n">Peso</th><th>Faturado até</th><th class="n">Adiantamento por usar</th><th class="n">Por pagar</th><th></th></tr></thead><tbody>
    ${ccm.map(c => { const os = obrasDe(c.id).filter(o => pecasNaObra(o.id)); const ate = os.map(o => faturadoAteObra(o.id) || '').sort()[0];
      const dev = S.faturas.filter(f => obra(f.obraId).clienteId === c.id && estadoPag(f) === 'Por pagar').reduce((s, f) => s + totalFat(f), 0);
      const adi = r2(os.reduce((s, o) => s + adiantamentoDisponivel(o.id), 0));
      return `<tr><td><b>${esc(c.nome)}</b> ${idCli(c.id)}</td><td>${os.map(o => `<a href="#obra-${o.id}">${esc(o.nome)}</a>`).join(', ')}</td><td class="n">${nf(os.reduce((s, o) => s + pecasNaObra(o.id), 0))}</td><td class="n">${nf(os.reduce((s, o) => s + pesoNaObra(o.id), 0))} kg</td><td>${ate ? dt(ate) : '<span class="muted">ainda não faturado</span>'}</td><td class="n">${adi ? mt(adi) : '—'}</td><td class="n">${dev ? `<b class="txt-bad">${mt(dev)}</b>` : '—'}</td><td class="row-act"><button class="btn sm" onclick="imprimirInventarioCliente('${c.id}')">Inventário</button><button class="btn sm" onclick="window._ff={cli:'${c.id}'};location.hash='#faturas'">Faturas</button></td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Nenhum cliente com material em obra.</td></tr>'}
    </tbody></table></div></div>`;
}
/* Extrato provisório de uma obra (antes de emitir a fatura) */
function verExtrato(oid, de, ate) {
  const o = obra(oid), c = contaObra(oid, de, ate);
  if (!c) return toast('Não há dias por faturar nesta obra.');
  modal(`Extrato — ${o.nome}`, `<div class="paper">${cabecalho('Extrato de aluguer', o.id, `<div>De ${dt(c.de)} a ${dt(c.ate)}</div><div>Provisório · ${dt(hoje())}</div>`)}${blocoCliente(cliente(o.clienteId), o)}${docExtrato(c, { ...c, taxaIva: S.config.iva })}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function processarUI(id) {
  const fs = tentar(() => processarPeriodo(periodoPorId(id), agora())); if (!fs) return;
  window._per = id; salvarERender(); toast(`${fs.length} faturas emitidas para o período.`);
}

/* =========================================================
   BALCÃO — Relatórios (por período de faturação 26–25)
   ========================================================= */
function vRelatorios() {
  const h = hoje(), arm = armAtivo(), ps = periodosAte(h, 6);
  const R = window._rel || (window._rel = { de: ps[0].ini, ate: ps[0].fim });
  const doArm = f => !arm || f.armazemId === arm;
  const fs = S.faturas.filter(f => f.data >= R.de && f.data <= R.ate && doArm(f));
  const porCli = {};
  fs.forEach(f => { const o = obra(f.obraId), k = o.clienteId; porCli[k] = porCli[k] || { n: 0, v: 0, obras: {} }; porCli[k].n++; porCli[k].v += totalFat(f); porCli[k].obras[o.id] = (porCli[k].obras[o.id] || 0) + totalFat(f); });
  const tot = r2(fs.reduce((s, f) => s + totalFat(f), 0)), base = r2(fs.reduce((s, f) => s + baseFat(f), 0));
  const porPer = ps.slice().reverse().map(p => ({ p, v: S.faturas.filter(f => doArm(f) && f.data >= p.ini && f.data <= p.fim).reduce((s, f) => s + totalFat(f), 0) }));
  const pMax = Math.max(1, ...porPer.map(x => Math.abs(x.v)));
  const porTipo = ['Aluguer', 'Período', 'Fecho de conta', 'Perdas e danos'].map(t => ({ t, v: fs.filter(f => f.tipo === t).reduce((s, f) => s + totalFat(f), 0) }));
  return `<div class="head"><div><h1>Relatórios de faturação</h1><p>Por período de faturação (26 a 25), cliente e obra.</p></div>
    <div class="actions"><button class="btn" onclick="imprimirRelatorio()">Imprimir relatório</button></div></div>
  <div class="card"><div class="toolbar">
    ${ps.map(p => `<button class="btn sm ${R.de === p.ini && R.ate === p.fim ? 'pri' : ''}" onclick="window._rel={de:'${p.ini}',ate:'${p.fim}'};render()">${p.rotulo}</button>`).join('')}
    <span class="muted">ou</span>
    <label class="muted" for="rDe">de</label><input id="rDe" type="date" value="${R.de}" onchange="window._rel.de=this.value;render()" style="width:auto">
    <label class="muted" for="rAte">até</label><input id="rAte" type="date" value="${R.ate}" onchange="window._rel.ate=this.value;render()" style="width:auto">
  </div></div>
  <div class="grid g2">
    <div class="card"><h3>Clientes faturados de ${dt(R.de)} a ${dt(R.ate)}</h3><div class="tbl-wrap" id="relTabela">${tabelaRelatorio(porCli, tot, base)}</div></div>
    <div class="card"><h3>Faturação por período (MT, com IVA)</h3>
      ${porPer.map(x => `<div class="stock-row"><span>${x.p.rotulo.replace(/ \d{4}$/, '')}</span><div class="bar" style="height:14px"><span style="width:${Math.abs(x.v) / pMax * 100}%"></span></div><span class="num">${nf(Math.round(x.v))}</span></div>`).join('')}
      <h3 style="margin-top:8px">Por tipo de fatura no intervalo</h3>
      ${porTipo.map(x => `<div class="stock-row"><span>${x.t}</span><span></span><span class="num">${mt(x.v)}</span></div>`).join('')}
    </div>
  </div>`;
}
function tabelaRelatorio(porCli, tot, base) {
  return `<table><thead><tr><th>Cliente / obra</th><th class="n">Faturas</th><th class="n">Total c/ IVA</th></tr></thead><tbody>
  ${Object.entries(porCli).map(([k, x]) => `<tr><td><b>${esc(nomeCliente(k))}</b> <span class="code muted">${k}</span></td><td class="n">${x.n}</td><td class="n"><b>${mt(x.v)}</b></td></tr>` +
    Object.entries(x.obras).map(([oid, v]) => `<tr><td style="padding-left:24px" class="muted">${esc(obra(oid).nome)}</td><td></td><td class="n muted">${mt(v)}</td></tr>`).join('')).join('') || '<tr><td colspan="3" class="empty">Sem faturas no intervalo.</td></tr>'}
  </tbody><tfoot><tr><td>Sem IVA: ${mt(base)} · IVA: ${mt(r2(tot - base))}</td><td class="n">${Object.values(porCli).reduce((s, x) => s + x.n, 0)}</td><td class="n">${mt(tot)}</td></tr></tfoot></table>`;
}
function imprimirRelatorio() {
  const R = window._rel, arm = armAtivo();
  modal('Relatório de faturação', `<div class="paper">${cabecalho('Relatório de faturação', `${dt(R.de)} a ${dt(R.ate)}`, '', arm)}${$('#relTabela').innerHTML}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   Clientes e obras
   ========================================================= */
function vClientes() {
  const q = (window._qc || '').toLowerCase();
  const cs = S.clientes.filter(c => !q || c.nome.toLowerCase().includes(q) || (c.nuit || '').includes(q) || c.id.toLowerCase().includes(q) || (c.historico || []).some(h => h.de.toLowerCase().includes(q)));
  return `<div class="head"><div><h1>Clientes e obras</h1><p>Cada cliente tem um ID. A partir do cliente pode fazer uma cotação já ligada a ele e às suas obras.</p></div>
    <div class="actions"><input id="qCli" type="search" placeholder="Procurar por nome, ID ou NUIT" value="${esc(window._qc || '')}" oninput="window._qc=this.value;render();const e=$('#qCli');e.focus();e.setSelectionRange(e.value.length,e.value.length)" style="width:240px" aria-label="Procurar cliente">
    ${pode('cliente') ? `<button class="btn pri" onclick="novoCliente()">Novo cliente</button>` : ''}</div></div>
  ${cs.map(c => { const h = c.historico || [], ult = h[h.length - 1]; return `<div class="card">
    <div class="head"><div><h2>${esc(c.nome)} ${idCli(c.id)} ${pill(c.tipo)}${c.desconto ? ` <span class="pill p-info">desconto ${nf(c.desconto)}%</span>` : ''}</h2><p>${c.nuit ? `NUIT ${esc(c.nuit)} · ` : ''}${esc(c.morada)} · ${esc(c.contactos)}${c.alvara ? ` · ${esc(c.alvara)}` : ''}</p>
      ${ult ? `<p class="muted" style="font-size:12.5px">Antes: ${esc(ult.de)} · nome alterado a ${dt(ult.quando)}${ult.por ? ` por ${esc(ult.por)}` : ''}${h.length > 1 ? ` (${h.length} alterações)` : ''}</p>` : ''}</div>
      <div class="actions">${pode('cotacao') ? `<button class="btn sm pri" onclick="novaCotacaoCliente('${c.id}')">Nova cotação</button>` : ''}${pode('cliente') ? `<button class="btn sm" onclick="editarClienteUI('${c.id}')">Editar</button><button class="btn sm" onclick="novaObra('${c.id}')">+ Nova obra</button>` : ''}${obrasDe(c.id).some(o => pecasNaObra(o.id)) ? `<button class="btn sm" onclick="imprimirInventarioCliente('${c.id}')">Inventário</button>` : ''}${perfil() !== 'apontador' ? `<button class="btn sm" onclick="window._ff={cli:'${c.id}'};location.hash='#faturas'">Faturas</button>` : ''}</div></div>
    <div class="grid g3">${obrasDe(c.id).map(o => { const p = pecasNaObra(o.id); const fs = S.faturas.filter(f => f.obraId === o.id); return `
      <a href="#obra-${o.id}" class="card obra-card">
        <div><b>${esc(o.nome)}</b><div class="muted" style="font-size:12.5px">${esc(o.local)}</div></div>
        <div class="toolbar" style="justify-content:space-between"><span>${p ? `<span class="pill p-info">${nf(p)} peças no local</span>` : '<span class="pill p-mute">Sem material</span>'}</span>
        <span class="muted" style="font-size:12.5px">${fs.length} fatura${fs.length === 1 ? '' : 's'} · ${mt(fs.reduce((s, f) => s + totalFat(f), 0))}</span></div>
      </a>`; }).join('') || '<div class="empty">Sem obras.</div>'}</div></div>`; }).join('') || '<div class="card empty">Nenhum cliente encontrado.</div>'}`;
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
  const rows = movimentosObra(oid), v = variosArmazens();
  return `<table><thead><tr><th>Data</th><th>Guia</th><th>Tipo</th>${v ? '<th>Armazém</th>' : ''}<th>Código</th><th>Descrição</th><th class="n">Quantidade</th><th class="n">Saldo do artigo</th><th class="n">Saldo total</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${dt(r.g.data)}</td><td class="code">${r.g.num}</td><td>${r.g.tipo}</td>${v ? `<td>${esc(armazem(r.g.armazemId).sigla)}</td>` : ''}<td class="code">${r.l.cod}</td><td>${esc(artigo(r.l.cod).desc)}${r.l.perd ? ` <span class="txt-bad">(${r.l.perd} em falta)</span>` : ''}${r.l.nota ? `<div class="muted" style="font-size:12px">${esc(r.l.nota)}</div>` : ''}</td><td class="n">${r.q > 0 ? '+' : '−'}${nf(Math.abs(r.q))}</td><td class="n">${nf(r.saldoArt)}</td><td class="n"><b>${nf(r.tot)}</b></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Sem movimentos.</td></tr>'}
  </tbody></table>`;
}
/* Inventário da obra (como o relatório de inventário de referência): saldo, peso e custo de reposição de cada artigo */
function linhasInventario(oid) {
  return Object.entries(saldoObra(oid)).map(([cod, q]) => { const a = artigo(cod); return { cod, desc: a.desc, saldo: q, peso: r2(q * (a.peso || 0)), rep: a.reposicao || 0, total: r2(q * (a.reposicao || 0)) }; })
    .sort((x, y) => S.artigos.findIndex(a => a.cod === x.cod) - S.artigos.findIndex(a => a.cod === y.cod));
}
function tabelaInventario(oid) {
  const ls = linhasInventario(oid), soma = k => r2(ls.reduce((s, l) => s + l[k], 0));
  return `<table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Saldo</th><th class="n">Peso (kg)</th><th class="n">Custo de reposição</th><th class="n">Valor total</th></tr></thead><tbody>
  ${ls.map(l => `<tr><td class="code">${l.cod}</td><td>${esc(l.desc)}</td><td class="n">${nf(l.saldo)}</td><td class="n">${nf(l.peso)}</td><td class="n">${mt(l.rep)}</td><td class="n">${mt(l.total)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Sem material no local.</td></tr>'}
  </tbody>${ls.length ? `<tfoot><tr><td colspan="2">Totais da obra</td><td class="n">${nf(soma('saldo'))}</td><td class="n">${nf(soma('peso'))}</td><td></td><td class="n">${mt(soma('total'))}</td></tr></tfoot>` : ''}</table>`;
}
function vObra(oid) {
  const o = obra(oid); if (!o) return `<div class="empty">Obra não encontrada.</div>`;
  const c = cliente(o.clienteId), tab = window._to || 'mapa', h = hoje();
  const fs = S.faturas.filter(f => f.obraId === oid), fat = faturadoAteObra(oid);
  const prov = contaObra(oid, primeiroLevantamento(oid) || h, h < (ultimaSaida(oid) || '') ? ultimaSaida(oid) : h);
  return `<div class="head"><div><a href="#clientes" class="muted">← Clientes e obras</a><h1>${esc(o.nome)}</h1><p>${esc(c.nome)} ${idCli(c.id)} · ${esc(o.local)} · ${o.id}</p></div>
    <div class="actions">${pode('pagamento') && podeFecharConta(oid) ? `<button class="btn" onclick="fecharContaUI('${oid}')">Fechar conta</button>` : ''}${pode('armazem') && pecasNaObra(oid) ? `<button class="btn" onclick="novaDevolucao('${oid}')">Registar devolução</button>` : ''}${pode('cotacao') ? `<button class="btn pri" onclick="novaCotacaoObra('${oid}')">Nova cotação para esta obra</button>` : ''}</div></div>
  <div class="grid g4">
    <div class="card kpi"><span class="lbl">Peças no local</span><span class="val">${nf(pecasNaObra(oid))}</span><span class="sub">${nf(pesoNaObra(oid))} kg</span></div>
    <div class="card kpi"><span class="lbl">Faturado até</span><span class="val" style="font-size:24px">${fat ? dt(fat) : '—'}</span><span class="sub">${prov ? `${mt(prov.total)} por faturar até hoje` : 'Nada por faturar'}</span></div>
    <div class="card kpi"><span class="lbl">Adiantamento por usar</span><span class="val">${mt(adiantamentoDisponivel(oid)).replace(' MT', '')}</span><span class="sub">MT pagos no balcão, sem IVA</span></div>
    <div class="card kpi"><span class="lbl">Faturas</span><span class="val">${fs.length}</span><span class="sub">${fs.filter(f => estadoPag(f) === 'Por pagar').length} por pagar · ${mt(fs.reduce((s, f) => s + totalFat(f), 0))}</span></div>
  </div>
  <div class="tabs">${[['mapa', 'Mapa de movimentos'], ['inv', 'Inventário actual'], ['ext', 'Extrato por faturar'], ['fat', 'Faturas da obra']].map(t => `<button class="${tab === t[0] ? 'on' : ''}" onclick="window._to='${t[0]}';render()">${t[1]}</button>`).join('')}</div>
  <div class="card">
    ${tab === 'mapa' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Entregas aumentam o saldo; devoluções e peças em falta reduzem-no.</span><button class="btn sm" onclick="imprimirMapa('${oid}')">Imprimir mapa</button></div><div class="tbl-wrap">${tabelaMapa(oid)}</div>` : ''}
    ${tab === 'inv' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Material que está na obra, com o peso e o custo de reposição (valor cobrado se faltar na devolução).</span><button class="btn sm" onclick="imprimirInventario('${oid}')">Imprimir inventário</button></div><div class="tbl-wrap">${tabelaInventario(oid)}</div>` : ''}
    ${tab === 'ext' ? (prov ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Dias ainda não faturados, de ${dt(prov.de)} a ${dt(prov.ate)}. A fatura sai no fim do período (dia 26)${podeFecharConta(oid) ? ' ou já, com Fechar conta' : ''}.</span><button class="btn sm" onclick="verExtrato('${oid}','${prov.de}','${prov.ate}')">Imprimir extrato</button></div><div class="tbl-wrap">${docExtrato(prov, { ...prov, taxaIva: S.config.iva })}</div>` : '<div class="empty">Não há dias por faturar nesta obra.</div>') : ''}
    ${tab === 'fat' ? tabelaFaturas(fs, false) : ''}
  </div>`;
}
function fecharContaUI(oid) {
  const f = tentar(() => fecharConta(oid, agora())); if (!f) return;
  fecharModal(); salvarERender(); toast(`Fecho de conta: fatura ${f.num}, ${mt(totalFat(f))}.`); verFatura(f.num);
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
/* Inventário de todas as obras de um cliente (conta), obra a obra, com os totais */
function imprimirInventarioCliente(cid) {
  const c = cliente(cid), os = obrasDe(cid).filter(o => pecasNaObra(o.id));
  const tot = os.flatMap(o => linhasInventario(o.id));
  modal(`Inventário — ${c.nome}`, `<div class="paper">${cabecalho('Inventário do cliente', c.id, `<div>Em ${dt(hoje())}</div>`)}
    <div class="doc-box"><b>Cliente · ${c.id}</b>${esc(c.nome)}${c.nuit ? ` · NUIT ${esc(c.nuit)}` : ''}<br>${esc(c.contactos)}</div>
    ${os.map(o => `<div><b>Obra: ${esc(o.nome)}</b> <span style="color:#666">· ${esc(o.local)} · ${o.id}</span></div>${tabelaInventario(o.id)}`).join('') || '<div>Sem material em obra.</div>'}
    ${os.length > 1 ? `<table class="doc-tot"><tbody><tr><td>Total de peças</td><td class="n">${nf(tot.reduce((s, l) => s + l.saldo, 0))}</td></tr><tr><td>Peso total</td><td class="n">${nf(r2(tot.reduce((s, l) => s + l.peso, 0)))} kg</td></tr><tr class="tt"><td>Custo de reposição</td><td class="n">${mt(r2(tot.reduce((s, l) => s + l.total, 0)))}</td></tr></tbody></table>` : ''}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function novoCliente() {
  M = { tipo: 'cli', editId: null, c: { tipo: 'Empresa', nome: '', nuit: '', morada: '', alvara: '', contactos: '', desconto: 0 } };
  modal('Novo cliente', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCliente()">Gravar</button>`);
  redesenhar();
}
function editarClienteUI(id) {
  const c = cliente(id);
  M = { tipo: 'cli', editId: id, c: { tipo: c.tipo, nome: c.nome, nuit: c.nuit, morada: c.morada, alvara: c.alvara, contactos: c.contactos, desconto: c.desconto || 0 } };
  modal(`Editar cliente ${id}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCliente()">Gravar alterações</button>`);
  redesenhar();
}
CORPOS.cli = () => {
  const c = M.c, h = M.editId ? cliente(M.editId).historico || [] : [];
  return `<div class="seg"><button class="${c.tipo === 'Particular' ? 'on' : ''}" onclick="M.c.tipo='Particular';redesenhar()">Particular</button><button class="${c.tipo === 'Empresa' ? 'on' : ''}" onclick="M.c.tipo='Empresa';redesenhar()">Empresa</button></div>
  <div class="form"><div class="field full"><label for="nN">Nome</label><input id="nN" value="${esc(c.nome)}" oninput="M.c.nome=this.value"></div>
  ${c.tipo === 'Empresa' ? `<div class="field"><label for="nU">NUIT</label><input id="nU" value="${esc(c.nuit)}" oninput="M.c.nuit=this.value" maxlength="9"></div><div class="field"><label for="nA">Alvará</label><input id="nA" value="${esc(c.alvara)}" oninput="M.c.alvara=this.value"></div>` : ''}
  <div class="field full"><label for="nM">Morada</label><input id="nM" value="${esc(c.morada)}" oninput="M.c.morada=this.value"></div>
  <div class="field"><label for="nC">Contactos</label><input id="nC" value="${esc(c.contactos)}" oninput="M.c.contactos=this.value"></div>
  <div class="field"><label for="nD">Desconto habitual (%)</label><input id="nD" type="number" min="0" max="100" step="0.5" value="${c.desconto || 0}" oninput="M.c.desconto=+this.value"></div></div>
  <div class="muted" style="font-size:12.5px">O desconto habitual preenche as linhas das cotações deste cliente; pode ser alterado peça a peça.</div>
  ${M.editId ? `<div class="note">Se mudar o nome, o nome antigo fica guardado no histórico. As faturas já emitidas mantêm-se como estão.</div>` : ''}
  ${h.length ? `<h3>Histórico de nomes</h3><div class="tbl-wrap"><table><thead><tr><th>Data</th><th>De</th><th>Para</th><th>Por</th></tr></thead><tbody>${h.map(x => `<tr><td>${dt(x.quando)}</td><td>${esc(x.de)}</td><td>${esc(x.para)}</td><td>${esc(x.por)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
};
function gravarCliente() {
  const r = tentar(() => M.editId ? editarCliente(M.editId, M.c, { quando: agora(), por: utilizadorActual().nome }) : criarCliente(M.c));
  if (!r) return;
  const ed = !!M.editId;
  fecharModal(); salvarERender(); toast(ed ? `Cliente ${r.id} actualizado.` : `Cliente registado com o ID ${r.id}.`);
}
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
    else if (f && arm && f.armazemId !== arm) aviso = `A fatura ${f.num} é para levantar no armazém <b>${esc(nomeArm(f.armazemId))}</b>, não neste.`;
    else aviso = 'Nenhuma proforma, fatura ou cliente encontrado com esse texto.';
  }
  const hojeLev = S.faturas.filter(f => f.tipo === 'Aluguer' && f.estadoLev === 'Levantado' && f.levantadoEm === hoje() && (!arm || f.armazemId === arm));
  return `<div class="head"><div><h1>Fila de levantamento</h1><p>Armazém ${arm ? esc(nomeArm(arm)) : '— todos'} · clientes que já pagaram no balcão, por ordem de pagamento.</p></div>
    <div class="actions"><a class="btn" href="#chamada">Abrir ecrã de chamada</a></div></div>
  <div class="card"><div class="toolbar">
    <input id="qFila" type="search" placeholder="N.º da proforma, da fatura, senha ou nome do cliente" value="${esc(window._qf || '')}" oninput="window._qf=this.value;render();const e=$('#qFila');e.focus();e.setSelectionRange(e.value.length,e.value.length)" aria-label="Procurar na fila" style="flex:1;min-width:220px">
    <span class="muted">${fila.length} na fila · ${fila.filter(f => f.estadoLev === 'Chamado').length} chamados</span>
  </div>${aviso ? `<div class="note">${aviso}</div>` : ''}</div>
  <div class="fila">${vis.map(cartaoFila).join('') || (!q ? '<div class="card empty">Ninguém na fila. Quando o balcão registar um pagamento, o cliente aparece aqui.</div>' : '')}</div>
  ${hojeLev.length ? `<div class="card"><h3>Levantados hoje</h3><div class="tbl-wrap"><table><thead><tr><th>Senha</th><th>Cliente</th><th>Fatura</th><th>Guia</th><th class="n">Peças</th></tr></thead><tbody>
    ${hojeLev.map(f => `<tr><td class="code">${f.senha}</td><td>${esc(nomeCliente(obra(f.obraId).clienteId))}</td><td class="code">${f.num}</td><td><button class="btn ghost sm" onclick="verGuia('${f.guia}')">${f.guia}</button></td><td class="n">${nf(somaLinhas(f.linhas.filter(l => l.cod)))}</td></tr>`).join('')}
  </tbody></table></div></div>` : ''}`;
}
function cartaoFila(f) {
  const o = obra(f.obraId), c = cliente(o.clienteId), arm = armAtivo();
  const falta = f.linhas.filter(l => l.cod && l.qtd > noArmazem(f.armazemId, l.cod));
  return `<div class="card fila-card ${f.estadoLev === 'Chamado' ? 'chamado' : ''}">
    <div class="fila-top"><div class="senha">${f.senha}</div><div style="min-width:0"><b class="fila-nome">${esc(c.nome)}</b><div class="muted" style="font-size:12.5px">${esc(o.nome)} · ${esc(o.local)}</div><div style="margin-top:4px">${pill(f.estadoLev)}</div></div></div>
    <div class="fila-info">${esc(c.id)} · Fatura <b class="code">${f.num}</b> · Proforma <span class="code">${f.cotacaoId}</span> · pago às ${hora(f.pagoEm)} (${esc(f.pagamento.metodo)})
      ${f.armazemOrigem !== f.armazemId ? `<br><span class="pill p-info">Cotação feita no armazém ${esc(nomeArm(f.armazemOrigem))}</span>` : ''}${arm ? '' : ` ${armTag(f.armazemId)}`}</div>
    <div class="fila-itens">${f.linhas.filter(l => l.cod).map(l => `<span><b>${nf(l.qtd)}</b> × ${l.cod}</span>`).join('')}</div>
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
  M = { tipo: 'ent', num, data: hoje(), matricula: '', motorista: '', apontador: perfil() === 'apontador' ? utilizadorActual().nome : '', obs: '', notas: {} };
  modal(`Entregar material — senha ${f.senha}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="confirmarEntrega()">Confirmar entrega e emitir nota</button>`, true);
  redesenhar();
}
CORPOS.ent = () => {
  const f = fatura(M.num), o = obra(f.obraId);
  return `<div class="doc-cols"><div class="doc-box"><b>Cliente</b>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}<br><span class="muted">Fatura ${f.num} · paga ${dt(f.pagoEm)} ${hora(f.pagoEm)}</span></div>
    <div class="doc-box"><b>Obra de destino</b>${esc(o.nome)}<br><span class="muted">${esc(o.local)}</span></div></div>
  <div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição do artigo</th><th class="n">A entregar</th><th class="n">No armazém</th><th>Descrição / estado das peças</th></tr></thead><tbody>
  ${juntarPorCodigo(f.linhas.filter(l => l.cod)).map(l => { const d = noArmazem(f.armazemId, l.cod); return `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="n"><b>${nf(l.qtd)}</b></td><td class="n ${l.qtd > d ? 'txt-bad' : ''}">${nf(d)}</td>
    <td><input id="en-${l.cod}" aria-label="Descrição ${l.cod}" value="${esc(M.notas[l.cod] || '')}" oninput="M.notas['${l.cod}']=this.value" placeholder="Ex.: peças novas, pintadas"></td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="form">
    <div class="field"><label for="eData">Data de levantamento</label><input id="eData" type="date" value="${M.data}" oninput="M.data=this.value"></div>
    <div class="field"><label for="eMat">Matrícula do veículo</label><input id="eMat" value="${esc(M.matricula)}" oninput="M.matricula=this.value" placeholder="MMM-00-00"></div>
    <div class="field"><label for="eMot">Nome completo de quem levanta</label><input id="eMot" value="${esc(M.motorista)}" oninput="M.motorista=this.value"></div>
    <div class="field"><label for="eApo">Apontador</label><input id="eApo" value="${esc(M.apontador)}" oninput="M.apontador=this.value"></div>
    <div class="field full"><label for="eObs">Observações da guia</label><input id="eObs" value="${esc(M.obs)}" oninput="M.obs=this.value" placeholder="Ex.: material conferido com o cliente"></div>
  </div>
  <div class="note">Confira as peças antes de confirmar: não se aceita reclamação depois do levantamento. A nota sai em duas vias, o material sai do stock e passa a contar na obra a partir de hoje.</div>`;
};
function confirmarEntrega() {
  const g = tentar(() => entregarMaterial(M.num, M)); if (!g) return;
  fecharModal(); salvarERender(); toast(`Nota de entrega ${numPapel(g.num)} emitida. Material entregue.`); verGuia(g.num);
}

/* =========================================================
   ARMAZÉM — Guias e devoluções
   ========================================================= */
function guiasFiltradas() {
  const arm = armAtivo(), F = window._fgd || (window._fgd = { tipo: 'Todas', de: '', ate: '' });
  return S.guias.filter(g => (!arm || g.armazemId === arm) && (F.tipo === 'Todas' || g.tipo === F.tipo) && (!F.de || g.data >= F.de) && (!F.ate || g.data <= F.ate))
    .sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num));
}
const resumoPecas = g => g.linhas.map(l => `${nf(l.qtd + (l.perd || 0))} × ${l.cod}`).join(', ');
function vGuias() {
  const F = window._fgd || (window._fgd = { tipo: 'Todas', de: '', ate: '' }), v = variosArmazens();
  const gs = guiasFiltradas();
  return `<div class="head"><div><h1>Guias de entrega e devolução</h1><p>As notas de entrega saem da fila de levantamento; as devoluções registam-se aqui. A numeração continua a dos blocos em papel. Pode filtrar por datas e imprimir a lista.</p></div>
    <div class="actions"><button class="btn" onclick="imprimirListaGuias()">Imprimir lista</button><button class="btn pri" onclick="novaDevolucao()">Registar devolução</button></div></div>
  <div class="card"><div class="toolbar">
    <div class="seg">${['Todas', 'Entrega', 'Devolução'].map(x => `<button class="${F.tipo === x ? 'on' : ''}" onclick="window._fgd.tipo='${x}';render()">${x}</button>`).join('')}</div>
    <label class="muted" for="gDe">De</label><input id="gDe" type="date" value="${F.de}" onchange="window._fgd.de=this.value;render()" style="width:auto">
    <label class="muted" for="gAte">até</label><input id="gAte" type="date" value="${F.ate}" onchange="window._fgd.ate=this.value;render()" style="width:auto">
    ${periodosAte(hoje(), 3).map(p => `<button class="btn sm" onclick="window._fgd.de='${p.ini}';window._fgd.ate='${p.fim}';render()">${p.rotulo}</button>`).join('')}
    <button class="btn sm ghost" onclick="window._fgd={tipo:'Todas',de:'',ate:''};render()">Limpar</button>
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Tipo</th><th>Data</th>${v ? '<th>Armazém</th>' : ''}<th>Cliente</th><th>Obra</th><th>Peças</th><th>Apontador</th><th></th></tr></thead><tbody>
  ${gs.map(g => { const o = obra(g.obraId); return `<tr><td class="code">${g.num}</td><td>${pill(g.tipo)}</td><td>${dt(g.data)}</td>${v ? `<td>${armTag(g.armazemId)}</td>` : ''}<td>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a></td><td style="font-size:12.5px">${resumoPecas(g)}${g.obs ? `<div class="muted">${esc(g.obs)}</div>` : ''}</td><td>${esc(g.apontador)}</td><td style="text-align:right"><button class="btn sm" onclick="verGuia('${g.num}')">Ver / imprimir</button></td></tr>`; }).join('') || `<tr><td colspan="9" class="empty">Sem guias neste filtro.</td></tr>`}
  </tbody></table></div><p class="muted" style="margin:0;font-size:12.5px">${gs.length} guias · ${nf(gs.filter(g => g.tipo === 'Entrega').reduce((s, g) => s + somaLinhas(g.linhas), 0))} peças entregues · ${nf(gs.filter(g => g.tipo === 'Devolução').reduce((s, g) => s + g.linhas.reduce((a, l) => a + l.qtd + (l.perd || 0), 0), 0))} devolvidas ou em falta</p></div>`;
}
function imprimirListaGuias() {
  const F = window._fgd, gs = guiasFiltradas();
  const intervalo = F.de || F.ate ? `${F.de ? dt(F.de) : 'início'} a ${F.ate ? dt(F.ate) : dt(hoje())}` : 'Todas as datas';
  modal('Lista de guias', `<div class="paper">${cabecalho(`Lista de guias${F.tipo !== 'Todas' ? ' de ' + F.tipo.toLowerCase() : ''}`, intervalo, `<div>Emitida em ${dt(hoje())}</div>`, armAtivo())}
    <table><thead><tr><th>N.º</th><th>Data</th><th>Tipo</th><th>Cliente</th><th>Obra</th><th>Peças e descrição</th><th>Viatura</th></tr></thead><tbody>
    ${gs.slice().reverse().map(g => { const o = obra(g.obraId); return `<tr><td class="code">${g.num}</td><td>${dt(g.data)}</td><td>${g.tipo}</td><td>${esc(nomeCliente(o.clienteId))}<br><span style="color:#666">${o.clienteId}</span></td><td>${esc(o.nome)}</td><td>${g.linhas.map(l => `${nf(l.qtd + (l.perd || 0))} × ${l.cod}${l.perd ? ` (${l.perd} em falta)` : ''}${l.nota ? ` — ${esc(l.nota)}` : ''}`).join('<br>')}${g.obs ? `<br><i>${esc(g.obs)}</i>` : ''}</td><td>${esc(g.matricula)}</td></tr>`; }).join('') || '<tr><td colspan="7">Sem guias.</td></tr>'}
    </tbody></table><div style="color:#555">${gs.length} guias.</div></div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function novaDevolucao(obraId) {
  const o = obraId ? obra(obraId) : null;
  M = { tipo: 'dev', clienteId: o?.clienteId || '', obraId: obraId || '', armazemId: armPadrao(), data: hoje(), matricula: '', motorista: '', apontador: perfil() === 'apontador' ? utilizadorActual().nome : '', danos: 0, obs: '', linhas: {} };
  modal('Registar devolução', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarDevolucao()">Registar devolução</button>`, true);
  redesenhar();
}
CORPOS.dev = () => {
  const saldo = M.obraId ? saldoObra(M.obraId) : {}, cods = Object.keys(saldo);
  return `<div class="form">
    <div class="field"><label for="dCli">Cliente</label><select id="dCli" onchange="M.clienteId=this.value;M.obraId='';M.linhas={};redesenhar()"><option value="">Seleccione…</option>${clientesComMaterial().map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="dObra">Obra de origem</label><select id="dObra" onchange="M.obraId=this.value;M.linhas={};redesenhar()" ${M.clienteId ? '' : 'disabled'}><option value="">Seleccione a obra…</option>${M.clienteId ? obrasDe(M.clienteId).filter(o => pecasNaObra(o.id)).map(o => `<option value="${o.id}" ${o.id === M.obraId ? 'selected' : ''}>${esc(o.nome)} — ${nf(pecasNaObra(o.id))} peças</option>`).join('') : ''}</select></div>
    ${variosArmazens() ? `<div class="field"><label for="dArm">Armazém que recebe</label><select id="dArm" ${perfil() === 'admin' ? '' : 'disabled'} onchange="M.armazemId=this.value;redesenhar()">${optArmazens(M.armazemId)}</select></div>` : ''}
    <div class="field"><label for="dData">Data de devolução</label><input id="dData" type="date" value="${M.data}" oninput="M.data=this.value"></div>
    <div class="field"><label for="dMat">Matrícula do veículo</label><input id="dMat" value="${esc(M.matricula)}" oninput="M.matricula=this.value"></div>
    <div class="field"><label for="dMot">Nome completo de quem devolve</label><input id="dMot" value="${esc(M.motorista)}" oninput="M.motorista=this.value"></div>
    <div class="field"><label for="dApo">Apontador</label><input id="dApo" value="${esc(M.apontador)}" oninput="M.apontador=this.value"></div>
  </div>
  ${M.obraId ? `<div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Na obra</th><th class="n">Devolvidas</th><th class="n">Danificadas</th><th class="n">Em falta</th><th>Descrição das peças devolvidas</th><th></th></tr></thead><tbody>
    ${cods.map(cod => { const l = M.linhas[cod] || (M.linhas[cod] = { cod, qtd: 0, danif: 0, perd: 0, nota: '' }); return `<tr><td><span class="code">${cod}</span> ${esc(artigo(cod).desc)}</td><td class="n">${nf(saldo[cod])}</td>
      <td class="n"><input id="dq-${cod}" aria-label="Devolvidas ${cod}" type="number" min="0" max="${saldo[cod]}" value="${l.qtd}" oninput="M.linhas['${cod}'].qtd=+this.value"></td>
      <td class="n"><input id="dd-${cod}" aria-label="Danificadas ${cod}" type="number" min="0" value="${l.danif}" oninput="M.linhas['${cod}'].danif=+this.value"></td>
      <td class="n"><input id="dp-${cod}" aria-label="Em falta ${cod}" type="number" min="0" value="${l.perd}" oninput="M.linhas['${cod}'].perd=+this.value" title="Custo de reposição: ${mt(artigo(cod).reposicao || 0)}"></td>
      <td><input id="dn-${cod}" aria-label="Descrição ${cod}" value="${esc(l.nota)}" oninput="M.linhas['${cod}'].nota=this.value" placeholder="Ex.: 3 com ferrugem"></td>
      <td><button class="btn sm ghost" onclick="M.linhas['${cod}'].qtd=${saldo[cod]};redesenhar()">Tudo</button></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="form"><div class="field"><label for="dDan">Reparação das peças danificadas (MT sem IVA, acordado com o cliente)</label><input id="dDan" type="number" min="0" value="${M.danos}" oninput="M.danos=+this.value"></div>
    <div class="field"><label for="dObs">Observações da guia</label><input id="dObs" value="${esc(M.obs)}" oninput="M.obs=this.value" placeholder="Ex.: devolução parcial"></div></div>
    <div class="note">O dia de devolução conta como dia de aluguer. Os dias são faturados no fim do período (dia 26); se a obra devolver tudo, pode fazer já o <b>fecho de conta</b>. As peças em falta são cobradas logo, ao custo de reposição.</div>`
    : `<div class="empty">Seleccione o cliente e a obra para ver o material no local.</div>`}`;
};
function gravarDevolucao() {
  const r = tentar(() => registarDevolucao({ ...M, linhas: Object.values(M.linhas) })); if (!r) return;
  fecharModal(); salvarERender();
  toast(`Nota de devolução ${numPapel(r.g.num)} registada.${r.f ? ` Fatura de perdas e danos ${r.f.num}: ${mt(totalFat(r.f))}.` : ''}${r.g.restoEmUso ? '' : ' A obra ficou sem material: pode fechar a conta.'}`);
  verGuia(r.g.num);
}
/* Nota de entrega / devolução, com os campos e os termos das notas em papel da MozScaff */
function docGuia(g, via) {
  const o = obra(g.obraId), c = cliente(o.clienteId), ent = g.tipo === 'Entrega', e = S.empresa;
  const peso = r2(g.linhas.reduce((s, l) => s + (l.qtd + (l.perd || 0)) * (artigo(l.cod).peso || 0), 0));
  const precoDe = l => l.precoSemana ?? (S.lotes.find(x => x.guia === g.num && x.cod === l.cod) || {}).precoSemana ?? artigo(l.cod).precoSemana;
  const termos = ent ? ['O equipamento levantado deve ser igual ao equipamento registado na guia.', 'Não se aceita nenhuma reclamação após o levantamento do material.',
    'O material deve ser devolvido em boas condições e a falta de algum material implicará o pagamento do mesmo.', 'A factura conta a partir da data do levantamento, incluindo a data da devolução.']
    : ['O equipamento devolvido deve ser igual ao equipamento registado na guia.', 'Caso se registe falta ou danificação de algum material, deve-se informar ao departamento de venda.',
      'O não cumprimento das observações acima mencionadas implicará uma penalização por parte do trabalhador.'];
  const vazias = Math.max(0, 8 - g.linhas.length);
  return `<div class="paper nota">
    <div class="nota-top">
      <div class="nota-marca"><div class="nota-ms" aria-hidden="true"><span>M</span><span>S</span></div><div><b>${esc(e.nome.replace(/,? ?Lda\.?$/, ''))}</b> Lda<div class="nota-act">${esc(e.actividade || '')}</div></div></div>
      <div class="nota-emp"><div class="nota-tit">${ent ? 'NOTA DE ENTREGA' : 'NOTA DE DEVOLUÇÃO'}</div>${esc(e.morada)}<br>${esc(e.contactos)}<br>NUIT ${esc(e.nuit)}
        <div class="nota-num">N.º ${numPapel(g.num)}</div><span class="via">${via}</span></div>
    </div>
    <div class="nota-campos">
      <div><span>Cliente:</span><b>${esc(c.nome)}</b> <span class="muted-p">${c.id}</span></div><div><span>Data:</span><b>${dt(g.data)}</b></div>
      <div><span>Obra:</span><b>${esc(o.nome)}</b> <span class="muted-p">${esc(o.local)}</span></div><div>${g.fatura ? `<span>Fatura:</span><b>${g.fatura}</b>` : ''}</div>
      <div><span>N.º Telefone:</span><b>${esc(c.contactos)}</b></div><div><span>Peso:</span><b>${nf(peso)} kg</b></div>
    </div>
    <table class="nota-tab"><colgroup><col style="width:15%"><col style="width:9%"><col><col style="width:22%"></colgroup><thead><tr><th>Código</th><th class="n">Qtd</th><th>Descrição</th><th class="n">${ent ? 'Preço unitário' : 'Danificado'}</th></tr></thead><tbody>
      ${g.linhas.map(l => `<tr><td class="code">${l.cod}</td><td class="n">${nf(l.qtd)}</td><td>${esc(artigo(l.cod).desc)}${l.perd ? ` <b>— em falta: ${nf(l.perd)}</b>` : ''}${l.nota ? `<div style="color:#555;font-size:11px">${esc(l.nota)}</div>` : ''}</td><td class="n">${ent ? `${n2(precoDe(l))} / semana` : (l.danif ? nf(l.danif) : '')}</td></tr>`).join('')}
      ${'<tr class="vazia"><td></td><td></td><td></td><td></td></tr>'.repeat(vazias)}
    </tbody><tfoot><tr><td></td><td class="n">${nf(somaLinhas(g.linhas))}</td><td class="resto">RESTO EM USO</td><td class="resto-sn"><span class="${g.restoEmUso !== false ? 'on' : ''}">SIM</span><span class="${g.restoEmUso === false ? 'on' : ''}">NÃO</span></td></tr></tfoot></table>
    ${g.obs ? `<div><b>Observações:</b> ${esc(g.obs)}</div>` : ''}
    <div class="nota-termos">${ent ? '' : '<b>N.B.:</b> '}${termos.map(t => `<div>${t}</div>`).join('')}</div>
    <div class="nota-ass">
      <div><span>Matrícula do veículo:</span><b>${esc(g.matricula)}</b></div><div><span>Apontador:</span><b>${esc(g.apontador)}</b></div>
      <div><span>Nome completo:</span><b>${esc(g.motorista)}</b></div><div><span>Assinatura:</span><b></b></div>
    </div></div>`;
}
function verGuia(num) {
  const g = S.guias.find(x => x.num === num), ent = g.tipo === 'Entrega';
  const fecho = !ent && pode('pagamento') && podeFecharConta(g.obraId);
  modal(`${ent ? 'Nota de entrega' : 'Nota de devolução'} N.º ${numPapel(g.num)}`,
    docGuia(g, 'ORIGINAL — CLIENTE') + `<div class="cut">recortar · 2.ª via</div>` + docGuia(g, 'DUPLICADO — EMPRESA'),
    `<button class="btn" onclick="fecharModal()">Fechar</button>${g.fatura && !ent ? `<button class="btn" onclick="verFatura('${g.fatura}')">Fatura ${g.fatura}</button>` : ''}${fecho ? `<button class="btn" onclick="fecharContaUI('${g.obraId}')">Fechar conta da obra</button>` : ''}<button class="btn pri" onclick="imprimir()">Imprimir 2 vias</button>`, true);
}

/* =========================================================
   Stock e preços (só o administrador altera preços)
   ========================================================= */
function vStock() {
  const arm = armAtivo(), cat = window._cat || 'Todas', v = variosArmazens();
  const cats = [...new Set(S.artigos.map(a => a.cat))];
  const as = S.artigos.filter(a => cat === 'Todas' || a.cat === cat);
  const soma = fn => as.reduce((s, a) => s + fn(a.cod), 0);
  const tab = `<div class="card"><h3>Armazém ${esc(nomeArm(arm || S.armazens[0].id))}</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Preço / semana</th><th class="n">Taxa / dia</th><th class="n">Peso</th><th class="n">Custo de reposição</th><th class="n">Total</th><th class="n">Em obras</th><th class="n">No armazém</th><th class="n">Reservado</th><th class="n">Disponível</th>${pode('artigo') ? '<th></th>' : ''}</tr></thead><tbody>
    ${as.map(a => { const t = stockTotal(arm, a.cod), d = disponivel(arm, a.cod); return `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td><td class="n">${mt(a.precoSemana)}</td><td class="n muted">${mt(taxaDia(a.precoSemana))}</td><td class="n">${nf(a.peso)} kg</td><td class="n">${mt(a.reposicao || 0)}</td><td class="n">${nf(t)}</td><td class="n">${nf(alugado(arm, a.cod))}</td><td class="n">${nf(noArmazem(arm, a.cod))}</td><td class="n">${nf(reservado(arm, a.cod)) || '—'}</td><td class="n"><b>${nf(d)}</b> ${t && d < t * 0.2 ? '<span class="pill p-bad">baixo</span>' : ''}</td>${pode('artigo') ? `<td><button class="btn sm" onclick="editarArtigo('${a.cod}')">Editar</button></td>` : ''}</tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="6">Totais</td><td class="n">${nf(soma(c => stockTotal(arm, c)))}</td><td class="n">${nf(soma(c => alugado(arm, c)))}</td><td class="n">${nf(soma(c => noArmazem(arm, c)))}</td><td class="n">${nf(soma(c => reservado(arm, c)))}</td><td class="n">${nf(soma(c => disponivel(arm, c)))}</td>${pode('artigo') ? '<td></td>' : ''}</tr></tfoot></table></div>
    <p class="muted" style="margin:0;font-size:12.5px">Os preços são por semana; a taxa por dia é o preço semanal ÷ 7, arredondada a 2 casas. O <b>custo de reposição</b> é cobrado quando a peça falta na devolução. <b>Reservado</b>: já pago, à espera de levantamento. ${pode('artigo') ? '' : 'Só o administrador altera preços.'}</p></div>`;
  const matriz = v ? `<div class="card"><h3>Total de cada artigo em cada armazém</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th>${S.armazens.map(x => `<th class="n">${esc(x.nome)}<div class="muted" style="font-weight:400;text-transform:none;letter-spacing:0">total · disponível</div></th>`).join('')}<th class="n">Total geral</th></tr></thead><tbody>
    ${as.map(a => `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td>${S.armazens.map(x => `<td class="n ${x.id === arm ? 'col-on' : ''}">${nf(stockTotal(x.id, a.cod))} · ${nf(disponivel(x.id, a.cod))}</td>`).join('')}<td class="n"><b>${nf(stockTotal(null, a.cod))}</b> · ${nf(disponivel(null, a.cod))}</td></tr>`).join('')}
    </tbody></table></div></div>` : '';
  return `<div class="head"><div><h1>Stock e preços</h1><p>Cada medida é um artigo próprio, com código, preço semanal, peso e custo de reposição.</p></div>
    <div class="actions">${pode('artigo') ? `<button class="btn pri" onclick="editarArtigo()">Novo artigo</button>` : ''}</div></div>
  <div class="seg">${['Todas', ...cats].map(c => `<button class="${cat === c ? 'on' : ''}" onclick="window._cat='${c}';render()">${c}</button>`).join('')}</div>
  ${tab}${matriz}`;
}
function editarArtigo(cod) {
  if (!pode('artigo')) return toast('Só o administrador pode alterar artigos e preços.');
  const a = cod ? artigo(cod) : null;
  M = { tipo: 'art', orig: cod || null, a: a ? { ...a } : { cod: '', cat: S.artigos[0].cat, medida: '', desc: '', precoSemana: 0, peso: 0, reposicao: 0 },
    st: Object.fromEntries(S.armazens.map(x => [x.id, a ? stockTotal(x.id, cod) : 0])) };
  modal(a ? `Editar ${cod}` : 'Novo artigo', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarArtigo()">Gravar</button>`);
  redesenhar();
}
CORPOS.art = () => {
  const a = M.a, cats = [...new Set(S.artigos.map(x => x.cat))];
  return `<div class="form">
    <div class="field"><label for="aC">Código</label><input id="aC" value="${esc(a.cod)}" oninput="M.a.cod=this.value.toUpperCase()" ${M.orig ? 'disabled' : ''} placeholder="Ex.: HOB3000"></div>
    <div class="field"><label for="aK">Categoria</label><input id="aK" list="cats" value="${esc(a.cat)}" oninput="M.a.cat=this.value"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="field"><label for="aMd">Medida</label><input id="aMd" value="${esc(a.medida)}" oninput="M.a.medida=this.value" placeholder="Ex.: 3,00 m"></div>
    <div class="field"><label for="aW">Peso por peça (kg)</label><input id="aW" type="number" min="0" step="0.1" value="${a.peso}" oninput="M.a.peso=+this.value"></div>
    <div class="field"><label for="aP">Preço de aluguer por semana (MT, sem IVA)</label><input id="aP" type="number" min="0" step="0.01" value="${a.precoSemana}" oninput="M.a.precoSemana=+this.value"></div>
    <div class="field"><label for="aR">Custo de reposição por peça (MT)</label><input id="aR" type="number" min="0" step="1" value="${a.reposicao || 0}" oninput="M.a.reposicao=+this.value"></div>
    <div class="field full"><label for="aD">Descrição</label><input id="aD" value="${esc(a.desc)}" oninput="M.a.desc=this.value"></div>
  </div>
  <h3>Quantidade total${variosArmazens() ? ' em cada armazém' : ''}</h3>
  <div class="form">${S.armazens.map(x => `<div class="field"><label for="st-${x.id}">Armazém ${esc(x.nome)}${M.orig ? ` <span class="muted">(${nf(alugado(x.id, M.orig))} em obras, ${nf(reservado(x.id, M.orig))} reservadas)</span>` : ''}</label><input id="st-${x.id}" type="number" min="0" value="${M.st[x.id]}" oninput="M.st['${x.id}']=+this.value"></div>`).join('')}</div>
  ${M.orig ? '<div class="note">Um preço novo vale para as novas cotações. O material já levantado mantém o preço com que saiu.</div>' : ''}`;
};
function gravarArtigo() {
  const a = M.a;
  if (!pode('artigo')) return toast('Só o administrador pode alterar artigos e preços.');
  if (!a.cod || !a.desc || !a.cat) return toast('Preencha código, categoria e descrição.');
  if (!(a.precoSemana > 0)) return toast('Indique o preço por semana.');
  for (const x of S.armazens) {
    const min = M.orig ? alugado(x.id, M.orig) + reservado(x.id, M.orig) : 0;
    if (M.st[x.id] < min) return toast(`Armazém ${x.nome}: o total não pode ser inferior a ${min} (em obras + reservadas).`);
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
  <div class="field"><label for="wN">Nome</label><input id="wN" value="${esc(M.nome)}" oninput="M.nome=this.value" placeholder="Ex.: Beira"></div>
  <div class="field"><label for="wS">Sigla (2 letras, usada nas senhas)</label><input id="wS" value="${esc(M.sigla)}" maxlength="2" oninput="M.sigla=this.value.toUpperCase()" placeholder="BR"></div>
  <div class="field full"><label for="wL">Morada</label><input id="wL" value="${esc(M.local)}" oninput="M.local=this.value"></div>
  <div class="field full"><label for="wC">Contactos</label><input id="wC" value="${esc(M.contactos)}" oninput="M.contactos=this.value"></div></div>
  <div class="note">Com mais de um armazém, aparece a escolha do armazém nas cotações, no stock e nos relatórios. O armazém novo começa sem material.</div>`;
function gravarArmazem() {
  if (!M.nome.trim() || !/^[A-Z]{2}$/.test(M.sigla)) return toast('Indique o nome e uma sigla de 2 letras.');
  if (S.armazens.some(a => a.sigla === M.sigla)) return toast('Já existe um armazém com essa sigla.');
  const id = 'AR-' + M.sigla;
  S.armazens.push({ id, sigla: M.sigla, nome: M.nome.trim(), local: M.local, contactos: M.contactos });
  S.stock[id] = Object.fromEntries(S.artigos.map(a => [a.cod, 0]));
  fecharModal(); salvarERender(); toast('Armazém criado.');
}

/* =========================================================
   Configurações: empresa, faturação, armazéns e utilizadores
   ========================================================= */
function vConfig() {
  const e = S.empresa, cf = S.config, v = variosArmazens();
  const campo = (id, rot, val, onchange, extra = '') => `<div class="field ${extra}"><label for="${id}">${rot}</label><input id="${id}" value="${esc(val)}" onchange="${onchange};guardar();toast('Gravado.')"></div>`;
  return `<div class="head"><div><h1>Configurações</h1><p>Dados da empresa que saem nas cotações, faturas e guias.</p></div></div>
  <div class="grid g2">
    <div class="card"><h3>Empresa</h3><div class="form">
      <div class="field full"><label for="eN">Nome</label><input id="eN" value="${esc(e.nome)}" onchange="S.empresa.nome=this.value;salvarERender()"></div>
      ${campo('eU', 'NUIT', e.nuit, 'S.empresa.nuit=this.value')}
      ${campo('eC', 'Contactos', e.contactos, 'S.empresa.contactos=this.value')}
      ${campo('eM', 'Sede', e.morada, 'S.empresa.morada=this.value', 'full')}
    </div>
    <h3>Conta bancária (aparece nas faturas e proformas)</h3><div class="form">
      ${campo('bB', 'Banco', e.banco, 'S.empresa.banco=this.value')}
      ${campo('bT', 'Titular', e.titular, 'S.empresa.titular=this.value')}
      ${campo('bC', 'N.º da conta', e.conta, 'S.empresa.conta=this.value')}
      ${campo('bN', 'NIB', e.nib, 'S.empresa.nib=this.value')}
    </div></div>
    <div class="card"><h3>Faturação</h3><div class="form">
      <div class="field"><label for="cIva">IVA (%)</label><input id="cIva" type="number" min="0" max="100" value="${cf.iva}" onchange="S.config.iva=+this.value;guardar();toast('Gravado.')"></div>
      <div class="field"><label for="cKg">Transporte pelo peso (MT por kg)</label><input id="cKg" type="number" min="0" step="0.1" value="${cf.taxaKg}" onchange="S.config.taxaKg=+this.value;guardar();toast('Gravado.')"></div>
      <div class="field"><label for="cSem">Semanas por omissão na cotação</label><input id="cSem" type="number" min="1" value="${cf.semanasPadrao}" onchange="S.config.semanasPadrao=+this.value;guardar();toast('Gravado.')"></div>
      <div class="field"><label>Período de faturação</label><input value="Dia 26 a dia 25 do mês seguinte" disabled></div>
    </div>
    <label class="check"><input type="checkbox" id="cAuto" ${cf.autoProcessar ? 'checked' : ''} onchange="S.config.autoProcessar=this.checked;guardar();toast(this.checked?'Processamento automático ligado.':'Processamento automático desligado.')"> Processar automaticamente os clientes com material no fim de cada período (dia 26)</label>
    <h3>Armazéns</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Morada</th><th class="n">Peças</th></tr></thead><tbody>
    ${S.armazens.map((a, i) => `<tr><td><input aria-label="Nome do armazém" value="${esc(a.nome)}" onchange="S.armazens[${i}].nome=this.value;salvarERender()" style="max-width:180px"></td><td style="font-size:12.5px">${esc(a.local)}</td><td class="n">${nf(S.artigos.reduce((s, x) => s + stockTotal(a.id, x.cod), 0))}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="actions"><button class="btn" onclick="novoArmazem()">Novo armazém</button><a class="btn ghost" href="#stock">Gerir stock e preços</a></div>
    <h3>Dados de demonstração</h3>
    <div><button class="btn danger" onclick="repor()">Repor dados de exemplo</button></div>
    </div>
  </div>
  <div class="card"><div class="head"><div><h3>Utilizadores</h3><p>Todos os utilizadores podem registar e editar clientes. Só o administrador altera preços.</p></div>
    <div class="actions"><button class="btn pri" onclick="novoUtilizador()">Novo utilizador</button></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Utilizador</th><th>Perfil</th>${v ? '<th>Armazém</th>' : ''}<th>Estado</th><th></th></tr></thead><tbody>
    ${S.utilizadores.map((u, i) => `<tr><td>${esc(u.nome)}</td><td class="code">${esc(u.user)}</td><td>${esc(NOME_PERFIL[u.perfil])}</td>${v ? `<td>${u.armazemId ? esc(nomeArm(u.armazemId)) : '<span class="muted">Todos</span>'}</td>` : ''}<td>${u.activo ? pill('Activo') : '<span class="pill p-mute">Inactivo</span>'}</td>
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
    ${variosArmazens() && u.perfil !== 'admin' ? `<div class="field"><label for="uA">Armazém</label><select id="uA" onchange="M.u.armazemId=this.value">${optArmazens(u.armazemId)}</select></div>` : ''}
  </div><p class="muted" style="margin:0">${esc(DESC_PERFIL[u.perfil])}</p>`;
};
function gravarUtilizador() {
  const u = M.u;
  if (!u.nome.trim() || !u.user) return toast('Indique o nome e o utilizador.');
  if (u.pass.length < 6) return toast('A palavra-passe deve ter pelo menos 6 caracteres.');
  if (S.utilizadores.some(x => x.user === u.user)) return toast('Já existe um utilizador com esse nome.');
  u.armazemId = u.perfil === 'admin' ? null : u.armazemId || S.armazens[0].id;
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
  const eu = utilizadorActual(), p = eu.perfil, v = variosArmazens();
  const arm = nomeArm(armAtivo() || S.armazens[0].id);
  const obraEx = S.obras.find(o => pecasNaObra(o.id) > 0) || S.obras[0];
  const todos = [
    { titulo: `Bem-vindo(a) ao ${esc(S.empresa.nome.replace(/,? ?Lda\.?$/, ''))}, ${esc(eu.nome.split(' ')[0])}`,
      texto: `Este tutorial mostra, tela a tela, o que pode fazer no sistema. Entrou como <b>${NOME_PERFIL[p]}</b>. ${DESC_PERFIL[p]}`,
      itens: ['O sistema está dividido em <b>Balcão</b> e <b>Armazém</b>.',
        '<b>Balcão</b>: faz a cotação (com ou sem cadastro), aprova, imprime a proforma e recebe o pagamento. Ao pagar, a cotação passa a fatura e o cliente recebe uma senha.',
        '<b>Armazém</b>: o cliente aparece na fila, é chamado pelo nome, recebe o material com a guia e, mais tarde, devolve-o.',
        '<b>Todos os meses, no dia 26</b>: o sistema fatura cada obra pelos dias reais do período de 26 a 25, desconta o que já foi pago no balcão e soma o IVA.'],
      dica: 'Use os botões Seguinte e Anterior, ou as setas do teclado. Pode sair a qualquer momento.' },
    { rota: 'painel', alvos: ['#nav'], titulo: 'Menu',
      texto: 'O menu está separado por área: Geral, Balcão e Armazém. Só aparecem as telas permitidas para o seu perfil.',
      itens: ['Os números ao lado de Cotações e da Fila mostram o que está por tratar.', `Em cima vê o armazém: <b>${esc(arm)}</b>${v && p === 'admin' ? ' (pode escolher outro)' : ''}.`, 'Em baixo: o seu nome, o botão <b>Tutorial</b> e o botão <b>Sair</b>.'] },
    { rota: 'painel', alvos: ['.main .grid.g4'], titulo: 'Painel',
      texto: 'Resume o dia: o que está por tratar no balcão, quem está na fila, o material em obras e a faturação do período actual.',
      itens: ['<b>Onde estão as cotações</b>: quantas estão pendentes, por pagar, na fila e levantadas.', '<b>Últimos movimentos</b>: as guias mais recentes. Toque numa para a abrir.'] },
    { rota: 'cotacoes', alvos: ['.main .card'], titulo: 'Balcão: Cotações',
      texto: 'Aqui começa tudo. Não é preciso cadastro: basta o nome. Também pode partir de um cliente já registado.',
      itens: ['O período é em <b>semanas</b> (preço semanal) ou em <b>dias</b> (preço semanal ÷ 7).',
        'Em cada artigo pode dar um <b>desconto</b> em % (o desconto habitual do cliente já vem preenchido). O <b>peso</b> das peças entra no preço como custo de transporte. Ao total soma-se o <b>IVA de 16%</b>.',
        'O valor pago no balcão é um <b>adiantamento</b>: depois desconta-se na fatura mensal.',
        '<b>Editar</b>: a cotação pode ser alterada até ao pagamento.',
        '<b>Aprovar</b>: o interessado passa a cliente (com ID) e escolhe-se a obra. <b>Registar pagamento</b>: a cotação passa a fatura e o cliente recebe a senha.'],
      dica: 'Os preços dos artigos só podem ser alterados pelo administrador. O balcão dá descontos na cotação.' },
    { rota: 'clientes', alvos: ['.main .card'], titulo: 'Clientes e obras',
      texto: 'Cada cliente tem um <b>ID</b> (por exemplo CL-0001). Qualquer utilizador pode registar e editar clientes.',
      itens: ['<b>Nova cotação</b> no cartão do cliente: a cotação fica logo ligada ao cliente e às suas obras, e daí à fatura.', '<b>Editar</b>: se mudar o nome, o nome antigo fica no histórico.', 'Toque numa obra para ver o mapa de movimentos, o material no local e as faturas.'] },
    obraEx && { rota: 'obra-' + obraEx.id, alvos: ['.tabs'], titulo: 'Página da obra',
      texto: `Exemplo: ${esc(obraEx.nome)}.`,
      itens: ['<b>Mapa de movimentos</b>: entregas e devoluções com o saldo acumulado.', '<b>Inventário actual</b>: o que está na obra, com o peso e o custo de reposição.', '<b>Extrato por faturar</b>: os dias ainda não faturados, artigo a artigo, como vão sair na fatura.', 'Quando a obra devolve tudo, <b>Fechar conta</b> emite logo a fatura final.'] },
    { rota: 'faturas', alvos: ['.main .card'], titulo: 'Balcão: Faturas',
      texto: 'Todas as faturas, com IVA, e o estado do pagamento de cada uma.',
      itens: ['<b>Aluguer</b>: paga no balcão (adiantamento). <b>Período</b>: no dia 26, com os dias reais. <b>Fecho de conta</b>: quando a obra devolve tudo. <b>Perdas e danos</b>: na devolução.', 'As faturas por pagar têm o botão <b>Registar pagamento</b>. A conta bancária da empresa sai em todas as faturas.', 'Em baixo, o <b>simulador</b> mostra a regra de cálculo dos dias.'] },
    { rota: 'periodo', alvos: ['#perCard'], titulo: 'Balcão: Faturação mensal',
      texto: 'O período de faturação vai do dia 26 de um mês ao dia 25 do seguinte.',
      itens: ['Cada obra recebe uma fatura com o extrato de cada artigo: saldo anterior, entregas e devoluções, dias e valor.', 'Taxa diária = preço semanal ÷ 7. Contam-se o dia de levantamento e o de devolução. Depois: desconto, adiantamento e IVA.', 'Com o <b>processamento automático</b> ligado, isto é feito sozinho quando o sistema é aberto a partir do dia 26.', 'Em baixo vê os clientes com material, o adiantamento por usar, quanto devem e o <b>inventário</b> de cada um.'] },
    { rota: 'relatorios', alvos: ['.main .grid.g2'], titulo: 'Balcão: Relatórios',
      texto: 'Quanto foi faturado em cada período de faturação, a quem e em que obras.',
      itens: ['Toque num período (26 a 25) ou escolha as datas.', 'Os totais mostram o valor sem IVA, o IVA e o total.'] },
    { rota: 'fila', alvos: ['.main .card'], titulo: 'Armazém: Fila de levantamento',
      texto: 'Os clientes que já pagaram aparecem aqui, por ordem de pagamento, com a senha.',
      itens: ['O cliente chega com a <b>proforma</b> ou o <b>talão</b>: escreva o número para o encontrar. Se ainda não pagou, o sistema avisa.',
        '<b>Chamar cliente</b>: o nome aparece no ecrã de chamada e é dito em voz alta.',
        '<b>Entregar material</b>: confira as peças, escreva a descrição de cada uma se precisar, preencha a matrícula, o nome de quem levanta e o apontador. Sai a nota de entrega em duas vias.'],
      dica: p === 'apontador' ? 'Esta é a sua tela principal.' : '' },
    { rota: 'chamada', alvos: ['.ecra-actual'], titulo: 'Armazém: Ecrã de chamada',
      texto: 'Para pôr num televisor na zona de espera. Mostra a senha e o nome de quem está a ser chamado.',
      itens: ['Em baixo: as últimas chamadas e quem está em espera.', 'O botão <b>Ecrã inteiro</b> esconde o resto do sistema.'] },
    { rota: 'guias', alvos: ['.main .head .actions'], titulo: 'Armazém: Guias e devoluções',
      texto: 'Todas as guias de entrega e devolução.',
      itens: ['Filtre por tipo e por datas, ou por período de faturação, e use <b>Imprimir lista</b>.',
        '<b>Registar devolução</b>: indique as peças devolvidas, danificadas e em falta, com a descrição de cada uma, e o valor de reparação acordado.',
        'As peças em falta são cobradas ao custo de reposição. As notas saem como as de papel, com a numeração a continuar.'] },
    { rota: 'stock', alvos: ['.main .card'], titulo: 'Stock e preços',
      texto: 'O material do armazém, com o preço por semana, o peso e o custo de reposição de cada peça.',
      itens: ['<b>Total</b>: tudo o que pertence ao armazém. <b>Em obras</b>: alugado. <b>Reservado</b>: pago, à espera de levantamento. <b>Disponível</b>: o que ainda se pode alugar.'],
      dica: p === 'admin' ? 'Só o administrador cria artigos e altera preços, pesos e quantidades.' : 'Pode consultar, mas só o administrador altera preços.' },
    { rota: 'config', alvos: ['.main .grid.g2'], titulo: 'Configurações',
      texto: 'Dados da empresa, conta bancária, IVA, custo por peso, processamento automático e utilizadores.',
      itens: ['A <b>conta bancária</b> aparece nas faturas e proformas.', 'O nome do armazém pode ser alterado aqui. Se criar mais armazéns, aparece a escolha do armazém nas telas.', '<b>Repor dados de exemplo</b> recomeça a demonstração.'] },
    { titulo: 'Está pronto para começar',
      texto: 'Pode rever este tutorial quando quiser no botão <b>Tutorial</b>, em baixo no menu.',
      itens: p === 'apontador' ? ['Sugestão: abra a <b>Fila de levantamento</b>, chame um cliente e entregue-lhe o material.']
        : p === 'balcao' ? ['Sugestão: abra um cliente, toque em <b>Nova cotação</b>, dê um desconto, aprove e registe o pagamento.', 'Depois veja a <b>Faturação mensal</b>.']
        : ['Sugestão: faça uma cotação em semanas com desconto, aprove, pague, entregue na Fila e registe a devolução.', 'Veja depois a <b>Faturação mensal</b> e as faturas por pagar.'] }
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
if (utilizadorActual()) autoProcessar();
