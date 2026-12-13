import { supabase } from './supabaseClient';
import { MENSAGEM_SEM_PERMISSAO, ehIndisponivel, ehRecusaDePermissao } from './errosBanco';
import { buscarTodasAsLinhas } from './paginacao';
import { type ConfiguracoesLojaIsolada, diaLocalDaData, modalidadeDaForma } from './api';
import { type CondicaoAparelho, nomeAparelho } from './vitrine';
import type { OrdemServico, PagamentoOS } from '../types';
import { type MovimentoRetorno, type RetornoVitrine, listarRetornosSeDisponivel, lucroMovimento, movimentosRetorno } from './retornosVitrine';

// ==========================================
// Venda de aparelhos (migração 20261208150000_vitrine_vendas.sql).
// Uma venda tem um ou mais aparelhos, um pagamento (que pode ser dividido em formas) e um documento:
// termo de garantia ou recibo. Aparelho recebido na troca entra no estoque escondido, marcado "Revisar".
// Gravar e cancelar só pelas funções do banco.
// ==========================================

const BUCKET = 'fotos-vitrine';

export type DocumentoVenda = 'GARANTIA' | 'RECIBO';
export type StatusVenda = 'CONCLUIDA' | 'CANCELADA';

export const ROTULO_DOCUMENTO: Record<DocumentoVenda, string> = { GARANTIA: 'Termo de garantia', RECIBO: 'Recibo' };

export interface PagamentoVenda {
  forma: string;
  valor: number;
  parcelas: number;
  taxa_percentual: number;
  valor_taxa: number;
  valor_liquido: number;
  /** Taxa da maquininha paga pelo cliente por cima do valor (a loja recebe o valor cheio). */
  taxa_repassada: number;
  maquininha: string | null;
}

export interface CustoExtraVenda {
  descricao: string;
  valor: number;
}

export interface ItemVenda {
  id_item: string;
  id_venda: string;
  id_unidade: string | null;
  id_anuncio: string | null;
  marca: string | null;
  modelo: string;
  armazenamento: string | null;
  cor: string | null;
  condicao: CondicaoAparelho;
  imei: string | null;
  bateria: number | null;
  valor: number;
  /** null para quem não tem acesso financeiro. */
  custo: number | null;
  garantia_dias: number;
  garantia_fabricante: boolean;
  garantia_ate: string | null;
  /** Defeito informado no anúncio (aparelho que voltou de garantia): sai no termo. */
  defeito: string | null;
}

export interface TrocaVenda {
  id_troca: string;
  id_venda: string;
  id_unidade: string | null;
  id_anuncio: string | null;
  marca: string | null;
  modelo: string;
  armazenamento: string | null;
  cor: string | null;
  condicao: CondicaoAparelho;
  imei: string | null;
  bateria: number | null;
  valor_abatido: number;
}

export interface VendaVitrine {
  id_venda: string;
  numero: number;
  id_loja: string | null;
  loja_nome: string | null;
  id_cliente: string | null;
  cliente_nome: string;
  cliente_whatsapp: string | null;
  cliente_documento: string | null;
  lojista: boolean;
  id_vendedor: string | null;
  vendedor_nome: string | null;
  data_venda: string;
  retroativa: boolean;
  subtotal: number;
  desconto: number;
  /** Subtotal − desconto: o que entra no faturamento. */
  valor_venda: number;
  valor_troca: number;
  /** Troca maior que a venda: quanto a loja pagou ao cliente. */
  diferenca_cliente: number;
  forma_diferenca: string | null;
  pagamentos: PagamentoVenda[];
  forma_pagamento: string | null;
  valor_taxas: number;
  valor_liquido: number;
  /** null para quem não tem acesso financeiro. */
  custo_aparelhos: number | null;
  custos_extras: CustoExtraVenda[];
  valor_custos_extras: number | null;
  documento: DocumentoVenda;
  observacoes: string | null;
  status: StatusVenda;
  criado_em: string;
  criado_por: string | null;
  cancelada_em: string | null;
  cancelada_por: string | null;
  motivo_cancelamento: string | null;
  /** Última edição (só administrador ou com liberação). */
  editada_em: string | null;
  editada_por: string | null;
  edicoes: number;
  itens: ItemVenda[];
  trocas: TrocaVenda[];
  /** Retornos em garantia dos aparelhos desta venda (inclusive os cancelados). */
  retornos: RetornoVitrine[];
}

