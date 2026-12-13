import React, { useState, useEffect, useMemo } from 'react';
import {
  buscarOrdensServico,
  obterConfiguracoesLojaSincrono,
  carregarConfiguracoesLoja,
  filtrarOrdensPorCompetenciaMensal,
  calcularResumoMetaFinanceira,
  contaNoFaturamento,
  diaLocalDaData,
  obterMetaFinanceiraConta,
} from '../services/api';
import { useEscopoCaixa } from '../contexts/LojaAtivaContext';
import { SeletorCaixa } from '../components/SeletorCaixa';
import { metaDosCaixas } from '../services/lojaAtiva';
import { AvisoErroCarregamento } from '../components/AvisoErroCarregamento';
import { FundoBancada } from '../components/FundoBancada';
import { LogoPassando } from '../components/LogoPassando';
import type { OrdemServico, StatusOS } from '../types';
import type { AbaSistema } from '../services/acesso';
import { formatarValor } from '../utils/formatadores';
import { contaComoAtendimento, custosOS, ehVendaAparelho, somar, valorBrutoOS, valorLiquidoOS } from '../utils/financeiroOS';
import { listarVendasSeDisponivel, vendasComoOrdens } from '../services/vendasVitrine';
import { useOperador } from '../contexts/OperadorContext';
import { type PecaEstoque, listarPecasEstoqueBaixo } from '../services/estoque';
import { type Despesa, listarDespesasSeDisponivel, situacaoDespesa, somarDespesas } from '../services/despesas';
import { type AnuncioVitrine, listarAnuncios } from '../services/vitrine';
import { type RetornoVitrine, listarRetornosSeDisponivel, retornoEmAndamento } from '../services/retornosVitrine';
import { CardGiratorio, type SlideCardGiratorio } from '../components/CardGiratorio';
import { CalendarX, Clock, CreditCard, ShieldAlert, ShoppingCart, Smartphone, Target, Wallet } from 'lucide-react';

const ICONE_CARD = 'w-3.5 h-3.5 sm:w-4 sm:h-4';
const dois = (n: number) => String(n).padStart(2, '0');

interface Props {
  onNavigate?: (tab: AbaSistema) => void;
  /** Abre Cadastros › Estoque de peças (alerta de estoque baixo) */
  onAbrirEstoque?: () => void;
  session?: any;
}

