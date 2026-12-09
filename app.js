/* =========================================================
   MozScaff — Sistema de Gestão de Aluguer de Andaimes e Cofragem
   Protótipo, versão 4.

   Fluxo (como numa ferragem):
   BALCÃO   Cotação (com ou sem cadastro) → Aprovação → Proforma
            → Pagamento → Fatura + senha de levantamento
   ARMAZÉM  Fila de levantamento → Chamada do cliente
            → Entrega do material (guia) → Devolução (acerto, danos, perdas)
   MENSAL   No fim de cada período (mês civil por omissão, ou 26 a 25),
            uma fatura por obra pelos dias de aluguer ainda não cobrados.

   Os saldos das obras, o stock do armazém e a faturação são calculados
   a partir das guias confirmadas (movimentos). Uma guia confirmada pode
   ser corrigida: a versão anterior fica guardada e tudo é recalculado.

   Preços por semana; a cotação pode ser em semanas ou em dias
   (preço diário = preço semanal ÷ 7). Desconto por artigo, custo
   pelo peso e IVA de 16%.
   Os dados ficam no navegador (localStorage).
   ========================================================= */

const KEY = 'mozscaff-prototipo-v4';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const mt = n => (n < -0.004 ? '−' : '') + Math.abs(n).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MT';
const nf = n => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 2 });
const dt = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const hora = iso => iso && iso.length > 10 ? iso.slice(11, 16) : '';
const pad = (n, l = 4) => String(n).padStart(l, '0');
const utc = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoDe = ms => new Date(ms).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
const somarDias = (iso, n) => isoDe(utc(iso) + n * 864e5);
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
  admin: 'Acesso total, incluindo preços, armazéns e utilizadores.',
  balcao: 'Funcionário do balcão: cotações, clientes, pagamentos, faturas e relatórios.',
  apontador: 'Trabalha no armazém: chama os clientes, entrega o material e regista as devoluções.'
};
const METODOS = ['Numerário', 'M-Pesa', 'e-Mola', 'POS / cartão', 'Transferência bancária'];

function estadoVazio() {
  return {
    versao: 4,
    empresa: {
      nome: 'MozScaff, Lda', nuit: '400987654', morada: 'Av. de Moçambique, 1234, Maputo', contactos: '+258 84 000 0000 · geral@mozscaff.co.mz',
      banco: 'BCI — Banco Comercial e de Investimentos', titular: 'MozScaff, Lda', conta: '0012 3456 7890 1', nib: '0008 0000 0123 4567 8901 2'
    },
    config: { iva: 16, taxaKg: 1.5, semanasPadrao: 4, autoProcessar: true, ciclo: 'mes' },
    armazens: [
      { id: 'AR-MPT', sigla: 'MP', nome: 'Maputo', local: 'Maputo — Machava, Av. de Moçambique km 9', contactos: '+258 84 000 0001' }
    ],
    // Preço de aluguer por semana e peso de cada peça
    artigos: [
      { cod: 'PR-200', cat: 'Prumo', medida: '2,00 m', desc: 'Prumo metálico regulável 2,00 m', precoSemana: 105, peso: 9.5, unid: 'pç' },
      { cod: 'PR-250', cat: 'Prumo', medida: '2,50 m', desc: 'Prumo metálico regulável 2,50 m', precoSemana: 126, peso: 11.8, unid: 'pç' },
      { cod: 'TR-100', cat: 'Travessa', medida: '1,00 m', desc: 'Travessa de andaime 1,00 m', precoSemana: 56, peso: 4.2, unid: 'pç' },
      { cod: 'TR-250', cat: 'Travessa', medida: '2,50 m', desc: 'Travessa de andaime 2,50 m', precoSemana: 84, peso: 9.9, unid: 'pç' },
      { cod: 'CH-120', cat: 'Chapa de cofragem', medida: '1,20 m', desc: 'Chapa de cofragem 1,20 × 0,60 m', precoSemana: 175, peso: 14.5, unid: 'pç' },
      { cod: 'CH-150', cat: 'Chapa de cofragem', medida: '1,50 m', desc: 'Chapa de cofragem 1,50 × 0,60 m', precoSemana: 210, peso: 18, unid: 'pç' },
      { cod: 'BR-FIX', cat: 'Braçadeira', medida: 'Fixa', desc: 'Braçadeira fixa 48 mm', precoSemana: 21, peso: 1.1, unid: 'un' },
      { cod: 'BR-GIR', cat: 'Braçadeira', medida: 'Giratória', desc: 'Braçadeira giratória 48 mm', precoSemana: 28, peso: 1.3, unid: 'un' }
    ],
    // Material bom em armazém no arranque do sistema; o resto calcula-se a partir das guias
    stockInicial: {
      'AR-MPT': { 'PR-200': 520, 'PR-250': 300, 'TR-100': 650, 'TR-250': 350, 'CH-120': 250, 'CH-150': 200, 'BR-FIX': 1000, 'BR-GIR': 600 }
    },
    ajustes: [],
    utilizadores: [
      { user: 'admin', pass: 'admin123', nome: 'Ana Macuácua', perfil: 'admin', armazemId: null, activo: true },
      { user: 'balcao', pass: 'balcao123', nome: 'Célia Nhantumbo', perfil: 'balcao', armazemId: 'AR-MPT', activo: true },
      { user: 'apontador', pass: 'apont123', nome: 'Rui Sitoe', perfil: 'apontador', armazemId: 'AR-MPT', activo: true }
    ],
    sessao: null, armazemAdmin: 'todos', tourVisto: {},
    cotacoes: [], clientes: [], obras: [], guias: [], faturas: [], chamadas: [], periodos: [],
    seq: { COT: 0, GE: 0, GD: 0, FT: 0, CL: 0, OB: 0, CT: 0, G: 0 }
  };
}
const nextId = k => { S.seq[k]++; return `${k}-${pad(S.seq[k])}`; };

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
const precoDia = cod => artigo(cod).precoSemana / 7;
const textoPeriodo = c => c.unidade === 'semanas' ? `${c.n} ${c.n === 1 ? 'semana' : 'semanas'}` : `${c.n} ${c.n === 1 ? 'dia' : 'dias'}`;

/* Cálculo da cotação: preço semanal × dias ÷ 7, menos o desconto da linha,
   mais o custo pelo peso, mais IVA */
