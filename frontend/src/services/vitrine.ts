import { supabase } from './supabaseClient';
import { MENSAGEM_SEM_PERMISSAO, ehRecusaDePermissao } from './errosBanco';
import { buscarTodasAsLinhas } from './paginacao';
import { formatarMoeda } from '../utils/formatadores';

// ==========================================
// Aparelhos à venda: estoque e vitrine pública (migração 20261208090000_vitrine_aparelhos.sql).
// Cada anúncio (modelo, cor, armazenamento, condição, preços, fotos) tem uma ou mais unidades
// físicas (IMEI, bateria, custo, fornecedor). A vitrine mostra o anúncio enquanto houver unidade
// disponível. Gravar só pelas funções do banco, que conferem a permissão "Aparelhos à venda".
// ==========================================

const BUCKET = 'fotos-vitrine';
export const MAX_FOTOS_ANUNCIO = 8;
const LADO_MAXIMO = 1600;
const QUALIDADE_JPEG = 0.85;
const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp'];

export const CAMINHO_VITRINE = '/vitrine/';
export const CAMINHO_VITRINE_LOJISTA = '/lojista/';

export type CondicaoAparelho = 'LACRADO' | 'SEMINOVO';
export type StatusUnidade = 'DISPONIVEL' | 'VENDIDO' | 'GARANTIA' | 'SEM_ESTOQUE';

export const ROTULO_CONDICAO: Record<CondicaoAparelho, string> = { LACRADO: 'Lacrado', SEMINOVO: 'Seminovo' };
export const ROTULO_STATUS_UNIDADE: Record<StatusUnidade, string> = {
  DISPONIVEL: 'Disponível',
  VENDIDO: 'Vendido',
  GARANTIA: 'Em garantia/retorno',
  SEM_ESTOQUE: 'Sem estoque (pausada)',
};

export const ARMAZENAMENTOS = ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB', '2 TB'];

export interface AnuncioVitrine {
  id_anuncio: string;
  id_loja: string | null;
  loja_nome: string | null;
  marca: string | null;
  modelo: string;
  armazenamento: string | null;
  cor: string | null;
  condicao: CondicaoAparelho;
  descricao: string | null;
  acessorios: string | null;
  observacao_interna: string | null;
  valor_cliente: number;
  venda_lojista: boolean;
  valor_lojista: number | null;
  visivel: boolean;
  criado_em: string;
  atualizado_em: string;
  disponiveis: number;
  vendidas: number;
  em_garantia: number;
  bateria_min: number | null;
  bateria_max: number | null;
  /** null para quem não tem acesso financeiro. */
  custo_disponiveis: number | null;
  /** Recebido na troca: revisar preço, fotos e dados antes de mostrar na vitrine. */
  revisar?: boolean;
  /** Defeito informado (vitrine e termo da venda). */
  defeito?: string | null;
  /** Só na vitrine do lojista, categoria Repasse. */
  repasse?: boolean;
  /** Unidades pausadas com "Sem estoque" (migração 20261209150000). */
  sem_estoque?: number;
}

export interface UnidadeVitrine {
  id_unidade: string;
  id_anuncio: string;
  imei: string | null;
  bateria: number | null;
  /** null para quem não tem acesso financeiro. */
  custo: number | null;
  id_fornecedor: string | null;
  fornecedor_nome: string | null;
  observacao: string | null;
  status: StatusUnidade;
  criado_em: string;
}

export interface FotoAnuncio {
  caminho: string;
  url: string;
}

/** Dados do formulário enviados ao banco. */
export interface DadosAnuncio {
  id_loja: string | null;
  marca: string;
  modelo: string;
  armazenamento: string;
  cor: string;
  condicao: CondicaoAparelho;
  descricao: string;
  acessorios: string;
  observacao_interna: string;
  valor_cliente: number;
  venda_lojista: boolean;
  valor_lojista: number | null;
  visivel: boolean;
}

export interface DadosUnidade {
  id_unidade?: string;
  imei: string;
  bateria: number | null;
  custo: number | null;
  id_fornecedor: string;
  observacao: string;
}

const funcaoAusente = (error: any) =>
  error?.code === 'PGRST202' || error?.code === '42883' || error?.code === 'PGRST205' || error?.code === '42P01';

export const MENSAGEM_MIGRACAO_VITRINE =
  'O módulo de aparelhos ainda não foi ativado no banco. Execute a migração supabase/migrations/20261208090000_vitrine_aparelhos.sql no SQL Editor do Supabase.';