export const Dashboard: React.FC<Props> = ({ onNavigate, onAbrirEstoque, session }) => {
  const [ordens, setOrdens] = useState<OrdemServico[]>([]);
  // Vendas de aparelhos no formato de OS: entram só na meta e no financeiro do mês
  const [vendas, setVendas] = useState<OrdemServico[]>([]);
  // Peças sem estoque ou com estoque baixo (vazio se o estoque não estiver ativado)
  const [estoqueBaixoTodos, setEstoqueBaixo] = useState<PecaEstoque[]>([]);
  const [despesasVencidasTodas, setDespesasVencidas] = useState<Despesa[]>([]);
  // Aparelhos à venda e retornos de aparelhos (vazios sem o módulo ou sem permissão)
  const [anunciosTodos, setAnunciosTodos] = useState<AnuncioVitrine[]>([]);
  const [retornosTodos, setRetornosTodos] = useState<RetornoVitrine[]>([]);
  // Lojas separadas: o painel mostra o caixa escolhido (começa no da loja ativa; dono e administrador
  // podem ver outro caixa ou todos somados)
  const caixa = useEscopoCaixa();
  const estoqueBaixo = useMemo(() => caixa.filtrar(estoqueBaixoTodos), [estoqueBaixoTodos, caixa]);
  const despesasVencidas = useMemo(() => caixa.filtrar(despesasVencidasTodas), [despesasVencidasTodas, caixa]);
  const [loading, setLoading] = useState(true);
  // Horário em que o painel foi aberto (exibido em "Hoje na loja")
  const [horaAtual] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  );
  const [versaoConfig, setVersaoConfig] = useState(0);
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);

  // forcar = botão "Atualizar dados" (ignora o cache curto das ordens)
  const carregarOrdens = async (forcar = false) => {
    setLoading(true);
    setErroCarregamento(null);
    try {
      const [data, listaVendas] = await Promise.all([buscarOrdensServico(forcar), listarVendasSeDisponivel()]);
      setOrdens(data);
      setVendas(vendasComoOrdens(listaVendas));
      listarAnuncios()
        .then(setAnunciosTodos)
        .catch(() => setAnunciosTodos([]));
      listarRetornosSeDisponivel()
        .then(setRetornosTodos)
        .catch(() => setRetornosTodos([]));
    } catch (err: any) {
      console.error('Erro ao carregar Dashboard:', err);
      setErroCarregamento(err?.message || 'Verifique a conexão e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    carregarOrdens();
    listarPecasEstoqueBaixo().then(setEstoqueBaixo);
    // Sem acesso financeiro o banco não devolve despesas: a lista vem vazia e o aviso não aparece
    listarDespesasSeDisponivel()
      .then((lista) => setDespesasVencidas(lista.filter((d) => situacaoDespesa(d) === 'VENCIDA')))
      .catch(() => setDespesasVencidas([])); // só o aviso de vencidas: a falha não muda nenhum total
    carregarConfiguracoesLoja()
      .then(() => setVersaoConfig((v) => v + 1))
      .catch(() => {});

    const handleStorageUpdate = () => {
      setVersaoConfig((v) => v + 1);
    };
    window.addEventListener('storage_configs_updated', handleStorageUpdate);
    return () => window.removeEventListener('storage_configs_updated', handleStorageUpdate);
  }, []);

  const listaOrdens = useMemo(() => caixa.filtrar(ordens), [ordens, caixa]);
  const listaFinanceira = useMemo(() => [...listaOrdens, ...caixa.filtrar(vendas)], [listaOrdens, vendas, caixa]);
  const financeiroDoMes = useMemo(
    () => filtrarOrdensPorCompetenciaMensal(listaFinanceira).filter(contaNoFaturamento),
    [listaFinanceira]
  );

  // Nome do Responsável para a Saudação
  const primeiroNome = useMemo(() => {
    const cfg = obterConfiguracoesLojaSincrono(session?.user);
    const nomeCompleto =
      session?.user?.user_metadata?.nome_responsavel ||
      cfg.nomeLoja ||
      'Administrador';
    return (nomeCompleto || 'Administrador').split(' ')[0];
  }, [session, versaoConfig]);

  // Saudação Dinâmica com base na hora atual
  const saudacao = useMemo(() => {
    const hora = new Date().getHours();
    if (hora >= 5 && hora < 12) return 'Bom dia';
    if (hora >= 12 && hora < 18) return 'Boa tarde';
    return 'Boa noite';
  }, []);

  // Data por extenso formatada (ex: "18 de outubro de 2026")
  const dataHojeExtenso = useMemo(() => {
    return new Date().toLocaleDateString('pt-BR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, []);

  // CÁLCULOS DOS 4 CARDS SUPERIORES
  // 1. Na bancada (Aguardando Avaliação, Em Análise, Em Manutenção)
  const ordensNaBancada = useMemo(
    () =>
      listaOrdens.filter((os) =>
        ['AGUARDANDO_AVALIACAO', 'EM_ANALISE', 'EM_MANUTENCAO'].includes(os.status_os)
      ),
    [listaOrdens]
  );

  const aguardamDiagnostico = useMemo(
    () =>
      listaOrdens.filter((os) =>
        ['AGUARDANDO_AVALIACAO', 'EM_ANALISE'].includes(os.status_os)
      ).length,
    [listaOrdens]
  );

  // 2. Prontos para retirada
  const ordensProntas = useMemo(
    () => listaOrdens.filter((os) => os.status_os === 'PRONTO'),
    [listaOrdens]
  );

  const valorTotalProntos = useMemo(
    () =>
      ordensProntas.reduce(
        (acc, os) =>
          acc + Number(os.orcamentoCalculado?.valorTotalOrcamento || os.valor_total || 0),
        0
      ),
    [ordensProntas]
  );

  // 3. Aguardando Peça
  const ordensAguardandoPeca = useMemo(
    () => listaOrdens.filter((os) => os.status_os === 'AGUARDANDO_PECA'),
    [listaOrdens]
  );

  // Fornecedores distintos informados nas ordens que aguardam peça
  const fornecedoresAguardados = useMemo(
    () =>
      new Set(
        ordensAguardandoPeca
          .map((os) => (os.orcamentoCalculado?.fornecedorPeca || '').trim().toLowerCase())
          .filter(Boolean)
      ).size,
    [ordensAguardandoPeca]
  );

  // 4. Faturamento do Mês Atual e Lucro Líquido Real do Mês (coerente com Relatórios e com a Meta Mensal)
  const ordensDoMesAtual = useMemo(
    // Financeiro do mês: rascunhos e canceladas não entram (mesma regra de Relatórios e da meta)
    () => filtrarOrdensPorCompetenciaMensal(listaOrdens).filter(contaNoFaturamento),
    [listaOrdens]
  );

  const resumoMeta = useMemo(
    () =>
      calcularResumoMetaFinanceira(listaFinanceira, {
        user: session?.user,
        // Meta do caixa escolhido (ou a soma das metas, em todos os caixas)
        metaOverride: metaDosCaixas(caixa.gruposNoEscopo, (chaveCaixa) =>
          obterMetaFinanceiraConta({ user: session?.user, chaveCaixa })
        ),
      }),
    [listaFinanceira, session, versaoConfig, caixa]
  );

  const faturamentoMes = useMemo(() => somar(financeiroDoMes, valorBrutoOS), [financeiroDoMes]);

  // Lucro real: o que entrou de fato (líquido, já sem as taxas da maquininha) menos os custos
  // (peça, frete e garantia). Mesmas funções de Análises e relatórios (utils/financeiroOS).
  const custosTotais = useMemo(() => somar(financeiroDoMes, custosOS), [financeiroDoMes]);
  const liquidoMes = useMemo(() => somar(financeiroDoMes, valorLiquidoOS), [financeiroDoMes]);
  const lucroLiquidoReal = liquidoMes - custosTotais;

  // Faturamento, lucro, valores em R$ e meta só aparecem para quem tem acesso a Análises e relatórios.
  // Os demais veem indicadores operacionais (quantidade e andamento das ordens), sem valores.
  const { pode } = useOperador();
  const veFinanceiro = pode('tela_relatorios');

  // Indicadores operacionais do mês (ordens abertas no mês, sem rascunhos e cancelamentos)
  const ordensValidasDoMes = useMemo(
    () => ordensDoMesAtual.filter((os) => os.status_os !== 'RASCUNHO' && os.status_os !== 'CANCELADO'),
    [ordensDoMesAtual]
  );
  const concluidasNoMes = ordensValidasDoMes.filter((os) => os.status_os === 'PRONTO' || os.status_os === 'ENTREGUE').length;
  const entreguesNoMes = ordensValidasDoMes.filter((os) => os.status_os === 'ENTREGUE').length;
  const percentualConclusao =
    ordensValidasDoMes.length > 0 ? Math.round((concluidasNoMes / ordensValidasDoMes.length) * 100) : 0;
  const rotuloMes = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  // CÁLCULOS DO BLOCO "HOJE NA LOJA"
  const hojeStr = useMemo(() => {
    const hoje = new Date();
    return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  }, []);

  // Datas comparadas no horário local (antes, OS abertas depois das 21h caíam no dia seguinte)
  const entradasHoje = useMemo(
    () => listaOrdens.filter((os) => diaLocalDaData(os.data_abertura) === hojeStr).length,
    [listaOrdens, hojeStr]
  );

  // Ficaram prontas ou foram entregues hoje (antes contava todas as prontas, de qualquer data)
  const finalizadosHoje = useMemo(
    () =>
      listaOrdens.filter(
        (os) =>
          // Ficou pronta hoje e depois foi cancelada ou voltou para o reparo: não conta como finalizada
          (os.status_os === 'PRONTO' || os.status_os === 'ENTREGUE') &&
          (diaLocalDaData(os.checklistEntrada?.__dataPronto) === hojeStr || diaLocalDaData(os.data_conclusao) === hojeStr)
      ).length,
    [listaOrdens, hojeStr]
  );

  // Entregues hoje (antes contava todas as entregues desde sempre, dentro do card "Hoje na loja")
  const entreguesHoje = useMemo(
    () =>
      listaOrdens.filter((os) => os.status_os === 'ENTREGUE' && diaLocalDaData(os.data_conclusao) === hojeStr).length,
    [listaOrdens, hojeStr]
  );

  // Orçamento ainda por fechar: OS em avaliação/análise sem aprovação do cliente, ou OS em andamento sem
  // valor. Antes contava também rascunhos, canceladas e entregues sem valor, e o número só crescia.
  const orcamentosPendentes = useMemo(
    () =>
      listaOrdens.filter((os) => {
        if (['RASCUNHO', 'CANCELADO', 'ENTREGUE'].includes(os.status_os)) return false;
        const emAvaliacao = os.status_os === 'AGUARDANDO_AVALIACAO' || os.status_os === 'EM_ANALISE';
        return !os.orcamentoCalculado?.valorTotalOrcamento || (emAvaliacao && !os.checklistEntrada?.__orcamentoAprovadoEm);
      }).length,
    [listaOrdens]
  );

  // ================= QUADRADOS QUE GIRAM (3º: operação; 4º: dinheiro) =================
  const podeAparelhos = pode('tela_aparelhos');
  const mesStr = hojeStr.slice(0, 7);

  // OS com a previsão de entrega vencida (ainda não prontas)
  const ordensAtrasadas = useMemo(
    () =>
      listaOrdens
        .filter((os) => !['PRONTO', 'ENTREGUE', 'CANCELADO', 'RASCUNHO'].includes(os.status_os))
        .map((os) => ({ os, previsao: diaLocalDaData(os.data_prevista_entrega || os.checklistEntrada?.__dataPrevistaEntrega) }))
        .filter((x) => !!x.previsao && x.previsao < hojeStr),
    [listaOrdens, hojeStr]
  );
  const maiorAtrasoDias = ordensAtrasadas.reduce(
    (max, x) => Math.max(max, Math.round((Date.parse(`${hojeStr}T12:00:00`) - Date.parse(`${x.previsao}T12:00:00`)) / 86400000)),
    0
  );

  // Retornos em garantia: de aparelhos vendidos (em andamento) e de OS (registrados no mês)
  const retornosAparelhoAbertos = useMemo(
    () => caixa.filtrar(retornosTodos).filter(retornoEmAndamento).length,
    [retornosTodos, caixa]
  );
  const retornosOSNoMes = useMemo(
    () =>
      listaOrdens.reduce(
        (n, os) => n + (os.garantia?.listaRetornos || []).filter((r) => diaLocalDaData(r.dataRetorno).slice(0, 7) === mesStr).length,
        0
      ),
    [listaOrdens, mesStr]
  );

  // Aparelhos à venda disponíveis no caixa
  const estoqueAparelhos = useMemo(() => {
    const lista = caixa.filtrar(anunciosTodos).filter((a) => a.disponiveis > 0);
    return {
      unidades: lista.reduce((s, a) => s + a.disponiveis, 0),
      modelos: lista.length,
      valor: lista.reduce((s, a) => s + a.valor_cliente * a.disponiveis, 0),
    };
  }, [anunciosTodos, caixa]);

  // Recebido hoje: OS entregues hoje e vendas/movimentos de aparelhos de hoje, por forma de pagamento
  const recebidoHoje = useMemo(() => {
    const porForma = new Map<string, number>();
    listaFinanceira
      .filter(contaNoFaturamento)
      .filter((os) =>
        ehVendaAparelho(os)
          ? diaLocalDaData(os.data_abertura) === hojeStr
          : os.status_os === 'ENTREGUE' && diaLocalDaData(os.data_conclusao) === hojeStr
      )
      .forEach((os) => {
        const pagamentos = os.pagamentos?.length ? os.pagamentos : os.orcamentoCalculado?.pagamentos || [];
        if (pagamentos.length) {
          pagamentos.forEach((p) => porForma.set(p.forma || 'Não informada', (porForma.get(p.forma || 'Não informada') || 0) + Number(p.valor || 0)));
        } else {
          const forma = os.formaPagamento || os.forma_pagamento || 'Não informada';
          porForma.set(forma, (porForma.get(forma) || 0) + valorBrutoOS(os));
        }
      });
    const formas = [...porForma.entries()].filter(([, v]) => Math.abs(v) >= 0.01).sort((a, b) => b[1] - a[1]);
    return { total: formas.reduce((s, [, v]) => s + v, 0), formas };
  }, [listaFinanceira, hojeStr]);

  // Vendas de aparelhos (sem os ajustes de retorno)
  const vendasAparelhos = useMemo(() => {
    const ehVenda = (os: OrdemServico) => ehVendaAparelho(os) && contaComoAtendimento(os);
    const hoje = listaFinanceira.filter((os) => ehVenda(os) && contaNoFaturamento(os) && diaLocalDaData(os.data_abertura) === hojeStr);
    const mes = financeiroDoMes.filter(ehVenda);
    const qtd = (l: OrdemServico[]) => l.reduce((s, os) => s + (os.quantidadeAparelhos || 1), 0);
    return {
      qtdHoje: qtd(hoje),
      valorHoje: somar(hoje, valorBrutoOS),
      qtdMes: qtd(mes),
      valorMes: somar(mes, valorBrutoOS),
    };
  }, [listaFinanceira, financeiroDoMes, hojeStr]);
  const faturamentoAparelhosMes = useMemo(() => somar(financeiroDoMes.filter(ehVendaAparelho), valorBrutoOS), [financeiroDoMes]);

  const slidesOperacao: SlideCardGiratorio[] = [
    {
      chave: 'peca',
      titulo: 'Aguard. peça',
      icone: <Clock className={ICONE_CARD} />,
      valor: dois(ordensAguardandoPeca.length),
      detalhe:
        ordensAguardandoPeca.length === 0
          ? 'Nenhuma OS parada'
          : fornecedoresAguardados > 0
          ? `${fornecedoresAguardados} ${fornecedoresAguardados === 1 ? 'fornecedor' : 'fornecedores'}`
          : 'Fornecedor não informado',
    },
    {
      chave: 'atrasadas',
      titulo: 'OS atrasadas',
      icone: <CalendarX className={ICONE_CARD} />,
      cor: ordensAtrasadas.length > 0 ? 'vermelho' : 'verde',
      valor: dois(ordensAtrasadas.length),
      detalhe:
        ordensAtrasadas.length === 0
          ? 'Tudo dentro da previsão'
          : `A mais atrasada: ${maiorAtrasoDias} ${maiorAtrasoDias === 1 ? 'dia' : 'dias'}`,
    },
    {
      chave: 'retornos',
      titulo: 'Retornos em garantia',
      icone: <ShieldAlert className={ICONE_CARD} />,
      cor: (podeAparelhos ? retornosAparelhoAbertos : retornosOSNoMes) > 0 ? 'vermelho' : 'verde',
      valor: dois(podeAparelhos ? retornosAparelhoAbertos : retornosOSNoMes),
      detalhe: podeAparelhos
        ? `de aparelhos em andamento · ${retornosOSNoMes} de OS no mês`
        : `${retornosOSNoMes === 1 ? 'retorno' : 'retornos'} de OS no mês`,
    },
    podeAparelhos
      ? {
          chave: 'estoque',
          titulo: 'Aparelhos à venda',
          icone: <Smartphone className={ICONE_CARD} />,
          valor: dois(estoqueAparelhos.unidades),
          detalhe: [
            veFinanceiro
              ? `R$ ${formatarValor(estoqueAparelhos.valor)} na vitrine`
              : `${estoqueAparelhos.modelos} ${estoqueAparelhos.modelos === 1 ? 'modelo' : 'modelos'}`,
            estoqueBaixo.length > 0 && `${estoqueBaixo.length} ${estoqueBaixo.length === 1 ? 'peça' : 'peças'} abaixo do mínimo`,
          ]
            .filter(Boolean)
            .join(' · '),
        }
      : {
          chave: 'estoque',
          titulo: 'Estoque de peças',
          icone: <Smartphone className={ICONE_CARD} />,
          cor: estoqueBaixo.length > 0 ? 'vermelho' : 'azul',
          valor: dois(estoqueBaixo.length),
          detalhe: estoqueBaixo.length > 0 ? 'peças abaixo do mínimo' : 'Nenhuma peça abaixo do mínimo',
        },
  ];

  const textoFormas = recebidoHoje.formas.map(([forma, v]) => `${forma} R$ ${formatarValor(v)}`).join(' · ');
  const slidesDinheiro: SlideCardGiratorio[] = [
    {
      chave: 'faturamento',
      titulo: 'Faturamento (mês)',
      icone: <CreditCard className={ICONE_CARD} />,
      valor: `R$ ${formatarValor(faturamentoMes)}`,
      valorLongo: true,
      detalhe: `Lucro R$ ${formatarValor(lucroLiquidoReal)}${faturamentoAparelhosMes ? ` · aparelhos R$ ${formatarValor(faturamentoAparelhosMes)}` : ''}`,
    },
    {
      chave: 'hoje',
      titulo: 'Recebido hoje',
      icone: <Wallet className={ICONE_CARD} />,
      cor: 'verde',
      valor: `R$ ${formatarValor(recebidoHoje.total)}`,
      valorLongo: true,
      detalhe: textoFormas || 'Nenhum recebimento hoje',
      dica: textoFormas ? `${textoFormas} (OS entregues e vendas de aparelhos de hoje)` : undefined,
    },
    {
      chave: 'aparelhos',
      titulo: 'Aparelhos vendidos hoje',
      icone: <ShoppingCart className={ICONE_CARD} />,
      cor: 'verde',
      valor: dois(vendasAparelhos.qtdHoje),
      detalhe: `R$ ${formatarValor(vendasAparelhos.valorHoje)} hoje · ${vendasAparelhos.qtdMes} no mês (R$ ${formatarValor(vendasAparelhos.valorMes)})`,
    },
    {
      chave: 'meta',
      titulo: 'Meta de lucro',
      icone: <Target className={ICONE_CARD} />,
      cor: resumoMeta.metaBatida ? 'verde' : 'azul',
      valor: resumoMeta.metaConfigurada ? `${resumoMeta.percentualAtingido.toLocaleString('pt-BR')}%` : '--',
      detalhe: !resumoMeta.metaConfigurada
        ? 'Defina a meta em Configurações'
        : resumoMeta.metaBatida
        ? `Meta batida${resumoMeta.valorExcedente > 0 ? ` · +R$ ${formatarValor(resumoMeta.valorExcedente)}` : ''}`
        : `Faltam R$ ${formatarValor(resumoMeta.valorRestante)} de R$ ${formatarValor(resumoMeta.metaDefinida)}`,
    },
  ];

  // Formatação de data da tabela (ex: "17 out, 09:42")
  const formatarDataEntrada = (dataIso?: string) => {
    if (!dataIso) return '--';
    const d = new Date(dataIso);
    const dia = d.getDate();
    const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const mes = meses[d.getMonth()];
    const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${dia} ${mes}, ${hora}`;
  };

  // Helper de Status com o Estilo Exato do Figma
  const renderStatusBadge = (status: StatusOS) => {
    switch (status) {
      case 'RASCUNHO':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-white/5 text-zinc-300 border border-white/20 border-dashed">
            Rascunho
          </span>
        );
      case 'EM_MANUTENCAO':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-blue-600/25 text-blue-200 border border-blue-500/50">
            Em bancada
          </span>
        );
      case 'AGUARDANDO_PECA':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-blue-500/5 text-blue-300 border border-blue-400/40 border-dashed">
            Aguardando peça
          </span>
        );
      case 'PRONTO':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            Pronto
          </span>
        );
      case 'EM_ANALISE':
      case 'AGUARDANDO_AVALIACAO':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-blue-500/15 text-blue-400 border border-blue-500/25">
            Em diagnóstico
          </span>
        );
      case 'ENTREGUE':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-zinc-700/30 text-zinc-300 border border-zinc-700/40">
            Entregue
          </span>
        );
      case 'CANCELADO':
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/25">
            Cancelado
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold bg-zinc-800 text-zinc-300">
            {status}
          </span>
        );
    }
  };

  // 6 Ordens mais recentes para a tabela do Dashboard
  const ordensEmAndamento = useMemo(() => {
    return listaOrdens
      .filter((os) => os.status_os !== 'ENTREGUE' && os.status_os !== 'CANCELADO' && os.status_os !== 'RASCUNHO')
      .slice(0, 6);
  }, [listaOrdens]);
  // 1 ou 2 ordens: o espaço vazio do card ganha a logo animada
  const poucasOrdens = ordensEmAndamento.length > 0 && ordensEmAndamento.length <= 2;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-24 space-y-4">
        <div className="w-9 h-9 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
        <p className="text-xs text-zinc-400 font-semibold tracking-wider uppercase">
          Carregando painel operacional...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-8 max-w-[1600px] mx-auto font-sans pb-10 w-full min-w-0">
      {/* ================= CABEÇALHO DO PAINEL ================= */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold tracking-widest text-blue-400 uppercase">
            RESUMO OPERACIONAL
          </span>
          <h2 className="text-xl sm:text-3xl font-extrabold text-white mt-0.5 tracking-tight truncate">
            {saudacao}, {primeiroNome}
          </h2>
          <p className="text-[11px] sm:text-xs text-zinc-400 mt-0.5 truncate">
            Movimento em {dataHojeExtenso}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
        <SeletorCaixa opcoes={caixa.opcoes} valor={caixa.escopo} onChange={caixa.setEscopo} />
        <button
          onClick={() => carregarOrdens(true)}
          title="Atualizar dados"
          className="px-3 py-2 sm:px-4 sm:py-2 bg-[#0e1422] hover:bg-zinc-800 border border-zinc-800 rounded-xl text-xs font-semibold text-zinc-200 transition flex items-center space-x-1.5 shrink-0 shadow-sm"
        >
          <svg
            className="w-3.5 h-3.5 text-zinc-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          <span className="hidden sm:inline">Atualizar dados</span>
          <span className="sm:hidden text-[11px]">Atualizar</span>
        </button>
        </div>
      </div>

      {erroCarregamento && (
        <AvisoErroCarregamento mensagem={erroCarregamento} onTentarNovamente={() => carregarOrdens(true)} />
      )}

      {/* Despesas da loja vencidas e não pagas (só quem tem acesso financeiro) */}
      {despesasVencidas.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-rose-500/30 bg-rose-500/[0.06]">
          <div className="min-w-0">
            <p className="text-xs font-bold text-rose-400">
              {despesasVencidas.length === 1 ? '1 despesa vencida' : `${despesasVencidas.length} despesas vencidas`} · R${' '}
              {formatarValor(somarDespesas(despesasVencidas))}
            </p>
            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
              {despesasVencidas
                .slice(0, 4)
                .map((d) => d.descricao)
                .join(' · ')}
              {despesasVencidas.length > 4 ? ` · e mais ${despesasVencidas.length - 4}` : ''}
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('despesas')}
              className="px-3 py-1.5 rounded-xl bg-[#080c14] hover:bg-zinc-800/80 border border-zinc-800 text-xs font-semibold text-rose-400 transition shrink-0"
            >
              Ver despesas &rsaquo;
            </button>
          )}
        </div>
      )}

      {/* Alerta de estoque: peças sem estoque ou no mínimo definido */}
      {estoqueBaixo.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-rose-500/30 bg-rose-500/[0.06]">
          <div className="min-w-0">
            <p className="text-xs font-bold text-rose-400">
              {estoqueBaixo.length === 1 ? '1 peça precisa' : `${estoqueBaixo.length} peças precisam`} de reposição
            </p>
            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
              {estoqueBaixo
                .slice(0, 4)
                .map((p) => `${p.nome} (${Math.max(p.quantidade, 0)})`)
                .join(' · ')}
              {estoqueBaixo.length > 4 ? ` · e mais ${estoqueBaixo.length - 4}` : ''}
            </p>
          </div>
          {onAbrirEstoque && (
            <button
              type="button"
              onClick={onAbrirEstoque}
              className="px-3 py-1.5 rounded-xl bg-[#080c14] hover:bg-zinc-800/80 border border-zinc-800 text-xs font-semibold text-rose-400 transition shrink-0"
            >
              Ver estoque &rsaquo;
            </button>
          )}
        </div>
      )}

      {/* ================= 4 CARDS SUPERIORES: 2x2 NO MOBILE, 4 COLUNAS NO DESKTOP ================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Card 1: Na Bancada */}
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-xl sm:rounded-2xl p-3 sm:p-5 relative overflow-hidden shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-400 truncate">Na bancada</span>
            <div className="p-1 sm:p-2 rounded-md sm:rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 shrink-0">
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />
              </svg>
            </div>
          </div>
          <h3 className="text-xl sm:text-3xl font-extrabold text-white mt-1.5 sm:mt-3 tracking-tight">
            {String(ordensNaBancada.length).padStart(2, '0')}
          </h3>
          <p className="text-[10px] sm:text-[11px] text-zinc-400 mt-1 sm:mt-2 font-medium truncate">
            {aguardamDiagnostico} aguardam diagnóstico
          </p>
        </div>

        {/* Card 2: Prontos para Retirada */}
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-xl sm:rounded-2xl p-3 sm:p-5 relative overflow-hidden shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-400 truncate">Prontos</span>
            <div className="p-1 sm:p-2 rounded-md sm:rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
          </div>
          <h3 className="text-xl sm:text-3xl font-extrabold text-white mt-1.5 sm:mt-3 tracking-tight">
            {String(ordensProntas.length).padStart(2, '0')}
          </h3>
          <p className="text-[10px] sm:text-[11px] text-zinc-400 mt-1 sm:mt-2 font-medium truncate">
            {veFinanceiro
              ? `R$ ${valorTotalProntos.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} em serviços`
              : 'Aguardando retirada'}
          </p>
        </div>

        {/* Card 3: operação (gira entre aguardando peça, atrasadas, retornos e estoque) */}
        <CardGiratorio slides={slidesOperacao} />

        {/* Card 4: dinheiro (gira; acesso financeiro) ou Ordens do mês (demais funcionários) */}
        {veFinanceiro ? (
          <CardGiratorio slides={slidesDinheiro} atrasoInicial={4000} />
        ) : (
          <div className="bg-[#0c101a] border border-zinc-800/80 rounded-xl sm:rounded-2xl p-3 sm:p-5 relative overflow-hidden shadow-sm flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-medium text-zinc-400 truncate">Ordens (mês)</span>
              <div className="p-1 sm:p-2 rounded-md sm:rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 shrink-0">
                <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
            </div>
            <h3 className="text-xl sm:text-3xl font-extrabold text-white mt-1.5 sm:mt-3 tracking-tight">
              {String(ordensValidasDoMes.length).padStart(2, '0')}
            </h3>
            <p className="text-[10px] sm:text-[11px] text-zinc-400 mt-1 sm:mt-2 font-medium truncate">
              {entreguesNoMes} {entreguesNoMes === 1 ? 'entregue' : 'entregues'} no mês
            </p>
          </div>
        )}
      </div>

      {/* ================= BLOCO PRINCIPAL (3 CARDS ALINHADOS E COM ALTURA UNIFORME) ================= */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch min-w-0 w-full">
        {/* Card 1 (Esquerda - 7 colunas): Tabela de Ordens em Andamento */}
        <div className="lg:col-span-7 flex flex-col bg-[#0c101a] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-sm min-w-0 w-full h-full">
          <div className="p-5 border-b border-zinc-800/80 flex items-center justify-between gap-3">
            <div className="flex items-center space-x-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-white truncate">Ordens em andamento</h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                    {ordensEmAndamento.length}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5 truncate">Serviços que exigem acompanhamento</p>
              </div>
            </div>
            {onNavigate && (
              <button
                onClick={() => onNavigate('historico')}
                className="px-3 py-1.5 rounded-xl bg-[#080c14] hover:bg-zinc-800/80 border border-zinc-800 text-xs font-semibold text-blue-400 hover:text-blue-300 transition flex items-center space-x-1 shrink-0"
              >
                <span>Ver histórico</span>
                <span>&rsaquo;</span>
              </button>
            )}
          </div>

          {ordensEmAndamento.length === 0 ? (
            <div className="relative isolate flex-1 flex flex-col items-center justify-center p-10 sm:p-14 text-center overflow-hidden min-h-[320px]">
              <FundoBancada />
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-3 shadow-inner">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p className="text-sm font-bold text-zinc-200">Nenhuma ordem em andamento no momento</p>
              <p className="text-xs text-zinc-400 mt-1 max-w-sm">
                Todas as ordens de serviço foram finalizadas ou entregues.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('nova-os')}
                  className="mt-4 px-4 py-2 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-400 text-xs font-bold transition"
                >
                  + Abrir nova ordem
                </button>
              )}
            </div>
          ) : (
            <>
            {/* Lista compacta, sem rolagem lateral: celular, notebook e navegador com zoom. A tabela só
                cabe no card (560 px) a partir de ~1536 px de largura, por causa da barra lateral. */}
            <ul className={`2xl:hidden divide-y divide-zinc-800/40 overflow-x-hidden ${poucasOrdens ? 'lg:flex-none' : ''} flex-1`}>
              {ordensEmAndamento.map((os) => (
                <li key={os.id_os} className="px-4 py-3 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="font-mono font-bold text-blue-400 text-xs whitespace-nowrap">#{os.numero_os}</span>
                    <div className="min-w-0 overflow-hidden">{renderStatusBadge(os.status_os)}</div>
                  </div>
                  <p className="mt-1 text-sm truncate">
                    <span className="font-bold text-white">{os.cliente?.nome || 'Cliente Balcão'}</span>
                    <span className="text-zinc-400"> • {os.aparelho?.modelo || 'Smartphone'}</span>
                  </p>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span className="truncate">{os.servicoRealizado || os.defeitoRelatado || 'Manutenção geral'}</span>
                    <span className="whitespace-nowrap shrink-0">{formatarDataEntrada(os.data_abertura)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className={`hidden 2xl:block overflow-x-auto ${poucasOrdens ? 'lg:flex-none' : ''} flex-1`}>
              <table className="w-full text-left text-xs min-w-[560px]">
                <thead className="bg-[#090d15] text-[10px] text-zinc-400 uppercase tracking-wider border-b border-zinc-800/60">
                  <tr>
                    <th className="py-3 px-5 font-bold">ORDEM</th>
                    <th className="py-3 px-5 font-bold">CLIENTE</th>
                    <th className="py-3 px-5 font-bold">APARELHO / SERVIÇO</th>
                    <th className="py-3 px-5 font-bold">ENTRADA</th>
                    <th className="py-3 px-5 font-bold text-center">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/40">
                  {ordensEmAndamento.map((os) => (
                    <tr key={os.id_os} className="hover:bg-zinc-800/20 transition">
                      <td className="py-3.5 px-5 font-bold text-blue-400 font-mono whitespace-nowrap">
                        {os.numero_os}
                      </td>
                      <td className="py-3.5 px-5">
                        <p className="font-bold text-white text-xs">{os.cliente?.nome || 'Cliente Balcão'}</p>
                        <p className="text-[11px] text-zinc-400 mt-0.5">{os.cliente?.whatsapp || 'Sem telefone'}</p>
                      </td>
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-zinc-200 text-xs">
                          {os.aparelho?.modelo || 'Smartphone'}
                        </p>
                        <p className="text-[11px] text-zinc-400 mt-0.5 truncate max-w-[200px]">
                          {os.servicoRealizado || os.defeitoRelatado || 'Manutenção geral'}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-zinc-400 font-medium whitespace-nowrap">
                        {formatarDataEntrada(os.data_abertura)}
                      </td>
                      <td className="py-3.5 px-5 text-center">
                        {renderStatusBadge(os.status_os)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Com 1 ou 2 ordens sobra espaço no card (ele acompanha a altura da coluna da direita) */}
            {poucasOrdens && <LogoPassando className="hidden lg:flex flex-1 min-h-[200px] border-t border-zinc-800/40" />}
            </>
          )}
        </div>

        {/* Coluna Direita (5 colunas): Cards "Hoje na Loja" e "Meta de lucro" distribuídos com mesma proporção */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4 sm:gap-6 min-w-0 h-full">
          {/* Card 2: Hoje na loja */}
          <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between">
            <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white leading-tight">Hoje na loja</h3>
                  <p className="text-[11px] text-zinc-400">Resumo diário em tempo real</p>
                </div>
              </div>
              {horaAtual && (
                <span className="px-2.5 py-1 rounded-lg bg-[#080c14] border border-zinc-800 text-[11px] text-zinc-400 font-medium">
                  até {horaAtual}
                </span>
              )}
            </div>

            <div className="p-4 sm:p-5 grid grid-cols-2 gap-3 flex-1 items-stretch">
              {(
                [
                  ['Entradas', entradasHoje, 'bg-blue-500', 'border-blue-500/20 text-blue-400'],
                  ['Finalizados', finalizadosHoje, 'bg-emerald-500', 'border-emerald-500/20 text-emerald-400'],
                  ['Entregues', entreguesHoje, 'bg-zinc-300', 'border-zinc-500/20 text-zinc-200'],
                  ['Orçamentos pend.', orcamentosPendentes, 'bg-blue-500', 'border-blue-500/20 text-blue-400'],
                ] as const
              ).map(([rotulo, valor, corPonto, corDestaque]) => (
                <div
                  key={rotulo}
                  className="rounded-xl bg-[#080c14] border border-zinc-800/80 px-3.5 py-3 flex flex-col justify-between min-w-0 hover:border-zinc-700/80 transition"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] text-zinc-400 font-medium truncate">{rotulo}</span>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${corPonto}`} />
                  </div>
                  <div className="flex items-baseline justify-between mt-2">
                    <p className="text-2xl font-extrabold text-white tracking-tight">
                      {String(valor).padStart(2, '0')}
                    </p>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-zinc-900/60 ${corDestaque}`}>
                      hoje
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 3: Meta de lucro (acesso financeiro) ou Conclusão das ordens do mês */}
          {veFinanceiro ? (
            <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between">
              <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white leading-tight truncate">Meta de lucro</p>
                    <p className="text-[11px] text-zinc-400 truncate first-letter:uppercase">{resumoMeta.rotuloCompetencia}</p>
                  </div>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('relatorios')}
                    className="px-3 py-1.5 rounded-xl bg-[#080c14] hover:bg-zinc-800/80 border border-zinc-800 text-[11px] font-semibold text-blue-400 hover:text-blue-300 transition shrink-0"
                  >
                    {resumoMeta.metaConfigurada ? 'Editar meta' : 'Definir meta'} &rsaquo;
                  </button>
                )}
              </div>

              <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#080c14] border border-zinc-800/80">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                      LUCRO NO MÊS
                    </span>
                    <h4 className="text-lg sm:text-xl font-extrabold text-white mt-1 truncate">
                      R$ {formatarValor(resumoMeta.valorAlcancado)}
                    </h4>
                  </div>
                  <div className="p-3 rounded-xl bg-[#080c14] border border-zinc-800/80 text-right">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                      META DEFINIDA
                    </span>
                    <p className="text-lg sm:text-xl font-extrabold text-zinc-200 mt-1 truncate">
                      {resumoMeta.metaConfigurada
                        ? `R$ ${formatarValor(resumoMeta.metaDefinida)}`
                        : 'Não definida'}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {/* Barra de Progresso */}
                  <div className="w-full bg-zinc-800/80 rounded-full h-2.5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        resumoMeta.metaBatida ? 'bg-emerald-500' : 'bg-blue-600'
                      }`}
                      style={{ width: `${resumoMeta.percentualBarraVisual}%` }}
                    />
                  </div>

                  {resumoMeta.metaConfigurada ? (
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className={`font-bold ${resumoMeta.metaBatida ? 'text-emerald-400' : 'text-zinc-200'}`}>
                        {resumoMeta.percentualAtingido}% da meta mensal
                      </span>
                      <span className="text-zinc-400 font-medium">
                        {resumoMeta.valorExcedente > 0
                          ? `+ R$ ${formatarValor(resumoMeta.valorExcedente)} acima`
                          : resumoMeta.valorRestante > 0
                          ? `Faltam R$ ${formatarValor(resumoMeta.valorRestante)}`
                          : 'Meta concluída!'}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-zinc-400">Nenhuma meta configurada para este mês.</span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('relatorios')}
                          className="font-bold text-blue-400 hover:underline"
                        >
                          Configurar agora
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Card operacional: andamento das ordens do mês, sem nenhum valor financeiro */
            <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between">
              <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-bold text-white leading-tight">Conclusão das ordens do mês</p>
                  <p className="text-[11px] text-zinc-400 first-letter:uppercase">{rotuloMes}</p>
                </div>
              </div>

              <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#080c14] border border-zinc-800/80">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                      PRONTAS OU ENTREGUES
                    </span>
                    <h4 className="text-xl font-extrabold text-white mt-1">
                      {String(concluidasNoMes).padStart(2, '0')}
                    </h4>
                  </div>
                  <div className="p-3 rounded-xl bg-[#080c14] border border-zinc-800/80 text-right">
                    <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                      ABERTAS NO MÊS
                    </span>
                    <p className="text-xl font-extrabold text-zinc-200 mt-1">
                      {String(ordensValidasDoMes.length).padStart(2, '0')}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="w-full bg-zinc-800/80 rounded-full h-2.5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        ordensValidasDoMes.length > 0 && percentualConclusao === 100 ? 'bg-emerald-500' : 'bg-blue-600'
                      }`}
                      style={{ width: `${percentualConclusao}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    {ordensValidasDoMes.length > 0 ? (
                      <>
                        <span className="font-bold text-zinc-200">{percentualConclusao}% concluídas</span>
                        <span className="text-zinc-400 font-medium">
                          {ordensValidasDoMes.length - concluidasNoMes} em andamento
                        </span>
                      </>
                    ) : (
                      <span className="text-zinc-400">Nenhuma ordem aberta neste mês.</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};