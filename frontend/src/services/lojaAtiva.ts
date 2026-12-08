import { CHAVES_CONFIG_PROPRIA_LOJA, type ConfigProprioLoja, type Loja, enderecoCompletoLoja } from './cadastros';
import {
  type ConfiguracoesLojaIsolada,
  definirAjusteDaLojaAtiva,
  obterConfiguracoesContaSincrono,
  obterConfiguracoesLojaSincrono,
} from './api';

/**
 * Lojas conectadas (mesmo caixa) ou separadas (caixa próprio) — migração 20261208120000.
 * Lojas com o mesmo id_caixa dividem relatórios, painel, meta, despesas, comissões, numeração das OS e
 * estoque de peças. Registro sem loja (ou de loja excluída) conta na loja principal.
 * Conta com um caixa só: nada é filtrado (comportamento de antes).
 */

export const TODOS_CAIXAS = 'todos';
/** Sem a migração as lojas não têm id_caixa: todas ficam no mesmo caixa. */
const CAIXA_UNICO = 'unico';

export interface GrupoCaixa {
  id: string;
  lojas: Loja[];
  /** "Centro + Bairro" */
  nome: string;
  /** Tem a loja principal: usa a meta mensal da conta (a de antes das lojas conectadas). */
  principal: boolean;
}

// Loja ativa lida pelos serviços que gravam (OS, despesa, peça). Definida pelo LojaAtivaContext.
let idLojaAtivaGlobal: string | null = null;
export const definirLojaAtivaGlobal = (id: string | null) => {
  idLojaAtivaGlobal = id;
};

/**
 * Loja ativa usada pelas configurações (obterConfiguracoesLojaSincrono). Devolve true quando mudou, para quem
 * chama avisar as telas (evento storage_configs_updated).
 */
let lojaDasConfiguracoes: Loja | null = null;
let lojasGlobais: Loja[] = [];
export const definirLojasGlobais = (lojas: Loja[]) => {
  lojasGlobais = lojas;
};

/**
 * Configurações da loja de um registro (OS, venda) fora do React: mensagens de WhatsApp e avaliação da OS saem
 * com os dados da loja dela. Sem lojas carregadas, as da loja ativa.
 */
export function configuracaoDoRegistro(idLoja: string | null | undefined): ConfiguracoesLojaIsolada {
  if (lojasGlobais.length === 0) return obterConfiguracoesLojaSincrono();
  return configuracaoDaLoja(obterConfiguracoesContaSincrono(), lojaDoRegistro(lojasGlobais, idLoja || idLojaAtivaGlobal));
}
export function definirLojaDasConfiguracoes(loja: Loja | null): boolean {
  if (loja === lojaDasConfiguracoes) return false;
  lojaDasConfiguracoes = loja;
  definirAjusteDaLojaAtiva(loja && !loja.principal ? (cfg) => configuracaoDaLoja(cfg, loja) : null);
  return true;
}
export const obterIdLojaAtiva = () => idLojaAtivaGlobal;

export const caixaDaLoja = (l: Loja) => l.id_caixa || CAIXA_UNICO;

export const lojaPrincipal = (lojas: Loja[]): Loja | null => lojas.find((l) => l.principal) || lojas[0] || null;

/**
 * Configurações de uma loja: a principal usa as da conta (Configurações); as outras usam o cadastro delas
 * (nome, CNPJ, telefone, e-mail e endereço) e os dados próprios (lojas.configuracoes): subtítulo, inscrição,
 * Instagram, logo (a da principal, se ela escolheu), link de avaliação, WhatsApp da vitrine, mensagens de
 * WhatsApp e termos de garantia. Mensagens e termos ainda não editados na loja seguem os da principal.
 * PIX, horário, taxas e o resto valem para todas as lojas.
 * `cfg` precisa ser a configuração da conta (obterConfiguracoesContaSincrono).
 */
