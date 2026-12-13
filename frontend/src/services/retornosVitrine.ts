import { supabase } from './supabaseClient';
import { MENSAGEM_SEM_PERMISSAO, ehIndisponivel, ehRecusaDePermissao } from './errosBanco';
import { buscarTodasAsLinhas } from './paginacao';

// ==========================================
// Retorno em garantia de aparelho vendido (migração 20261209120000_vitrine_retornos.sql).
// O cliente volta com o aparelho dentro da garantia da loja. Resolve com conserto (cliente aguarda),
// troca por outro aparelho ou devolução do dinheiro. Aparelho que fica com a loja ganha um destino:
// estoque, vitrine de novo (preço menor e defeito informado) ou repasse (só vitrine de lojista).
// Custos do conserto abatem o lucro da venda no mês em que são lançados.
// ==========================================

export type TipoRetorno = 'CONSERTO' | 'TROCA' | 'DEVOLUCAO';
export type StatusRetorno = 'ABERTO' | 'EM_CONSERTO' | 'AGUARDANDO_RETIRADA' | 'AGUARDANDO_DESTINO' | 'CONCLUIDO' | 'CANCELADO';
export type DestinoRetorno = 'ESTOQUE' | 'REVITRINE' | 'REPASSE';

export const ROTULO_STATUS_RETORNO: Record<StatusRetorno, string> = {
  ABERTO: 'Aberto',
  EM_CONSERTO: 'Em conserto',
  AGUARDANDO_RETIRADA: 'Pronto para retirar',
  AGUARDANDO_DESTINO: 'Escolher destino',
  CONCLUIDO: 'Concluído',
  CANCELADO: 'Cancelado',
};

/** Cor do selo de status (cores do Badge). */
export const COR_STATUS_RETORNO: Record<StatusRetorno, 'azul' | 'azulForte' | 'verde' | 'vermelho' | 'cinza' | 'branco'> = {
  ABERTO: 'azul',
  EM_CONSERTO: 'azulForte',
  AGUARDANDO_RETIRADA: 'verde',
  AGUARDANDO_DESTINO: 'branco',
  CONCLUIDO: 'cinza',
  CANCELADO: 'vermelho',
};

export const ROTULO_TIPO_RETORNO: Record<TipoRetorno, string> = {
  CONSERTO: 'Conserto',
  TROCA: 'Troca por outro aparelho',
  DEVOLUCAO: 'Devolução do dinheiro',
};

export const ROTULO_DESTINO: Record<DestinoRetorno, string> = {
  ESTOQUE: 'Voltou ao estoque',
  REVITRINE: 'Vitrine de novo, com defeito informado',
  REPASSE: 'Repasse (vitrine de lojista)',
};

export interface CustoRetorno {
  id: string;
  descricao: string;
  /** null = pendente de valor. */
  valor: number | null;
  /** AAAA-MM-DD: o mês em que abate o lucro. */
  data: string;
}

export interface PagamentoRetorno {
  forma: string;
  valor: number;
  parcelas: number;
  taxa_percentual: number;
  valor_taxa: number;
  valor_liquido: number;
  taxa_repassada: number;
  maquininha: string | null;
}

export interface HistoricoRetorno {
  em: string;
  por: string | null;
  texto: string;
}