function tratarErro(error: any, padrao: string): never {
  if (funcaoAusente(error) || /bucket not found/i.test(error?.message || '')) throw new Error(MENSAGEM_MIGRACAO_VITRINE);
  if (ehRecusaDePermissao(error) && !/assinatura/i.test(error?.message || '')) throw new Error(MENSAGEM_SEM_PERMISSAO);
  throw new Error(error?.message || padrao);
}

// ------------------------------------------
// Leitura no sistema
// ------------------------------------------

export async function listarAnuncios(): Promise<AnuncioVitrine[]> {
  const { data, error } = await buscarTodasAsLinhas<AnuncioVitrine>((de, ate) =>
    supabase
      .from('vitrine_anuncios_lista')
      .select('*')
      .order('criado_em', { ascending: false })
      .order('id_anuncio')
      .range(de, ate)
  );
  if (error) tratarErro(error, 'Não foi possível carregar os aparelhos.');
  return data.map((a) => ({
    ...a,
    valor_cliente: Number(a.valor_cliente),
    valor_lojista: a.valor_lojista == null ? null : Number(a.valor_lojista),
    disponiveis: Number(a.disponiveis),
    vendidas: Number(a.vendidas),
    em_garantia: Number(a.em_garantia),
    custo_disponiveis: a.custo_disponiveis == null ? null : Number(a.custo_disponiveis),
  }));
}

/** Todas as unidades da loja (para a busca por IMEI e para abrir o cadastro). */
export async function listarUnidades(): Promise<UnidadeVitrine[]> {
  const { data, error } = await buscarTodasAsLinhas<UnidadeVitrine>((de, ate) =>
    supabase.from('vitrine_unidades_lista').select('*').order('criado_em').order('id_unidade').range(de, ate)
  );
  if (error) tratarErro(error, 'Não foi possível carregar as unidades.');
  return data.map((u) => ({ ...u, custo: u.custo == null ? null : Number(u.custo) }));
}

export const urlFotoVitrine = (caminho: string) => supabase.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;

export async function listarFotosAnuncio(idAnuncio: string): Promise<FotoAnuncio[]> {
  const { data, error } = await supabase
    .from('vitrine_fotos')
    .select('caminho')
    .eq('id_anuncio', idAnuncio)
    .eq('enviada', true)
    .order('ordem')
    .order('criado_em');
  if (error) tratarErro(error, 'Não foi possível carregar as fotos.');
  return (data || []).map((f) => ({ caminho: f.caminho, url: urlFotoVitrine(f.caminho) }));
}

/** Capa (primeira foto) de cada anúncio, para a listagem. */
export async function listarCapas(): Promise<Record<string, string>> {
  const { data, error } = await buscarTodasAsLinhas<{ id_anuncio: string; caminho: string }>((de, ate) =>
    supabase
      .from('vitrine_fotos')
      .select('id_anuncio, caminho')
      .eq('enviada', true)
      .order('id_anuncio')
      .order('ordem')
      .order('caminho')
      .range(de, ate)
  );
  if (error) return {};
  const capas: Record<string, string> = {};
  for (const f of data) if (!capas[f.id_anuncio]) capas[f.id_anuncio] = urlFotoVitrine(f.caminho);
  return capas;
}

// ------------------------------------------
// Gravação
// ------------------------------------------

export async function salvarAnuncio(idAnuncio: string | null, dados: DadosAnuncio, unidades: DadosUnidade[]): Promise<string> {
  const { data, error } = await supabase.rpc('salvar_anuncio_vitrine', {
    p_id_anuncio: idAnuncio,
    p_dados: dados,
    p_unidades: unidades.map((u) => ({
      id_unidade: u.id_unidade || null,
      imei: u.imei,
      bateria: u.bateria,
      custo: u.custo,
      id_fornecedor: u.id_fornecedor || null,
      observacao: u.observacao,
    })),
  });
  if (error) tratarErro(error, 'Não foi possível salvar o aparelho.');
  return String(data);
}

export async function alterarVisibilidade(idAnuncio: string, visivel: boolean): Promise<void> {
  const { error } = await supabase.rpc('alterar_visibilidade_anuncio_vitrine', { p_id_anuncio: idAnuncio, p_visivel: visivel });
  if (error) tratarErro(error, 'Não foi possível alterar a vitrine.');
}