export function configuracaoDaLoja(cfg: ConfiguracoesLojaIsolada, loja: Loja | null): ConfiguracoesLojaIsolada {
  if (!loja || loja.principal) return cfg;
  const o: ConfigProprioLoja = loja.configuracoes || {};
  return {
    ...cfg,
    nomeLoja: loja.nome,
    subtitulo: o.subtitulo || '',
    cnpj: loja.cnpj || '',
    inscricaoEstadual: o.inscricaoEstadual || '',
    telefone: loja.telefone || '',
    emailAtendimento: loja.email || '',
    endereco: enderecoCompletoLoja(loja),
    instagram: o.instagram || '',
    logoUrl: o.usarLogoPrincipal === false ? o.logoUrl || '' : cfg.logoUrl,
    // A animação do Painel usa a logo da principal: com logo própria, mostra o nome da loja
    logoAnimacaoUrl: o.usarLogoPrincipal === false ? '' : cfg.logoAnimacaoUrl,
    linkAvaliacaoGoogle: o.linkAvaliacaoGoogle || '',
    vitrineUsarTelefoneLoja: o.vitrineUsarTelefoneLoja ?? true,
    vitrineWhatsapp: o.vitrineWhatsapp || '',
    mensagensWhatsapp: o.mensagensWhatsapp ? { ...cfg.mensagensWhatsapp, ...o.mensagensWhatsapp } : cfg.mensagensWhatsapp,
    termosGarantiaTexto: o.termosGarantiaTexto || cfg.termosGarantiaTexto,
    termosGarantiaAparelhosTexto: o.termosGarantiaAparelhosTexto || cfg.termosGarantiaAparelhosTexto,
  };
}

/** Separa uma configuração editada na loja ativa (não principal) no que é da loja e no que é da conta. */
export function separarConfiguracaoDaLoja(cfg: ConfiguracoesLojaIsolada): {
  identidade: { nome: string; cnpj: string; telefone: string; email: string };
  propria: ConfigProprioLoja;
  conta: Partial<ConfiguracoesLojaIsolada>;
} {
  const conta: Partial<ConfiguracoesLojaIsolada> = { ...cfg };
  const propria: Record<string, unknown> = {};
  for (const chave of CHAVES_CONFIG_PROPRIA_LOJA) {
    if (chave in cfg) propria[chave] = (cfg as any)[chave];
    delete (conta as any)[chave];
  }
  // Identidade e logo ficam na loja; a logo é salva à parte (na hora)
  for (const chave of ['nomeLoja', 'cnpj', 'telefone', 'emailAtendimento', 'endereco', 'logoUrl', 'logoAnimacaoUrl'] as const) delete conta[chave];
  delete propria.logoUrl;
  delete propria.usarLogoPrincipal;
  return {
    identidade: { nome: cfg.nomeLoja.trim(), cnpj: cfg.cnpj.trim(), telefone: cfg.telefone.trim(), email: cfg.emailAtendimento.trim() },
    propria: propria as ConfigProprioLoja,
    conta,
  };
}

/** Loja do registro: a gravada nele ou, sem loja (ou loja excluída), a principal. */
export const lojaDoRegistro = (lojas: Loja[], idLoja: string | null | undefined): Loja | null =>
  (idLoja && lojas.find((l) => l.id_loja === idLoja)) || lojaPrincipal(lojas);

export function gruposDeCaixa(lojas: Loja[]): GrupoCaixa[] {
  const grupos = new Map<string, Loja[]>();
  lojas.forEach((l) => grupos.set(caixaDaLoja(l), [...(grupos.get(caixaDaLoja(l)) || []), l]));
  return [...grupos.entries()]
    .map(([id, ls]) => {
      const ativas = ls.filter((l) => l.ativo);
      return {
        id,
        lojas: ls,
        nome: (ativas.length ? ativas : ls).map((l) => l.nome).join(' + '),
        principal: ls.some((l) => l.principal),
      };
    })
    .sort((a, b) => Number(b.principal) - Number(a.principal) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/**
 * Registros do caixa escolhido. escopo = id do caixa, TODOS_CAIXAS ou null (sem filtro).
 * Com um caixa só na conta, devolve a lista inteira.
 */
export function filtrarPorCaixa<T>(
  lista: T[],
  lojas: Loja[],
  escopo: string | null,
  lojaDe: (item: T) => string | null | undefined = (item: any) => item?.id_loja
): T[] {
  if (!escopo || escopo === TODOS_CAIXAS || gruposDeCaixa(lojas).length <= 1) return lista;
  return lista.filter((item) => {
    const loja = lojaDoRegistro(lojas, lojaDe(item));
    return !loja || caixaDaLoja(loja) === escopo;
  });
}

/** Chave da meta mensal do caixa nas configurações: null = meta da conta (caixa da loja principal). */
export const chaveMetaDoCaixa = (grupo: GrupoCaixa | null | undefined): string | null =>
  !grupo || grupo.principal ? null : grupo.id;

/** Meta somada dos caixas do escopo (um caixa ou todos). */
export const metaDosCaixas = (
  grupos: GrupoCaixa[],
  obterMeta: (chaveCaixa: string | null) => number
): number => (grupos.length ? grupos.reduce((t, g) => t + obterMeta(chaveMetaDoCaixa(g)), 0) : obterMeta(null));
