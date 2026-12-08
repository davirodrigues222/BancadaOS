import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { EVENTO_LOJAS_ATUALIZADAS, type Loja, listarLojas } from '../services/cadastros';
import type { Operador } from '../services/acesso';
import {
  type GrupoCaixa,
  TODOS_CAIXAS,
  caixaDaLoja,
  definirLojaAtivaGlobal,
  definirLojaDasConfiguracoes,
  definirLojasGlobais,
  filtrarPorCaixa,
  gruposDeCaixa,
  lojaPrincipal,
} from '../services/lojaAtiva';

interface LojaAtivaContexto {
  /** Todas as lojas da conta (ativas e inativas). */
  lojas: Loja[];
  /** Lojas que o operador pode escolher como loja ativa. */
  lojasPermitidas: Loja[];
  /** Onde OS, despesas e peças novas são lançadas. */
  lojaAtiva: Loja | null;
  trocarLojaAtiva: (idLoja: string) => void;
  grupos: GrupoCaixa[];
  /** Caixa da loja ativa (null quando a conta não tem lojas). */
  caixaAtivo: string | null;
  /** Caixas que o operador pode consultar em Relatórios e Painel. */
  caixasPermitidos: GrupoCaixa[];
  /** Dono e administradores podem ver todos os caixas somados. */
  podeVerTodosCaixas: boolean;
  /** A conta tem mais de um caixa (lojas separadas). */
  variosCaixas: boolean;
  /** Registros do caixa ativo (ou do escopo informado). */
  filtrarCaixa: <T>(lista: T[], escopo?: string | null, lojaDe?: (item: T) => string | null | undefined) => T[];
}

const LojaAtivaContext = createContext<LojaAtivaContexto>({
  lojas: [],
  lojasPermitidas: [],
  lojaAtiva: null,
  trocarLojaAtiva: () => {},
  grupos: [],
  caixaAtivo: null,
  caixasPermitidos: [],
  podeVerTodosCaixas: false,
  variosCaixas: false,
  filtrarCaixa: (lista) => lista,
});

const chaveArmazenamento = (conta: string, operador: Operador | null) =>
  `bancadaos_loja_ativa_${conta}_${operador?.idFuncionario || 'dono'}`;

const lerEscolha = (chave: string) => {
  try {
    return window.localStorage.getItem(chave);
  } catch {
    return null;
  }
};

export const LojaAtivaProvider: React.FC<{ conta: string; operador: Operador | null; children: React.ReactNode }> = ({
  conta,
  operador,
  children,
}) => {
  const [lojas, setLojas] = useState<Loja[]>([]);
  const chave = chaveArmazenamento(conta, operador);
  const [escolha, setEscolha] = useState<{ chave: string; id: string | null }>(() => ({ chave, id: lerEscolha(chave) }));
  // Trocou de funcionário: volta para a escolha salva dele
  const idEscolhido = escolha.chave === chave ? escolha.id : lerEscolha(chave);

  useEffect(() => {
    const carregar = () => listarLojas().then(setLojas).catch(() => setLojas([]));
    carregar();
    window.addEventListener(EVENTO_LOJAS_ATUALIZADAS, carregar);
    return () => window.removeEventListener(EVENTO_LOJAS_ATUALIZADAS, carregar);
  }, [conta]);

  const podeVerTodosCaixas = !operador || operador.proprietario || operador.cargo === 'ADMIN';

  const valor = useMemo<LojaAtivaContexto>(() => {
    const ativas = lojas.filter((l) => l.ativo);
    const doOperador = ativas.filter((l) => operador?.lojas.includes(l.id_loja));
    // Funcionário sem administrador fica nas lojas dele; sem vínculo, pode usar todas
    const lojasPermitidas = podeVerTodosCaixas || doOperador.length === 0 ? ativas : doOperador;
    const lojaAtiva =
      lojasPermitidas.find((l) => l.id_loja === idEscolhido) ||
      doOperador[0] ||
      lojasPermitidas.find((l) => l.principal) ||
      lojasPermitidas[0] ||
      lojaPrincipal(lojas);
    const grupos = gruposDeCaixa(lojas);
    const caixaAtivo = lojaAtiva ? caixaDaLoja(lojaAtiva) : null;
    const idsPermitidos = new Set(lojasPermitidas.map(caixaDaLoja));
    const caixasPermitidos = podeVerTodosCaixas ? grupos : grupos.filter((g) => idsPermitidos.has(g.id));
    return {
      lojas,
      lojasPermitidas,
      lojaAtiva,
      trocarLojaAtiva: () => {},
      grupos,
      caixaAtivo,
      caixasPermitidos,
      podeVerTodosCaixas,
      variosCaixas: grupos.length > 1,
      filtrarCaixa: (lista, escopo, lojaDe) =>
        filtrarPorCaixa(lista, lojas, escopo === undefined ? caixaAtivo : escopo === TODOS_CAIXAS && !podeVerTodosCaixas ? caixaAtivo : escopo, lojaDe),
    };
  }, [lojas, operador, idEscolhido, podeVerTodosCaixas]);

  // Serviços que gravam (OS, despesa, peça) leem a loja ativa sem depender do React
  definirLojaAtivaGlobal(valor.lojaAtiva?.id_loja ?? null);
  // Configurações em uso (nome, logo, telefone, mensagens, termos...) seguem a loja ativa
  const lojaAtivaAtual = valor.lojaAtiva;
  definirLojaDasConfiguracoes(lojaAtivaAtual);
  definirLojasGlobais(lojas);
  useEffect(() => {
    // Avisa as telas que leem as configurações (cabeçalho, Painel, Configurações)
    window.dispatchEvent(new Event('storage_configs_updated'));
  }, [lojaAtivaAtual]);

  const trocarLojaAtiva = useCallback(
    (idLoja: string) => {
      setEscolha({ chave, id: idLoja });
      try {
        window.localStorage.setItem(chave, idLoja);
      } catch {
        // sem armazenamento: vale só nesta aba
      }
    },
    [chave]
  );

  const contexto = useMemo(() => ({ ...valor, trocarLojaAtiva }), [valor, trocarLojaAtiva]);
  return <LojaAtivaContext.Provider value={contexto}>{children}</LojaAtivaContext.Provider>;
};

