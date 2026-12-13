import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
import { Badge, Campo, FiltroSegmentado, Modal, Secao, Toggle, inputCls } from '../../components/cadastros/ui';
import { AutorizacaoAdministrativa } from '../../components/AutorizacaoAdministrativa';
import { useOperador } from '../../contexts/OperadorContext';
import { useLojaAtiva } from '../../contexts/LojaAtivaContext';
import { comAutorizacaoAdmin } from '../../services/acesso';
import { diaLocalDaData, obterConfiguracoesLojaSincrono } from '../../services/api';
import { type Cliente, type Fornecedor, criarClienteRapido, listarClientes } from '../../services/cadastros';
import { listarTecnicos, tecnicosParaEscolha, type Tecnico } from '../../services/comissoes';
import {
  type OpcaoPagamentoOS,
  OPCOES_PAGAMENTO_NATIVAS,
  carregarOpcoesPagamento,
  parcelasMaximas,
  taxaDaForma,
} from '../../services/formasPagamentoOS';
import { caixaDaLoja, lojaDoRegistro } from '../../services/lojaAtiva';
import {
  ARMAZENAMENTOS,
  ROTULO_CONDICAO,
  type AnuncioVitrine,
  type CondicaoAparelho,
  type UnidadeVitrine,
  nomeAparelho,
} from '../../services/vitrine';
import {
  type DocumentoVenda,
  type VendaVitrine,
  ROTULO_DOCUMENTO,
  editarVenda,
  garantiaPadrao,
  numeroVenda,
  registrarVenda,
} from '../../services/vendasVitrine';
import { listarDespesasSeDisponivel } from '../../services/despesas';
import { mesDe } from '../../utils/meses';
import { formatarMoeda, formatarValor, mascaraCpfCnpj, mascaraTelefone, validarTelefone } from '../../utils/formatadores';
import { InputValor } from '../../components/InputValor';