/** "Sem estoque": pausa as unidades disponíveis (true) ou as devolve ao estoque (false). */
export async function alterarSemEstoque(idAnuncio: string, semEstoque: boolean): Promise<number> {
  const { data, error } = await supabase.rpc('estoque_anuncio_vitrine', { p_id_anuncio: idAnuncio, p_sem_estoque: semEstoque });
  if (error) tratarErro(error, 'Não foi possível alterar o estoque do aparelho.');
  return Number(data) || 0;
}

export async function excluirAnuncio(idAnuncio: string): Promise<void> {
  const { data, error } = await supabase.rpc('excluir_anuncio_vitrine', { p_id_anuncio: idAnuncio });
  if (error) tratarErro(error, 'Não foi possível excluir o aparelho.');
  const caminhos = (data as string[] | null) || [];
  // Sem o registro, o Storage deixa apagar os arquivos; se falhar, eles só ocupam espaço
  if (caminhos.length) await supabase.storage.from(BUCKET).remove(caminhos).then(undefined, () => undefined);
}

export async function transferirAnuncios(ids: string[], idLojaDestino: string): Promise<number> {
  const { data, error } = await supabase.rpc('transferir_anuncios_vitrine', { p_ids: ids, p_id_loja_destino: idLojaDestino });
  if (error) tratarErro(error, 'Não foi possível transferir os aparelhos.');
  return Number(data) || 0;
}

// ------------------------------------------
// Fotos
// ------------------------------------------

/** Reduz a foto para no máximo LADO_MAXIMO px em JPEG. */
async function comprimir(arquivo: File): Promise<Blob> {
  try {
    const imagem = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagem.width, imagem.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(imagem.width * escala);
    canvas.height = Math.round(imagem.height * escala);
    canvas.getContext('2d')!.drawImage(imagem, 0, 0, canvas.width, canvas.height);
    imagem.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', QUALIDADE_JPEG));
    if (blob) return blob;
  } catch {
    /* navegador sem suporte ao formato: tenta enviar o original abaixo */
  }
  if (TIPOS_ACEITOS.includes(arquivo.type) && arquivo.size <= 5 * 1024 * 1024) return arquivo;
  throw new Error(`Não foi possível ler a imagem "${arquivo.name}". Use uma foto JPG ou PNG.`);
}

async function enviarFoto(idAnuncio: string, arquivo: File): Promise<void> {
  const imagem = await comprimir(arquivo);
  const { data: caminho, error } = await supabase.rpc('reservar_foto_vitrine', { p_id_anuncio: idAnuncio, p_tipo: imagem.type });
  if (error) tratarErro(error, 'Não foi possível reservar a foto.');
  const { error: erroEnvio } = await supabase.storage
    .from(BUCKET)
    .upload(String(caminho), imagem, { contentType: imagem.type, upsert: false });
  if (erroEnvio) {
    await supabase.rpc('excluir_foto_vitrine', { p_caminho: caminho }).then(undefined, () => undefined);
    tratarErro(erroEnvio, 'Não foi possível enviar a foto.');
  }
  const { error: erroConfirmar } = await supabase.rpc('confirmar_foto_vitrine', { p_caminho: caminho });
  if (erroConfirmar) tratarErro(erroConfirmar, 'Não foi possível confirmar a foto.');
}

export async function excluirFotoAnuncio(caminho: string): Promise<void> {
  const { error } = await supabase.rpc('excluir_foto_vitrine', { p_caminho: caminho });
  if (error) tratarErro(error, 'Não foi possível excluir a foto.');
  await supabase.storage.from(BUCKET).remove([caminho]).then(undefined, () => undefined);
}

/** Item da lista de fotos do formulário: já gravada (caminho) ou nova (arquivo). */
export type FotoFormulario = { caminho: string; url: string } | { arquivo: File; url: string };

/**
 * Grava as fotos do formulário: exclui as removidas, envia as novas e aplica a ordem da tela
 * (a primeira é a capa). Devolve as mensagens das que falharam.
 */