export interface RetornoVitrine {
  id_retorno: string;
  numero: number;
  id_loja: string | null;
  loja_nome: string | null;
  id_venda: string | null;
  venda_numero: number | null;
  data_venda: string | null;
  id_item: string | null;
  /** Retorno do aparelho que o cliente levou numa troca de garantia. */
  id_retorno_origem: string | null;
  id_unidade: string | null;
  id_anuncio: string | null;
  id_vendedor: string | null;
  vendedor_nome: string | null;
  cliente_nome: string;
  cliente_whatsapp: string | null;
  aparelho: string;
  imei: string | null;
  valor_pago: number;
  garantia_ate: string | null;
  defeito_relatado: string;
  estado_entrada: string | null;
  acessorios_entrada: string | null;
  tipo: TipoRetorno | null;
  status: StatusRetorno;
  solucao: string | null;
  id_unidade_nova: string | null;
  troca_aparelho: string | null;
  troca_imei: string | null;
  troca_valor: number | null;
  troca_credito: number | null;
  troca_garantia_dias: number | null;
  troca_garantia_fabricante: boolean | null;
  troca_garantia_ate: string | null;
  /** Troca: + o cliente pagou, − a loja pagou. */
  diferenca: number;
  pagamentos: PagamentoRetorno[];
  forma_pagamento: string | null;
  valor_taxas: number;
  valor_devolvido: number;
  data_resolucao: string | null;
  /** null para quem não tem acesso financeiro. */
  custo_unidade_original: number | null;
  custo_unidade_nova: number | null;
  custos: CustoRetorno[];
  custos_pendentes: boolean;
  destino: DestinoRetorno | null;
  id_anuncio_destino: string | null;
  valor_destino: number | null;
  defeito_destino: string | null;
  historico: HistoricoRetorno[];
  criado_em: string;
  criado_por: string | null;
  concluido_em: string | null;
}

export const MENSAGEM_MIGRACAO_RETORNOS =
  'O retorno em garantia ainda não foi ativado no banco. Execute a migração supabase/migrations/20261209120000_vitrine_retornos.sql no SQL Editor do Supabase.';

const objetoAusente = (error: any) => ['PGRST202', '42883', 'PGRST205', '42P01', '42703', 'PGRST204'].includes(error?.code);