const lerValor = (s: string): number | null => {
  const t = s.trim().replace(/^R\$\s*/i, '');
  if (t === '') return null;
  // Padrão brasileiro: ponto é separador de milhar e vírgula é o decimal ("1.234,50")
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const valorOuZero = (s: string) => {
  const n = lerValor(s);
  return n != null && Number.isFinite(n) ? n : 0;
};
const arred = (v: number) => Math.round(v * 100) / 100;
const limparImei = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
let sequencia = 0;
const novaChave = () => `k${++sequencia}`;

interface LinhaItem {
  chave: string;
  id_unidade: string;
  valor: string;
  garantiaDias: string;
  fabricante: boolean;
  /** Custo e fornecedor: vêm do estoque e podem ser corrigidos aqui (a unidade é atualizada ao salvar). */
  custo: string;
  idFornecedor: string;
}

interface LinhaTroca {
  chave: string;
  /** Troca já registrada (edição da venda). */
  id_troca?: string;
  marca: string;
  modelo: string;
  armazenamento: string;
  cor: string;
  condicao: CondicaoAparelho;
  imei: string;
  bateria: string;
  valor: string;
}

interface LinhaExtra {
  chave: string;
  descricao: string;
  valor: string;
}

interface LinhaPagamento {
  chave: string;
  forma: string;
  valor: string;
  parcelas: number;
  maquininhaId: string;
  /** Cliente paga a taxa da maquininha por cima; a loja recebe o valor cheio. */
  repassar: boolean;
}

const botaoAdicionar =
  'px-3 py-2 rounded-xl border border-dashed border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5';
const botaoRemover = 'p-2 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800/50 transition shrink-0';

export const JanelaVenda: React.FC<{
  anuncios: AnuncioVitrine[];
  unidades: UnidadeVitrine[];
  fornecedores: Fornecedor[];
  /** Anúncio do card "Vender": já entra uma unidade dele no carrinho. */
  anuncioInicial?: AnuncioVitrine | null;
  /** Venda já registrada: a janela abre preenchida e salva as alterações. */
  vendaEditar?: VendaVitrine | null;
  veCustos: boolean;
  onFechar: () => void;
  onVendido: (venda: { id_venda: string; numero: number; documento: DocumentoVenda }) => void;
}> = ({ anuncios, unidades, fornecedores, anuncioInicial, vendaEditar, veCustos, onFechar, onVendido }) => {
  const { operador } = useOperador();
  const { lojas, lojasPermitidas, lojaAtiva } = useLojaAtiva();
  const cfg = useMemo(() => obterConfiguracoesLojaSincrono(), []);
  const ehAdmin = !!operador && (operador.proprietario || operador.cargo === 'ADMIN');
  const hoje = diaLocalDaData(new Date().toISOString());

  const ini = vendaEditar || null;
  const editando = !!ini;

  // Lojas onde a venda pode ser lançada (as que o operador pode usar)
  const lojasVenda = useMemo(() => lojasPermitidas.filter((l) => l.ativo), [lojasPermitidas]);
  // Loja da venda: na edição, a da venda; no card "Vender", a loja do aparelho; senão, a loja ativa
  const [idLojaEscolhida, setIdLojaEscolhida] = useState(() => {
    if (ini) return ini.id_loja || '';
    const doAparelho = anuncioInicial?.id_loja;
    if (doAparelho && lojasVenda.some((l) => l.id_loja === doAparelho)) return doAparelho;
    return lojaAtiva?.id_loja || lojasVenda[0]?.id_loja || '';
  });
  useEffect(() => {
    if (!ini && !idLojaEscolhida && lojaAtiva) setIdLojaEscolhida(lojaAtiva.id_loja);
  }, [ini, idLojaEscolhida, lojaAtiva]);
  // Aparelhos disponíveis nas lojas do caixa da loja da venda
  const lojaDaVenda = lojas.find((l) => l.id_loja === idLojaEscolhida) || (ini ? lojaDoRegistro(lojas, ini.id_loja) : lojaAtiva);
  // Opções do seletor: na edição, a loja atual da venda entra mesmo se não estiver entre as permitidas
  const opcoesLoja = useMemo(
    () => (lojaDaVenda && !lojasVenda.some((l) => l.id_loja === lojaDaVenda.id_loja) ? [lojaDaVenda, ...lojasVenda] : lojasVenda),
    [lojaDaVenda, lojasVenda]
  );
  const caixa = lojaDaVenda ? caixaDaLoja(lojaDaVenda) : null;
  const unidadesDaVenda = useMemo(() => new Set((ini?.itens || []).map((i) => i.id_unidade).filter(Boolean) as string[]), [ini]);
  const anuncioPorId = useMemo(() => new Map(anuncios.map((a) => [a.id_anuncio, a])), [anuncios]);
  const disponiveis = useMemo(
    () =>
      unidades.filter((u) => {
        if (u.status !== 'DISPONIVEL' && !unidadesDaVenda.has(u.id_unidade)) return false;
        const a = anuncioPorId.get(u.id_anuncio);
        if (!a) return false;
        if (!caixa || lojas.length === 0) return true;
        const loja = lojaDoRegistro(lojas, a.id_loja);
        return !loja || caixaDaLoja(loja) === caixa;
      }),
    [unidades, anuncioPorId, caixa, lojas, unidadesDaVenda]
  );
  const unidadePorId = useMemo(() => new Map(unidades.map((u) => [u.id_unidade, u])), [unidades]);

  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [tecnicos, setTecnicos] = useState<Tecnico[]>([]);
  const [opcoes, setOpcoes] = useState<OpcaoPagamentoOS[]>(OPCOES_PAGAMENTO_NATIVAS);

  const [cliente, setCliente] = useState<Cliente | null>(() =>
    ini?.id_cliente
      ? ({
          id_cliente: ini.id_cliente,
          nome: ini.cliente_nome,
          whatsapp: ini.cliente_whatsapp || '',
          cpf_cnpj: ini.cliente_documento || '',
          lojista: ini.lojista,
        } as Cliente)
      : null
  );
  const [buscaCliente, setBuscaCliente] = useState('');
  const [novoCliente, setNovoCliente] = useState<{ nome: string; whatsapp: string; cpf: string; lojista: boolean } | null>(null);
  const [lojista, setLojista] = useState(ini?.lojista || false);

  const [itens, setItens] = useState<LinhaItem[]>(() =>
    (ini?.itens || [])
      .filter((i) => i.id_unidade)
      .map((i) => ({
        chave: novaChave(),
        id_unidade: i.id_unidade as string,
        valor: formatarValor(i.valor),
        garantiaDias: String(i.garantia_dias),
        fabricante: i.garantia_fabricante,
        custo: formatarValor(i.custo ?? 0),
        idFornecedor: unidades.find((u) => u.id_unidade === i.id_unidade)?.id_fornecedor || '',
      }))
  );
  const [buscaAparelho, setBuscaAparelho] = useState('');
  const [desconto, setDesconto] = useState(ini && ini.desconto > 0 ? formatarValor(ini.desconto) : '');
  const [trocas, setTrocas] = useState<LinhaTroca[]>(() =>
    (ini?.trocas || []).map((t) => ({
      chave: novaChave(),
      id_troca: t.id_troca,
      marca: t.marca || '',
      modelo: t.modelo,
      armazenamento: t.armazenamento || '',
      cor: t.cor || '',
      condicao: t.condicao,
      imei: t.imei || '',
      bateria: t.bateria != null ? String(t.bateria) : '',
      valor: formatarValor(t.valor_abatido),
    }))
  );
  const [extras, setExtras] = useState<LinhaExtra[]>(() =>
    (ini?.custos_extras || []).map((e) => ({ chave: novaChave(), descricao: e.descricao, valor: formatarValor(e.valor) }))
  );
  const [pagamentos, setPagamentos] = useState<LinhaPagamento[]>(() =>
    ini && ini.pagamentos.length > 0
      ? ini.pagamentos.map((p) => ({
          chave: novaChave(),
          forma: p.forma,
          valor: formatarValor(p.valor),
          parcelas: p.parcelas,
          maquininhaId: cfg.maquininhas.find((m) => m.nome === p.maquininha)?.id || cfg.maquininhaPadraoId,
          repassar: p.taxa_repassada > 0,
        }))
      : [{ chave: novaChave(), forma: 'PIX', valor: '', parcelas: 1, maquininhaId: cfg.maquininhaPadraoId, repassar: false }]
  );
  // Na edição os pagamentos já vêm preenchidos: não acompanham o total sozinhos
  const pagamentoEditado = useRef(editando);
  const [formaDiferenca, setFormaDiferenca] = useState(ini?.forma_diferenca || 'PIX');
  const [vendedor, setVendedor] = useState(ini ? ini.id_vendedor || '' : operador?.idFuncionario || '');
  const [dataVenda, setDataVenda] = useState(ini?.data_venda.slice(0, 10) || hoje);
  const [documento, setDocumento] = useState<DocumentoVenda>(ini?.documento || 'GARANTIA');
  const [observacoes, setObservacoes] = useState(ini?.observacoes || '');
  // Edição: avisa se a comissão de vendas do mês já foi lançada como despesa
  const [mesesComissaoLancada, setMesesComissaoLancada] = useState<string[]>([]);

  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [pedirAdmin, setPedirAdmin] = useState(false);

  useEffect(() => {
    listarClientes()
      .then(setClientes)
      .catch(() => setClientes([]));
    listarTecnicos().then(setTecnicos);
    carregarOpcoesPagamento(operador?.lojas || []).then(setOpcoes);
  }, [operador]);

  useEffect(() => {
    if (!editando) return;
    listarDespesasSeDisponivel().then((despesas) =>
      setMesesComissaoLancada(
        despesas.filter((d) => d.descricao.trim().toLowerCase().startsWith('comissão vendas de aparelhos')).map((d) => mesDe(d.data))
      )
    );
  }, [editando]);
  const comissaoJaLancada =
    editando && [ini!.data_venda.slice(0, 7), dataVenda.slice(0, 7)].some((m) => mesesComissaoLancada.includes(m));
  const itensSemEstoque = (ini?.itens || []).filter((i) => !i.id_unidade).length;

  // Valor e garantia padrão de uma unidade (cliente final ou lojista)
  const padraoDaUnidade = (idUnidade: string, ehLojista: boolean): Pick<LinhaItem, 'valor' | 'garantiaDias' | 'fabricante'> => {
    const a = anuncioPorId.get(unidadePorId.get(idUnidade)?.id_anuncio || '');
    const valor = a ? (ehLojista && a.venda_lojista && a.valor_lojista != null ? a.valor_lojista : a.valor_cliente) : 0;
    const g = garantiaPadrao(a?.condicao || 'SEMINOVO', ehLojista, cfg);
    return { valor: formatarValor(valor), garantiaDias: String(g.dias), fabricante: g.fabricante };
  };

  const adicionarUnidade = (idUnidade: string) => {
    if (itens.some((i) => i.id_unidade === idUnidade)) return;
    const u = unidadePorId.get(idUnidade);
    setItens((atual) => [
      ...atual,
      {
        chave: novaChave(),
        id_unidade: idUnidade,
        ...padraoDaUnidade(idUnidade, lojista),
        custo: formatarValor(u?.custo ?? 0),
        idFornecedor: u?.id_fornecedor || '',
      },
    ]);
    setBuscaAparelho('');
  };

  // Card "Vender": a primeira unidade disponível do anúncio
  const iniciou = useRef(false);
  useEffect(() => {
    if (iniciou.current || !anuncioInicial) return;
    iniciou.current = true;
    const u = disponiveis.find((x) => x.id_anuncio === anuncioInicial.id_anuncio);
    if (u) adicionarUnidade(u.id_unidade);
    else setErro('Este aparelho não tem unidade disponível no caixa da loja escolhida.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anuncioInicial, disponiveis]);

  // Trocou a loja da venda: aparelhos de outro caixa saem do carrinho (o caixa de cada loja é separado)
  const trocarLojaVenda = (id: string) => {
    setIdLojaEscolhida(id);
    const nova = lojas.find((l) => l.id_loja === id);
    if (!nova) return;
    const novoCaixa = caixaDaLoja(nova);
    const fora = itens.filter((i) => {
      const a = anuncioPorId.get(unidadePorId.get(i.id_unidade)?.id_anuncio || '');
      const loja = a ? lojaDoRegistro(lojas, a.id_loja) : null;
      return !!loja && caixaDaLoja(loja) !== novoCaixa;
    });
    if (fora.length === 0) return setErro('');
    setItens((atual) => atual.filter((i) => !fora.some((f) => f.chave === i.chave)));
    setErro(
      `${fora.length === 1 ? 'Um aparelho saiu' : `${fora.length} aparelhos saíram`} da venda: ${nova.nome} tem caixa separado da loja ${fora.length === 1 ? 'dele' : 'deles'}.`
    );
  };

  // Cliente lojista: valores e garantias voltam ao padrão do tipo de cliente
  const aplicarLojista = (ehLojista: boolean) => {
    setLojista(ehLojista);
    setItens((atual) => atual.map((i) => ({ ...i, ...padraoDaUnidade(i.id_unidade, ehLojista) })));
  };

  const escolherCliente = (c: Cliente) => {
    setCliente(c);
    setBuscaCliente('');
    setNovoCliente(null);
    aplicarLojista(!!c.lojista);
  };

  const salvarNovoCliente = async () => {
    if (!novoCliente) return;
    if (novoCliente.nome.trim().length < 2) return setErro('Informe o nome do cliente.');
    if (!validarTelefone(novoCliente.whatsapp)) return setErro('Informe um WhatsApp válido do cliente.');
    setErro('');
    try {
      const id = await criarClienteRapido({
        nome: novoCliente.nome,
        whatsapp: novoCliente.whatsapp,
        cpf_cnpj: novoCliente.cpf,
        lojista: novoCliente.lojista,
      });
      const c: Cliente = {
        id_cliente: id,
        nome: novoCliente.nome.trim(),
        whatsapp: novoCliente.whatsapp.trim(),
        cpf_cnpj: novoCliente.cpf.trim(),
        lojista: novoCliente.lojista,
      } as Cliente;
      setClientes((atual) => [...atual, c]);
      escolherCliente(c);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível cadastrar o cliente.');
    }
  };

  const clientesEncontrados = useMemo(() => {
    const termo = buscaCliente.trim().toLowerCase();
    if (termo.length < 2) return [];
    const digitos = termo.replace(/\D/g, '');
    return clientes
      .filter(
        (c) =>
          c.nome.toLowerCase().includes(termo) ||
          (digitos.length >= 3 && `${c.whatsapp || ''} ${c.cpf_cnpj || ''}`.replace(/\D/g, '').includes(digitos))
      )
      .slice(0, 8);
  }, [clientes, buscaCliente]);

  const aparelhosEncontrados = useMemo(() => {
    const termo = buscaAparelho.trim().toLowerCase();
    const termoImei = limparImei(termo).toLowerCase();
    return disponiveis
      .filter((u) => !itens.some((i) => i.id_unidade === u.id_unidade))
      .filter((u) => {
        if (!termo) return true;
        const a = anuncioPorId.get(u.id_anuncio)!;
        return (
          nomeAparelho(a).toLowerCase().includes(termo) ||
          (termoImei.length >= 4 && (u.imei || '').toLowerCase().includes(termoImei))
        );
      })
      .slice(0, 12);
  }, [disponiveis, buscaAparelho, itens, anuncioPorId]);

  // Totais
  const subtotal = arred(itens.reduce((s, i) => s + valorOuZero(i.valor), 0));
  const valorDesconto = valorOuZero(desconto);
  const totalVenda = arred(subtotal - valorDesconto);
  const totalTroca = arred(trocas.reduce((s, t) => s + valorOuZero(t.valor), 0));
  const receber = arred(totalVenda - totalTroca);
  const totalExtras = arred(extras.reduce((s, e) => s + valorOuZero(e.valor), 0));
  const custoAparelhos = arred(itens.reduce((s, i) => s + valorOuZero(i.custo), 0));

  const opcaoDe = (forma: string) => opcoes.find((o) => o.valor === forma);
  const ehCartao = (forma: string) => {
    const tipo = opcaoDe(forma)?.tipo;
    return tipo === 'CARTAO_CREDITO' || tipo === 'CARTAO_DEBITO';
  };
  const calculoPagamentos = pagamentos.map((p) => {
    const valor = valorOuZero(p.valor);
    const taxa = taxaDaForma(opcaoDe(p.forma), p.parcelas, p.maquininhaId);
    const temTaxa = valor > 0 && (taxa.percentual > 0 || taxa.fixa > 0) && taxa.percentual < 100;
    const taxaSobreValor = temTaxa ? Math.min(valor, arred((valor * taxa.percentual) / 100 + taxa.fixa)) : 0;
    // Repassada: o cliente paga valor + taxa, calculado para a loja receber o valor cheio depois da taxa
    const repassada = temTaxa && p.repassar;
    const cobrado = repassada ? arred((valor + taxa.fixa) / (1 - taxa.percentual / 100)) : valor;
    const taxaRepassada = repassada ? arred(cobrado - valor) : 0;
    const valorTaxa = repassada ? 0 : taxaSobreValor;
    return { ...p, valorNum: valor, percentual: taxa.percentual, temTaxa, valorTaxa, taxaRepassada, cobrado };
  });
  const totalPago = arred(calculoPagamentos.reduce((s, p) => s + p.valorNum, 0));
  const totalTaxas = receber > 0 ? arred(calculoPagamentos.reduce((s, p) => s + p.valorTaxa, 0)) : 0;
  const falta = arred(receber - totalPago);
  const lucro = arred(totalVenda - totalTaxas - custoAparelhos - totalExtras);

  // Um pagamento só e sem edição manual: acompanha o valor a receber
  useEffect(() => {
    if (pagamentoEditado.current || pagamentos.length !== 1) return;
    const alvo = receber > 0 ? formatarValor(receber) : '';
    if (pagamentos[0].valor !== alvo) setPagamentos((atual) => [{ ...atual[0], valor: alvo }]);
  }, [receber, pagamentos]);

  const alterarItem = (chave: string, campos: Partial<LinhaItem>) =>
    setItens((atual) => atual.map((i) => (i.chave === chave ? { ...i, ...campos } : i)));
  const alterarTroca = (chave: string, campos: Partial<LinhaTroca>) =>
    setTrocas((atual) => atual.map((t) => (t.chave === chave ? { ...t, ...campos } : t)));
  const alterarExtra = (chave: string, campos: Partial<LinhaExtra>) =>
    setExtras((atual) => atual.map((e) => (e.chave === chave ? { ...e, ...campos } : e)));
  const alterarPagamento = (chave: string, campos: Partial<LinhaPagamento>) => {
    if ('valor' in campos) pagamentoEditado.current = true;
    setPagamentos((atual) => atual.map((p) => (p.chave === chave ? { ...p, ...campos } : p)));
  };

  const retroativa = dataVenda < hoje;

  const validar = (): string | null => {
    if (!cliente) return 'Escolha ou cadastre o cliente da venda.';
    if (itens.length === 0) return 'Adicione pelo menos um aparelho.';
    for (const i of itens) {
      const v = lerValor(i.valor);
      if (v == null || !(v > 0)) return 'Informe o valor de venda de cada aparelho.';
      const dias = Number(i.garantiaDias);
      if (!i.fabricante && (!Number.isInteger(dias) || dias < 0 || dias > 3650)) return 'Garantia inválida (de 0 a 3650 dias).';
      if (veCustos) {
        const c = lerValor(i.custo);
        if (c != null && (!Number.isFinite(c) || c < 0)) return 'Custo inválido em um dos aparelhos.';
      }
    }
    const d = lerValor(desconto);
    if (d != null && (!Number.isFinite(d) || d < 0 || d >= subtotal)) return 'O desconto precisa ser menor que o valor dos aparelhos.';
    for (const t of trocas) {
      if (t.modelo.trim().length < 2) return 'Informe o modelo do aparelho recebido na troca.';
      const v = lerValor(t.valor);
      if (v == null || !(v > 0)) return 'Informe o valor abatido do aparelho recebido na troca.';
      const bat = Number(t.bateria);
      if (t.condicao === 'SEMINOVO' && (!Number.isInteger(bat) || bat < 1 || bat > 100))
        return 'Informe a saúde da bateria (de 1 a 100%) do aparelho seminovo recebido na troca.';
    }
    for (const e of extras) {
      const v = lerValor(e.valor);
      if (!e.descricao.trim() || v == null || !(v > 0)) return 'Informe a descrição e o valor de cada brinde ou custo extra.';
    }
    if (receber > 0) {
      if (calculoPagamentos.some((p) => p.valorNum < 0 || Number.isNaN(lerValor(p.valor) ?? 0))) return 'Valor de pagamento inválido.';
      if (Math.abs(falta) > 0.009) return `Os pagamentos precisam somar ${formatarMoeda(receber)}.`;
    } else if (receber < 0 && !formaDiferenca.trim()) {
      return 'Informe como a loja vai pagar a diferença ao cliente.';
    }
    if (dataVenda > hoje) return 'A data da venda não pode ser no futuro.';
    return null;
  };

  const gravar = (...args: Parameters<typeof registrarVenda>) =>
    ini ? editarVenda(ini.id_venda, ...args) : registrarVenda(...args);

  const enviar = async (tokenAdmin: string | null) => {
    if (!cliente) return;
    setSalvando(true);
    setErro('');
    try {
      const maquininhaNome = (id: string) => cfg.maquininhas.find((m) => m.id === id)?.nome || null;
      const resultado = await comAutorizacaoAdmin(tokenAdmin, () =>
        gravar(
          {
            // Na edição, sem trocar a loja, manda a loja original (mesmo vazia) para não mudar a venda de lugar
            id_loja: ini && idLojaEscolhida === (ini.id_loja || '') ? ini.id_loja : lojaDaVenda?.id_loja || null,
            id_cliente: cliente.id_cliente,
            lojista,
            id_vendedor: vendedor || null,
            data_venda: dataVenda,
            desconto: valorDesconto,
            documento,
            observacoes: observacoes.trim(),
            forma_diferenca: receber < 0 ? formaDiferenca.trim() : '',
            pagamentos:
              receber > 0
                ? calculoPagamentos
                    .filter((p) => p.valorNum > 0)
                    .map((p) => ({
                      forma: p.forma,
                      valor: p.valorNum,
                      parcelas: p.parcelas,
                      taxa_percentual: p.percentual,
                      valor_taxa: p.valorTaxa,
                      taxa_repassada: p.taxaRepassada,
                      maquininha: ehCartao(p.forma) ? maquininhaNome(p.maquininhaId) : null,
                    }))
                : [],
            custos_extras: extras.map((e) => ({ descricao: e.descricao.trim(), valor: valorOuZero(e.valor) })),
          },
          itens.map((i) => ({
            id_unidade: i.id_unidade,
            valor: valorOuZero(i.valor),
            garantia_dias: i.fabricante ? 0 : Number(i.garantiaDias) || 0,
            garantia_fabricante: i.fabricante,
            id_fornecedor: i.idFornecedor || null,
            // Quem não vê custos não manda o custo: fica o do estoque
            ...(veCustos ? { custo: valorOuZero(i.custo) } : {}),
          })),
          trocas.map((t) => ({
            id_troca: t.id_troca,
            marca: t.marca.trim(),
            modelo: t.modelo.trim(),
            armazenamento: t.armazenamento,
            cor: t.cor.trim(),
            condicao: t.condicao,
            imei: limparImei(t.imei),
            bateria: t.condicao === 'SEMINOVO' ? Number(t.bateria) : null,
            valor_abatido: valorOuZero(t.valor),
          }))
        )
      );
      onVendido({ ...resultado, documento });
    } catch (e: any) {
      setErro(e?.message || (editando ? 'Não foi possível salvar a venda.' : 'Não foi possível registrar a venda.'));
      setPedirAdmin(false);
    } finally {
      setSalvando(false);
    }
  };

  const confirmar = () => {
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    // Editar e lançar com data passada: só administrador ou com a liberação dele
    if ((editando || retroativa) && !ehAdmin) {
      setErro('');
      setPedirAdmin(true);
      return;
    }
    enviar(null);
  };

  const vendedores = tecnicosParaEscolha(tecnicos, vendedor);

  return (
    <Modal onFechar={salvando ? () => undefined : onFechar} largura="max-w-5xl">
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">{ini ? `Editar venda ${numeroVenda(ini)}` : 'Nova venda de aparelho'}</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {ini
              ? `${lojaDaVenda ? `Caixa de ${lojaDaVenda.nome}. ` : ''}Aparelho que sair da venda volta ao estoque. Trocar a loja leva a venda para o caixa dela.`
              : `${lojaDaVenda ? `Entra no caixa de ${lojaDaVenda.nome}. ` : ''}Aparelhos das lojas deste caixa.`}
          </p>
        </div>
        <button type="button" onClick={onFechar} disabled={salvando} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>

      <div className="max-h-[72dvh] overflow-y-auto grid grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2 p-5 space-y-6">
          {/* Cliente */}
          {/* Loja */}
          <Secao titulo="Loja da venda">
            {opcoesLoja.length > 1 ? (
              <select value={lojaDaVenda?.id_loja || ''} onChange={(e) => trocarLojaVenda(e.target.value)} className={inputCls()}>
                {opcoesLoja.map((l) => (
                  <option key={l.id_loja} value={l.id_loja}>
                    {l.nome}
                  </option>
                ))}
              </select>
            ) : (
              <p className="px-3.5 py-2.5 bg-[#080c14] border border-zinc-800/80 rounded-xl text-xs font-semibold text-zinc-200">
                {lojaDaVenda?.nome || lojasVenda[0]?.nome || 'Sua loja'}
              </p>
            )}
          </Secao>

          <Secao titulo="Cliente">
            {cliente ? (
              <div className="flex items-center justify-between gap-3 p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{cliente.nome}</p>
                  <p className="text-[11px] text-zinc-500">{[cliente.whatsapp, cliente.cpf_cnpj].filter(Boolean).join(' · ')}</p>
                </div>
                <button type="button" onClick={() => setCliente(null)} className="text-xs font-bold text-blue-400 hover:text-blue-300 transition shrink-0">
                  Trocar
                </button>
              </div>
            ) : novoCliente ? (
              <div className="space-y-3 p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Campo label="Nome" obrigatorio>
                    <input value={novoCliente.nome} onChange={(e) => setNovoCliente({ ...novoCliente, nome: e.target.value })} className={inputCls()} />
                  </Campo>
                  <Campo label="WhatsApp" obrigatorio>
                    <input
                      inputMode="tel"
                      value={novoCliente.whatsapp}
                      onChange={(e) => setNovoCliente({ ...novoCliente, whatsapp: mascaraTelefone(e.target.value) })}
                      placeholder="(11) 91234-5678"
                      className={inputCls()}
                    />
                  </Campo>
                  <Campo label="CPF/CNPJ">
                    <input
                      inputMode="numeric"
                      value={novoCliente.cpf}
                      onChange={(e) => setNovoCliente({ ...novoCliente, cpf: mascaraCpfCnpj(e.target.value) })}
                      className={inputCls()}
                    />
                  </Campo>
                </div>
                <Toggle
                  checked={novoCliente.lojista}
                  onChange={(v) => setNovoCliente({ ...novoCliente, lojista: v })}
                  label="Lojista (revendedor)"
                />
                <div className="flex gap-2 justify-end">
                  <button type="button" onClick={() => setNovoCliente(null)} className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-semibold transition">
                    Voltar
                  </button>
                  <button type="button" onClick={salvarNovoCliente} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition">
                    Cadastrar e usar
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="search"
                      value={buscaCliente}
                      onChange={(e) => setBuscaCliente(e.target.value)}
                      placeholder="Buscar por nome, WhatsApp ou CPF"
                      className={`${inputCls()} pl-9`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setNovoCliente({ nome: buscaCliente.trim(), whatsapp: '', cpf: '', lojista: false })}
                    className={botaoAdicionar}
                  >
                    <UserPlus size={14} /> Novo
                  </button>
                </div>
                {clientesEncontrados.length > 0 && (
                  <div className="border border-zinc-800/80 rounded-xl divide-y divide-zinc-800/60 overflow-hidden">
                    {clientesEncontrados.map((c) => (
                      <button
                        key={c.id_cliente}
                        type="button"
                        onClick={() => escolherCliente(c)}
                        className="w-full text-left px-3 py-2 hover:bg-zinc-800/50 transition flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm text-white truncate">{c.nome}</span>
                          <span className="block text-[11px] text-zinc-500">{c.whatsapp}</span>
                        </span>
                        {c.lojista && <Badge cor="azul">Lojista</Badge>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <Toggle
              checked={lojista}
              onChange={aplicarLojista}
              label="Venda para lojista"
              descricao="Usa o valor de lojista e a garantia de lojista. Os valores dos aparelhos voltam ao padrão ao mudar."
            />
          </Secao>

          {/* Aparelhos */}
          <Secao titulo="Aparelhos">
            {itens.length > 0 && (
              <div className="space-y-2">
                {itens.map((i) => {
                  const u = unidadePorId.get(i.id_unidade);
                  const a = u ? anuncioPorId.get(u.id_anuncio) : undefined;
                  return (
                    <div key={i.chave} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white">{a ? nomeAparelho(a) : 'Aparelho'}</p>
                          <p className="text-[11px] text-zinc-500">
                            {a && ROTULO_CONDICAO[a.condicao]}
                            {u?.imei && ` · IMEI ${u.imei}`}
                            {u?.bateria != null && ` · Bateria ${u.bateria}%`}
                          </p>
                        </div>
                        <button type="button" aria-label="Remover aparelho" onClick={() => setItens((x) => x.filter((y) => y.chave !== i.chave))} className={botaoRemover}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <Campo label="Valor (R$)" obrigatorio>
                          <InputValor value={i.valor} onChange={(v) => alterarItem(i.chave, { valor: v })} className={inputCls()} />
                        </Campo>
                        <Campo label="Garantia (dias)">
                          <input
                            inputMode="numeric"
                            value={i.fabricante ? '' : i.garantiaDias}
                            disabled={i.fabricante}
                            placeholder={i.fabricante ? 'Do fabricante' : '0'}
                            onChange={(e) => alterarItem(i.chave, { garantiaDias: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                            className={`${inputCls()} disabled:opacity-60`}
                          />
                        </Campo>
                        {a?.condicao === 'LACRADO' && (
                          <div className="flex items-end pb-1">
                            <Toggle checked={i.fabricante} onChange={(v) => alterarItem(i.chave, { fabricante: v })} label="Garantia do fabricante" />
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {veCustos && (
                          <Campo label="Custo (R$)">
                            <InputValor value={i.custo} onChange={(v) => alterarItem(i.chave, { custo: v })} className={inputCls()} />
                          </Campo>
                        )}
                        <Campo label="Fornecedor" className={veCustos ? 'sm:col-span-2' : 'sm:col-span-3'}>
                          <select value={i.idFornecedor} onChange={(e) => alterarItem(i.chave, { idFornecedor: e.target.value })} className={inputCls()}>
                            <option value="">Sem fornecedor</option>
                            {i.idFornecedor && !fornecedores.some((f) => f.id_fornecedor === i.idFornecedor) && (
                              <option value={i.idFornecedor}>{u?.fornecedor_nome || 'Fornecedor atual'}</option>
                            )}
                            {fornecedores.map((f) => (
                              <option key={f.id_fornecedor} value={f.id_fornecedor}>
                                {f.nome}
                              </option>
                            ))}
                          </select>
                        </Campo>
                      </div>
                      {u &&
                        ((veCustos && Math.abs(valorOuZero(i.custo) - (u.custo || 0)) > 0.009) || i.idFornecedor !== (u.id_fornecedor || '')) && (
                          <p className="text-[11px] text-blue-400">O estoque deste aparelho também fica com o novo {veCustos ? 'custo e fornecedor' : 'fornecedor'} ao salvar.</p>
                        )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="space-y-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="search"
                  value={buscaAparelho}
                  onChange={(e) => setBuscaAparelho(e.target.value)}
                  placeholder={`Adicionar aparelho: modelo ou IMEI (${disponiveis.length} disponíveis)`}
                  className={`${inputCls()} pl-9`}
                />
              </div>
              {(buscaAparelho.trim() || itens.length === 0) && (
                <div className="border border-zinc-800/80 rounded-xl divide-y divide-zinc-800/60 overflow-hidden max-h-60 overflow-y-auto">
                  {aparelhosEncontrados.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-zinc-500">Nenhum aparelho disponível encontrado.</p>
                  ) : (
                    aparelhosEncontrados.map((u) => {
                      const a = anuncioPorId.get(u.id_anuncio)!;
                      return (
                        <button
                          key={u.id_unidade}
                          type="button"
                          onClick={() => adicionarUnidade(u.id_unidade)}
                          className="w-full text-left px-3 py-2 hover:bg-zinc-800/50 transition flex items-center justify-between gap-2"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm text-white truncate">{nomeAparelho(a)}</span>
                            <span className="block text-[11px] text-zinc-500">
                              {ROTULO_CONDICAO[a.condicao]}
                              {u.imei && ` · IMEI ${u.imei}`}
                              {u.bateria != null && ` · ${u.bateria}%`}
                              {a.loja_nome && lojas.length > 1 && ` · ${a.loja_nome}`}
                            </span>
                          </span>
                          <span className="text-xs font-bold text-zinc-300 shrink-0">{formatarMoeda(a.valor_cliente)}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
            <div className="max-w-xs">
              <Campo label="Desconto (R$)">
                <InputValor value={desconto} onChange={(v) => setDesconto(v)} className={inputCls()} />
              </Campo>
            </div>
          </Secao>

          {/* Troca */}
          <Secao titulo="Aparelho na troca">
            <p className="text-[11px] text-zinc-500 -mt-1">
              Entra no estoque escondido da vitrine, marcado “Revisar”, com custo e preço iguais ao valor abatido.
            </p>
            {trocas.map((t) => (
              <div key={t.chave} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <FiltroSegmentado<CondicaoAparelho>
                    valor={t.condicao}
                    onChange={(v) => alterarTroca(t.chave, { condicao: v })}
                    opcoes={[
                      { valor: 'SEMINOVO', label: 'Seminovo' },
                      { valor: 'LACRADO', label: 'Lacrado' },
                    ]}
                  />
                  <button type="button" aria-label="Remover troca" onClick={() => setTrocas((x) => x.filter((y) => y.chave !== t.chave))} className={botaoRemover}>
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Campo label="Marca">
                    <input value={t.marca} onChange={(e) => alterarTroca(t.chave, { marca: e.target.value })} className={inputCls()} />
                  </Campo>
                  <Campo label="Modelo" obrigatorio>
                    <input value={t.modelo} onChange={(e) => alterarTroca(t.chave, { modelo: e.target.value })} className={inputCls()} />
                  </Campo>
                  <Campo label="Armazenamento">
                    <select value={t.armazenamento} onChange={(e) => alterarTroca(t.chave, { armazenamento: e.target.value })} className={inputCls()}>
                      <option value="">—</option>
                      {ARMAZENAMENTOS.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </Campo>
                  <Campo label="Cor">
                    <input value={t.cor} onChange={(e) => alterarTroca(t.chave, { cor: e.target.value })} className={inputCls()} />
                  </Campo>
                  <Campo label="IMEI/serial">
                    <input value={t.imei} onChange={(e) => alterarTroca(t.chave, { imei: limparImei(e.target.value) })} className={inputCls()} />
                  </Campo>
                  {t.condicao === 'SEMINOVO' && (
                    <Campo label="Bateria (%)" obrigatorio>
                      <input
                        inputMode="numeric"
                        value={t.bateria}
                        onChange={(e) => alterarTroca(t.chave, { bateria: e.target.value.replace(/\D/g, '').slice(0, 3) })}
                        className={inputCls()}
                      />
                    </Campo>
                  )}
                  <Campo label="Valor abatido (R$)" obrigatorio>
                    <InputValor value={t.valor} onChange={(v) => alterarTroca(t.chave, { valor: v })} className={inputCls()} />
                  </Campo>
                </div>
              </div>
            ))}
            {trocas.length < 10 && (
              <button
                type="button"
                onClick={() =>
                  setTrocas((x) => [
                    ...x,
                    { chave: novaChave(), marca: '', modelo: '', armazenamento: '', cor: '', condicao: 'SEMINOVO', imei: '', bateria: '', valor: '' },
                  ])
                }
                className={botaoAdicionar}
              >
                <Plus size={14} /> Adicionar aparelho na troca
              </button>
            )}
          </Secao>

          {/* Brindes (na edição, só para quem vê custos; os outros mantêm os brindes como estão) */}
          {(!editando || veCustos) && (
          <Secao titulo="Brindes e custos extras">
            {extras.map((e) => (
              <div key={e.chave} className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <Campo label="Descrição">
                    <input value={e.descricao} maxLength={80} onChange={(ev) => alterarExtra(e.chave, { descricao: ev.target.value })} placeholder="Ex.: capinha e película" className={inputCls()} />
                  </Campo>
                </div>
                <div className="w-28 sm:w-32 shrink-0">
                  <Campo label="Custo (R$)">
                    <InputValor value={e.valor} onChange={(v) => alterarExtra(e.chave, { valor: v })} className={inputCls()} />
                  </Campo>
                </div>
                <button type="button" aria-label="Remover" onClick={() => setExtras((x) => x.filter((y) => y.chave !== e.chave))} className={`${botaoRemover} mb-0.5`}>
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {extras.length < 20 && (
              <button type="button" onClick={() => setExtras((x) => [...x, { chave: novaChave(), descricao: '', valor: '' }])} className={botaoAdicionar}>
                <Plus size={14} /> Adicionar brinde ou custo
              </button>
            )}
          </Secao>
          )}

          {/* Pagamento */}
          <Secao titulo="Pagamento">
            {receber > 0 ? (
              <>
                {calculoPagamentos.map((p) => {
                  const opcao = opcaoDe(p.forma);
                  const maxParcelas = parcelasMaximas(opcao, p.maquininhaId);
                  return (
                    <div key={p.chave} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-4">
                        <Campo label="Forma">
                          <select value={p.forma} onChange={(e) => alterarPagamento(p.chave, { forma: e.target.value, parcelas: 1 })} className={inputCls()}>
                            {opcoes.map((o) => (
                              <option key={o.valor} value={o.valor}>
                                {o.rotulo}
                              </option>
                            ))}
                          </select>
                        </Campo>
                      </div>
                      {ehCartao(p.forma) && cfg.maquininhas.length > 1 && (
                        <div className="sm:col-span-3">
                          <Campo label="Maquininha">
                            <select value={p.maquininhaId} onChange={(e) => alterarPagamento(p.chave, { maquininhaId: e.target.value, parcelas: 1 })} className={inputCls()}>
                              {cfg.maquininhas.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.nome}
                                </option>
                              ))}
                            </select>
                          </Campo>
                        </div>
                      )}
                      {maxParcelas > 1 && (
                        <div className="sm:col-span-2">
                          <Campo label="Parcelas">
                            <select value={p.parcelas} onChange={(e) => alterarPagamento(p.chave, { parcelas: Number(e.target.value) })} className={inputCls()}>
                              {Array.from({ length: maxParcelas }, (_, n) => n + 1).map((n) => (
                                <option key={n} value={n}>
                                  {n}x
                                </option>
                              ))}
                            </select>
                          </Campo>
                        </div>
                      )}
                      <div className="sm:col-span-3">
                        <Campo label={p.valorTaxa > 0 ? `Valor · taxa ${formatarMoeda(p.valorTaxa)}` : 'Valor (R$)'}>
                          <InputValor value={p.valor} onChange={(v) => alterarPagamento(p.chave, { valor: v })} className={inputCls()} />
                        </Campo>
                      </div>
                      {p.temTaxa && (
                        <div className="col-span-2 sm:col-span-12 flex flex-wrap items-center gap-x-4 gap-y-1">
                          <Toggle checked={p.repassar} onChange={(v) => alterarPagamento(p.chave, { repassar: v })} label="Taxa repassada ao cliente" />
                          {p.repassar && (
                            <span className="text-xs text-zinc-400">
                              Cobrar <strong className="text-emerald-400">{formatarMoeda(p.cobrado)}</strong> na maquininha
                              {p.parcelas > 1 ? ` (${p.parcelas}x de ${formatarMoeda(Math.ceil((p.cobrado / p.parcelas) * 100) / 100)})` : ''} · taxa{' '}
                              {formatarMoeda(p.taxaRepassada)} paga pelo cliente
                            </span>
                          )}
                        </div>
                      )}
                      {pagamentos.length > 1 && (
                        <button
                          type="button"
                          aria-label="Remover pagamento"
                          onClick={() => setPagamentos((x) => x.filter((y) => y.chave !== p.chave))}
                          className={`${botaoRemover} mb-0.5 justify-self-start`}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-3">
                  {pagamentos.length < 4 && (
                    <button
                      type="button"
                      onClick={() => {
                        pagamentoEditado.current = true;
                        setPagamentos((x) => [
                          ...x,
                          { chave: novaChave(), forma: 'Dinheiro', valor: falta > 0 ? formatarValor(falta) : '', parcelas: 1, maquininhaId: cfg.maquininhaPadraoId, repassar: false },
                        ]);
                      }}
                      className={botaoAdicionar}
                    >
                      <Plus size={14} /> Dividir em outra forma
                    </button>
                  )}
                  {Math.abs(falta) > 0.009 && (
                    <span className="text-xs font-bold text-rose-400">
                      {falta > 0 ? `Falta ${formatarMoeda(falta)}` : `Passou ${formatarMoeda(-falta)}`}
                    </span>
                  )}
                </div>
              </>
            ) : receber < 0 ? (
              <div className="max-w-xs">
                <Campo label={`A loja paga ${formatarMoeda(-receber)} ao cliente por`}>
                  <select value={formaDiferenca} onChange={(e) => setFormaDiferenca(e.target.value)} className={inputCls()}>
                    {opcoes.map((o) => (
                      <option key={o.valor} value={o.valor}>
                        {o.rotulo}
                      </option>
                    ))}
                  </select>
                </Campo>
              </div>
            ) : (
              <p className="text-xs text-zinc-400">{itens.length ? 'A troca cobre o valor da venda: nada a receber.' : 'Adicione os aparelhos.'}</p>
            )}
          </Secao>

          {/* Dados da venda */}
          <Secao titulo="Dados da venda">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Campo label="Vendedor">
                <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} className={inputCls()}>
                  {!operador?.idFuncionario && <option value="">{operador?.nome || 'Eu'}</option>}
                  {operador?.idFuncionario && !vendedores.some((t) => t.id_funcionario === operador.idFuncionario) && (
                    <option value={operador.idFuncionario}>{operador.nome}</option>
                  )}
                  {vendedores.map((t) => (
                    <option key={t.id_funcionario} value={t.id_funcionario}>
                      {t.nome}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo label="Data da venda">
                <input type="date" value={dataVenda} max={hoje} onChange={(e) => setDataVenda(e.target.value || hoje)} className={inputCls()} />
              </Campo>
              <Campo label="Documento">
                <select value={documento} onChange={(e) => setDocumento(e.target.value as DocumentoVenda)} className={inputCls()}>
                  {(Object.keys(ROTULO_DOCUMENTO) as DocumentoVenda[]).map((d) => (
                    <option key={d} value={d}>
                      {ROTULO_DOCUMENTO[d]}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            {retroativa && (
              <p className="text-[11px] text-zinc-400">
                Venda com data passada: conta no mês de {new Date(`${dataVenda}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} e a
                garantia começa nessa data.{!ehAdmin && ' Precisa da liberação de um administrador.'}
              </p>
            )}
            <p className="text-[11px] text-zinc-500">
              {documento === 'GARANTIA'
                ? 'Termo de garantia: a loja responde pela garantia de cada aparelho, com os termos de Configurações › Vitrine.'
                : 'Recibo: comprova o pagamento, sem termo de garantia da loja.'}
            </p>
            <Campo label="Observações">
              <textarea rows={2} maxLength={500} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className={inputCls()} />
            </Campo>
          </Secao>
        </div>

        {/* Resumo */}
        <div className="p-5 bg-[#080c14] border-t lg:border-t-0 lg:border-l border-zinc-800/60 space-y-2 text-sm">
          <h4 className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-2">Resumo</h4>
          <Linha rotulo={`Aparelhos (${itens.length})`} valor={formatarMoeda(subtotal)} />
          {valorDesconto > 0 && <Linha rotulo="Desconto" valor={`− ${formatarMoeda(valorDesconto)}`} />}
          <Linha rotulo="Total da venda" valor={formatarMoeda(totalVenda)} forte />
          {totalTroca > 0 && <Linha rotulo="Aparelho na troca" valor={`− ${formatarMoeda(totalTroca)}`} />}
          {receber >= 0 ? (
            <Linha rotulo="A receber" valor={formatarMoeda(receber)} forte />
          ) : (
            <Linha rotulo="Loja paga ao cliente" valor={formatarMoeda(-receber)} forte />
          )}
          {totalTaxas > 0 && <Linha rotulo="Taxas" valor={`− ${formatarMoeda(totalTaxas)}`} />}
          {veCustos && (
            <div className="pt-2 mt-2 border-t border-zinc-800/60 space-y-2">
              <Linha rotulo="Custo dos aparelhos" valor={`− ${formatarMoeda(custoAparelhos)}`} />
              {totalExtras > 0 && <Linha rotulo="Brindes e extras" valor={`− ${formatarMoeda(totalExtras)}`} />}
              <div className="flex justify-between gap-2">
                <span className="text-zinc-400">Lucro</span>
                <span className={`font-extrabold tabular-nums ${lucro >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{formatarMoeda(lucro)}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="p-5 border-t border-zinc-800/60 space-y-3">
        {comissaoJaLancada && (
          <p className="text-xs text-blue-400 p-3 rounded-xl bg-blue-500/10 border border-blue-500/25">
            A comissão de vendas de aparelhos deste mês já foi lançada como despesa. Se a edição mudar o valor ou o lucro, ajuste a
            despesa em Despesas.
          </p>
        )}
        {itensSemEstoque > 0 && (
          <p className="text-xs text-zinc-400">
            {itensSemEstoque === 1 ? 'Um aparelho desta venda foi excluído do estoque e' : `${itensSemEstoque} aparelhos desta venda foram excluídos do estoque e`}{' '}
            sai da venda ao salvar.
          </p>
        )}
        {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
        {pedirAdmin ? (
          <AutorizacaoAdministrativa
            variante="compacta"
            recurso={editando ? 'editar vendas de aparelhos' : 'lançar venda com data passada'}
            textoBotao={salvando ? (editando ? 'Salvando…' : 'Registrando…') : editando ? 'Autorizar e salvar' : 'Autorizar e registrar'}
            onAutorizado={(admin) => enviar(admin.token)}
            onVoltar={() => setPedirAdmin(false)}
          />
        ) : (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onFechar} disabled={salvando} className="px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-semibold transition">
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={salvando}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition"
            >
              {salvando
                ? editando
                  ? 'Salvando…'
                  : 'Registrando…'
                : `${editando ? 'Salvar alterações' : 'Concluir venda'}${totalVenda > 0 ? ` · ${formatarMoeda(totalVenda)}` : ''}`}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};

const Linha: React.FC<{ rotulo: string; valor: string; forte?: boolean }> = ({ rotulo, valor, forte }) => (
  <div className="flex justify-between gap-2">
    <span className={forte ? 'text-zinc-200 font-semibold' : 'text-zinc-400'}>{rotulo}</span>
    <span className={`tabular-nums shrink-0 whitespace-nowrap ${forte ? 'text-white font-extrabold' : 'text-zinc-300'}`}>{valor}</span>
  </div>
);