export async function sincronizarFotos(idAnuncio: string, fotos: FotoFormulario[], removidas: string[]): Promise<string[]> {
  const falhas: string[] = [];
  for (const caminho of removidas) await excluirFotoAnuncio(caminho).catch((e) => falhas.push(e.message));

  const novas = fotos.filter((f): f is { arquivo: File; url: string } => 'arquivo' in f);
  for (const f of novas) await enviarFoto(idAnuncio, f.arquivo).catch((e) => falhas.push(e.message));

  // Ordem final: as gravadas mantêm a posição da tela; as novas entram na posição em que foram colocadas
  const gravadas = await listarFotosAnuncio(idAnuncio);
  const antigas = new Set(fotos.filter((f) => 'caminho' in f).map((f) => (f as { caminho: string }).caminho));
  const recemEnviadas = gravadas.filter((g) => !antigas.has(g.caminho)).map((g) => g.caminho);
  const ordem: string[] = [];
  for (const f of fotos) {
    if ('caminho' in f) {
      if (gravadas.some((g) => g.caminho === f.caminho)) ordem.push(f.caminho);
    } else {
      const proxima = recemEnviadas.shift();
      if (proxima) ordem.push(proxima);
    }
  }
  if (ordem.length) {
    const { error } = await supabase.rpc('ordenar_fotos_vitrine', { p_id_anuncio: idAnuncio, p_caminhos: ordem });
    if (error) falhas.push('Não foi possível salvar a ordem das fotos.');
  }
  return falhas;
}

// ------------------------------------------
// Links
// ------------------------------------------

const origem = () => window.location.origin;

export const urlVitrineCliente = (token: string, idAnuncio?: string) =>
  `${origem()}${CAMINHO_VITRINE}${token}${idAnuncio ? `/${idAnuncio}` : ''}`;
export const urlVitrineLojista = (token: string) => `${origem()}${CAMINHO_VITRINE_LOJISTA}${token}`;

/** Código do link fixo da vitrine do cliente da loja (cria na primeira vez). */
export async function obterLinkVitrineCliente(idLoja: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('link_vitrine_cliente', { p_id_loja: idLoja });
  if (error) tratarErro(error, 'Não foi possível gerar o link da vitrine.');
  return String(data);
}

/** Link novo da vitrine do lojista, válido por 24 horas. */
export async function gerarLinkVitrineLojista(idLoja: string | null): Promise<{ url: string; expiraEm: string }> {
  const { data, error } = await supabase.rpc('gerar_link_vitrine_lojista', { p_id_loja: idLoja });
  if (error) tratarErro(error, 'Não foi possível gerar o link do lojista.');
  const r = data as { token: string; expira_em: string };
  return { url: urlVitrineLojista(r.token), expiraEm: r.expira_em };
}

// ------------------------------------------
// Páginas públicas
// ------------------------------------------

export interface LojaVitrine {
  nome: string;
  whatsapp: string;
  endereco: string;
  horario: string;
  instagram: string;
  logo: string;
  parcelamento?: { ativo: boolean; max: number; sem_juros: number; taxas: number[] };
}

export interface AnuncioPublico {
  id: string;
  marca: string;
  modelo: string;
  armazenamento: string;
  cor: string;
  condicao: CondicaoAparelho;
  descricao: string;
  acessorios: string;
  /** Defeito informado ('' sem defeito). */
  defeito?: string;
  /** Repasse: só na vitrine do lojista. */
  repasse?: boolean;
  valor: number;
  disponivel: boolean;
  bateria_min: number | null;
  bateria_max: number | null;
  criado_em: string;
  fotos: string[]; // caminhos no bucket público
}

/** Vitrine do cliente: /vitrine/<código> (lista) ou /vitrine/<código>/<anúncio> (link individual). */
export function rotaVitrineNaUrl(): { codigo: string; idAnuncio: string | null } | null {
  const m = window.location.pathname.match(/^\/vitrine\/([A-Za-z0-9_-]{24})(?:\/([0-9a-f-]{36}))?\/?$/i);
  return m ? { codigo: m[1], idAnuncio: m[2] || null } : null;
}

export function codigoLojistaNaUrl(): string | null {
  const m = window.location.pathname.match(/^\/lojista\/([A-Za-z0-9_-]{24})\/?$/);
  return m ? m[1] : null;
}

const normalizarAnuncioPublico = (a: any): AnuncioPublico => ({
  ...a,
  valor: Number(a.valor) || 0,
  fotos: Array.isArray(a.fotos) ? a.fotos : [],
});

export async function consultarVitrine(codigo: string): Promise<{ loja: LojaVitrine; anuncios: AnuncioPublico[] } | null> {
  const { data, error } = await supabase.rpc('consultar_vitrine', { p_token: codigo });
  if (error) throw new Error('Não foi possível carregar a vitrine. Verifique a internet e tente de novo.');
  if (!data) return null;
  return { loja: data.loja, anuncios: (data.anuncios || []).map(normalizarAnuncioPublico) };
}