function calcCotacao(c) {
  const dias = c.unidade === 'semanas' ? c.n * 7 : c.n;
  const linhas = c.linhas.map(l => {
    const a = artigo(l.cod), desc = +l.desc || 0;
    const bruto = l.qtd * a.precoSemana * dias / 7;
    const valor = r2(bruto * (1 - desc / 100));
    return { cod: l.cod, qtd: l.qtd, desc, precoSemana: a.precoSemana, peso: r2(l.qtd * a.peso), bruto: r2(bruto), valor };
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
const estadoPag = f => f.pagamento ? 'Paga' : totalFat(f) < 0 ? 'Crédito' : 'Por pagar';

/* =========================================================
   Movimentos: tudo é calculado a partir das guias confirmadas
   ========================================================= */
const maxIso = (...xs) => xs.filter(Boolean).sort().pop();
const minIso = (...xs) => xs.filter(Boolean).sort()[0];
let _motor = null;
function mudou() { _motor = null; }
const ordemGuias = (a, b) => a.data.localeCompare(b.data) || (a.tipo === b.tipo ? 0 : a.tipo === 'Entrega' ? -1 : 1) || a.seq - b.seq;
function motor() {
  if (_motor && _motor.S === S && _motor.n === S.guias.length) return _motor;
  const gs = S.guias.filter(g => g.estado === 'Confirmada').sort(ordemGuias);
  const lotes = [], excessos = [], mov = [], saldo = {}, st = {};
  const chave = (a, b) => a + '|' + b;
  for (const g of gs) {
    const ft = g.fatura && fatura(g.fatura);
    for (const l of g.linhas) {
      const k = chave(g.obraId, l.cod), ks = chave(g.armazemId, l.cod);
      const s = st[ks] || (st[ks] = { entregue: 0, boas: 0, danif: 0 });
      if (g.tipo === 'Entrega') {
        // Cada entrega é um lote: as devoluções consomem os lotes mais antigos primeiro
        lotes.push({ obraId: g.obraId, armazemId: g.armazemId, cod: l.cod, data: g.data, qtd: l.qtd, rest: l.qtd, guia: g.num,
          precoDia: l.preco ?? artigo(l.cod).precoSemana / 7, pagoAte: ft ? somarDias(g.data, ft.diasPrev) : g.data, porcoes: [] });
        saldo[k] = (saldo[k] || 0) + l.qtd;
        s.entregue += l.qtd;
        mov.push({ g, l, q: l.qtd, saldo: saldo[k] });
      } else {
        const sai = l.qtd + (l.perd || 0);
        let falta = sai;
        for (const lote of lotes) {
          if (!falta) break;
          if (lote.obraId !== g.obraId || lote.cod !== l.cod || lote.rest <= 0 || lote.data > g.data) continue;
          const t = Math.min(falta, lote.rest);
          lote.rest -= t; falta -= t;
          lote.porcoes.push({ qtd: t, fim: g.data, guia: g.num });
        }
        if (falta > 0) excessos.push({ obraId: g.obraId, cod: l.cod, qtd: falta, guia: g.num, data: g.data });
        saldo[k] = (saldo[k] || 0) - sai;
        // Só entra no armazém o que foi realmente recebido; as danificadas ficam à parte
        s.boas += l.qtd - (l.danif || 0); s.danif += l.danif || 0;
        mov.push({ g, l, q: -sai, saldo: saldo[k] });
      }
    }
  }
  _motor = { S, n: S.guias.length, gs, lotes, excessos, mov, saldo, st };
  return _motor;
}
const lotesDe = oid => motor().lotes.filter(l => l.obraId === oid);
const lotesAbertos = oid => motor().lotes.filter(l => l.rest > 0 && (!oid || l.obraId === oid));

/* Saldo de cada artigo numa obra (pode ser negativo) */
function saldoObra(oid) {
  const r = {}, p = oid + '|';
  for (const [k, v] of Object.entries(motor().saldo)) if (k.startsWith(p) && v !== 0) r[k.slice(p.length)] = v;
  return r;
}
const pecasNaObra = oid => Object.values(saldoObra(oid)).reduce((a, b) => a + Math.max(0, b), 0);
const obraTemNegativo = oid => Object.values(saldoObra(oid)).some(v => v < 0);
const clientesComMaterial = () => S.clientes.filter(c => obrasDe(c.id).some(o => pecasNaObra(o.id) > 0));

/* Stock de um armazém (arm = id) ou de todos (arm = null) */
const lista = arm => arm ? [arm] : S.armazens.map(a => a.id);
const somaAjustes = (a, cod, campo) => S.ajustes.filter(x => x.armazemId === a && x.cod === cod).reduce((s, x) => s + (x[campo] || 0), 0);
const stArm = (a, cod) => motor().st[a + '|' + cod] || { entregue: 0, boas: 0, danif: 0 };
/* Material bom no armazém */
const noArmazem = (arm, cod) => lista(arm).reduce((s, a) => s + (S.stockInicial[a]?.[cod] || 0) + stArm(a, cod).boas - stArm(a, cod).entregue + somaAjustes(a, cod, 'bom'), 0);
/* Material danificado, separado do bom */
const danificado = (arm, cod) => lista(arm).reduce((s, a) => s + stArm(a, cod).danif + somaAjustes(a, cod, 'danif'), 0);
/* Em obras: o que saiu e ainda não voltou (lotes abertos) */
const alugado = (arm, cod) => motor().lotes.filter(l => l.cod === cod && (!arm || l.armazemId === arm)).reduce((s, l) => s + l.rest, 0);
const stockTotal = (arm, cod) => noArmazem(arm, cod) + danificado(arm, cod) + alugado(arm, cod);
/* Reservado = já pago no balcão, à espera de levantamento */
const pendentes = arm => S.faturas.filter(f => f.tipo === 'Aluguer' && f.estadoLev !== 'Levantado' && (!arm || f.armazemId === arm));
const reservado = (arm, cod, excepto) => pendentes(arm).filter(f => f.num !== excepto).reduce((s, f) => s + f.linhas.filter(l => l.cod === cod).reduce((a, l) => a + l.qtd, 0), 0);
const disponivel = (arm, cod, excepto) => noArmazem(arm, cod) - reservado(arm, cod, excepto);

/* Acerto manual do stock (inventário físico, reparação de danificadas), com registo */
function ajustarStock(armazemId, cod, { bom = 0, danif = 0, motivo, por, quando }) {
  if (!motivo || !motivo.trim()) throw new Error('Indique o motivo do acerto.');
  if (!bom && !danif) throw new Error('Nada a acertar.');
  S.ajustes.push({ armazemId, cod, bom, danif, motivo: motivo.trim(), por: por || '', quando: quando || agora() });
  mudou();
}
function senhaSeguinte(arm, data) {
  const n = S.faturas.filter(f => f.tipo === 'Aluguer' && f.armazemId === arm && f.data === data).length + 1;
  return `${armazem(arm).sigla}-${pad(n, 3)}`;
}

/* ---------------- Ciclo de faturação: mês civil (por omissão) ou dia 26 a 25 ---------------- */
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const CICLOS = { mes: 'Mês civil (dia 1 ao último dia do mês)', '26-25': 'Dia 26 de um mês ao dia 25 do seguinte' };
const ultimoDiaMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function periodoDe(iso) {
  let [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (S.config.ciclo === '26-25') {
    if (d >= 26) { m += 1; if (m > 12) { m = 1; y += 1; } }            // o período termina no dia 25 do mês m
    const fim = `${y}-${pad(m, 2)}-25`;
    const ini = somarDias(`${m === 1 ? y - 1 : y}-${pad(m === 1 ? 12 : m - 1, 2)}-25`, 1);
    return { ini, fim, id: '26-25:' + fim, rotulo: `26 ${MESES[+ini.slice(5, 7) - 1]} – 25 ${MESES[m - 1]} ${y}` };
  }
  const ini = `${y}-${pad(m, 2)}-01`, fim = `${y}-${pad(m, 2)}-${pad(ultimoDiaMes(y, m), 2)}`;
  return { ini, fim, id: 'mes:' + fim, rotulo: `${MESES[m - 1]} ${y} (1 a ${+fim.slice(8)})` };
}
function periodosAte(iso, n) {   // os n períodos que terminam até à data indicada (inclui o actual)
  const r = []; let p = periodoDe(iso);
  for (let i = 0; i < n; i++) { r.push(p); p = periodoDe(somarDias(p.ini, -1)); }
  return r;
}
const periodoProcessado = p => S.periodos.find(x => x.id === p.id);

/* ---------------- Regras de negócio ---------------- */
function validarLinhas(linhas) {
  const ls = (linhas || []).filter(l => l.cod && +l.qtd > 0).map(l => ({ cod: l.cod, qtd: +l.qtd, desc: Math.min(100, Math.max(0, +l.desc || 0)) }));
  if (!ls.length) throw new Error('Adicione pelo menos um artigo com quantidade.');
  return ls;
}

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
    linhas: validarLinhas(linhas), cobrarPeso: cobrarPeso !== false, estado: 'Pendente', por: por || ''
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
  const c = { id: nextId('CL'), tipo: d.tipo, nome: d.nome.trim(), nuit: d.nuit || '', morada: d.morada || '', alvara: d.alvara || '', contactos: d.contactos || '', historico: [] };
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
  Object.assign(c, { tipo: d.tipo, nome: novo, nuit: d.nuit || '', morada: d.morada || '', alvara: d.alvara || '', contactos: d.contactos || '' });
  return c;
}
function criarObra(clienteId, nome, local) {
  if (!nome || !nome.trim()) throw new Error('Indique o nome da obra.');
  const o = { id: nextId('OB'), clienteId, nome: nome.trim(), local: local || '' };
  S.obras.push(o);
  return o;
}

/* RF06 — ao aprovar, o cliente fica registado/activo e cria-se o contrato de aluguer para a obra */
function aprovarCotacao(id, { clienteId, novoCliente, obraId, novaObra }) {
  const c = cotacao(id);
  if (c.estado !== 'Pendente') throw new Error('Esta cotação já não está pendente.');
  const cl = c.clienteId ? cliente(c.clienteId) : clienteId ? cliente(clienteId) : criarCliente(novoCliente);
  if (!cl) throw new Error('Seleccione o cliente.');
  const oid = obraId || c.obraId;
  const ob = oid ? obra(oid) : criarObra(cl.id, novaObra?.nome, novaObra?.local || c.local);
  if (!ob || ob.clienteId !== cl.id) throw new Error('Seleccione uma obra deste cliente.');
  Object.assign(c, { estado: 'Aprovada', clienteId: cl.id, obraId: ob.id, nome: cl.nome, contrato: c.contrato || nextId('CT') });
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
  const linhas = k.linhas.map(l => {
    const a = artigo(l.cod);
    return { cod: l.cod, desc: `${a.desc} — ${textoPeriodo(c)}${l.desc ? `, desconto ${nf(l.desc)}%` : ''}`, qtd: l.qtd, dias: k.dias, preco: r2(a.precoSemana / 7 * (1 - l.desc / 100)), valor: l.valor };
  });
  if (k.transporte) linhas.push({ cod: '', desc: `Transporte e manuseamento: ${nf(k.pesoTotal)} kg × ${mt(S.config.taxaKg)}/kg`, qtd: k.pesoTotal, dias: null, preco: S.config.taxaKg, valor: k.transporte, unid: 'kg' });
  const f = {
    num: nextId('FT'), tipo: 'Aluguer', cotacaoId: c.id, obraId: c.obraId, armazemId: arm, armazemOrigem: c.armazemOrigem,
    data, pagoEm: quando, senha: senhaSeguinte(arm, data), estadoLev: 'Aguarda', diasPrev: k.dias, iva: S.config.iva,
    pagamento: { metodo, ref: ref || '', por: por || '', quando }, linhas
  };
  S.faturas.push(f);
  Object.assign(c, { estado: 'Paga', faturaNum: f.num });
  mudou();
  return f;
}
/* Pagamento das faturas emitidas depois (período mensal, acerto) */
function pagarFatura(num, { metodo, ref, quando, por }) {
  const f = fatura(num);
  if (!f) throw new Error('Fatura não encontrada.');
  if (f.pagamento) throw new Error('Esta fatura já está paga.');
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

/* =========================================================
   Guias de entrega e devolução
   Estados: Rascunho (editável, não conta) → Confirmada (conta nos saldos)
            → Anulada (deixa de contar; o registo fica).
   Correcção de uma guia confirmada: guarda a versão anterior e o motivo.
   Guia histórica: lançada a partir do livro físico, com o número e a data originais.
   ========================================================= */
const guia = num => S.guias.find(g => g.num === num);
const CAMPOS_GUIA = ['data', 'linhas', 'matricula', 'motorista', 'apontador', 'seguranca', 'obs', 'danos'];
const copia = o => JSON.parse(JSON.stringify(o));

function limparLinhas(tipo, linhas) {
  const ls = (linhas || []).map(l => ({
    cod: l.cod, qtd: +l.qtd || 0, descricao: (l.descricao ?? l.nota ?? '').trim(),
    ...(tipo === 'Devolução' ? { danif: +l.danif || 0, perd: +l.perd || 0 } : {}),
    ...(l.preco !== undefined ? { preco: l.preco } : {})
  })).filter(l => l.cod && artigo(l.cod) && (l.qtd + (l.perd || 0)) > 0);
  if (!ls.length) throw new Error('Indique pelo menos um artigo com quantidade.');
  for (const l of ls) if ((l.danif || 0) > l.qtd) throw new Error(`${l.cod}: as danificadas não podem ser mais que as devolvidas.`);
  return ls;
}
/* Verificações antes de uma guia contar nos saldos */
function validarConfirmacao(g) {
  if (!obra(g.obraId)) throw new Error('Indique a obra.');
  if (!armazem(g.armazemId)) throw new Error('Indique o armazém.');
  if (!g.data) throw new Error('Indique a data da guia.');
  if (g.tipo === 'Entrega' && !g.historico) {
    // Uma guia nova não pode tirar do armazém mais material bom do que existe
    for (const l of g.linhas) {
      const livre = g.fatura ? noArmazem(g.armazemId, l.cod) : disponivel(g.armazemId, l.cod);
      if (l.qtd > livre) throw new Error(`${l.cod}: no armazém só há ${livre} unidades disponíveis.`);
    }
  }
  if (g.tipo === 'Entrega' && !g.historico && (!g.matricula || !g.apontador)) throw new Error('Preencha a matrícula e o apontador.');
}
/* Depois de confirmar: a fatura paga sai da fila; os danos acordados geram fatura */
function aposConfirmar(g, quando) {
  if (g.tipo === 'Entrega' && g.fatura) {
    const f = fatura(g.fatura);
    Object.assign(f, { estadoLev: 'Levantado', guia: g.num, levantadoEm: g.data });
    const c = cotacao(f.cotacaoId); if (c) c.estado = 'Levantada';
  }
  if (g.tipo === 'Devolução' && g.danos > 0 && !g.faturaDanos) {
    const f = { num: nextId('FT'), tipo: 'Danos e perdas', obraId: g.obraId, armazemId: g.armazemId, data: (quando || agora()).slice(0, 10), guia: g.num, iva: S.config.iva, pagamento: null,
      linhas: [{ cod: '', desc: `Danos e perdas na devolução ${g.num} — valor acordado com o cliente`, qtd: 1, dias: null, preco: g.danos, valor: g.danos }] };
    S.faturas.push(f); g.faturaDanos = f.num;
  }
}
function criarGuia(d, { confirmar = true, por, quando } = {}) {
  const tipo = d.tipo === 'Devolução' ? 'Devolução' : 'Entrega';
  let num;
  if (d.historico) {
    num = String(d.numOriginal || '').trim();
    if (!num) throw new Error('Indique o número da guia no livro.');
    if (guia(num)) throw new Error(`Já existe uma guia com o número ${num}.`);
  }
  const o = obra(d.obraId);
  const ct = d.fatura ? cotacao(fatura(d.fatura).cotacaoId)?.contrato : d.contrato || S.cotacoes.find(c => c.obraId === d.obraId && c.contrato)?.contrato;
  const g = {
    num: null, seq: ++S.seq.G, tipo, estado: 'Rascunho', historico: !!d.historico,
    obraId: d.obraId, clienteId: o?.clienteId, contrato: ct || null, armazemId: d.armazemId || S.armazens[0].id, fatura: d.fatura || null,
    data: d.data, linhas: limparLinhas(tipo, d.linhas), matricula: d.matricula || '', motorista: d.motorista || '', apontador: d.apontador || '', seguranca: d.seguranca || '',
    obs: d.obs || '', danos: +d.danos || 0, criadaEm: quando || agora(), criadaPor: por || '', versoes: []
  };
  if (confirmar) validarConfirmacao(g);
  g.num = num || nextId(tipo === 'Entrega' ? 'GE' : 'GD');
  if (confirmar) { g.estado = 'Confirmada'; g.confirmadaEm = quando || agora(); g.confirmadaPor = por || ''; }
  S.guias.push(g);
  if (g.fatura && !confirmar) fatura(g.fatura).guiaRascunho = g.num;
  mudou();
  if (confirmar) aposConfirmar(g, quando);
  return g;
}
function confirmarGuia(num, { por, quando } = {}) {
  const g = guia(num);
  if (!g || g.estado !== 'Rascunho') throw new Error('Só se confirmam guias em rascunho.');
  validarConfirmacao(g);
  Object.assign(g, { estado: 'Confirmada', confirmadaEm: quando || agora(), confirmadaPor: por || '' });
  if (g.fatura) delete fatura(g.fatura).guiaRascunho;
  mudou(); aposConfirmar(g, quando);
  return g;
}
/* Editar: rascunho livremente; guia confirmada com motivo e versão anterior guardada */
function editarGuia(num, novos, { motivo, por, quando } = {}) {
  const g = guia(num);
  if (!g || g.estado === 'Anulada') throw new Error('Esta guia não pode ser editada.');
  const n = { ...novos };
  if (n.linhas) n.linhas = limparLinhas(g.tipo, n.linhas.map(l => ({ ...l, preco: l.preco ?? g.linhas.find(x => x.cod === l.cod)?.preco })));
  if (g.estado === 'Confirmada') {
    if (!motivo || !motivo.trim()) throw new Error('Indique o motivo da correcção.');
    const antes = {}; CAMPOS_GUIA.forEach(c => antes[c] = copia(g[c] ?? ''));
    const teste = { ...g, ...n };
    validarConfirmacao({ ...teste, tipo: g.tipo, historico: true });   // a entrega já saiu: não volta a verificar o stock
    g.versoes.push({ versao: g.versoes.length + 1, quando: quando || agora(), por: por || '', motivo: motivo.trim(), antes });
  }
  CAMPOS_GUIA.forEach(c => { if (n[c] !== undefined) g[c] = c === 'danos' ? +n[c] || 0 : n[c]; });
  if (g.fatura && g.estado === 'Confirmada') fatura(g.fatura).levantadoEm = g.data;
  mudou();
  return g;
}
function anularGuia(num, { motivo, por, quando } = {}) {
  const g = guia(num);
  if (!g || g.estado === 'Anulada') throw new Error('Esta guia já está anulada.');
  if (!motivo || !motivo.trim()) throw new Error('Indique o motivo da anulação.');
  g.versoes.push({ versao: g.versoes.length + 1, quando: quando || agora(), por: por || '', motivo: 'Anulada: ' + motivo.trim(), antes: { estado: g.estado } });
  g.estado = 'Anulada';
  if (g.fatura) { const f = fatura(g.fatura); if (f.guia === g.num || f.guiaRascunho === g.num) { f.estadoLev = 'Aguarda'; delete f.guia; delete f.guiaRascunho; delete f.levantadoEm; const c = cotacao(f.cotacaoId); if (c) c.estado = 'Paga'; } }
  mudou();
  return g;
}

/* RF10–RF12 — entrega a partir da fatura paga (fila de levantamento) */
function entregarMaterial(num, { data, matricula, motorista, apontador, seguranca, obs, notas }, opcoes = {}) {
  const f = fatura(num);
  if (!f || f.tipo !== 'Aluguer') throw new Error('Fatura não encontrada.');
  if (f.estadoLev === 'Levantado') throw new Error(`O material desta fatura já foi levantado (${f.guia}).`);
  if (f.guiaRascunho && guia(f.guiaRascunho)?.estado === 'Rascunho') throw new Error(`Já existe a guia ${f.guiaRascunho} em rascunho para esta fatura.`);
  return criarGuia({ tipo: 'Entrega', obraId: f.obraId, armazemId: f.armazemId, fatura: f.num, data, matricula, motorista, apontador, seguranca, obs,
    linhas: f.linhas.filter(l => l.cod).map(l => ({ cod: l.cod, qtd: l.qtd, preco: l.preco, descricao: (notas || {})[l.cod] || '' })) },
  { confirmar: !opcoes.rascunho, por: opcoes.por, quando: opcoes.quando });
}
/* RF13, RF26, RF27 — devolução. Pode ser maior do que o saldo da obra: o saldo fica negativo. */
function registarDevolucao(d, opcoes = {}) {
  return criarGuia({ ...d, tipo: 'Devolução' }, { confirmar: !opcoes.rascunho, por: opcoes.por, quando: opcoes.quando });
}

/* =========================================================
   Faturação por obra
   Cada obra tem a data até onde já foi faturada. Uma fatura cobre os dias
   seguintes até à data pedida: por artigo, quantidade e dias em obra
   (sem o dia de levantamento nem o de devolução), descontando os dias já
   pagos na cotação e devolvendo os dias pagos e não usados.
   ========================================================= */
function calcFaturaObra(obraId, ate) {
  const o = obra(obraId), de = o.faturadoAte ? somarDias(o.faturadoAte, 1) : null;
  const linhas = [];
  for (const lote of lotesDe(obraId)) {
    const a = artigo(lote.cod);
    const partes = [...lote.porcoes.map(p => ({ qtd: p.qtd, fim: p.fim, guiaDev: p.guia })), ...(lote.rest > 0 ? [{ qtd: lote.rest, fim: null }] : [])];
    for (const p of partes) {
      const primeiro = maxIso(somarDias(lote.data, 1), de, somarDias(lote.pagoAte, 1));
      const ultimo = minIso(p.fim ? somarDias(p.fim, -1) : ate, ate);
      const dias = primeiro <= ultimo ? diasEntre(primeiro, ultimo) + 1 : 0;
      if (dias > 0) linhas.push({ cod: lote.cod, desc: `${a.desc} · ${lote.guia}${p.guiaDev ? ` (devolvido em ${p.guiaDev})` : ' (em obra)'} · ${dt(primeiro)} a ${dt(ultimo)}`, qtd: p.qtd, dias, preco: r2(lote.precoDia), valor: r2(p.qtd * dias * lote.precoDia) });
      // Dias pagos na cotação que não chegaram a ser usados
      if (p.fim && (!de || p.fim >= de) && p.fim <= ate && lote.pagoAte > lote.data) {
        const naoUsados = diasEntre(maxIso(lote.data, somarDias(p.fim, -1)), lote.pagoAte);
        if (naoUsados > 0) linhas.push({ cod: lote.cod, desc: `Crédito: ${naoUsados} dias pagos e não usados · ${lote.guia} devolvido em ${dt(p.fim)}`, qtd: p.qtd, dias: -naoUsados, preco: r2(lote.precoDia), valor: r2(-p.qtd * naoUsados * lote.precoDia) });
      }
    }
  }
  const inicio = de || minIso(...lotesDe(obraId).map(l => somarDias(l.data, 1))) || ate;
  return { de: inicio, ate, linhas, base: r2(linhas.reduce((s, l) => s + l.valor, 0)) };
}
function emitirFaturaObra(obraId, ate, { quando, periodo, origem = 'Individual', por } = {}) {
  const o = obra(obraId);
  if (!o) throw new Error('Obra não encontrada.');
  if (o.faturadoAte && o.faturadoAte >= ate) throw new Error(`A obra ${o.nome} já está faturada até ${dt(o.faturadoAte)}.`);
  const k = calcFaturaObra(obraId, ate);
  if (!k.linhas.length) return null;
  const f = { num: nextId('FT'), tipo: 'Mensal', origem, obraId, armazemId: lotesDe(obraId)[0]?.armazemId || S.armazens[0].id, data: (quando || agora()).slice(0, 10),
    cobrado: { de: k.de, ate }, periodo: periodo?.id || null, periodoRotulo: periodo?.rotulo || null, iva: S.config.iva, pagamento: null, por: por || '', linhas: k.linhas };
  S.faturas.push(f);
  o.faturadoAte = ate;
  return f;
}
/* Obras com dias por faturar até à data indicada */
function obrasAFaturar(ate) {
  return S.obras.filter(o => (!o.faturadoAte || o.faturadoAte < ate) && lotesDe(o.id).some(l => l.data < ate)).map(o => ({ o, k: calcFaturaObra(o.id, ate) })).filter(x => x.k.linhas.length);
}
const previsaoPeriodo = p => Object.fromEntries(obrasAFaturar(p.fim).map(x => [x.o.id, x.k]));
/* Processamento do período: uma fatura por obra; obras já faturadas no período ficam de fora */
function processarPeriodo(p, quando, por) {
  if (p.fim >= quando.slice(0, 10)) throw new Error(`O período ${p.rotulo} só termina a ${dt(p.fim)}.`);
  const fs = obrasAFaturar(p.fim).map(x => emitirFaturaObra(x.o.id, p.fim, { quando, periodo: p, origem: 'Processamento', por })).filter(Boolean);
  if (!fs.length && periodoProcessado(p)) throw new Error(`O período ${p.rotulo} já foi processado.`);
  const reg = periodoProcessado(p);
  if (reg) { reg.faturas.push(...fs.map(f => f.num)); reg.quando = quando; }
  else S.periodos.push({ id: p.id, rotulo: p.rotulo, ini: p.ini, fim: p.fim, quando, faturas: fs.map(f => f.num) });
  return fs;
}
/* Processamento automático: na primeira abertura do sistema depois do fim de cada período */
function processarAutomatico(quando) {
  if (!S.config.autoProcessar) return [];
  const primeiro = minIso(...motor().lotes.map(l => l.data));
  if (!primeiro) return [];
  const feitos = [];
  const ps = periodosAte(somarDias(quando.slice(0, 10), -1), 24).filter(p => p.fim < quando.slice(0, 10) && p.fim >= primeiro).reverse();
  for (const p of ps) {
    if (!obrasAFaturar(p.fim).length) continue;
    feitos.push({ p, fs: processarPeriodo(p, quando, 'Processamento automático') });
  }
  return feitos;
}

/* ---------------- Dados de exemplo ---------------- */
function dadosExemplo() {
  S = estadoVazio(); mudou();
  const h = hoje(), A = 'AR-MPT';
  const c1 = criarCliente({ tipo: 'Empresa', nome: 'Construtora Limpopo, Lda', nuit: '401234567', morada: 'Av. Julius Nyerere, 850, Maputo', alvara: 'Alvará de 3.ª classe n.º 1234/2024', contactos: '+258 84 123 4567 · obras@limpopo.co.mz' });
  const c2 = criarCliente({ tipo: 'Particular', nome: 'João Mabunda', morada: 'Bairro da Liberdade, Matola', contactos: '+258 82 765 4321' });
  const o1 = criarObra(c1.id, 'Edifício Sommerschield', 'Maputo — Rua da Kaswende, Sommerschield');
  const o2 = criarObra(c1.id, 'Ponte do Limpopo', 'Gaza — Xai-Xai');
  const o3 = criarObra(c1.id, 'Escola Primária da Maxixe', 'Inhambane — Maxixe');
  const o4 = criarObra(c2.id, 'Moradia Mabunda', 'Matola — Bairro da Liberdade');
  editarCliente(c2.id, { ...c2, nome: 'João Carlos Mabunda' }, { quando: '2026-11-20T10:00', por: 'Célia Nhantumbo' });

  const t = { matricula: 'AFG 123 MC', motorista: 'Carlos Muianga', apontador: 'Rui Sitoe', seguranca: 'Alberto Nhaca' };
  const ciclo = (dados, cli, ob, pagoEm, metodo, levantar = true) => {
    const c = criarCotacao({ armazemOrigem: A, cobrarPeso: true, ...dados, clienteId: cli.id, data: dados.data || pagoEm.slice(0, 10) });
    aprovarCotacao(c.id, { obraId: ob.id });
    const f = registarPagamento(c.id, { metodo, ref: metodo === 'Numerário' ? '' : 'REF' + c.id.slice(4), quando: pagoEm, por: 'Célia Nhantumbo' });
    if (levantar) entregarMaterial(f.num, { ...t, data: pagoEm.slice(0, 10), obs: 'Material conferido no carregamento' }, { por: 'Rui Sitoe', quando: pagoEm });
    return { c, f };
  };
  // Outubro
  ciclo({ unidade: 'semanas', n: 4, data: '2026-09-28', linhas: [{ cod: 'PR-250', qtd: 120, desc: 10 }, { cod: 'TR-250', qtd: 80, desc: 10 }, { cod: 'CH-150', qtd: 60 }] }, c1, o1, '2026-10-01T08:20', 'Transferência bancária');
  ciclo({ unidade: 'semanas', n: 4, data: '2026-10-08', linhas: [{ cod: 'PR-200', qtd: 100 }, { cod: 'TR-100', qtd: 150 }] }, c1, o2, '2026-10-10T09:05', 'Transferência bancária');
  // Devolução parcial, com peças danificadas e perdidas
  registarDevolucao({ ...t, obraId: o1.id, armazemId: A, data: '2026-10-25', danos: 1200, obs: 'Devolução parcial',
    linhas: [{ cod: 'PR-250', qtd: 40, danif: 3, descricao: '3 com a rosca danificada' }, { cod: 'TR-250', qtd: 18, perd: 2, descricao: '2 perdidas em obra' }] }, { por: 'Rui Sitoe', quando: '2026-10-25T15:00' });
  processarPeriodo(periodoDe('2026-10-31'), '2026-11-01T07:00', 'Processamento automático');

  // Guias antigas lançadas do livro físico (cliente que já alugava antes do sistema)
  const c5 = criarCliente({ tipo: 'Empresa', nome: 'Construções Nhamatanda, Lda', nuit: '400555666', morada: 'Chókwè, Gaza', contactos: '+258 84 777 0101' });
  const o7 = criarObra(c5.id, 'Armazém agrícola', 'Gaza — Chókwè');
  criarGuia({ tipo: 'Entrega', historico: true, numOriginal: 'L-0098', obraId: o7.id, armazemId: A, data: '2026-09-20', matricula: 'ABZ 455 MP', motorista: 'Fernando Cuna', apontador: 'Rui Sitoe',
    obs: 'Lançada a partir do livro de guias', linhas: [{ cod: 'PR-200', qtd: 40, descricao: 'Conforme livro, folha 98' }, { cod: 'TR-100', qtd: 60 }] }, { por: 'Ana Macuácua', quando: '2026-11-02T09:00' });
  criarGuia({ tipo: 'Devolução', historico: true, numOriginal: 'L-0131', obraId: o7.id, armazemId: A, data: '2026-10-15', matricula: 'ABZ 455 MP', apontador: 'Rui Sitoe',
    obs: 'Lançada a partir do livro de guias', linhas: [{ cod: 'PR-200', qtd: 20, descricao: 'Conforme livro, folha 131' }] }, { por: 'Ana Macuácua', quando: '2026-11-02T09:05' });

  // Novembro
  ciclo({ unidade: 'dias', n: 20, data: '2026-10-30', linhas: [{ cod: 'CH-120', qtd: 80 }, { cod: 'PR-200', qtd: 60 }] }, c1, o3, '2026-11-03T10:40', 'POS / cartão');
  ciclo({ unidade: 'semanas', n: 2, data: '2026-11-04', linhas: [{ cod: 'PR-200', qtd: 20 }, { cod: 'TR-100', qtd: 30 }], cobrarPeso: false }, c2, o4, '2026-11-05T11:15', 'M-Pesa');
  ciclo({ unidade: 'semanas', n: 4, data: '2026-11-09', linhas: [{ cod: 'BR-FIX', qtd: 300, desc: 5 }, { cod: 'PR-250', qtd: 30 }] }, c1, o1, '2026-11-10T08:45', 'Transferência bancária');
  // Devolução acima do saldo: o saldo de PR-200 na Ponte do Limpopo fica negativo
  registarDevolucao({ ...t, obraId: o2.id, armazemId: A, data: '2026-11-12', obs: 'Cliente devolveu 105 prumos; a obra só tinha 100',
    linhas: [{ cod: 'PR-200', qtd: 105, descricao: '5 a mais, provavelmente de outra obra' }, { cod: 'TR-100', qtd: 50 }] }, { por: 'Rui Sitoe', quando: '2026-11-12T14:00' });
  const gdMab = registarDevolucao({ ...t, obraId: o4.id, armazemId: A, data: '2026-11-18', danos: 800, obs: 'Devolução total',
    linhas: [{ cod: 'PR-200', qtd: 20 }, { cod: 'TR-100', qtd: 30, danif: 2, descricao: '2 travessas dobradas' }] }, { por: 'Rui Sitoe', quando: '2026-11-18T16:00' });
  // Correcção de uma guia confirmada: a versão anterior fica guardada
  editarGuia(gdMab.num, { linhas: [{ cod: 'PR-200', qtd: 20 }, { cod: 'TR-100', qtd: 30, danif: 3, descricao: '3 travessas dobradas' }] },
    { motivo: 'Contagem revista no armazém: eram 3 dobradas, não 2', por: 'Rui Sitoe', quando: '2026-11-19T09:30' });
  processarPeriodo(periodoDe('2026-11-30'), '2026-12-01T07:00', 'Processamento automático');
  S.faturas.filter(f => f.tipo === 'Mensal' && f.obraId === o1.id).slice(-1).forEach(f => pagarFatura(f.num, { metodo: 'Transferência bancária', ref: 'TRF8812', quando: '2026-12-03T09:00', por: 'Célia Nhantumbo' }));

  // Hoje: guia em rascunho e clientes na fila do armazém
  registarDevolucao({ ...t, obraId: o3.id, armazemId: A, data: h, obs: 'A conferir antes de confirmar', linhas: [{ cod: 'CH-120', qtd: 30, descricao: 'Chapas com restos de betão' }] }, { rascunho: true, por: 'Rui Sitoe' });
  const c3 = criarCliente({ tipo: 'Particular', nome: 'Armando Cossa', morada: 'Marracuene', contactos: '+258 84 555 1020' });
  const o5 = criarObra(c3.id, 'Casa Cossa', 'Marracuene — Bairro Agostinho Neto');
  ciclo({ unidade: 'dias', n: 10, data: h, linhas: [{ cod: 'PR-200', qtd: 30 }, { cod: 'CH-120', qtd: 20 }] }, c3, o5, `${h}T08:15`, 'M-Pesa', false);
  const c4 = criarCliente({ tipo: 'Empresa', nome: 'Muchanga Construções, EI', nuit: '402998877', morada: 'Av. 24 de Julho, 1500, Maputo', contactos: '+258 86 300 4400' });
  const o6 = criarObra(c4.id, 'Armazém do Zimpeto', 'Maputo — Zimpeto');
  ciclo({ unidade: 'semanas', n: 3, data: h, linhas: [{ cod: 'TR-250', qtd: 40, desc: 5 }, { cod: 'BR-GIR', qtd: 120 }, { cod: 'PR-250', qtd: 24 }] }, c4, o6, `${h}T09:40`, 'Numerário', false);

  // Cotações em vários estados
  const cp = criarCotacao({ nome: 'Pedro Langa', contacto: '+258 87 220 3311', local: 'Boane', unidade: 'semanas', n: 3, data: h, armazemOrigem: A, linhas: [{ cod: 'TR-100', qtd: 60 }, { cod: 'BR-GIR', qtd: 120 }], por: 'Célia Nhantumbo' });
  aprovarCotacao(cp.id, { novoCliente: { tipo: 'Particular', nome: 'Pedro Langa', morada: 'Boane', contactos: '+258 87 220 3311' }, novaObra: { nome: 'Moradia Langa', local: 'Boane — Campoane' } });
  const cr = criarCotacao({ nome: 'Hotel Costa Azul', local: 'Vilankulo', unidade: 'semanas', n: 6, data: '2026-11-12', armazemOrigem: A, linhas: [{ cod: 'TR-250', qtd: 200 }, { cod: 'BR-FIX', qtd: 400 }] }); rejeitarCotacao(cr.id);
  criarCotacao({ clienteId: c1.id, obraId: o1.id, local: o1.local, unidade: 'semanas', n: 2, data: h, armazemOrigem: A, linhas: [{ cod: 'CH-150', qtd: 40, desc: 8 }], por: 'Célia Nhantumbo' });
  criarCotacao({ nome: 'Samuel Tembe', contacto: '+258 82 100 2030', local: 'Costa do Sol', unidade: 'dias', n: 10, data: h, armazemOrigem: A, linhas: [{ cod: 'CH-150', qtd: 30 }, { cod: 'PR-250', qtd: 40 }], por: 'Célia Nhantumbo' });
  mudou();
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
  ['movimentos', 'Histórico de movimentos', ['admin', 'balcao', 'apontador'], 'Armazém'],
  ['stock', 'Stock', ['admin', 'balcao', 'apontador'], 'Armazém'],
  ['config', 'Configurações', ['admin'], 'Administração']
];
const pode = acc => ({
  cotacao: ['admin', 'balcao'], pagamento: ['admin', 'balcao'], cliente: ['admin', 'balcao', 'apontador'],
  armazem: ['admin', 'apontador'], guia: ['admin', 'apontador'], artigo: ['admin']
}[acc] || []).includes(perfil());

function toast(msg) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 3600);
}
const PILL = {
  Activo: 'p-ok', Pendente: 'p-warn', Aprovada: 'p-info', Paga: 'p-ok', Levantada: 'p-mute', Rejeitada: 'p-mute',
  Entrega: 'p-info', 'Devolução': 'p-ok', Aluguer: 'p-info', Mensal: 'p-warn', 'Danos e perdas': 'p-bad', Empresa: 'p-info', Particular: 'p-mute',
  Rascunho: 'p-mute', Confirmada: 'p-ok', Anulada: 'p-bad',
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

  const views = { painel: vPainel, cotacoes: vCotacoes, clientes: vClientes, faturas: vFaturas, periodo: vPeriodo, relatorios: vRelatorios, fila: vFila, chamada: vChamada, guias: vGuias, movimentos: vMovimentos, stock: vStock, config: vConfig };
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
  const ult = [...S.guias].filter(g => g.estado === 'Confirmada' && (!arm || g.armazemId === arm)).sort((a, b) => b.data.localeCompare(a.data) || b.num.localeCompare(a.num)).slice(0, 6);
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
      <p class="muted" style="margin:0;font-size:12.5px">Balcão: cotação → aprovação → pagamento. Armazém: chamada → entrega → devolução. No fim de cada período: uma fatura por obra com material.</p>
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
    data: hoje(), armazemOrigem: arm, armazemLevantamento: arm, cobrarPeso: true, linhas: [{ cod: 'PR-200', qtd: 10, desc: 0 }] };
  modal('Nova cotação', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCotacao()">Gravar cotação</button>`, true);
  redesenhar();
}
function novaCotacaoCliente(cid, oid) {
  novaCotacao();
  Object.assign(M, { modoCli: 'cli', clienteId: cid, obraId: oid || '', local: oid ? obra(oid).local : '' });
  redesenhar();
}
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
    <div class="field"><label for="cCli">Cliente</label><select id="cCli" ${ligado ? 'disabled' : ''} onchange="M.clienteId=this.value;M.obraId='';redesenhar()"><option value="">Seleccione…</option>${S.clientes.map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="cObra">Obra</label><select id="cObra" ${M.clienteId && !ligado ? '' : 'disabled'} onchange="M.obraId=this.value;if(this.value)M.local=obra(this.value).local;redesenhar()"><option value="">Nova obra (escolhe-se na aprovação)</option>${M.clienteId ? obrasDe(M.clienteId).map(o => `<option value="${o.id}" ${o.id === M.obraId ? 'selected' : ''}>${esc(o.nome)}</option>`).join('') : ''}</select></div>`}
    ${v ? `<div class="field"><label for="cOrig">Armazém onde é feita a cotação</label><select id="cOrig" ${perfil() === 'admin' && !M.editId ? '' : 'disabled'} onchange="const mud=M.armazemLevantamento===M.armazemOrigem;M.armazemOrigem=this.value;if(mud)M.armazemLevantamento=this.value;redesenhar()">${optArmazens(M.armazemOrigem)}</select></div>
    <div class="field"><label for="cLev">Armazém de levantamento</label><select id="cLev" onchange="M.armazemLevantamento=this.value;redesenhar()">${optArmazens(M.armazemLevantamento)}</select></div>` : ''}
    <div class="field"><label for="cLocal">Local previsto da obra</label><input id="cLocal" value="${esc(M.local)}" oninput="M.local=this.value"></div>
    <div class="field"><label for="cN">Período de aluguer</label><div class="periodo-in"><input id="cN" type="number" min="1" value="${M.n}" oninput="M.n=+this.value;actTotal()" aria-label="Quantidade"><div class="seg"><button class="${M.unidade === 'semanas' ? 'on' : ''}" onclick="M.unidade='semanas';redesenhar()">Semanas</button><button class="${M.unidade === 'dias' ? 'on' : ''}" onclick="M.unidade='dias';redesenhar()">Dias</button></div></div></div>
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Disponível</th><th class="n">Preço / semana</th><th class="n">Qtd</th><th class="n">Desconto %</th><th class="n">Peso</th><th class="n">Valor</th><th></th></tr></thead><tbody>
  ${M.linhas.map((l, i) => { const a = artigo(l.cod); return `<tr><td><select id="art${i}" aria-label="Artigo" onchange="M.linhas[${i}].cod=this.value;redesenhar()">${optArtigos(l.cod)}</select></td>
    <td class="n">${nf(disponivel(arm, l.cod))}</td><td class="n">${mt(a.precoSemana)}</td>
    <td class="n"><input id="qtd${i}" type="number" min="0" value="${l.qtd}" aria-label="Quantidade" oninput="M.linhas[${i}].qtd=+this.value;actTotal()"></td>
    <td class="n"><input id="dsc${i}" type="number" min="0" max="100" step="0.5" value="${l.desc || 0}" aria-label="Desconto" oninput="M.linhas[${i}].desc=+this.value;actTotal()"></td>
    <td class="n" id="lp${i}"></td><td class="n" id="lv${i}"></td>
    <td><button class="btn sm ghost" onclick="M.linhas.splice(${i},1);redesenhar()">Remover</button></td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="toolbar" style="justify-content:space-between">
    <button class="btn sm" onclick="M.linhas.push({cod:'${S.artigos[0].cod}',qtd:1,desc:0});redesenhar()">+ Adicionar artigo</button>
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
  return `<div class="doc-box"><b>Dados para pagamento</b>${esc(e.banco)} · Titular: ${esc(e.titular || e.nome)}<br>Conta n.º <b>${esc(e.conta)}</b>${e.nib ? ` · NIB ${esc(e.nib)}` : ''}</div>`;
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
    <div style="color:#555">Preço por semana; para períodos em dias, preço diário = preço semanal ÷ 7. O valor final depende dos dias reais em obra.</div>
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
  const sub = { Aluguer: 'paga no balcão, pelo período da cotação', Mensal: f.origem === 'Individual' ? 'fatura individual da obra, pelos dias de aluguer' : `faturação do período ${f.periodoRotulo || ''}, por obra`, 'Danos e perdas': 'valor acordado com o cliente na devolução' }[f.tipo] || '';
  return `<div class="paper">${cabecalho('Fatura', f.num, `<div>Data: ${dt(f.data)}${f.pagoEm ? ' ' + hora(f.pagoEm) : ''}</div>${f.cotacaoId ? `<div>Proforma: ${f.cotacaoId}</div>` : ''}${f.guia ? `<div>Guia: ${f.guia}</div>` : ''}`, f.armazemOrigem || f.armazemId)}
    ${blocoCliente(c, o)}
    <div><b>${esc(f.tipo === 'Mensal' ? 'Aluguer mensal' : f.tipo)}</b> — ${sub}</div>
    ${f.cobrado ? `<div class="doc-box periodo-cobrado"><b>Período cobrado</b>${dt(f.cobrado.de)} a ${dt(f.cobrado.ate)}${f.periodoRotulo ? ` · ${esc(f.periodoRotulo)}` : ''}</div>` : f.tipo === 'Aluguer' ? `<div class="doc-box periodo-cobrado"><b>Período cobrado</b>${f.diasPrev} dias a contar do dia seguinte ao levantamento${f.levantadoEm ? ` (${dt(somarDias(f.levantadoEm, 1))} a ${dt(somarDias(f.levantadoEm, f.diasPrev))})` : ''}</div>` : ''}
    <table><thead><tr><th>Código</th><th>Descrição</th><th class="n">Qtd</th><th class="n">Dias</th><th class="n">Preço/dia</th><th class="n">Valor</th></tr></thead><tbody>
    ${f.linhas.map(l => `<tr><td class="code">${l.cod || '—'}</td><td>${esc(l.desc)}</td><td class="n">${nf(l.qtd)}${l.unid ? ' ' + l.unid : ''}</td><td class="n">${l.dias === null ? '—' : l.dias}</td><td class="n">${l.dias === null ? '—' : mt(l.preco)}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    </tbody></table>
    ${totaisDoc(baseFat(f), ivaFat(f), totalFat(f))}
    ${f.pagamento ? `<div>Pago por <b>${esc(f.pagamento.metodo)}</b>${f.pagamento.ref ? ` · ref. ${esc(f.pagamento.ref)}` : ''} a ${dt(f.pagamento.quando)}${f.pagamento.por ? ` · ${esc(f.pagamento.por)}` : ''}.</div>`
      : ep === 'Crédito' ? '<div><b>Crédito a favor do cliente</b>, a descontar numa próxima fatura.</div>' : `<div><b>Por pagar.</b></div>${blocoBanco()}`}
    ${f.pagamento ? '<div class="carimbo">PAGO</div>' : ''}
  </div>
  ${f.tipo === 'Aluguer' ? `<div class="cut">recortar · talão de levantamento</div>
  <div class="paper talao">
    <div class="talao-senha"><span>Senha</span><b>${f.senha}</b></div>
    <div><b style="font-size:15px">Talão de levantamento</b><br>Fatura ${f.num} · Proforma ${f.cotacaoId}<br>Cliente: <b>${esc(c.nome)}</b> (${c.id})<br>Levantar no armazém <b>${esc(a.nome)}</b> · ${esc(a.local)}<br>
      ${f.linhas.filter(l => l.cod).map(l => `${nf(l.qtd)} × ${l.cod}`).join(' · ')}<br><span style="color:#555">Apresente este talão no armazém e aguarde que o seu nome seja chamado.</span></div>
    ${f.estadoLev === 'Levantado' ? `<div class="carimbo">LEVANTADO · ${f.guia}</div>` : ''}
  </div>` : ''}`;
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
  ${fs.map(f => { const o = obra(f.obraId), ep = estadoPag(f); return `<tr><td class="code">${f.num}</td><td>${dt(f.data)}</td>${comCliente ? `<td>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</td>` : ''}<td>${esc(o.nome)}</td>${v ? `<td>${armTag(f.armazemId)}</td>` : ''}<td>${pill(f.tipo)}${f.cobrado ? `<div class="muted" style="font-size:11.5px">${dt(f.cobrado.de)} a ${dt(f.cobrado.ate)}${f.origem === 'Individual' ? ' · individual' : ''}</div>` : f.tipo === 'Aluguer' ? `<div class="muted" style="font-size:11.5px">${f.estadoLev === 'Levantado' ? 'levantado · ' + f.guia : 'senha ' + f.senha}</div>` : ''}</td>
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
  const sim = window._sim || (window._sim = { lev: '2026-11-01', dev: '2026-11-05', qtd: 10, cod: 'PR-200' });
  const dSim = diasCobrados(sim.lev, sim.dev), pd = precoDia(sim.cod);
  return `<div class="head"><div><h1>Faturas</h1><p>Aluguer: emitida no pagamento da cotação. Mensal: uma por obra no fim de cada período, ou individual. Danos e perdas: emitida na devolução. Todas com IVA de ${S.config.iva}% e com o período cobrado.</p></div></div>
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
    <div>Levantado a ${dt(sim.lev)} e devolvido a ${dt(sim.dev)}: <b>${dSim} dias cobrados</b> (não contam o dia de levantamento nem o de devolução).<br>
    Preço diário = ${mt(artigo(sim.cod).precoSemana)} por semana ÷ 7 = ${mt(r2(pd))}.<br>
    ${nf(sim.qtd)} × ${dSim} dias × ${mt(r2(pd))} = <b>${mt(r2(sim.qtd * dSim * pd))}</b> + IVA ${S.config.iva}% = <b>${mt(r2(sim.qtd * dSim * pd * (1 + S.config.iva / 100)))}</b></div>
  </div>`;
}

/* =========================================================
   BALCÃO — Faturação mensal por obra
   ========================================================= */
function vPeriodo() {
  const h = hoje(), actual = periodoDe(h), ps = periodosAte(h, 6);
  const sel = periodoPorId(window._per) || ps.find(p => p.fim < h && obrasAFaturar(p.fim).length) || ps[1];
  const terminado = sel.fim < h, proc = periodoProcessado(sel);
  const comLotes = S.obras.filter(o => lotesDe(o.id).some(l => l.data < sel.fim) || o.faturadoAte);
  const linhas = comLotes.map(o => { const ja = o.faturadoAte && o.faturadoAte >= sel.fim; const k = ja ? null : calcFaturaObra(o.id, sel.fim); return { o, ja, k }; });
  const aFaturar = linhas.filter(x => x.k && x.k.linhas.length);
  const fatPer = S.faturas.filter(f => f.tipo === 'Mensal' && f.cobrado && f.cobrado.ate === sel.fim);
  const ccm = clientesComMaterial();
  return `<div class="head"><div><h1>Faturação mensal</h1><p>Ciclo: <b>${esc(CICLOS[S.config.ciclo])}</b>. No fim de cada período sai uma fatura por obra, pelos dias de aluguer ainda não cobrados (entregas e devoluções parciais incluídas). Também pode emitir uma fatura individual para uma obra.</p></div></div>
  <div class="grid g3">
    <div class="card kpi"><span class="lbl">Período actual</span><span class="val" style="font-size:24px">${actual.rotulo}</span><span class="sub">Termina a ${dt(actual.fim)}, dentro de ${diasEntre(h, actual.fim)} dias</span></div>
    <div class="card kpi"><span class="lbl">Clientes com material</span><span class="val">${ccm.length}</span><span class="sub">${nf(lotesAbertos().reduce((s, l) => s + l.rest, 0))} peças em ${S.obras.filter(o => pecasNaObra(o.id)).length} obras</span></div>
    <div class="card kpi"><span class="lbl">Processamento automático</span><span class="val" style="font-size:24px">${S.config.autoProcessar ? 'Ligado' : 'Desligado'}</span><span class="sub">${S.config.autoProcessar ? 'Feito quando o sistema é aberto depois do fim do período' : 'Processe cada período à mão'}${perfil() === 'admin' ? ' · <a href="#config">alterar</a>' : ''}</span></div>
  </div>
  <div class="card" id="perCard">
    <div class="toolbar" style="justify-content:space-between">
      <div class="toolbar"><label class="muted" for="perSel">Período</label><select id="perSel" onchange="window._per=this.value;render()" style="width:auto">${ps.map(p => `<option value="${p.id}" ${p.id === sel.id ? 'selected' : ''}>${p.rotulo}${p.fim >= h ? ' — a decorrer' : obrasAFaturar(p.fim).length ? ' — por faturar' : ' — faturado'}</option>`).join('')}</select></div>
      ${terminado ? (pode('pagamento') && aFaturar.length ? `<button class="btn pri" onclick="processarUI('${sel.id}')">Processar período: ${aFaturar.length} fatura${aFaturar.length === 1 ? '' : 's'}, uma por obra</button>` : `<span class="pill p-ok">Todas as obras faturadas até ${dt(sel.fim)}</span>`)
        : `<span class="pill p-warn">A decorrer — processa-se depois de ${dt(sel.fim)}</span>`}
    </div>
    <div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Obra</th><th class="n">Peças em obra</th><th>Faturado até</th><th>A cobrar</th><th class="n">Subtotal</th><th class="n">Total c/ IVA</th><th></th></tr></thead><tbody>
    ${linhas.map(({ o, ja, k }) => { const tot = k ? r2(k.base * (1 + S.config.iva / 100)) : 0; const f = fatPer.find(x => x.obraId === o.id); return `<tr>
      <td>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a>${obraTemNegativo(o.id) ? ' <span class="pill p-bad">saldo negativo</span>' : ''}</td>
      <td class="n">${nf(pecasNaObra(o.id))}</td><td>${o.faturadoAte ? dt(o.faturadoAte) : '<span class="muted">nunca</span>'}</td>
      <td>${ja ? `<span class="pill p-ok">Faturada${f ? ' · ' + f.num : ''}</span>` : k.linhas.length ? `${dt(k.de)} a ${dt(sel.fim)}` : '<span class="muted">nada a cobrar</span>'}</td>
      <td class="n">${k && k.linhas.length ? mt(k.base) : '—'}</td><td class="n">${k && k.linhas.length ? `<b>${mt(tot)}</b>` : '—'}</td>
      <td class="row-act">${f ? `<button class="btn sm" onclick="verFatura('${f.num}')">Ver</button>` : ''}${terminado && k && k.linhas.length && pode('pagamento') ? `<button class="btn sm" onclick="faturaObraUI('${o.id}','${sel.fim}')">Emitir só esta</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Nenhuma obra com material neste período.</td></tr>'}
    </tbody>${aFaturar.length ? `<tfoot><tr><td colspan="5">A faturar</td><td class="n">${mt(r2(aFaturar.reduce((s, x) => s + x.k.base, 0)))}</td><td class="n">${mt(r2(aFaturar.reduce((s, x) => s + x.k.base * (1 + S.config.iva / 100), 0)))}</td><td></td></tr></tfoot>` : ''}</table></div>
    ${proc ? `<p class="muted" style="margin:0;font-size:12.5px">Processado a ${dt(proc.quando)} ${hora(proc.quando)}: ${proc.faturas.length} faturas. Uma obra já faturada no período não volta a ser faturada.</p>` : ''}
  </div>
  <div class="card"><h3>Fatura individual de uma obra</h3>
    <p class="muted" style="margin:0">Para fechar a conta de uma obra (por exemplo, quando devolve tudo a meio do mês). A fatura cobre desde o dia seguinte ao último faturado até à data escolhida; o processamento seguinte começa a partir daí.</p>
    <div class="toolbar">
      <select id="fiObra" aria-label="Obra" style="width:auto">${S.obras.filter(o => lotesDe(o.id).length).map(o => `<option value="${o.id}">${esc(o.nome)} — ${esc(nomeCliente(o.clienteId))}${o.faturadoAte ? ' (faturada até ' + dt(o.faturadoAte) + ')' : ''}</option>`).join('')}</select>
      <label class="muted" for="fiAte">até</label><input id="fiAte" type="date" value="${somarDias(h, -1)}" max="${h}" style="width:auto">
      ${pode('pagamento') ? `<button class="btn" onclick="faturaObraUI($('#fiObra').value,$('#fiAte').value)">Pré-visualizar e emitir</button>` : ''}
    </div>
  </div>
  <div class="card"><h3>Clientes com material em obra</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Cliente</th><th>Obras com material</th><th class="n">Peças</th><th>Faturado até</th><th class="n">Por pagar</th><th></th></tr></thead><tbody>
    ${ccm.map(c => { const os = obrasDe(c.id).filter(o => pecasNaObra(o.id)); const ate = minIso(...os.map(o => o.faturadoAte || '0000'));
      const dev = S.faturas.filter(f => obra(f.obraId).clienteId === c.id && estadoPag(f) === 'Por pagar').reduce((s, f) => s + totalFat(f), 0);
      return `<tr><td><b>${esc(c.nome)}</b> ${idCli(c.id)}</td><td>${os.map(o => `<a href="#obra-${o.id}">${esc(o.nome)}</a>`).join(', ')}</td><td class="n">${nf(os.reduce((s, o) => s + pecasNaObra(o.id), 0))}</td><td>${ate === '0000' ? '<span class="muted">nunca</span>' : dt(ate)}</td><td class="n">${dev ? `<b class="txt-bad">${mt(dev)}</b>` : '—'}</td><td><button class="btn sm" onclick="window._ff={cli:'${c.id}'};location.hash='#faturas'">Faturas</button></td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nenhum cliente com material em obra.</td></tr>'}
    </tbody></table></div></div>`;
}
function processarUI(id) {
  const fs = tentar(() => processarPeriodo(periodoPorId(id), agora(), utilizadorActual().nome)); if (!fs) return;
  window._per = id; salvarERender(); toast(`${fs.length} faturas emitidas, uma por obra.`);
}
/* Fatura individual: mostra o cálculo antes de emitir */
function faturaObraUI(oid, ate) {
  const o = obra(oid);
  if (!ate) return toast('Escolha a data.');
  if (o.faturadoAte && o.faturadoAte >= ate) return toast(`Esta obra já está faturada até ${dt(o.faturadoAte)}.`);
  const k = calcFaturaObra(oid, ate);
  const iva = r2(k.base * S.config.iva / 100);
  modal(`Fatura individual — ${o.nome}`, k.linhas.length ? `<div class="doc-box"><b>Período cobrado</b>${dt(k.de)} a ${dt(ate)} · ${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</div>
    <div class="tbl-wrap"><table><thead><tr><th>Artigo / lote</th><th class="n">Qtd</th><th class="n">Dias</th><th class="n">Preço/dia</th><th class="n">Valor</th></tr></thead><tbody>
    ${k.linhas.map(l => `<tr><td>${esc(l.desc)}</td><td class="n">${nf(l.qtd)}</td><td class="n">${l.dias}</td><td class="n">${mt(l.preco)}</td><td class="n">${mt(l.valor)}</td></tr>`).join('')}
    </tbody></table></div>${totaisDoc(k.base, iva, r2(k.base + iva))}` : '<div class="empty">Não há dias por cobrar nesta obra até essa data.</div>',
    `<button class="btn" onclick="fecharModal()">Cancelar</button>${k.linhas.length ? `<button class="btn pri" onclick="emitirIndividual('${oid}','${ate}')">Emitir fatura</button>` : ''}`, true);
}
function emitirIndividual(oid, ate) {
  const f = tentar(() => emitirFaturaObra(oid, ate, { quando: agora(), origem: 'Individual', por: utilizadorActual().nome })); if (!f) return;
  fecharModal(); salvarERender(); toast(`Fatura ${f.num} emitida.`); verFatura(f.num);
}

/* =========================================================
   BALCÃO — Relatórios (por período de faturação)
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
  const porTipo = ['Aluguer', 'Mensal', 'Danos e perdas'].map(t => ({ t, v: fs.filter(f => f.tipo === t).reduce((s, f) => s + totalFat(f), 0) }));
  return `<div class="head"><div><h1>Relatórios de faturação</h1><p>Por período de faturação (${esc(CICLOS[S.config.ciclo])}), cliente e obra.</p></div>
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
    <div class="head"><div><h2>${esc(c.nome)} ${idCli(c.id)} ${pill(c.tipo)}</h2><p>${c.nuit ? `NUIT ${esc(c.nuit)} · ` : ''}${esc(c.morada)} · ${esc(c.contactos)}${c.alvara ? ` · ${esc(c.alvara)}` : ''}</p>
      ${ult ? `<p class="muted" style="font-size:12.5px">Antes: ${esc(ult.de)} · nome alterado a ${dt(ult.quando)}${ult.por ? ` por ${esc(ult.por)}` : ''}${h.length > 1 ? ` (${h.length} alterações)` : ''}</p>` : ''}</div>
      <div class="actions">${pode('cotacao') ? `<button class="btn sm pri" onclick="novaCotacaoCliente('${c.id}')">Nova cotação</button>` : ''}${pode('cliente') ? `<button class="btn sm" onclick="editarClienteUI('${c.id}')">Editar</button><button class="btn sm" onclick="novaObra('${c.id}')">+ Nova obra</button>` : ''}${perfil() !== 'apontador' ? `<button class="btn sm" onclick="window._ff={cli:'${c.id}'};location.hash='#faturas'">Faturas</button>` : ''}</div></div>
    <div class="grid g3">${obrasDe(c.id).map(o => { const p = pecasNaObra(o.id); const fs = S.faturas.filter(f => f.obraId === o.id); return `
      <a href="#obra-${o.id}" class="card obra-card">
        <div><b>${esc(o.nome)}</b><div class="muted" style="font-size:12.5px">${esc(o.local)}</div></div>
        <div class="toolbar" style="justify-content:space-between"><span>${p ? `<span class="pill p-info">${nf(p)} peças no local</span>` : '<span class="pill p-mute">Sem material</span>'}</span>
        <span class="muted" style="font-size:12.5px">${fs.length} fatura${fs.length === 1 ? '' : 's'} · ${mt(fs.reduce((s, f) => s + totalFat(f), 0))}</span></div>
      </a>`; }).join('') || '<div class="empty">Sem obras.</div>'}</div></div>`; }).join('') || '<div class="card empty">Nenhum cliente encontrado.</div>'}`;
}
function movimentosObra(oid) {
  let tot = 0;
  return motor().mov.filter(m => m.g.obraId === oid).map(m => { tot += m.q; return { g: m.g, l: m.l, q: m.q, saldoArt: m.saldo, tot }; });
}
const tagHist = g => g.historico ? ' <span class="pill p-hist" title="Lançada a partir do livro físico">livro</span>' : '';
function tabelaMapa(oid) {
  const rows = movimentosObra(oid), v = variosArmazens();
  return `<table><thead><tr><th>Data</th><th>Guia</th><th>Tipo</th>${v ? '<th>Armazém</th>' : ''}<th>Código</th><th>Descrição</th><th class="n">Quantidade</th><th class="n">Saldo do artigo</th><th class="n">Saldo total</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${dt(r.g.data)}</td><td class="code">${esc(r.g.num)}${tagHist(r.g)}</td><td>${r.g.tipo}</td>${v ? `<td>${esc(armazem(r.g.armazemId).sigla)}</td>` : ''}<td class="code">${r.l.cod}</td><td>${esc(artigo(r.l.cod).desc)}${r.l.perd ? ` <span class="txt-bad">(${r.l.perd} perdidas)</span>` : ''}${r.l.danif ? ` <span class="muted">(${r.l.danif} danificadas)</span>` : ''}${r.l.descricao ? `<div class="muted" style="font-size:12px">${esc(r.l.descricao)}</div>` : ''}</td><td class="n">${r.q > 0 ? '+' : '−'}${nf(Math.abs(r.q))}</td><td class="n ${r.saldoArt < 0 ? 'txt-bad' : ''}">${nf(r.saldoArt)}</td><td class="n"><b>${nf(r.tot)}</b></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Sem movimentos.</td></tr>'}
  </tbody></table>`;
}
function tabelaInventario(oid) {
  const o = obra(oid), lotes = lotesAbertos(oid).sort((a, b) => a.data.localeCompare(b.data)), h = hoje(), v = variosArmazens();
  const neg = Object.entries(saldoObra(oid)).filter(([, q]) => q < 0);
  return `<table><thead><tr><th>Código</th><th>Descrição</th><th>Guia</th>${v ? '<th>Saiu de</th>' : ''}<th>Levantado em</th><th class="n">Qtd no local</th><th class="n">Dias decorridos</th><th>Pago / faturado até</th></tr></thead><tbody>
  ${lotes.map(l => { const d = Math.max(0, diasEntre(l.data, h)), ate = maxIso(l.pagoAte, o.faturadoAte), por = diasEntre(ate, somarDias(h, -1)); return `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="code">${esc(l.guia)}</td>${v ? `<td>${esc(armazem(l.armazemId).sigla)}</td>` : ''}<td>${dt(l.data)}</td><td class="n">${nf(l.rest)}</td><td class="n">${d}</td><td>${dt(ate)}${por > 0 ? ` <span class="pill p-warn">${por} dias por faturar</span>` : ''}</td></tr>`; }).join('') || (neg.length ? '' : '<tr><td colspan="8" class="empty">Sem material no local.</td></tr>')}
  ${neg.map(([cod, q]) => `<tr class="linha-neg"><td class="code">${cod}</td><td>${esc(artigo(cod).desc)}</td><td colspan="${v ? 3 : 2}"><span class="pill p-bad">Saldo negativo</span> devolvido mais do que foi entregue</td><td class="n txt-bad">${nf(q)}</td><td colspan="2"></td></tr>`).join('')}
  </tbody>${lotes.length ? `<tfoot><tr><td colspan="${v ? 5 : 4}">Total no local</td><td class="n">${nf(lotes.reduce((s, l) => s + l.rest, 0))}</td><td colspan="2"></td></tr></tfoot>` : ''}</table>`;
}
function vObra(oid) {
  const o = obra(oid); if (!o) return `<div class="empty">Obra não encontrada.</div>`;
  const c = cliente(o.clienteId), tab = window._to || 'mapa';
  const fs = S.faturas.filter(f => f.obraId === oid);
  return `<div class="head"><div><a href="#clientes" class="muted">← Clientes e obras</a><h1>${esc(o.nome)}</h1><p>${esc(c.nome)} ${idCli(c.id)} · ${esc(o.local)} · ${o.id}${S.cotacoes.find(x => x.obraId === oid && x.contrato) ? ' · contrato ' + S.cotacoes.filter(x => x.obraId === oid && x.contrato).map(x => x.contrato).join(', ') : ''} · faturada até ${o.faturadoAte ? dt(o.faturadoAte) : '—'}</p></div>
    <div class="actions">${pode('pagamento') && lotesDe(oid).length ? `<button class="btn" onclick="faturaObraUI('${oid}','${somarDias(hoje(), -1)}')">Fatura individual</button>` : ''}${pode('armazem') ? `<button class="btn" onclick="novaDevolucao('${oid}')">Registar devolução</button>` : ''}${pode('cotacao') ? `<button class="btn pri" onclick="novaCotacaoObra('${oid}')">Nova cotação para esta obra</button>` : ''}</div></div>
  ${obraTemNegativo(oid) ? `<div class="note bad">Esta obra tem saldo negativo: foi devolvido mais material do que estava registado como entregue. Verifique as guias.</div>` : ''}
  <div class="grid g4">
    <div class="card kpi"><span class="lbl">Peças no local</span><span class="val">${nf(pecasNaObra(oid))}</span></div>
    <div class="card kpi"><span class="lbl">Guias confirmadas</span><span class="val">${S.guias.filter(g => g.obraId === oid && g.estado === 'Confirmada').length}</span></div>
    <div class="card kpi"><span class="lbl">Faturas</span><span class="val">${fs.length}</span><span class="sub">${fs.filter(f => estadoPag(f) === 'Por pagar').length} por pagar</span></div>
    <div class="card kpi"><span class="lbl">Total faturado</span><span class="val">${mt(fs.reduce((s, f) => s + totalFat(f), 0)).replace(' MT', '')}</span><span class="sub">MT com IVA</span></div>
  </div>
  <div class="tabs">${[['mapa', 'Mapa de movimentos'], ['inv', 'Inventário actual'], ['fat', 'Faturas da obra']].map(t => `<button class="${tab === t[0] ? 'on' : ''}" onclick="window._to='${t[0]}';render()">${t[1]}</button>`).join('')}</div>
  <div class="card">
    ${tab === 'mapa' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Entregas aumentam o saldo; devoluções e perdas reduzem-no.</span><button class="btn sm" onclick="imprimirMapa('${oid}')">Imprimir mapa</button></div><div class="tbl-wrap">${tabelaMapa(oid)}</div>` : ''}
    ${tab === 'inv' ? `<div class="toolbar" style="justify-content:space-between"><span class="muted">Material que ainda está na obra, por lote levantado, e até quando está pago.</span><button class="btn sm" onclick="imprimirInventario('${oid}')">Imprimir inventário</button></div><div class="tbl-wrap">${tabelaInventario(oid)}</div>` : ''}
    ${tab === 'fat' ? tabelaFaturas(fs, false) : ''}
  </div>`;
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
  M = { tipo: 'cli', editId: null, c: { tipo: 'Empresa', nome: '', nuit: '', morada: '', alvara: '', contactos: '' } };
  modal('Novo cliente', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCliente()">Gravar</button>`);
  redesenhar();
}
function editarClienteUI(id) {
  const c = cliente(id);
  M = { tipo: 'cli', editId: id, c: { tipo: c.tipo, nome: c.nome, nuit: c.nuit, morada: c.morada, alvara: c.alvara, contactos: c.contactos } };
  modal(`Editar cliente ${id}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarCliente()">Gravar alterações</button>`);
  redesenhar();
}
CORPOS.cli = () => {
  const c = M.c, h = M.editId ? cliente(M.editId).historico || [] : [];
  return `<div class="seg"><button class="${c.tipo === 'Particular' ? 'on' : ''}" onclick="M.c.tipo='Particular';redesenhar()">Particular</button><button class="${c.tipo === 'Empresa' ? 'on' : ''}" onclick="M.c.tipo='Empresa';redesenhar()">Empresa</button></div>
  <div class="form"><div class="field full"><label for="nN">Nome</label><input id="nN" value="${esc(c.nome)}" oninput="M.c.nome=this.value"></div>
  ${c.tipo === 'Empresa' ? `<div class="field"><label for="nU">NUIT</label><input id="nU" value="${esc(c.nuit)}" oninput="M.c.nuit=this.value" maxlength="9"></div><div class="field"><label for="nA">Alvará</label><input id="nA" value="${esc(c.alvara)}" oninput="M.c.alvara=this.value"></div>` : ''}
  <div class="field full"><label for="nM">Morada</label><input id="nM" value="${esc(c.morada)}" oninput="M.c.morada=this.value"></div>
  <div class="field full"><label for="nC">Contactos</label><input id="nC" value="${esc(c.contactos)}" oninput="M.c.contactos=this.value"></div></div>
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
    ${f.guiaRascunho ? `<div class="note">Guia <b>${esc(f.guiaRascunho)}</b> em rascunho: confirme-a para registar a saída.</div>` : ''}
    <div class="actions">
      ${f.estadoLev === 'Aguarda' ? `<button class="btn pri" onclick="chamar('${f.num}')">Chamar cliente</button>` : `<button class="btn" onclick="chamar('${f.num}')">Chamar de novo</button><button class="btn ghost" onclick="naoCompareceu('${f.num}');salvarERender()">Não compareceu</button>`}
      <button class="btn ${f.estadoLev === 'Chamado' ? 'pri' : ''}" onclick="${f.guiaRascunho ? `abrirGuia('${f.guiaRascunho}')` : `abrirEntrega('${f.num}')`}">${f.guiaRascunho ? 'Abrir rascunho da guia' : 'Entregar material'}</button>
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

/* =========================================================
   ARMAZÉM — Editor de guias (entrega, devolução, lançamento histórico)
   ========================================================= */
const trans = () => ({ matricula: '', motorista: '', apontador: perfil() === 'apontador' ? utilizadorActual().nome : '', seguranca: '' });
function novaGuia(gtipo, extra = {}) {
  M = { tipo: 'guia', modo: 'nova', num: null, gtipo, historico: false, numOriginal: '', fatura: null, clienteId: '', obraId: '', armazemId: armPadrao(), data: hoje(),
    ...trans(), obs: '', danos: 0, motivo: '', linhas: [], ...extra };
  if (M.obraId) M.clienteId = obra(M.obraId).clienteId;
  if (!M.linhas.length && gtipo === 'Devolução' && M.obraId) trazerSaldo();
  if (!M.linhas.length) M.linhas = [{ cod: S.artigos[0].cod, qtd: 0, danif: 0, perd: 0, descricao: '' }];
  abrirEditorGuia();
}
const novaDevolucao = obraId => novaGuia('Devolução', { obraId: obraId || '' });
const novaHistorica = () => novaGuia('Entrega', { historico: true, data: '' });
/* Entrega a partir da fatura paga (fila de levantamento) */
function abrirEntrega(num) {
  const f = fatura(num);
  novaGuia('Entrega', { fatura: num, obraId: f.obraId, armazemId: f.armazemId,
    linhas: f.linhas.filter(l => l.cod).map(l => ({ cod: l.cod, qtd: l.qtd, preco: l.preco, descricao: '' })) });
}
/* Abrir uma guia existente: rascunho edita-se; confirmada corrige-se com motivo */
function abrirGuia(num) {
  const g = guia(num);
  if (!g) return;
  M = { tipo: 'guia', modo: 'editar', num, gtipo: g.tipo, historico: g.historico, numOriginal: g.historico ? g.num : '', fatura: g.fatura, clienteId: g.clienteId || obra(g.obraId).clienteId, obraId: g.obraId,
    armazemId: g.armazemId, data: g.data, matricula: g.matricula, motorista: g.motorista, apontador: g.apontador, seguranca: g.seguranca || '', obs: g.obs, danos: g.danos || 0, motivo: '',
    linhas: copia(g.linhas).map(l => ({ danif: 0, perd: 0, ...l })) };
  abrirEditorGuia();
}
function trazerSaldo() {
  const s = saldoObra(M.obraId);
  M.linhas = Object.entries(s).filter(([, q]) => q > 0).map(([cod, q]) => ({ cod, qtd: q, danif: 0, perd: 0, descricao: '' }));
}
function abrirEditorGuia() {
  const g = M.num && guia(M.num), conf = g && g.estado === 'Confirmada';
  const titulo = M.modo === 'nova' ? (M.historico ? 'Lançar guia do livro físico' : M.fatura ? `Entregar material — senha ${fatura(M.fatura).senha}` : `Nova guia de ${M.gtipo.toLowerCase()}`)
    : `${conf ? 'Corrigir' : 'Editar'} guia ${M.num}`;
  const b = M.modo === 'nova' || !conf
    ? `<button class="btn" onclick="fecharModal()">Cancelar</button>${g ? `<button class="btn danger" onclick="anularGuiaUI()">Anular</button>` : ''}<button class="btn" onclick="gravarGuiaUI(false)">Guardar rascunho</button><button class="btn pri" onclick="gravarGuiaUI(true)">${M.fatura ? 'Confirmar entrega' : 'Confirmar guia'}</button>`
    : `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn danger" onclick="anularGuiaUI()">Anular guia</button><button class="btn pri" onclick="gravarGuiaUI(false)">Guardar correcção</button>`;
  modal(titulo, '', b, true);
  redesenhar();
}
CORPOS.guia = () => {
  const g = M.num && guia(M.num), conf = g && g.estado === 'Confirmada', dev = M.gtipo === 'Devolução', v = variosArmazens();
  const saldo = M.obraId ? saldoObra(M.obraId) : {};
  const o = M.obraId && obra(M.obraId);
  const acima = dev ? M.linhas.filter(l => (+l.qtd || 0) + (+l.perd || 0) > (saldo[l.cod] || 0)) : [];
  return `${M.modo === 'nova' && !M.fatura ? `<div class="toolbar">
      <div class="seg"><button class="${!dev ? 'on' : ''}" onclick="M.gtipo='Entrega';redesenhar()">Entrega</button><button class="${dev ? 'on' : ''}" onclick="M.gtipo='Devolução';redesenhar()">Devolução</button></div>
      <label class="check"><input type="checkbox" id="gHist" ${M.historico ? 'checked' : ''} onchange="M.historico=this.checked;redesenhar()"> Lançamento histórico (guia do livro físico)</label></div>` : ''}
  ${g ? `<div class="toolbar">${pill(g.estado)} ${g.historico ? '<span class="pill p-hist">Lançamento histórico</span>' : ''} ${g.versoes.length ? `<span class="muted">${g.versoes.length} correcç${g.versoes.length === 1 ? 'ão' : 'ões'} anteriores</span>` : ''}</div>` : ''}
  ${M.historico ? `<div class="note">Use o <b>número e a data que estão no livro</b>. A guia fica marcada como lançamento histórico e entra nos saldos e na faturação como as outras.</div>` : ''}
  ${M.historico && o && o.faturadoAte && M.data && M.data <= o.faturadoAte ? `<div class="note bad">Esta obra já está faturada até ${dt(o.faturadoAte)}. A guia entra nos saldos e no stock, mas os dias de aluguer anteriores a essa data não são faturados automaticamente.</div>` : ''}
  ${conf ? `<div class="note">Esta guia já está confirmada. A correcção guarda a versão anterior, o motivo e quem a fez, e recalcula os saldos e o stock.${o.faturadoAte && g.data <= o.faturadoAte ? ` <b>A obra já foi faturada até ${dt(o.faturadoAte)}</b>: as faturas emitidas não mudam; se o valor mudar, emita uma nota à parte.` : ''}</div>` : ''}
  <div class="form">
    ${M.historico ? `<div class="field"><label for="gNum">N.º da guia no livro</label><input id="gNum" value="${esc(M.numOriginal)}" oninput="M.numOriginal=this.value" ${M.modo === 'editar' ? 'disabled' : ''} placeholder="Ex.: L-0154"></div>` : ''}
    <div class="field"><label for="gData">${dev ? 'Data de devolução' : 'Data de carregamento'}${M.historico ? ' (original)' : ''}</label><input id="gData" type="date" value="${M.data}" oninput="M.data=this.value"></div>
    <div class="field"><label for="gCli">Cliente</label><select id="gCli" ${M.fatura || M.modo === 'editar' ? 'disabled' : ''} onchange="M.clienteId=this.value;M.obraId='';redesenhar()"><option value="">Seleccione…</option>${S.clientes.map(c => `<option value="${c.id}" ${c.id === M.clienteId ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select></div>
    <div class="field"><label for="gObra">Obra</label><select id="gObra" ${M.fatura || M.modo === 'editar' || !M.clienteId ? 'disabled' : ''} onchange="M.obraId=this.value;if(M.gtipo==='Devolução'&&this.value)trazerSaldo();redesenhar()"><option value="">Seleccione a obra…</option>${M.clienteId ? obrasDe(M.clienteId).map(x => `<option value="${x.id}" ${x.id === M.obraId ? 'selected' : ''}>${esc(x.nome)}${pecasNaObra(x.id) ? ` — ${nf(pecasNaObra(x.id))} peças` : ''}</option>`).join('') : ''}</select></div>
    ${v ? `<div class="field"><label for="gArm">Armazém</label><select id="gArm" ${M.fatura ? 'disabled' : ''} onchange="M.armazemId=this.value">${optArmazens(M.armazemId)}</select></div>` : ''}
    <div class="field"><label for="gMat">Matrícula da viatura</label><input id="gMat" value="${esc(M.matricula)}" oninput="M.matricula=this.value" placeholder="AAA 000 MC"></div>
    <div class="field"><label for="gMot">Motorista</label><input id="gMot" value="${esc(M.motorista)}" oninput="M.motorista=this.value"></div>
    <div class="field"><label for="gApo">Apontador</label><input id="gApo" value="${esc(M.apontador)}" oninput="M.apontador=this.value"></div>
    <div class="field"><label for="gSeg">Segurança</label><input id="gSeg" value="${esc(M.seguranca)}" oninput="M.seguranca=this.value"></div>
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>Artigo</th><th class="n">Quantidade</th>${dev ? '<th class="n">Danificadas</th><th class="n">Perdidas</th>' : ''}<th>Descrição</th>${M.obraId ? '<th class="n">Saldo na obra</th>' : ''}<th></th></tr></thead><tbody>
  ${M.linhas.map((l, i) => { const so = saldo[l.cod] || 0, fica = so - (+l.qtd || 0) - (+l.perd || 0); return `<tr>
    <td>${M.fatura ? `<span class="code">${l.cod}</span> ${esc(artigo(l.cod).desc)}` : `<select id="gl${i}" aria-label="Artigo" onchange="M.linhas[${i}].cod=this.value;redesenhar()">${optArtigos(l.cod)}</select>`}</td>
    <td class="n">${M.fatura ? `<b>${nf(l.qtd)}</b>` : `<input id="gq${i}" type="number" min="0" value="${l.qtd}" aria-label="Quantidade" oninput="M.linhas[${i}].qtd=+this.value">`}</td>
    ${dev ? `<td class="n"><input id="gd${i}" type="number" min="0" value="${l.danif || 0}" aria-label="Danificadas" oninput="M.linhas[${i}].danif=+this.value"></td><td class="n"><input id="gp${i}" type="number" min="0" value="${l.perd || 0}" aria-label="Perdidas" oninput="M.linhas[${i}].perd=+this.value"></td>` : ''}
    <td><input id="gx${i}" value="${esc(l.descricao || '')}" aria-label="Descrição" oninput="M.linhas[${i}].descricao=this.value" placeholder="${dev ? 'Ex.: 3 com ferrugem' : 'Ex.: peças novas'}"></td>
    ${M.obraId ? `<td class="n">${nf(so)}${dev && fica < 0 ? ` <span class="pill p-bad" title="Saldo depois desta devolução">fica ${nf(fica)}</span>` : ''}</td>` : ''}
    <td>${M.fatura ? '' : `<button class="btn sm ghost" onclick="M.linhas.splice(${i},1);redesenhar()">Remover</button>`}</td></tr>`; }).join('')}
  </tbody></table></div>
  ${M.fatura ? '' : `<div class="toolbar"><button class="btn sm" onclick="M.linhas.push({cod:'${S.artigos[0].cod}',qtd:0,danif:0,perd:0,descricao:''});redesenhar()">+ Adicionar artigo</button>${dev && M.obraId ? `<button class="btn sm ghost" onclick="trazerSaldo();redesenhar()">Preencher com o saldo da obra</button>` : ''}</div>`}
  ${acima.length ? `<div class="note bad">A devolução de ${acima.map(l => l.cod).join(', ')} é maior do que o saldo da obra. Pode confirmar: o saldo fica negativo e só entra no armazém o que foi recebido.</div>` : ''}
  <div class="form">
    ${dev ? `<div class="field"><label for="gDan">Valor a cobrar por danos e perdas (MT sem IVA, acordado)</label><input id="gDan" type="number" min="0" value="${M.danos}" oninput="M.danos=+this.value"></div>` : ''}
    <div class="field ${dev ? '' : 'full'}"><label for="gObs">Observações da guia</label><input id="gObs" value="${esc(M.obs)}" oninput="M.obs=this.value"></div>
    ${conf ? `<div class="field full"><label for="gMot2">Motivo da correcção (obrigatório)</label><input id="gMot2" value="${esc(M.motivo)}" oninput="M.motivo=this.value" placeholder="Ex.: contagem revista no armazém"></div>` : ''}
  </div>`;
};
const dadosGuiaModal = () => ({ tipo: M.gtipo, historico: M.historico, numOriginal: M.numOriginal, fatura: M.fatura, obraId: M.obraId, armazemId: M.armazemId, data: M.data,
  matricula: M.matricula, motorista: M.motorista, apontador: M.apontador, seguranca: M.seguranca, obs: M.obs, danos: M.danos, linhas: M.linhas });
function gravarGuiaUI(confirmar) {
  const quem = { por: utilizadorActual().nome, quando: agora() };
  if (!M.obraId) return toast('Escolha o cliente e a obra.');
  if (!M.data) return toast('Indique a data da guia.');
  const g0 = M.num && guia(M.num);
  const g = tentar(() => {
    if (!g0) return criarGuia(dadosGuiaModal(), { confirmar, ...quem });
    if (g0.estado === 'Confirmada') return editarGuia(M.num, dadosGuiaModal(), { motivo: M.motivo, ...quem });
    editarGuia(M.num, dadosGuiaModal(), quem);
    return confirmar ? confirmarGuia(M.num, quem) : g0;
  });
  if (!g) return;
  fecharModal(); salvarERender();
  toast(g.estado === 'Rascunho' ? `Guia ${g.num} guardada em rascunho.` : g0 && g0.estado === 'Confirmada' && !confirmar && g.versoes.length ? `Correcção da guia ${g.num} guardada. Saldos recalculados.` : `Guia ${g.num} confirmada.${g.faturaDanos ? ` Fatura de danos ${g.faturaDanos} emitida.` : ''}`);
  verGuia(g.num);
}
function anularGuiaUI() {
  const motivo = (M.motivo || '').trim();
  modal(`Anular guia ${M.num}`, `<p style="margin:0">A guia deixa de contar nos saldos e no stock. O registo fica guardado, marcado como anulado.</p>
    <div class="field"><label for="anMot">Motivo da anulação</label><input id="anMot" value="${esc(motivo || '')}"></div>`,
    `<button class="btn" onclick="abrirGuia('${M.num}')">Voltar</button><button class="btn danger" onclick="confirmarAnulacao('${M.num}')">Anular guia</button>`);
}
function confirmarAnulacao(num) {
  const g = tentar(() => anularGuia(num, { motivo: $('#anMot').value, por: utilizadorActual().nome, quando: agora() })); if (!g) return;
  fecharModal(); salvarERender(); toast(`Guia ${num} anulada. O registo foi mantido.`);
}

/* ---------- Documento da guia: uma guia por folha ---------- */
function docGuia(g, via) {
  const o = obra(g.obraId), c = cliente(o.clienteId), ent = g.tipo === 'Entrega';
  const peso = r2(g.linhas.reduce((s, l) => s + (l.qtd + (l.perd || 0)) * (artigo(l.cod).peso || 0), 0));
  return `<div class="paper pagina">${cabecalho(ent ? 'Guia de entrega' : 'Guia de devolução', esc(g.num), `${via ? `<div style="margin-top:4px"><span class="via">${via}</span></div>` : ''}${g.historico ? '<div><b>Lançamento histórico (livro)</b></div>' : ''}${g.contrato ? `<div>Contrato ${g.contrato}</div>` : ''}${g.fatura ? `<div>Fatura ${g.fatura}</div>` : ''}`, g.armazemId)}
    ${blocoCliente(c, o)}
    <div class="doc-cols"><div class="doc-box"><b>${ent ? 'Data de carregamento' : 'Data de devolução'}</b>${dt(g.data)} · Peso ${nf(peso)} kg</div>
      <div class="doc-box"><b>Transporte</b>Matrícula ${esc(g.matricula) || '—'} · Motorista ${esc(g.motorista) || '—'}<br>Apontador ${esc(g.apontador) || '—'}${g.seguranca ? ` · Segurança ${esc(g.seguranca)}` : ''}</div></div>
    <table><thead><tr><th>Código</th><th>Artigo</th><th class="n">Quantidade</th>${ent ? '' : '<th class="n">Danificadas</th><th class="n">Perdidas</th>'}<th>Descrição</th></tr></thead><tbody>
    ${g.linhas.map(l => `<tr><td class="code">${l.cod}</td><td>${esc(artigo(l.cod).desc)}</td><td class="n">${nf(l.qtd)}</td>${ent ? '' : `<td class="n">${l.danif || '—'}</td><td class="n">${l.perd || '—'}</td>`}<td>${esc(l.descricao || '')}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="2">Total de peças</td><td class="n">${nf(somaLinhas(g.linhas))}</td>${ent ? '' : '<td></td><td></td>'}<td></td></tr></tfoot></table>
    ${g.obs ? `<div><b>Observações:</b> ${esc(g.obs)}</div>` : ''}
    <div class="sigs"><div>O segurança</div><div>O apontador</div><div>O cliente / recebedor</div></div>
    ${g.estado !== 'Confirmada' ? `<div class="marca-agua">${g.estado.toUpperCase()}</div>` : ''}</div>`;
}
function verGuia(num) {
  const g = guia(num);
  const vers = g.versoes.length ? `<div class="card no-print"><h3>Histórico de alterações</h3><div class="tbl-wrap"><table><thead><tr><th>Versão</th><th>Data</th><th>Por</th><th>Motivo</th><th>Antes</th></tr></thead><tbody>
    ${g.versoes.map(x => `<tr><td>${x.versao}</td><td>${dt(x.quando)} ${hora(x.quando)}</td><td>${esc(x.por)}</td><td>${esc(x.motivo)}</td><td style="font-size:12.5px">${x.antes.linhas ? x.antes.linhas.map(l => `${nf(l.qtd)} × ${l.cod}${l.danif ? ` (${l.danif} danif.)` : ''}${l.perd ? ` (${l.perd} perd.)` : ''}`).join(', ') + (x.antes.data ? ` · ${dt(x.antes.data)}` : '') : esc(x.antes.estado || '')}</td></tr>`).join('')}
    </tbody></table></div></div>` : '';
  window._via = window._via || 'uma';
  modal(`${g.tipo === 'Entrega' ? 'Guia de entrega' : 'Guia de devolução'} ${g.num}`,
    `<div class="toolbar no-print">${pill(g.estado)}${g.historico ? '<span class="pill p-hist">Lançamento histórico</span>' : ''}<span class="muted">Criada por ${esc(g.criadaPor || '—')} a ${dt(g.criadaEm)}${g.confirmadaEm ? ` · confirmada a ${dt(g.confirmadaEm)}` : ''}</span>
      <div class="seg" style="margin-left:auto"><button class="${window._via === 'uma' ? 'on' : ''}" onclick="window._via='uma';verGuia('${num}')">1 via</button><button class="${window._via === 'duas' ? 'on' : ''}" onclick="window._via='duas';verGuia('${num}')">2 vias (uma por folha)</button></div></div>
    <div class="folhas">${window._via === 'duas' ? docGuia(g, 'ORIGINAL — CLIENTE') + docGuia(g, 'DUPLICADO — EMPRESA') : docGuia(g, '')}</div>${vers}`,
    `<button class="btn" onclick="fecharModal()">Fechar</button>${pode('guia') && g.estado !== 'Anulada' ? `<button class="btn" onclick="abrirGuia('${num}')">${g.estado === 'Rascunho' ? 'Editar / confirmar' : 'Corrigir'}</button>` : ''}<button class="btn pri" onclick="imprimir()">Imprimir / guardar PDF</button>`, true);
}

/* =========================================================
   ARMAZÉM — Lista de guias
   ========================================================= */
function guiasFiltradas() {
  const arm = armAtivo(), F = window._fgd || (window._fgd = { tipo: 'Todas', estado: 'Todas', de: '', ate: '' });
  return S.guias.filter(g => (!arm || g.armazemId === arm) && (F.tipo === 'Todas' || g.tipo === F.tipo) && (F.estado === 'Todas' || (F.estado === 'Histórico' ? g.historico : g.estado === F.estado)) && (!F.de || g.data >= F.de) && (!F.ate || g.data <= F.ate))
    .sort((a, b) => b.data.localeCompare(a.data) || b.seq - a.seq);
}
const resumoPecas = g => g.linhas.map(l => `${nf(l.qtd + (l.perd || 0))} × ${l.cod}`).join(', ');
function vGuias() {
  const F = window._fgd || (window._fgd = { tipo: 'Todas', estado: 'Todas', de: '', ate: '' }), v = variosArmazens();
  const gs = guiasFiltradas();
  return `<div class="head"><div><h1>Guias de entrega e devolução</h1><p>Guias em rascunho podem ser editadas à vontade; as confirmadas contam nos saldos e, se forem corrigidas, ficam com o histórico da alteração.</p></div>
    <div class="actions">${pode('guia') ? `<button class="btn" onclick="novaHistorica()">Lançar guia do livro</button><button class="btn" onclick="novaGuia('Entrega')">Nova entrega</button><button class="btn pri" onclick="novaDevolucao()">Registar devolução</button>` : ''}</div></div>
  <div class="card"><div class="toolbar">
    <div class="seg">${['Todas', 'Entrega', 'Devolução'].map(x => `<button class="${F.tipo === x ? 'on' : ''}" onclick="window._fgd.tipo='${x}';render()">${x}</button>`).join('')}</div>
    <select id="gEst" aria-label="Estado" onchange="window._fgd.estado=this.value;render()" style="width:auto">${['Todas', 'Rascunho', 'Confirmada', 'Anulada', 'Histórico'].map(x => `<option ${F.estado === x ? 'selected' : ''} value="${x}">${x === 'Todas' ? 'Todos os estados' : x === 'Histórico' ? 'Lançamentos do livro' : x}</option>`).join('')}</select>
    <label class="muted" for="gDe">De</label><input id="gDe" type="date" value="${F.de}" onchange="window._fgd.de=this.value;render()" style="width:auto">
    <label class="muted" for="gAte">até</label><input id="gAte" type="date" value="${F.ate}" onchange="window._fgd.ate=this.value;render()" style="width:auto">
    <button class="btn sm ghost" onclick="window._fgd={tipo:'Todas',estado:'Todas',de:'',ate:''};render()">Limpar</button>
    <span style="margin-left:auto" class="actions"><button class="btn sm" onclick="imprimirListaGuias()">Imprimir lista</button><button class="btn sm" onclick="imprimirGuiasPaginas()">Imprimir as guias (uma por página)</button></span>
  </div>
  <div class="tbl-wrap"><table><thead><tr><th>N.º</th><th>Tipo</th><th>Estado</th><th>Data</th>${v ? '<th>Armazém</th>' : ''}<th>Cliente</th><th>Obra</th><th>Peças</th><th>Apontador</th><th></th></tr></thead><tbody>
  ${gs.map(g => { const o = obra(g.obraId); return `<tr class="${g.estado === 'Anulada' ? 'linha-anulada' : ''}"><td class="code">${esc(g.num)}${tagHist(g)}</td><td>${pill(g.tipo)}</td><td>${pill(g.estado)}${g.versoes.length ? ` <span class="muted" style="font-size:11.5px">v${g.versoes.length + 1}</span>` : ''}</td><td>${dt(g.data)}</td>${v ? `<td>${armTag(g.armazemId)}</td>` : ''}<td>${esc(nomeCliente(o.clienteId))} ${idCli(o.clienteId)}</td><td><a href="#obra-${o.id}">${esc(o.nome)}</a></td><td style="font-size:12.5px">${resumoPecas(g)}${g.obs ? `<div class="muted">${esc(g.obs)}</div>` : ''}</td><td>${esc(g.apontador)}</td>
    <td class="row-act"><button class="btn sm" onclick="verGuia('${esc(g.num)}')">Ver</button>${pode('guia') && g.estado !== 'Anulada' ? ` <button class="btn sm" onclick="abrirGuia('${esc(g.num)}')">${g.estado === 'Rascunho' ? 'Editar' : 'Corrigir'}</button>` : ''}</td></tr>`; }).join('') || `<tr><td colspan="10" class="empty">Sem guias neste filtro.</td></tr>`}
  </tbody></table></div><p class="muted" style="margin:0;font-size:12.5px">${gs.length} guias · ${gs.filter(g => g.estado === 'Rascunho').length} em rascunho · ${gs.filter(g => g.historico).length} lançadas do livro</p></div>`;
}
function imprimirGuiasPaginas() {
  const gs = guiasFiltradas().filter(g => g.estado !== 'Anulada').slice().reverse();
  if (!gs.length) return toast('Não há guias neste filtro.');
  modal(`Imprimir ${gs.length} guias`, `<p class="muted no-print" style="margin:0">Cada guia sai numa folha própria.</p><div class="folhas">${gs.map(g => docGuia(g, '')).join('')}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir / guardar PDF</button>`, true);
}
function imprimirListaGuias() {
  const F = window._fgd, gs = guiasFiltradas();
  const intervalo = F.de || F.ate ? `${F.de ? dt(F.de) : 'início'} a ${F.ate ? dt(F.ate) : dt(hoje())}` : 'Todas as datas';
  modal('Lista de guias', `<div class="paper">${cabecalho(`Lista de guias${F.tipo !== 'Todas' ? ' de ' + F.tipo.toLowerCase() : ''}`, intervalo, `<div>Emitida em ${dt(hoje())}</div>`, armAtivo())}
    <table><thead><tr><th>N.º</th><th>Data</th><th>Tipo</th><th>Estado</th><th>Cliente</th><th>Obra</th><th>Peças e descrição</th><th>Matrícula</th></tr></thead><tbody>
    ${gs.slice().reverse().map(g => { const o = obra(g.obraId); return `<tr><td class="code">${esc(g.num)}${g.historico ? ' (livro)' : ''}</td><td>${dt(g.data)}</td><td>${g.tipo}</td><td>${g.estado}</td><td>${esc(nomeCliente(o.clienteId))}<br><span style="color:#666">${o.clienteId}</span></td><td>${esc(o.nome)}</td><td>${g.linhas.map(l => `${nf(l.qtd + (l.perd || 0))} × ${l.cod}${l.perd ? ` (${l.perd} perdidas)` : ''}${l.descricao ? ` — ${esc(l.descricao)}` : ''}`).join('<br>')}${g.obs ? `<br><i>${esc(g.obs)}</i>` : ''}</td><td>${esc(g.matricula)}</td></tr>`; }).join('') || '<tr><td colspan="8">Sem guias.</td></tr>'}
    </tbody></table><div style="color:#555">${gs.length} guias.</div></div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   ARMAZÉM — Histórico geral de movimentos (por obra)
   ========================================================= */
function movimentosFiltrados() {
  const F = window._fm || (window._fm = { cli: '', obra: '', cod: '', de: '', ate: '' });
  return motor().mov.filter(m => (!F.cli || obra(m.g.obraId).clienteId === F.cli) && (!F.obra || m.g.obraId === F.obra) && (!F.cod || m.l.cod === F.cod) && (!F.de || m.g.data >= F.de) && (!F.ate || m.g.data <= F.ate));
}
function tabelaMovimentos(ms, impressao) {
  return `<table><thead><tr><th>Data</th><th>Guia</th><th>Tipo</th><th>Cliente</th><th>Obra</th><th>Artigo</th><th class="n">Quantidade</th><th class="n">Saldo</th><th>Descrição</th></tr></thead><tbody>
  ${ms.map(m => { const o = obra(m.g.obraId); return `<tr><td>${dt(m.g.data)}</td><td class="code">${esc(m.g.num)}${impressao ? (m.g.historico ? ' (livro)' : '') : tagHist(m.g)}</td><td>${m.g.tipo}</td><td>${esc(nomeCliente(o.clienteId))}</td><td>${esc(o.nome)}</td><td><span class="code">${m.l.cod}</span> ${esc(artigo(m.l.cod).desc)}</td>
    <td class="n">${m.q > 0 ? '+' : '−'}${nf(Math.abs(m.q))}${m.l.danif ? `<div class="muted" style="font-size:11.5px">${m.l.danif} danif.</div>` : ''}${m.l.perd ? `<div class="muted" style="font-size:11.5px">${m.l.perd} perd.</div>` : ''}</td><td class="n ${m.saldo < 0 ? 'txt-bad' : ''}"><b>${nf(m.saldo)}</b></td><td style="font-size:12.5px">${esc(m.l.descricao || '')}</td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">Sem movimentos neste filtro.</td></tr>'}
  </tbody></table>`;
}
function vMovimentos() {
  const F = window._fm || (window._fm = { cli: '', obra: '', cod: '', de: '', ate: '' });
  const ms = movimentosFiltrados();
  const ent = ms.filter(m => m.q > 0).reduce((s, m) => s + m.q, 0), dev = -ms.filter(m => m.q < 0).reduce((s, m) => s + m.q, 0);
  return `<div class="head"><div><h1>Histórico de movimentos</h1><p>Todas as entregas e devoluções confirmadas, por ordem cronológica. O saldo é o da obra para esse artigo depois de cada movimento.</p></div>
    <div class="actions"><button class="btn" onclick="imprimirMovimentos()">Imprimir</button></div></div>
  <div class="card"><div class="toolbar">
    <select id="mCli" style="width:auto;max-width:260px" aria-label="Cliente" onchange="window._fm.cli=this.value;window._fm.obra='';render()"><option value="">Todos os clientes</option>${S.clientes.map(c => `<option value="${c.id}" ${F.cli === c.id ? 'selected' : ''}>${c.id} — ${esc(c.nome)}</option>`).join('')}</select>
    <select id="mObra" style="width:auto;max-width:260px" aria-label="Obra" onchange="window._fm.obra=this.value;render()"><option value="">Todas as obras</option>${S.obras.filter(o => !F.cli || o.clienteId === F.cli).map(o => `<option value="${o.id}" ${F.obra === o.id ? 'selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>
    <select id="mArt" style="width:auto;max-width:260px" aria-label="Artigo" onchange="window._fm.cod=this.value;render()"><option value="">Todos os artigos</option>${S.artigos.map(a => `<option value="${a.cod}" ${F.cod === a.cod ? 'selected' : ''}>${a.cod} — ${esc(a.desc)}</option>`).join('')}</select>
    <label class="muted" for="mDe">De</label><input id="mDe" type="date" value="${F.de}" onchange="window._fm.de=this.value;render()" style="width:auto">
    <label class="muted" for="mAte">até</label><input id="mAte" type="date" value="${F.ate}" onchange="window._fm.ate=this.value;render()" style="width:auto">
    <button class="btn sm ghost" onclick="window._fm={cli:'',obra:'',cod:'',de:'',ate:''};render()">Limpar</button>
  </div>
  <div class="tbl-wrap">${tabelaMovimentos(ms)}</div>
  <p class="muted" style="margin:0;font-size:12.5px">${ms.length} movimentos · ${nf(ent)} peças entregues · ${nf(dev)} devolvidas ou perdidas</p></div>`;
}
function imprimirMovimentos() {
  const F = window._fm, ms = movimentosFiltrados();
  const filtro = [F.cli && nomeCliente(F.cli), F.obra && obra(F.obra).nome, F.cod && F.cod, (F.de || F.ate) && `${F.de ? dt(F.de) : 'início'} a ${F.ate ? dt(F.ate) : dt(hoje())}`].filter(Boolean).join(' · ') || 'Todos os movimentos';
  modal('Histórico de movimentos', `<div class="paper">${cabecalho('Histórico de movimentos', esc(filtro), `<div>Emitido em ${dt(hoje())}</div>`)}${tabelaMovimentos(ms, true)}</div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}

/* =========================================================
   Stock e preços
   ========================================================= */
function vStock() {
  const arm = armAtivo(), cat = window._cat || 'Todas', v = variosArmazens();
  const cats = [...new Set(S.artigos.map(a => a.cat))];
  const as = S.artigos.filter(a => cat === 'Todas' || a.cat === cat);
  const soma = fn => as.reduce((s, a) => s + fn(a.cod), 0);
  const aj = S.ajustes.filter(x => !arm || x.armazemId === arm).slice().reverse();
  return `<div class="head"><div><h1>Stock e preços</h1><p>O stock é calculado a partir das guias confirmadas: o que sai nas entregas e o que é recebido nas devoluções (material bom e danificado à parte).</p></div>
    <div class="actions"><button class="btn" onclick="imprimirInventarioStock()">Imprimir inventário</button>${pode('artigo') ? `<button class="btn pri" onclick="editarArtigo()">Novo artigo</button>` : ''}</div></div>
  <div class="seg">${['Todas', ...cats].map(c => `<button class="${cat === c ? 'on' : ''}" onclick="window._cat='${c}';render()">${c}</button>`).join('')}</div>
  <div class="card"><h3>Armazém ${esc(nomeArm(arm || S.armazens[0].id))}</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th><th>Descrição</th><th>Unid.</th><th class="n">Preço / semana</th><th class="n">Peso</th><th class="n">Bom no armazém</th><th class="n">Danificado</th><th class="n">Em obras</th><th class="n">Reservado</th><th class="n">Disponível</th><th class="n">Total</th>${pode('artigo') ? '<th></th>' : ''}</tr></thead><tbody>
    ${as.map(a => { const d = disponivel(arm, a.cod), t = stockTotal(arm, a.cod); return `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td><td>${esc(a.unid || 'un')}</td><td class="n">${mt(a.precoSemana)}</td><td class="n">${nf(a.peso)} kg</td><td class="n">${nf(noArmazem(arm, a.cod))}</td><td class="n">${danificado(arm, a.cod) ? `<span class="txt-bad">${nf(danificado(arm, a.cod))}</span>` : '—'}</td><td class="n">${nf(alugado(arm, a.cod))}</td><td class="n">${nf(reservado(arm, a.cod)) || '—'}</td><td class="n"><b>${nf(d)}</b> ${t && d < t * 0.2 ? '<span class="pill p-bad">baixo</span>' : ''}</td><td class="n">${nf(t)}</td>
      ${pode('artigo') ? `<td class="row-act"><button class="btn sm" onclick="editarArtigo('${a.cod}')">Editar</button> <button class="btn sm" onclick="abrirAjuste('${a.cod}')">Acertar stock</button></td>` : ''}</tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="5">Totais</td><td class="n">${nf(soma(c => noArmazem(arm, c)))}</td><td class="n">${nf(soma(c => danificado(arm, c)))}</td><td class="n">${nf(soma(c => alugado(arm, c)))}</td><td class="n">${nf(soma(c => reservado(arm, c)))}</td><td class="n">${nf(soma(c => disponivel(arm, c)))}</td><td class="n">${nf(soma(c => stockTotal(arm, c)))}</td>${pode('artigo') ? '<td></td>' : ''}</tr></tfoot></table></div>
    <p class="muted" style="margin:0;font-size:12.5px"><b>Danificado</b>: devolvido com defeito, fora do material para alugar. <b>Reservado</b>: já pago, à espera de levantamento. As peças perdidas não voltam ao stock. ${pode('artigo') ? '' : 'Só o administrador altera preços.'}</p></div>
  ${v ? `<div class="card"><h3>Total de cada artigo em cada armazém</h3><div class="tbl-wrap"><table><thead><tr><th>Código</th>${S.armazens.map(x => `<th class="n">${esc(x.nome)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${as.map(a => `<tr><td class="code">${a.cod}</td>${S.armazens.map(x => `<td class="n">${nf(stockTotal(x.id, a.cod))}</td>`).join('')}<td class="n"><b>${nf(stockTotal(null, a.cod))}</b></td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${aj.length ? `<div class="card"><h3>Acertos de stock</h3><div class="tbl-wrap"><table><thead><tr><th>Data</th><th>Artigo</th><th class="n">Bom</th><th class="n">Danificado</th><th>Motivo</th><th>Por</th></tr></thead><tbody>
    ${aj.map(x => `<tr><td>${dt(x.quando)}</td><td class="code">${x.cod}</td><td class="n">${x.bom ? (x.bom > 0 ? '+' : '') + nf(x.bom) : '—'}</td><td class="n">${x.danif ? (x.danif > 0 ? '+' : '') + nf(x.danif) : '—'}</td><td>${esc(x.motivo)}</td><td>${esc(x.por)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
}
function imprimirInventarioStock() {
  const arm = armAtivo(), as = S.artigos;
  modal('Inventário do armazém', `<div class="paper">${cabecalho('Inventário', `Armazém ${esc(nomeArm(arm || S.armazens[0].id))}`, `<div>Em ${dt(hoje())} ${hora(agora())}</div>`, arm)}
    <table><thead><tr><th>Código</th><th>Descrição</th><th>Medida</th><th>Unid.</th><th class="n">Bom</th><th class="n">Danificado</th><th class="n">Em obras</th><th class="n">Total</th><th class="n">Contagem</th></tr></thead><tbody>
    ${as.map(a => `<tr><td class="code">${a.cod}</td><td>${esc(a.desc)}</td><td>${esc(a.medida)}</td><td>${esc(a.unid || 'un')}</td><td class="n">${nf(noArmazem(arm, a.cod))}</td><td class="n">${nf(danificado(arm, a.cod))}</td><td class="n">${nf(alugado(arm, a.cod))}</td><td class="n"><b>${nf(stockTotal(arm, a.cod))}</b></td><td class="n">______</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="4">Totais</td><td class="n">${nf(as.reduce((s, a) => s + noArmazem(arm, a.cod), 0))}</td><td class="n">${nf(as.reduce((s, a) => s + danificado(arm, a.cod), 0))}</td><td class="n">${nf(as.reduce((s, a) => s + alugado(arm, a.cod), 0))}</td><td class="n">${nf(as.reduce((s, a) => s + stockTotal(arm, a.cod), 0))}</td><td></td></tr></tfoot></table>
    <div style="color:#555">A coluna "Contagem" é para a conferência física. "Em obras" é o saldo das obras calculado a partir das guias confirmadas.</div>
    <div class="sigs"><div>Contado por</div><div>Conferido por</div><div>Data</div></div></div>`,
    `<button class="btn" onclick="fecharModal()">Fechar</button><button class="btn pri" onclick="imprimir()">Imprimir</button>`, true);
}
function abrirAjuste(cod) {
  M = { tipo: 'aj', cod, armazemId: armPadrao(), bom: 0, danif: 0, motivo: '' };
  modal(`Acertar stock — ${cod}`, '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarAjuste()">Registar acerto</button>`);
  redesenhar();
}
CORPOS.aj = () => `<p style="margin:0">${esc(artigo(M.cod).desc)} · bom no armazém <b>${nf(noArmazem(M.armazemId, M.cod))}</b> · danificado <b>${nf(danificado(M.armazemId, M.cod))}</b></p>
  <div class="form">
    <div class="field"><label for="ajB">Material bom (+ entra, − sai)</label><input id="ajB" type="number" value="${M.bom}" oninput="M.bom=+this.value"></div>
    <div class="field"><label for="ajD">Material danificado (+ entra, − sai)</label><input id="ajD" type="number" value="${M.danif}" oninput="M.danif=+this.value"></div>
    <div class="field full"><label for="ajM">Motivo</label><input id="ajM" value="${esc(M.motivo)}" oninput="M.motivo=this.value" placeholder="Ex.: 3 reparadas (bom +3, danificado −3), contagem física, abate"></div>
  </div><div class="note">Para peças reparadas: bom +N e danificado −N. O acerto fica registado com o motivo e o nome de quem o fez.</div>`;
function gravarAjuste() {
  if (tentar(() => ajustarStock(M.armazemId, M.cod, { bom: M.bom, danif: M.danif, motivo: M.motivo, por: utilizadorActual().nome, quando: agora() })) === null) return;
  fecharModal(); salvarERender(); toast('Acerto registado.');
}
function editarArtigo(cod) {
  if (!pode('artigo')) return toast('Só o administrador pode alterar artigos e preços.');
  const a = cod ? artigo(cod) : null;
  M = { tipo: 'art', orig: cod || null, a: a ? { ...a } : { cod: '', cat: 'Prumo', medida: '', unid: 'pç', desc: '', precoSemana: 0, peso: 0 }, inicial: 0 };
  modal(a ? `Editar ${cod}` : 'Novo artigo', '', `<button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn pri" onclick="gravarArtigo()">Gravar</button>`);
  redesenhar();
}
CORPOS.art = () => {
  const a = M.a, cats = [...new Set(S.artigos.map(x => x.cat))];
  return `<div class="form">
    <div class="field"><label for="aC">Código</label><input id="aC" value="${esc(a.cod)}" oninput="M.a.cod=this.value.toUpperCase()" ${M.orig ? 'disabled' : ''} placeholder="Ex.: PR-300"></div>
    <div class="field"><label for="aK">Categoria</label><input id="aK" list="cats" value="${esc(a.cat)}" oninput="M.a.cat=this.value"><datalist id="cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="field"><label for="aMd">Medida</label><input id="aMd" value="${esc(a.medida)}" oninput="M.a.medida=this.value" placeholder="Ex.: 3,00 m"></div>
    <div class="field"><label for="aU">Unidade</label><input id="aU" value="${esc(a.unid || '')}" oninput="M.a.unid=this.value" placeholder="pç, un, m²"></div>
    <div class="field"><label for="aW">Peso por unidade (kg)</label><input id="aW" type="number" min="0" step="0.1" value="${a.peso}" oninput="M.a.peso=+this.value"></div>
    <div class="field"><label for="aP">Tarifa de aluguer por semana (MT, sem IVA)</label><input id="aP" type="number" min="0" step="0.5" value="${a.precoSemana}" oninput="M.a.precoSemana=+this.value"></div>
    <div class="field full"><label for="aD">Descrição</label><input id="aD" value="${esc(a.desc)}" oninput="M.a.desc=this.value"></div>
    ${M.orig ? '' : `<div class="field"><label for="aI">Quantidade inicial em armazém (bom)</label><input id="aI" type="number" min="0" value="${M.inicial}" oninput="M.inicial=+this.value"></div>`}
  </div>
  ${M.orig ? '<div class="note">Uma tarifa nova vale para as novas cotações e guias. O material já levantado mantém a tarifa com que saiu. Para mudar quantidades use "Acertar stock".</div>' : ''}`;
};
function gravarArtigo() {
  const a = M.a;
  if (!pode('artigo')) return toast('Só o administrador pode alterar artigos e preços.');
  if (!a.cod || !a.desc || !a.cat) return toast('Preencha código, categoria e descrição.');
  if (!(a.precoSemana > 0)) return toast('Indique a tarifa por semana.');
  if (M.orig) Object.assign(artigo(M.orig), a);
  else {
    if (artigo(a.cod)) return toast('Já existe um artigo com esse código.');
    S.artigos.push(a);
    S.armazens.forEach(x => { S.stockInicial[x.id] = S.stockInicial[x.id] || {}; S.stockInicial[x.id][a.cod] = x.id === armPadrao() ? M.inicial : 0; });
  }
  mudou(); fecharModal(); salvarERender(); toast('Artigo gravado.');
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
  S.stockInicial[id] = Object.fromEntries(S.artigos.map(a => [a.cod, 0]));
  mudou(); fecharModal(); salvarERender(); toast('Armazém criado.');
}

/* =========================================================
   Configurações
   ========================================================= */
function vConfig() {
  const e = S.empresa, cf = S.config, v = variosArmazens();
  const campo = (id, rot, val, onchange, extra = '') => `<div class="field ${extra}"><label for="${id}">${rot}</label><input id="${id}" value="${esc(val)}" onchange="${onchange};guardar();toast('Gravado.')"></div>`;
  return `<div class="head"><div><h1>Configurações</h1><p>Dados da empresa, ciclo de faturação, armazéns e utilizadores.</p></div></div>
  <div class="grid g2">
    <div class="card"><h3>Empresa</h3><div class="form">
      <div class="field full"><label for="eN">Nome</label><input id="eN" value="${esc(e.nome)}" onchange="S.empresa.nome=this.value;salvarERender()"></div>
      ${campo('eU', 'NUIT', e.nuit, 'S.empresa.nuit=this.value')}
      ${campo('eC', 'Contactos', e.contactos, 'S.empresa.contactos=this.value')}
      ${campo('eM', 'Sede', e.morada, 'S.empresa.morada=this.value', 'full')}
    </div>
    <h3>Conta bancária (nas faturas e proformas)</h3><div class="form">
      ${campo('bB', 'Banco', e.banco, 'S.empresa.banco=this.value')}
      ${campo('bT', 'Titular', e.titular, 'S.empresa.titular=this.value')}
      ${campo('bC', 'N.º da conta', e.conta, 'S.empresa.conta=this.value')}
      ${campo('bN', 'NIB', e.nib, 'S.empresa.nib=this.value')}
    </div></div>
    <div class="card"><h3>Faturação</h3><div class="form">
      <div class="field full"><label for="cCiclo">Ciclo de faturação</label><select id="cCiclo" onchange="S.config.ciclo=this.value;window._per=null;window._rel=null;salvarERender();toast('Ciclo alterado. As obras continuam a ser faturadas a partir do último dia já faturado.')">${Object.entries(CICLOS).map(([k, t]) => `<option value="${k}" ${cf.ciclo === k ? 'selected' : ''}>${t}${k === 'mes' ? ' — padrão' : ''}</option>`).join('')}</select></div>
      <div class="field"><label for="cIva">IVA (%)</label><input id="cIva" type="number" min="0" max="100" value="${cf.iva}" onchange="S.config.iva=+this.value;guardar();toast('Gravado.')"></div>
      <div class="field"><label for="cKg">Transporte pelo peso (MT por kg)</label><input id="cKg" type="number" min="0" step="0.1" value="${cf.taxaKg}" onchange="S.config.taxaKg=+this.value;guardar();toast('Gravado.')"></div>
      <div class="field"><label for="cSem">Semanas por omissão na cotação</label><input id="cSem" type="number" min="1" value="${cf.semanasPadrao}" onchange="S.config.semanasPadrao=+this.value;guardar();toast('Gravado.')"></div>
    </div>
    <label class="check"><input type="checkbox" id="cAuto" ${cf.autoProcessar ? 'checked' : ''} onchange="S.config.autoProcessar=this.checked;guardar();toast(this.checked?'Processamento automático ligado.':'Processamento automático desligado.')"> Faturar automaticamente as obras no fim de cada período</label>
    <div class="note"><b>Pontos a confirmar com o cliente:</b> IVA de 16%; desconto por peça (em %); peso na fórmula do preço (hoje: transporte por kg); só o administrador altera tarifas. Estão aplicados no protótipo, mas dependem de confirmação.</div>
    <h3>Armazéns</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Morada</th><th class="n">Peças</th></tr></thead><tbody>
    ${S.armazens.map((a, i) => `<tr><td><input aria-label="Nome do armazém" value="${esc(a.nome)}" onchange="S.armazens[${i}].nome=this.value;salvarERender()" style="max-width:180px"></td><td style="font-size:12.5px">${esc(a.local)}</td><td class="n">${nf(S.artigos.reduce((s, x) => s + stockTotal(a.id, x.cod), 0))}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="actions"><button class="btn" onclick="novoArmazem()">Novo armazém</button><a class="btn ghost" href="#stock">Gerir stock e preços</a></div>
    <h3>Dados de demonstração</h3>
    <div><button class="btn danger" onclick="repor()">Repor dados de exemplo</button></div>
    </div>
  </div>
  <div class="card"><div class="head"><div><h3>Utilizadores</h3><p>Todos os utilizadores podem registar e editar clientes. Só o administrador altera tarifas.</p></div>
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
        `<b>No fim de cada período</b> (${esc(CICLOS[S.config.ciclo].toLowerCase())}): uma fatura por obra, pelos dias de aluguer.`],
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
        'Em cada artigo pode dar um <b>desconto</b> em %. O <b>peso</b> das peças entra no preço como custo de transporte. Ao total soma-se o <b>IVA de 16%</b>.',
        '<b>Editar</b>: a cotação pode ser alterada até ao pagamento.',
        '<b>Aprovar</b>: o interessado passa a cliente (com ID) e escolhe-se a obra. <b>Registar pagamento</b>: a cotação passa a fatura e o cliente recebe a senha.'],
      dica: 'Os preços dos artigos só podem ser alterados pelo administrador. O balcão dá descontos na cotação.' },
    { rota: 'clientes', alvos: ['.main .card'], titulo: 'Clientes e obras',
      texto: 'Cada cliente tem um <b>ID</b> (por exemplo CL-0001). Qualquer utilizador pode registar e editar clientes.',
      itens: ['<b>Nova cotação</b> no cartão do cliente: a cotação fica logo ligada ao cliente e às suas obras, e daí à fatura.', '<b>Editar</b>: se mudar o nome, o nome antigo fica no histórico.', 'Toque numa obra para ver o mapa de movimentos, o material no local e as faturas.'] },
    obraEx && { rota: 'obra-' + obraEx.id, alvos: ['.tabs'], titulo: 'Página da obra',
      texto: `Exemplo: ${esc(obraEx.nome)}.`,
      itens: ['<b>Mapa de movimentos</b>: entregas e devoluções com o saldo acumulado.', '<b>Inventário actual</b>: o que está na obra e até que dia está pago.', 'O mapa e o inventário podem ser impressos.'] },
    { rota: 'faturas', alvos: ['.main .card'], titulo: 'Balcão: Faturas',
      texto: 'Todas as faturas, com IVA, e o estado do pagamento de cada uma.',
      itens: ['<b>Aluguer</b>: emitida no pagamento da cotação. <b>Mensal</b>: uma por obra no fim do período, ou individual. <b>Danos e perdas</b>: emitida na devolução.', 'Cada fatura mostra o <b>período cobrado</b>. As faturas por pagar têm o botão <b>Registar pagamento</b>.', 'Filtre por cliente, obra, período e pagamento.'] },
    { rota: 'periodo', alvos: ['#perCard'], titulo: 'Balcão: Faturação mensal',
      texto: `Ciclo actual: ${esc(CICLOS[S.config.ciclo].toLowerCase())}. O administrador pode mudar para 26 a 25.`,
      itens: ['No fim do período, <b>Processar período</b> emite uma fatura por obra: artigo, quantidade e dias em obra, com entregas e devoluções parciais.', 'Cada obra guarda a data até onde já foi faturada, por isso nunca sai uma segunda fatura para a mesma obra e período.', '<b>Emitir só esta</b> ou <b>Fatura individual</b>: para faturar uma obra à parte, por exemplo quando devolve tudo a meio do mês.'] },
    { rota: 'relatorios', alvos: ['.main .grid.g2'], titulo: 'Balcão: Relatórios',
      texto: 'Quanto foi faturado em cada período de faturação, a quem e em que obras.',
      itens: ['Toque num período ou escolha as datas.', 'Os totais mostram o valor sem IVA, o IVA e o total.'] },
    { rota: 'fila', alvos: ['.main .card'], titulo: 'Armazém: Fila de levantamento',
      texto: 'Os clientes que já pagaram aparecem aqui, por ordem de pagamento, com a senha.',
      itens: ['O cliente chega com a <b>proforma</b> ou o <b>talão</b>: escreva o número para o encontrar. Se ainda não pagou, o sistema avisa.',
        '<b>Chamar cliente</b>: o nome aparece no ecrã de chamada e é dito em voz alta.',
        '<b>Entregar material</b>: confira as peças, escreva a descrição de cada uma se precisar, preencha viatura, motorista e apontador. Sai a guia em duas vias.'],
      dica: p === 'apontador' ? 'Esta é a sua tela principal.' : '' },
    { rota: 'chamada', alvos: ['.ecra-actual'], titulo: 'Armazém: Ecrã de chamada',
      texto: 'Para pôr num televisor na zona de espera. Mostra a senha e o nome de quem está a ser chamado.',
      itens: ['Em baixo: as últimas chamadas e quem está em espera.', 'O botão <b>Ecrã inteiro</b> esconde o resto do sistema.'] },
    { rota: 'guias', alvos: ['.main .head .actions'], titulo: 'Armazém: Guias e devoluções',
      texto: 'Todas as guias de entrega e devolução, com o estado de cada uma.',
      itens: ['<b>Rascunho</b>: pode ser editada à vontade e ainda não conta. <b>Confirmada</b>: conta nos saldos e no stock. Se for corrigida, fica guardada a versão anterior e o motivo.',
        '<b>Registar devolução</b>: pode devolver mais do que está na obra; o saldo fica negativo e só entra no armazém o que foi recebido, com o material danificado à parte.',
        '<b>Lançar guia do livro</b>: para passar guias antigas, com o número e a data originais.',
        'Cada guia imprime-se numa folha própria; o conjunto também sai uma guia por página.'] },
    { rota: 'movimentos', alvos: ['.main .card'], titulo: 'Histórico de movimentos',
      texto: 'Todas as entregas e devoluções confirmadas, por ordem de data, com o saldo da obra depois de cada movimento.',
      itens: ['Filtre por cliente, obra, artigo e período, e imprima.', 'Os saldos negativos aparecem a vermelho.'] },
    { rota: 'stock', alvos: ['.main .card'], titulo: 'Stock e preços',
      texto: 'O material do armazém, calculado a partir das guias, com a tarifa por semana, a unidade e o peso de cada artigo.',
      itens: ['<b>Bom</b> e <b>Danificado</b> separados. <b>Em obras</b>: alugado. <b>Reservado</b>: pago, à espera de levantamento. <b>Disponível</b>: o que ainda se pode alugar.', '<b>Imprimir inventário</b>: lista de artigos, códigos, descrições e saldos, com espaço para a contagem.'],
      dica: p === 'admin' ? 'Só o administrador cria artigos e altera preços, pesos e quantidades.' : 'Pode consultar, mas só o administrador altera preços.' },
    { rota: 'config', alvos: ['.main .grid.g2'], titulo: 'Configurações',
      texto: 'Dados da empresa, conta bancária, ciclo de faturação, IVA, custo por peso, processamento automático e utilizadores.',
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