function tratarErro(error: any, padrao: string): never {
  if (objetoAusente(error)) throw new Error(MENSAGEM_MIGRACAO_RETORNOS);
  if (ehRecusaDePermissao(error) && !/administrador|financeiro/i.test(error?.message || '')) throw new Error(MENSAGEM_SEM_PERMISSAO);
  throw new Error(error?.message || padrao);
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const numOuNulo = (v: unknown) => (v === null || v === undefined || v === '' ? null : num(v));

function normalizar(r: any): RetornoVitrine {
  return {
    ...r,
    numero: num(r.numero),
    venda_numero: numOuNulo(r.venda_numero),
    valor_pago: num(r.valor_pago),
    troca_valor: numOuNulo(r.troca_valor),
    troca_credito: numOuNulo(r.troca_credito),
    troca_garantia_dias: numOuNulo(r.troca_garantia_dias),
    diferenca: num(r.diferenca),
    valor_taxas: num(r.valor_taxas),
    valor_devolvido: num(r.valor_devolvido),
    custo_unidade_original: numOuNulo(r.custo_unidade_original),
    custo_unidade_nova: numOuNulo(r.custo_unidade_nova),
    valor_destino: numOuNulo(r.valor_destino),
    custos_pendentes: !!r.custos_pendentes,
    pagamentos: (Array.isArray(r.pagamentos) ? r.pagamentos : []).map((p: any) => ({
      forma: String(p.forma || ''),
      valor: num(p.valor),
      parcelas: num(p.parcelas) || 1,
      taxa_percentual: num(p.taxa_percentual),
      valor_taxa: num(p.valor_taxa),
      valor_liquido: num(p.valor_liquido),
      taxa_repassada: num(p.taxa_repassada),
      maquininha: p.maquininha || null,
    })),
    custos: (Array.isArray(r.custos) ? r.custos : []).map((c: any) => ({
      id: String(c.id || ''),
      descricao: String(c.descricao || ''),
      valor: numOuNulo(c.valor),
      data: String(c.data || '').slice(0, 10),
    })),
    historico: Array.isArray(r.historico) ? r.historico : [],
  };
}

/** Todos os retornos da conta, do mais recente para o mais antigo. */
export async function listarRetornos(): Promise<RetornoVitrine[]> {
  const { data, error } = await buscarTodasAsLinhas<any>((de, ate) =>
    supabase.from('vitrine_retornos_lista').select('*').order('numero', { ascending: false }).range(de, ate)
  );
  if (error) tratarErro(error, 'Não foi possível carregar os retornos.');
  return data.map(normalizar);
}

/** Para o financeiro: sem a migração ou sem acesso, lista vazia. */
export async function listarRetornosSeDisponivel(): Promise<RetornoVitrine[]> {
  try {
    return await listarRetornos();
  } catch (e) {
    if (ehIndisponivel(e, [MENSAGEM_MIGRACAO_RETORNOS])) return [];
    throw e;
  }
}

// ------------------------------------------
// Ações
// ------------------------------------------

export async function abrirRetorno(dados: {
  id_item?: string;
  id_retorno_origem?: string;
  defeito_relatado: string;
  estado_entrada: string;
  acessorios_entrada: string;
}): Promise<{ id_retorno: string; numero: number }> {
  const { data, error } = await supabase.rpc('abrir_retorno_vitrine', { p_dados: dados });
  if (error) tratarErro(error, 'Não foi possível abrir o retorno.');
  return { id_retorno: String(data?.id_retorno), numero: num(data?.numero) };
}

export type AcaoRetorno = 'CONSERTO' | 'PRONTO' | 'ENTREGAR' | 'CANCELAR' | 'OBSERVACAO';

export async function avancarRetorno(id: string, acao: AcaoRetorno, dados: { solucao?: string; texto?: string; motivo?: string } = {}) {
  const { error } = await supabase.rpc('avancar_retorno_vitrine', { p_id: id, p_acao: acao, p_dados: dados });
  if (error) tratarErro(error, 'Não foi possível atualizar o retorno.');
}

export interface DadosTrocaRetorno {
  id_unidade_nova: string;
  valor: number;
  credito: number;
  garantia_dias: number;
  garantia_fabricante: boolean;
  pagamentos: {
    forma: string;
    valor: number;
    parcelas: number;
    taxa_percentual: number;
    valor_taxa: number;
    taxa_repassada: number;
    maquininha: string | null;
  }[];
  forma_diferenca: string;
}

export async function trocarRetorno(id: string, dados: DadosTrocaRetorno) {
  const { error } = await supabase.rpc('trocar_retorno_vitrine', { p_id: id, p_dados: dados });
  if (error) tratarErro(error, 'Não foi possível registrar a troca.');
}

/** Só administrador (ou com a liberação dele). */
export async function devolverRetorno(id: string, dados: { valor: number; forma: string }) {
  const { error } = await supabase.rpc('devolver_retorno_vitrine', { p_id: id, p_dados: dados });
  if (error) tratarErro(error, 'Não foi possível registrar a devolução.');
}

export async function definirDestinoRetorno(id: string, dados: { destino: DestinoRetorno; valor?: number; defeito?: string }) {
  const { error } = await supabase.rpc('destino_retorno_vitrine', { p_id: id, p_dados: dados });
  if (error) tratarErro(error, 'Não foi possível salvar o destino do aparelho.');
}

/** Substitui a lista de custos. Valor vazio = pendente. Só com acesso financeiro. */
export async function salvarCustosRetorno(id: string, custos: { id?: string; descricao: string; valor: number | null; data: string }[]) {
  const { error } = await supabase.rpc('custos_retorno_vitrine', { p_id: id, p_custos: custos });
  if (error) tratarErro(error, 'Não foi possível salvar os custos.');
}

/** Defeito informado e repasse de um anúncio. */
export async function definirDefeitoAnuncio(idAnuncio: string, defeito: string, repasse: boolean) {
  const { error } = await supabase.rpc('definir_defeito_anuncio_vitrine', { p_id_anuncio: idAnuncio, p_defeito: defeito, p_repasse: repasse });
  if (error) tratarErro(error, 'Não foi possível salvar o defeito do aparelho.');
}

// ------------------------------------------
// Apoio
// ------------------------------------------

export const numeroRetorno = (r: Pick<RetornoVitrine, 'numero'>) => `R${String(r.numero).padStart(4, '0')}`;

export const retornoEmAndamento = (r: Pick<RetornoVitrine, 'status'>) => r.status !== 'CONCLUIDO' && r.status !== 'CANCELADO';

/** Dia de hoje AAAA-MM-DD no fuso do computador. */
export const hojeLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A garantia da loja ainda vale hoje? Garantia do fabricante: 90 dias da garantia legal a partir da data. */
export function garantiaAteDoItem(i: { garantia_ate: string | null; garantia_fabricante: boolean }, dataBase: string | null): string | null {
  if (i.garantia_ate) return i.garantia_ate;
  if (i.garantia_fabricante && dataBase) {
    const d = new Date(`${dataBase}T12:00:00`);
    d.setDate(d.getDate() + 90);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

// ------------------------------------------
// Financeiro: o que cada retorno mexe no resultado da venda, e quando
// ------------------------------------------

export interface MovimentoRetorno {
  id: string;
  retorno: RetornoVitrine;
  /** AAAA-MM-DD. */
  data: string;
  tipo: 'TROCA' | 'DEVOLUCAO' | 'CUSTO';
  descricao: string;
  /** Entrada (+) ou saída (−) de dinheiro, bruto. */
  valor: number;
  taxas: number;
  /** Variação do custo de aparelhos: troca = custo do novo − custo do que voltou; devolução = − custo do que voltou. */
  custoAparelhos: number;
  /** Peça, mão de obra e terceiro do conserto. */
  custoConserto: number;
  forma: string;
  pagamentos: PagamentoRetorno[];
}

export function movimentosRetorno(r: RetornoVitrine): MovimentoRetorno[] {
  if (r.status === 'CANCELADO') return [];
  const lista: MovimentoRetorno[] = [];
  const nome = `Retorno ${numeroRetorno(r)}`;
  if (r.tipo === 'TROCA' && r.data_resolucao) {
    lista.push({
      id: `${r.id_retorno}-troca`,
      retorno: r,
      data: r.data_resolucao,
      tipo: 'TROCA',
      descricao: `${nome}: troca por ${r.troca_aparelho || 'outro aparelho'}`,
      valor: r.diferenca,
      taxas: r.valor_taxas,
      custoAparelhos: num(r.custo_unidade_nova) - num(r.custo_unidade_original),
      custoConserto: 0,
      forma: r.forma_pagamento || '',
      pagamentos: r.diferenca > 0 ? r.pagamentos : [],
    });
  }
  if (r.tipo === 'DEVOLUCAO' && r.data_resolucao) {
    lista.push({
      id: `${r.id_retorno}-devolucao`,
      retorno: r,
      data: r.data_resolucao,
      tipo: 'DEVOLUCAO',
      descricao: `${nome}: dinheiro devolvido`,
      valor: -r.valor_devolvido,
      taxas: 0,
      custoAparelhos: -num(r.custo_unidade_original),
      custoConserto: 0,
      forma: r.forma_pagamento || '',
      pagamentos: [],
    });
  }
  for (const c of r.custos) {
    if (c.valor == null || !c.data) continue;
    lista.push({
      id: `${r.id_retorno}-custo-${c.id}`,
      retorno: r,
      data: c.data,
      tipo: 'CUSTO',
      descricao: `${nome}: ${c.descricao}`,
      valor: 0,
      taxas: 0,
      custoAparelhos: 0,
      custoConserto: c.valor,
      forma: '',
      pagamentos: [],
    });
  }
  return lista;
}

/** Quanto o movimento mexe no lucro da venda. */
export const lucroMovimento = (m: MovimentoRetorno) => m.valor - m.taxas - m.custoAparelhos - m.custoConserto;