export const MENSAGEM_MIGRACAO_VENDAS =
  'A venda de aparelhos ainda não foi ativada no banco. Execute a migração supabase/migrations/20261208150000_vitrine_vendas.sql no SQL Editor do Supabase.';

const objetoAusente = (error: any) =>
  ['PGRST202', '42883', 'PGRST205', '42P01', '42703', 'PGRST204'].includes(error?.code);

export class VendasAusenteError extends Error {
  constructor() {
    super(MENSAGEM_MIGRACAO_VENDAS);
    this.name = 'VendasAusenteError';
  }
}

function tratarErro(error: any, padrao: string): never {
  if (objetoAusente(error)) throw new VendasAusenteError();
  if (ehRecusaDePermissao(error) && !/assinatura|administrador/i.test(error?.message || '')) throw new Error(MENSAGEM_SEM_PERMISSAO);
  throw new Error(error?.message || padrao);
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOuNulo = (v: unknown) => (v === null || v === undefined ? null : num(v));
const arred = (v: number) => Math.round(v * 100) / 100;

// ------------------------------------------
// Leitura
// ------------------------------------------

/** Todas as vendas da conta (com itens e trocas), da mais recente para a mais antiga. */
export async function listarVendas(): Promise<VendaVitrine[]> {
  const [vendas, itens, trocas, retornos] = await Promise.all([
    buscarTodasAsLinhas<any>((de, ate) =>
      supabase
        .from('vitrine_vendas_lista')
        .select('*')
        .order('data_venda', { ascending: false })
        .order('numero', { ascending: false })
        .range(de, ate)
    ),
    buscarTodasAsLinhas<any>((de, ate) => supabase.from('vitrine_venda_itens_lista').select('*').order('id_item').range(de, ate)),
    buscarTodasAsLinhas<any>((de, ate) => supabase.from('vitrine_venda_trocas_lista').select('*').order('id_troca').range(de, ate)),
    // Sem a migração dos retornos, a venda funciona igual
    listarRetornosSeDisponivel(),
  ]);
  const erro = vendas.error || itens.error || trocas.error;
  if (erro) tratarErro(erro, 'Não foi possível carregar as vendas.');

  const itensPorVenda = new Map<string, ItemVenda[]>();
  for (const i of itens.data) {
    const lista = itensPorVenda.get(i.id_venda) || [];
    lista.push({ ...i, valor: num(i.valor), custo: numOuNulo(i.custo), bateria: numOuNulo(i.bateria), garantia_dias: num(i.garantia_dias) });
    itensPorVenda.set(i.id_venda, lista);
  }
  const trocasPorVenda = new Map<string, TrocaVenda[]>();
  for (const t of trocas.data) {
    const lista = trocasPorVenda.get(t.id_venda) || [];
    lista.push({ ...t, valor_abatido: num(t.valor_abatido), bateria: numOuNulo(t.bateria) });
    trocasPorVenda.set(t.id_venda, lista);
  }
  const retornosPorVenda = new Map<string, RetornoVitrine[]>();
  for (const r of retornos) {
    if (!r.id_venda) continue;
    retornosPorVenda.set(r.id_venda, [...(retornosPorVenda.get(r.id_venda) || []), r]);
  }

  return vendas.data.map((v) => ({
    ...v,
    numero: num(v.numero),
    edicoes: num(v.edicoes),
    subtotal: num(v.subtotal),
    desconto: num(v.desconto),
    valor_venda: num(v.valor_venda),
    valor_troca: num(v.valor_troca),
    diferenca_cliente: num(v.diferenca_cliente),
    valor_taxas: num(v.valor_taxas),
    valor_liquido: num(v.valor_liquido),
    custo_aparelhos: numOuNulo(v.custo_aparelhos),
    valor_custos_extras: numOuNulo(v.valor_custos_extras),
    pagamentos: (Array.isArray(v.pagamentos) ? v.pagamentos : []).map((p: any) => ({
      forma: String(p.forma || ''),
      valor: num(p.valor),
      parcelas: num(p.parcelas) || 1,
      taxa_percentual: num(p.taxa_percentual),
      valor_taxa: num(p.valor_taxa),
      valor_liquido: num(p.valor_liquido),
      taxa_repassada: num(p.taxa_repassada),
      maquininha: p.maquininha || null,
    })),
    custos_extras: (Array.isArray(v.custos_extras) ? v.custos_extras : []).map((c: any) => ({
      descricao: String(c.descricao || ''),
      valor: num(c.valor),
    })),
    itens: itensPorVenda.get(v.id_venda) || [],
    trocas: trocasPorVenda.get(v.id_venda) || [],
    retornos: retornosPorVenda.get(v.id_venda) || [],
  }));
}

/** Vendas para Painel, Relatórios e Comissões: sem a migração ou sem acesso, lista vazia. */
export async function listarVendasSeDisponivel(): Promise<VendaVitrine[]> {
  try {
    return await listarVendas();
  } catch (e) {
    if (e instanceof VendasAusenteError || ehIndisponivel(e)) return [];
    throw e;
  }
}

// ------------------------------------------
// Registrar e cancelar
// ------------------------------------------

export interface NovaVenda {
  id_loja: string | null;
  id_cliente: string;
  lojista: boolean;
  id_vendedor: string | null;
  /** AAAA-MM-DD; data passada só com liberação de administrador. */
  data_venda: string;
  desconto: number;
  documento: DocumentoVenda;
  observacoes: string;
  forma_diferenca: string;
  pagamentos: {
    forma: string;
    valor: number;
    parcelas: number;
    taxa_percentual: number;
    valor_taxa: number;
    taxa_repassada: number;
    maquininha: string | null;
  }[];
  custos_extras: CustoExtraVenda[];
}

export interface NovoItemVenda {
  id_unidade: string;
  valor: number;
  garantia_dias: number;
  garantia_fabricante: boolean;
  /** Custo corrigido na venda (só para quem vê custos; sem a chave, vale o custo do estoque). */
  custo?: number;
  /** Fornecedor corrigido na venda (vazio = sem fornecedor). */
  id_fornecedor?: string | null;
}

export interface NovaTroca {
  /** Troca já registrada nesta venda (na edição). */
  id_troca?: string;
  marca: string;
  modelo: string;
  armazenamento: string;
  cor: string;
  condicao: CondicaoAparelho;
  imei: string;
  bateria: number | null;
  valor_abatido: number;
}

export async function registrarVenda(
  dados: NovaVenda,
  itens: NovoItemVenda[],
  trocas: NovaTroca[]
): Promise<{ id_venda: string; numero: number }> {
  const { data, error } = await supabase.rpc('registrar_venda_vitrine', { p_dados: dados, p_itens: itens, p_trocas: trocas });
  if (error) tratarErro(error, 'Não foi possível registrar a venda.');
  return { id_venda: String(data?.id_venda), numero: num(data?.numero) };
}

/**
 * Edita a venda (só administrador ou com liberação). Aparelho que sai da venda volta ao estoque; troca que sai
 * volta ao cliente (as fotos do anúncio dela são apagadas).
 */
export async function editarVenda(
  idVenda: string,
  dados: NovaVenda,
  itens: NovoItemVenda[],
  trocas: NovaTroca[]
): Promise<{ id_venda: string; numero: number }> {
  const { data, error } = await supabase.rpc('editar_venda_vitrine', {
    p_id_venda: idVenda,
    p_dados: dados,
    p_itens: itens,
    p_trocas: trocas,
  });
  if (error) tratarErro(error, 'Não foi possível salvar a venda.');
  const caminhos = (Array.isArray(data?.fotos) ? data.fotos : []).filter(Boolean) as string[];
  if (caminhos.length) await supabase.storage.from(BUCKET).remove(caminhos).then(undefined, () => undefined);
  return { id_venda: String(data?.id_venda), numero: num(data?.numero) };
}

/** Cancela a venda (só administrador ou com liberação). Os aparelhos voltam ao estoque. */
export async function cancelarVenda(idVenda: string, motivo: string): Promise<void> {
  const { data, error } = await supabase.rpc('cancelar_venda_vitrine', { p_id_venda: idVenda, p_motivo: motivo });
  if (error) tratarErro(error, 'Não foi possível cancelar a venda.');
  // Fotos dos aparelhos da troca, que saíram do estoque junto com a venda
  const caminhos = (Array.isArray(data) ? data : []).filter(Boolean) as string[];
  if (caminhos.length) await supabase.storage.from(BUCKET).remove(caminhos).then(undefined, () => undefined);
}

// ------------------------------------------
// Garantia
// ------------------------------------------

/** Garantia padrão de um aparelho, pelas Configurações › Vitrine. */
export function garantiaPadrao(
  condicao: CondicaoAparelho,
  lojista: boolean,
  cfg: Pick<
    ConfiguracoesLojaIsolada,
    'garantiaSeminovoClienteDias' | 'garantiaSeminovoLojistaDias' | 'garantiaLacradoFabricante' | 'garantiaLacradoDias'
  >
): { dias: number; fabricante: boolean } {
  if (condicao === 'LACRADO') {
    return cfg.garantiaLacradoFabricante ? { dias: 0, fabricante: true } : { dias: cfg.garantiaLacradoDias, fabricante: false };
  }
  return { dias: lojista ? cfg.garantiaSeminovoLojistaDias : cfg.garantiaSeminovoClienteDias, fabricante: false };
}

export function textoGarantiaItem(i: Pick<ItemVenda, 'garantia_dias' | 'garantia_fabricante' | 'garantia_ate'>): string {
  if (i.garantia_fabricante) return 'Garantia do fabricante';
  if (!i.garantia_dias) return 'Sem garantia da loja';
  const ate = i.garantia_ate ? ` (até ${new Date(`${i.garantia_ate}T12:00:00`).toLocaleDateString('pt-BR')})` : '';
  return `${i.garantia_dias} dias${ate}`;
}

// ------------------------------------------
// Financeiro
// ------------------------------------------

/** Custo da venda: aparelhos + brindes e custos extras (0 para quem não vê custos). */
export const custoTotalVenda = (v: VendaVitrine) => num(v.custo_aparelhos) + num(v.valor_custos_extras);

/** Lucro: líquido (venda − taxas) − custo dos aparelhos − brindes. */
export const lucroVenda = (v: VendaVitrine) => v.valor_liquido - custoTotalVenda(v);

export const numeroVenda = (v: Pick<VendaVitrine, 'numero'>) => `V${String(v.numero).padStart(4, '0')}`;

export const descricaoItensVenda = (v: VendaVitrine) => v.itens.map((i) => nomeAparelho(i)).join(', ');

/**
 * A venda no formato de OS para somar com as ordens no Painel, na meta e em Relatórios.
 * Os custos dos aparelhos e brindes entram em custoAparelhos (ver utils/financeiroOS).
 */
export function vendaComoOrdem(v: VendaVitrine): OrdemServico {
  const pagamentos: PagamentoOS[] = v.pagamentos.map((p, i) => ({
    id: `${v.id_venda}-${i}`,
    forma: p.forma,
    valor: p.valor,
    parcelas: p.parcelas,
    taxaPercentual: p.taxa_percentual,
    valorTaxa: p.valor_taxa,
    valorLiquido: p.valor_liquido,
    maquininha: p.maquininha || undefined,
  }));
  const unica = pagamentos.length === 1 ? pagamentos[0] : null;
  const forma = v.forma_pagamento || (v.valor_troca > 0 ? 'Troca' : '');
  const modalidade = pagamentos.length > 1 ? 'MISTO' : unica ? modalidadeDaForma(unica.forma, unica.parcelas) : 'OUTRO';
  return {
    id_os: `venda-${v.id_venda}`,
    numero_os: numeroVenda(v),
    status_os: v.status === 'CANCELADA' ? 'CANCELADO' : 'ENTREGUE',
    defeitoRelatado: '',
    servicoRealizado: `Venda de aparelho: ${descricaoItensVenda(v)}`,
    possuiGarantia: false,
    data_abertura: `${v.data_venda}T12:00:00`,
    data_conclusao: `${v.data_venda}T12:00:00`,
    cliente: { id_cliente: v.id_cliente || '', nome: v.cliente_nome, whatsapp: v.cliente_whatsapp || '', cpf_cnpj: v.cliente_documento || '' } as any,
    aparelho: { modelo: descricaoItensVenda(v) } as any,
    orcamentoCalculado: { valorTotalOrcamento: v.valor_venda } as any,
    formaPagamento: forma,
    parcelas: unica?.parcelas || 1,
    valorLiquido: v.valor_liquido,
    valorTaxas: v.valor_taxas,
    modalidadePagamento: modalidade,
    pagamentos,
    valor_total: v.valor_venda,
    origem: 'APARELHO',
    id_loja: v.id_loja,
    id_venda: v.id_venda,
    custoAparelhos: custoTotalVenda(v),
    quantidadeAparelhos: v.itens.length,
  };
}

/**
 * Movimento de um retorno em garantia no formato de OS: entra no mês em que aconteceu (troca, devolução
 * ou custo do conserto). Não conta como venda nem como atendimento (movimentoRetorno).
 */
export function movimentoComoOrdem(v: VendaVitrine, m: MovimentoRetorno): OrdemServico {
  const pagamentos: PagamentoOS[] = m.pagamentos.map((p, i) => ({
    id: `${m.id}-${i}`,
    forma: p.forma,
    valor: p.valor,
    parcelas: p.parcelas,
    taxaPercentual: p.taxa_percentual,
    valorTaxa: p.valor_taxa,
    valorLiquido: p.valor_liquido,
    maquininha: p.maquininha || undefined,
  }));
  const unica = pagamentos.length === 1 ? pagamentos[0] : null;
  return {
    id_os: `retorno-${m.id}`,
    numero_os: `R${String(m.retorno.numero).padStart(4, '0')}`,
    status_os: 'ENTREGUE',
    defeitoRelatado: m.retorno.defeito_relatado,
    servicoRealizado: m.descricao,
    possuiGarantia: false,
    data_abertura: `${m.data}T12:00:00`,
    data_conclusao: `${m.data}T12:00:00`,
    cliente: { id_cliente: v.id_cliente || '', nome: v.cliente_nome, whatsapp: v.cliente_whatsapp || '', cpf_cnpj: v.cliente_documento || '' } as any,
    aparelho: { modelo: m.retorno.aparelho } as any,
    orcamentoCalculado: { valorTotalOrcamento: m.valor, custoPecaGarantia: m.custoConserto } as any,
    formaPagamento: m.forma,
    parcelas: unica?.parcelas || 1,
    valorLiquido: m.valor - m.taxas,
    valorTaxas: m.taxas,
    modalidadePagamento: pagamentos.length > 1 ? 'MISTO' : unica ? modalidadeDaForma(unica.forma, unica.parcelas) : 'OUTRO',
    pagamentos,
    valor_total: m.valor,
    origem: 'APARELHO',
    id_loja: v.id_loja,
    id_venda: v.id_venda,
    custoAparelhos: m.custoAparelhos,
    quantidadeAparelhos: 0,
    movimentoRetorno: true,
  };
}

/** Vendas concluídas no formato de OS, com os movimentos dos retornos em garantia. */
export const vendasComoOrdens = (vendas: VendaVitrine[]) =>
  vendas
    .filter((v) => v.status === 'CONCLUIDA')
    .flatMap((v) => [vendaComoOrdem(v), ...(v.retornos || []).flatMap(movimentosRetorno).map((m) => movimentoComoOrdem(v, m))]);

// ------------------------------------------
// Comissão de vendedor (Comissões › Regras › Venda de aparelhos)
// ------------------------------------------

export type BaseComissaoVenda = 'VALOR' | 'LUCRO';

export const ROTULO_BASE_VENDA: Record<BaseComissaoVenda, string> = {
  VALOR: 'Valor da venda',
  LUCRO: 'Lucro da venda (líquido − custo dos aparelhos e brindes)',
};

export interface LinhaComissaoVenda {
  venda: VendaVitrine;
  /** Ajuste de um retorno em garantia (troca, devolução ou custo do conserto) no mês em que aconteceu. */
  movimento?: MovimentoRetorno;
  base: number;
  percentual: number;
  valor: number;
}

export interface ComissaoVendedor {
  id: string;
  nome: string;
  linhas: LinhaComissaoVenda[];
  totalBase: number;
  total: number;
}

/** Vendas concluídas do mês (pela data da venda), agrupadas por vendedor com percentual. */
export function calcularComissoesVenda(
  vendas: VendaVitrine[],
  cfg: { base: BaseComissaoVenda; porVendedor: Record<string, number> },
  mes: string
): { porVendedor: ComissaoVendedor[]; semRegra: VendaVitrine[] } {
  const grupos = new Map<string, ComissaoVendedor>();
  const semRegra: VendaVitrine[] = [];
  vendas
    .filter((v) => v.status === 'CONCLUIDA' && diaLocalDaData(v.data_venda).slice(0, 7) === mes)
    .forEach((v) => {
      const percentual = v.id_vendedor ? cfg.porVendedor[v.id_vendedor] : undefined;
      if (!v.id_vendedor || !percentual) {
        semRegra.push(v);
        return;
      }
      // Lucro negativo não gera comissão negativa
      const base = arred(Math.max(0, cfg.base === 'VALOR' ? v.valor_venda : lucroVenda(v)));
      const valor = arred((base * percentual) / 100);
      const g = grupos.get(v.id_vendedor) || { id: v.id_vendedor, nome: v.vendedor_nome || 'Vendedor', linhas: [], totalBase: 0, total: 0 };
      g.linhas.push({ venda: v, base, percentual, valor });
      g.totalBase = arred(g.totalBase + base);
      g.total = arred(g.total + valor);
      grupos.set(v.id_vendedor, g);
    });
  // Retornos em garantia: abatem (ou somam) no mês em que aconteceram, só para quem já tem regra
  vendas
    .filter((v) => v.status === 'CONCLUIDA' && v.id_vendedor && cfg.porVendedor[v.id_vendedor])
    .forEach((v) => {
      const percentual = cfg.porVendedor[v.id_vendedor!];
      for (const m of (v.retornos || []).flatMap(movimentosRetorno)) {
        if (diaLocalDaData(m.data).slice(0, 7) !== mes) continue;
        const base = arred(cfg.base === 'VALOR' ? m.valor : lucroMovimento(m));
        if (!base) continue;
        const valor = arred((base * percentual) / 100);
        const g = grupos.get(v.id_vendedor!) || { id: v.id_vendedor!, nome: v.vendedor_nome || 'Vendedor', linhas: [], totalBase: 0, total: 0 };
        g.linhas.push({ venda: v, movimento: m, base, percentual, valor });
        g.totalBase = arred(g.totalBase + base);
        g.total = arred(g.total + valor);
        grupos.set(v.id_vendedor!, g);
      }
    });
  return {
    porVendedor: [...grupos.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR')),
    semRegra,
  };
}