export async function consultarAnuncioVitrine(
  codigo: string,
  idAnuncio: string
): Promise<{ loja: LojaVitrine; anuncio: AnuncioPublico | null } | null> {
  const { data, error } = await supabase.rpc('consultar_vitrine', { p_token: codigo, p_id_anuncio: idAnuncio });
  if (error) throw new Error('Não foi possível carregar o aparelho. Verifique a internet e tente de novo.');
  if (!data) return null;
  return { loja: data.loja, anuncio: data.anuncio ? normalizarAnuncioPublico(data.anuncio) : null };
}

export async function consultarVitrineLojista(
  codigo: string
): Promise<{ loja: LojaVitrine; expiraEm: string; anuncios: AnuncioPublico[] } | null> {
  const { data, error } = await supabase.rpc('consultar_vitrine_lojista', { p_token: codigo });
  if (error) throw new Error('Não foi possível carregar a lista. Verifique a internet e tente de novo.');
  if (!data) return null;
  return { loja: data.loja, expiraEm: data.expira_em, anuncios: (data.anuncios || []).map(normalizarAnuncioPublico) };
}

// ------------------------------------------
// Textos e cálculos usados nas telas
// ------------------------------------------

/** "iPhone 13 Pro 128 GB Azul" */
export function nomeAparelho(a: { marca?: string | null; modelo: string; armazenamento?: string | null; cor?: string | null }): string {
  const modelo = a.modelo.trim();
  const marca = (a.marca || '').trim();
  // Não repete a marca quando o modelo já começa com ela ("Samsung Galaxy S23")
  const comMarca = marca && !modelo.toLowerCase().startsWith(marca.toLowerCase()) && !/^iphone/i.test(modelo) ? `${marca} ${modelo}` : modelo;
  return [comMarca, a.armazenamento, a.cor].filter((p) => p && String(p).trim()).join(' ');
}

export function textoBateria(min: number | null, max: number | null): string {
  if (min == null) return '';
  return max != null && max !== min ? `${min}% a ${max}%` : `${min}%`;
}

/**
 * Parcelas mostradas na vitrine. Até "sem_juros" parcelas o valor não muda; acima disso a taxa de crédito
 * da maquininha escolhida é repassada ao cliente (o total é calculado para a loja receber o valor anunciado).
 */
export function parcelamentoVitrine(
  valor: number,
  p: LojaVitrine['parcelamento']
): { parcelas: number; valorParcela: number; semJuros: boolean } | null {
  if (!p?.ativo || !(valor > 0)) return null;
  const max = Math.min(12, Math.max(1, Math.floor(p.max || 1)));
  if (max < 2) return null;
  const semJuros = max <= Math.max(1, p.sem_juros || 1);
  const taxa = semJuros ? 0 : Number(p.taxas?.[max - 1] ?? p.taxas?.[p.taxas.length - 1] ?? 0);
  const total = taxa > 0 && taxa < 100 ? valor / (1 - taxa / 100) : valor;
  return { parcelas: max, valorParcela: Math.ceil((total / max) * 100) / 100, semJuros: semJuros || taxa <= 0 };
}

/** Mensagem do WhatsApp para um aparelho. */
export function mensagemInteresse(a: AnuncioPublico, link: string, lojista: boolean): string {
  const linhas = [
    lojista ? 'Olá! Sou lojista e tenho interesse neste aparelho:' : 'Olá! Vi na vitrine e tenho interesse neste aparelho:',
    '',
    `📱 ${nomeAparelho(a)}`,
    `Condição: ${ROTULO_CONDICAO[a.condicao]}`,
    `Valor${lojista ? ' lojista' : ''}: ${formatarMoeda(a.valor)}`,
  ];
  if (link) linhas.push('', link);
  linhas.push('', 'Ainda está disponível?');
  return linhas.join('\n');
}

/** Mensagem do lojista com vários aparelhos marcados. */
export function mensagemInteresseVarios(anuncios: AnuncioPublico[], link: string): string {
  const total = anuncios.reduce((s, a) => s + a.valor, 0);
  return [
    'Olá! Sou lojista e tenho interesse nestes aparelhos:',
    '',
    ...anuncios.map((a) => `• ${nomeAparelho(a)} (${ROTULO_CONDICAO[a.condicao]}): ${formatarMoeda(a.valor)}`),
    '',
    `Total: ${formatarMoeda(total)}`,
    '',
    link,
    '',
    'Ainda estão disponíveis?',
  ].join('\n');
}