export const useLojaAtiva = () => useContext(LojaAtivaContext);

/**
 * Caixa consultado em Painel e Relatórios: começa no caixa da loja ativa. Dono e administradores
 * podem escolher outro caixa ou todos somados (TODOS_CAIXAS); funcionário só os caixas das lojas dele.
 */
export function useEscopoCaixa() {
  const { caixaAtivo, caixasPermitidos, podeVerTodosCaixas, variosCaixas, filtrarCaixa } = useLojaAtiva();
  const [escolha, setEscolha] = useState<{ base: string | null; valor: string | null }>({ base: caixaAtivo, valor: caixaAtivo });
  // Trocou a loja ativa no cabeçalho: volta para o caixa dela
  const valido = (v: string | null) =>
    (v === TODOS_CAIXAS && podeVerTodosCaixas) || caixasPermitidos.some((g) => g.id === v);
  const escopo = escolha.base === caixaAtivo && valido(escolha.valor) ? escolha.valor : caixaAtivo;
  const opcoes = [
    ...caixasPermitidos.map((g) => ({ valor: g.id, rotulo: g.nome })),
    ...(podeVerTodosCaixas ? [{ valor: TODOS_CAIXAS, rotulo: 'Todos os caixas (somados)' }] : []),
  ];
  const grupoEscopo = caixasPermitidos.find((g) => g.id === escopo) || null;
  const setEscopo = useCallback((valor: string) => setEscolha({ base: caixaAtivo, valor }), [caixaAtivo]);
  return useMemo(
    () => ({
      escopo,
      setEscopo,
      /** Seletor só aparece com mais de um caixa para escolher. */
      opcoes: variosCaixas && opcoes.length > 1 ? opcoes : [],
      todos: escopo === TODOS_CAIXAS,
      grupoEscopo,
      /** Caixas somados no escopo (para a meta de "todos"). */
      gruposNoEscopo: escopo === TODOS_CAIXAS ? caixasPermitidos : grupoEscopo ? [grupoEscopo] : [],
      filtrar: <T,>(lista: T[], lojaDe?: (item: T) => string | null | undefined) => filtrarCaixa(lista, escopo, lojaDe),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [escopo, setEscopo, variosCaixas, caixasPermitidos, filtrarCaixa]
  );
}

/** Chama recarregar quando a loja ativa muda para outro caixa (a tela filtra pelo caixa ativo). */
export function useAoTrocarCaixa(recarregar: () => void) {
  const { caixaAtivo } = useLojaAtiva();
  const anterior = useRef(caixaAtivo);
  useEffect(() => {
    if (anterior.current === caixaAtivo) return;
    anterior.current = caixaAtivo;
    recarregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caixaAtivo]);
}
