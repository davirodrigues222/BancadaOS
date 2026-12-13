import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { Badge, Campo, FiltroSegmentado, Modal, Toggle, inputCls } from '../../../components/cadastros/ui';
import { AutorizacaoAdministrativa } from '../../../components/AutorizacaoAdministrativa';
import { InputValor } from '../../../components/InputValor';
import { useOperador } from '../../../contexts/OperadorContext';
import { useLojaAtiva } from '../../../contexts/LojaAtivaContext';
import { comAutorizacaoAdmin } from '../../../services/acesso';
import { obterConfiguracoesLojaSincrono } from '../../../services/api';
import {
  type OpcaoPagamentoOS,
  OPCOES_PAGAMENTO_NATIVAS,
  carregarOpcoesPagamento,
  parcelasMaximas,
  taxaDaForma,
} from '../../../services/formasPagamentoOS';
import { caixaDaLoja, lojaDoRegistro } from '../../../services/lojaAtiva';
import { type AnuncioVitrine, type UnidadeVitrine, nomeAparelho } from '../../../services/vitrine';
import { garantiaPadrao } from '../../../services/vendasVitrine';
import {
  COR_STATUS_RETORNO,
  ROTULO_DESTINO,
  ROTULO_STATUS_RETORNO,
  ROTULO_TIPO_RETORNO,
  type DestinoRetorno,
  type RetornoVitrine,
  avancarRetorno,
  definirDestinoRetorno,
  devolverRetorno,
  hojeLocal,
  lucroMovimento,
  movimentosRetorno,
  numeroRetorno,
  salvarCustosRetorno,
  trocarRetorno,
} from '../../../services/retornosVitrine';
import { formatarDataHora, formatarMoeda, formatarValor } from '../../../utils/formatadores';
import type { ViaRetorno } from './DocumentoRetorno';

const lerValor = (s: string): number | null => {
  const t = s.trim().replace(/^R\$\s*/i, '');
  if (t === '') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const valorOuZero = (s: string) => {
  const n = lerValor(s);
  return n != null && Number.isFinite(n) ? n : 0;
};
const arred = (v: number) => Math.round(v * 100) / 100;
const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');
let sequencia = 0;
const novaChave = () => `r${++sequencia}`;

const botaoContorno =
  'px-4 py-2.5 rounded-xl border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50';
const botaoPrincipal = 'px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition';
const botaoVoltar = 'px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-semibold transition';

type Acao = 'pronto' | 'entregar' | 'cancelar' | 'troca' | 'devolucao' | 'destino' | 'custos' | 'observacao' | null;

interface LinhaPagamento {
  chave: string;
  forma: string;
  valor: string;
  parcelas: number;
  maquininhaId: string;
  repassar: boolean;
}

interface LinhaCusto {
  chave: string;
  id?: string;
  descricao: string;
  valor: string;
  data: string;
}

export const JanelaRetorno: React.FC<{
  retorno: RetornoVitrine;
  /** Cliente lojista na venda original (garantia padrão da troca). */
  lojista: boolean;
  anuncios: AnuncioVitrine[];
  unidades: UnidadeVitrine[];
  veCustos: boolean;
  onFechar: () => void;
  onAlterado: (mensagem: string, imprimir?: ViaRetorno) => void;
  onImprimir: (via: ViaRetorno) => void;
}> = ({ retorno: r, lojista, anuncios, unidades, veCustos, onFechar, onAlterado, onImprimir }) => {
  const { operador } = useOperador();
  const { lojas } = useLojaAtiva();
  const ehAdmin = !!operador && (operador.proprietario || operador.cargo === 'ADMIN');
  const cfg = useMemo(() => obterConfiguracoesLojaSincrono(), []);
  const [acao, setAcao] = useState<Acao>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [texto, setTexto] = useState('');
  const [opcoes, setOpcoes] = useState<OpcaoPagamentoOS[]>(OPCOES_PAGAMENTO_NATIVAS);

  useEffect(() => {
    carregarOpcoesPagamento(operador?.lojas || []).then(setOpcoes);
  }, [operador]);

  const abrir = (a: Acao) => {
    setAcao(a);
    setErro('');
    setTexto('');
  };

  const executar = async (fn: () => Promise<void>, mensagem: string, imprimir?: ViaRetorno) => {
    setEnviando(true);
    setErro('');
    try {
      await fn();
      onAlterado(mensagem, imprimir);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível salvar.');
    } finally {
      setEnviando(false);
    }
  };

  const andamento = r.status !== 'CONCLUIDO' && r.status !== 'CANCELADO';
  const podeResolver = ['ABERTO', 'EM_CONSERTO', 'AGUARDANDO_RETIRADA'].includes(r.status) && r.tipo !== 'TROCA' && r.tipo !== 'DEVOLUCAO';
  const ficouComLoja = r.tipo === 'TROCA' || r.tipo === 'DEVOLUCAO';
  const temSaida = r.status === 'CONCLUIDO' ? r.tipo !== null : ficouComLoja;

  // ---------- Troca ----------
  const anuncioPorId = useMemo(() => new Map(anuncios.map((a) => [a.id_anuncio, a])), [anuncios]);
  const caixa = useMemo(() => {
    const loja = lojaDoRegistro(lojas, r.id_loja);
    return loja ? caixaDaLoja(loja) : null;
  }, [lojas, r.id_loja]);
  const disponiveis = useMemo(
    () =>
      unidades.filter((u) => {
        if (u.status !== 'DISPONIVEL') return false;
        const a = anuncioPorId.get(u.id_anuncio);
        if (!a) return false;
        if (!caixa || lojas.length === 0) return true;
        const loja = lojaDoRegistro(lojas, a.id_loja);
        return !loja || caixaDaLoja(loja) === caixa;
      }),
    [unidades, anuncioPorId, caixa, lojas]
  );
  const [buscaNovo, setBuscaNovo] = useState('');
  const [idNovo, setIdNovo] = useState('');
  const [valorNovo, setValorNovo] = useState('');
  const [credito, setCredito] = useState(formatarValor(r.valor_pago));
  const [garantiaDias, setGarantiaDias] = useState('');
  const [fabricante, setFabricante] = useState(false);
  const [pagamentos, setPagamentos] = useState<LinhaPagamento[]>([
    { chave: novaChave(), forma: 'PIX', valor: '', parcelas: 1, maquininhaId: cfg.maquininhaPadraoId, repassar: false },
  ]);
  const [pagamentoEditado, setPagamentoEditado] = useState(false);
  const [formaDiferenca, setFormaDiferenca] = useState('PIX');

  const unidadeNova = disponiveis.find((u) => u.id_unidade === idNovo) || null;
  const anuncioNovo = unidadeNova ? anuncioPorId.get(unidadeNova.id_anuncio) || null : null;
  const encontrados = useMemo(() => {
    const termo = buscaNovo.trim().toLowerCase();
    const termoImei = termo.replace(/[^a-z0-9]/g, '');
    return disponiveis
      .filter((u) => {
        if (!termo) return true;
        const a = anuncioPorId.get(u.id_anuncio);
        return (
          `${a ? nomeAparelho(a) : ''} ${a?.marca || ''}`.toLowerCase().includes(termo) ||
          (termoImei.length >= 4 && (u.imei || '').toLowerCase().includes(termoImei))
        );
      })
      .slice(0, 10);
  }, [disponiveis, buscaNovo, anuncioPorId]);

  const escolherNovo = (u: UnidadeVitrine) => {
    const a = anuncioPorId.get(u.id_anuncio);
    setIdNovo(u.id_unidade);
    if (a) {
      setValorNovo(formatarValor(lojista && a.venda_lojista && a.valor_lojista ? a.valor_lojista : a.valor_cliente));
      const g = garantiaPadrao(a.condicao, lojista, cfg);
      setGarantiaDias(String(g.dias));
      setFabricante(g.fabricante);
    }
  };

  const diferenca = arred(valorOuZero(valorNovo) - valorOuZero(credito));
  const opcaoDe = (forma: string) => opcoes.find((o) => o.valor === forma);
  const ehCartao = (forma: string) => {
    const tipo = opcaoDe(forma)?.tipo;
    return tipo === 'CARTAO_CREDITO' || tipo === 'CARTAO_DEBITO';
  };
  const calculo = pagamentos.map((p) => {
    const valor = valorOuZero(p.valor);
    const taxa = taxaDaForma(opcaoDe(p.forma), p.parcelas, p.maquininhaId);
    const temTaxa = valor > 0 && (taxa.percentual > 0 || taxa.fixa > 0) && taxa.percentual < 100;
    const taxaSobreValor = temTaxa ? Math.min(valor, arred((valor * taxa.percentual) / 100 + taxa.fixa)) : 0;
    const repassada = temTaxa && p.repassar;
    const cobrado = repassada ? arred((valor + taxa.fixa) / (1 - taxa.percentual / 100)) : valor;
    return { ...p, valorNum: valor, percentual: taxa.percentual, temTaxa, valorTaxa: repassada ? 0 : taxaSobreValor, taxaRepassada: repassada ? arred(cobrado - valor) : 0, cobrado };
  });
  const totalPago = arred(calculo.reduce((s, p) => s + p.valorNum, 0));
  const falta = arred(diferenca - totalPago);

  useEffect(() => {
    if (pagamentoEditado || pagamentos.length !== 1) return;
    const alvo = diferenca > 0 ? formatarValor(diferenca) : '';
    if (pagamentos[0].valor !== alvo) setPagamentos((atual) => [{ ...atual[0], valor: alvo }]);
  }, [diferenca, pagamentos, pagamentoEditado]);

  const alterarPagamento = (chave: string, campos: Partial<LinhaPagamento>) => {
    if ('valor' in campos) setPagamentoEditado(true);
    setPagamentos((atual) => atual.map((p) => (p.chave === chave ? { ...p, ...campos } : p)));
  };

  const confirmarTroca = () => {
    if (!unidadeNova) return setErro('Escolha o aparelho novo.');
    const vn = lerValor(valorNovo);
    const cr = lerValor(credito);
    if (vn == null || !(vn > 0)) return setErro('Informe o valor do aparelho novo.');
    if (cr == null || !(cr >= 0)) return setErro('Informe o crédito do aparelho que voltou.');
    const dias = Number(garantiaDias);
    if (!fabricante && (!Number.isInteger(dias) || dias < 0 || dias > 3650)) return setErro('Garantia inválida (de 0 a 3650 dias).');
    if (diferenca > 0 && Math.abs(falta) > 0.009) return setErro(`Os pagamentos precisam somar ${formatarMoeda(diferenca)}.`);
    if (diferenca < 0 && !formaDiferenca) return setErro('Informe como a loja paga a diferença.');
    const maquininhaNome = (id: string) => cfg.maquininhas.find((m) => m.id === id)?.nome || null;
    executar(
      () =>
        trocarRetorno(r.id_retorno, {
          id_unidade_nova: unidadeNova.id_unidade,
          valor: vn,
          credito: cr,
          garantia_dias: fabricante ? 0 : dias,
          garantia_fabricante: fabricante,
          pagamentos:
            diferenca > 0
              ? calculo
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
          forma_diferenca: diferenca < 0 ? formaDiferenca : '',
        }),
      `Troca registrada no retorno ${numeroRetorno(r)}. Escolha o destino do aparelho que voltou.`,
      'SAIDA'
    );
  };

  // ---------- Devolução ----------
  const [valorDevolvido, setValorDevolvido] = useState(formatarValor(r.valor_pago));
  const [formaDevolucao, setFormaDevolucao] = useState('PIX');
  const confirmarDevolucao = (token: string | null) => {
    const v = lerValor(valorDevolvido);
    if (v == null || !(v > 0)) return setErro('Informe o valor devolvido.');
    executar(
      () => comAutorizacaoAdmin(token, () => devolverRetorno(r.id_retorno, { valor: v, forma: formaDevolucao })),
      `Devolução registrada no retorno ${numeroRetorno(r)}. Escolha o destino do aparelho que voltou.`,
      'SAIDA'
    );
  };

  // ---------- Destino ----------
  const [destino, setDestino] = useState<DestinoRetorno>('ESTOQUE');
  const [valorDestino, setValorDestino] = useState('');
  const [defeitoDestino, setDefeitoDestino] = useState(r.defeito_relatado);
  const confirmarDestino = () => {
    const v = lerValor(valorDestino);
    if (destino !== 'ESTOQUE') {
      if (v == null || !(v > 0)) return setErro(destino === 'REPASSE' ? 'Informe o valor de repasse.' : 'Informe o novo valor na vitrine.');
      if (defeitoDestino.trim().length < 3) return setErro('Informe o defeito do aparelho.');
    }
    executar(
      () => definirDestinoRetorno(r.id_retorno, { destino, valor: v ?? undefined, defeito: defeitoDestino.trim() }),
      destino === 'ESTOQUE'
        ? 'O aparelho voltou ao estoque.'
        : destino === 'REVITRINE'
          ? 'O aparelho voltou à vitrine com o defeito informado. Confira as fotos em Estoque.'
          : 'O aparelho foi para o repasse (vitrine de lojista). Confira as fotos em Estoque.'
    );
  };

  // ---------- Custos ----------
  const [custos, setCustos] = useState<LinhaCusto[]>(() =>
    r.custos.map((c) => ({ chave: novaChave(), id: c.id, descricao: c.descricao, valor: c.valor == null ? '' : formatarValor(c.valor), data: c.data }))
  );
  const confirmarCustos = () => {
    for (const c of custos) {
      if (!c.descricao.trim()) return setErro('Informe a descrição de cada custo.');
      const v = lerValor(c.valor);
      if (v != null && !(v > 0)) return setErro('Valor de custo inválido.');
      if (!c.data || c.data > hojeLocal()) return setErro('A data do custo não pode ser no futuro.');
    }
    executar(
      () =>
        salvarCustosRetorno(
          r.id_retorno,
          custos.map((c) => ({ id: c.id, descricao: c.descricao.trim(), valor: lerValor(c.valor), data: c.data }))
        ),
      'Custos do retorno salvos.'
    );
  };

  const movimentos = movimentosRetorno(r);
  const impactoLucro = arred(movimentos.reduce((s, m) => s + lucroMovimento(m), 0));

  const seletorForma = (valor: string, onChange: (v: string) => void) => (
    <select value={valor} onChange={(e) => onChange(e.target.value)} className={inputCls()}>
      {opcoes.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.rotulo}
        </option>
      ))}
    </select>
  );

  const rodapeAcao = (onConfirmar: () => void, rotulo: string) => (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={() => abrir(null)} disabled={enviando} className={botaoVoltar}>
        Voltar
      </button>
      <button type="button" onClick={onConfirmar} disabled={enviando} className={botaoPrincipal}>
        {enviando ? 'Salvando…' : rotulo}
      </button>
    </div>
  );

  return (
    <Modal onFechar={enviando ? () => undefined : onFechar} largura="max-w-2xl">
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex flex-wrap items-center gap-2">
            Retorno {numeroRetorno(r)}
            <Badge cor={COR_STATUS_RETORNO[r.status]}>{ROTULO_STATUS_RETORNO[r.status]}</Badge>
            {r.tipo && <Badge cor="cinza">{ROTULO_TIPO_RETORNO[r.tipo]}</Badge>}
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            Aberto por {r.criado_por || '—'} em {formatarDataHora(r.criado_em)}
            {r.loja_nome && ` · ${r.loja_nome}`}
          </p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>

      <div className="p-5 max-h-[65dvh] overflow-y-auto space-y-5 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Info rotulo="Cliente" valor={r.cliente_nome} extra={r.cliente_whatsapp || undefined} />
          <Info
            rotulo="Aparelho"
            valor={r.aparelho}
            extra={[
              r.imei && `IMEI ${r.imei}`,
              r.venda_numero && `Venda V${String(r.venda_numero).padStart(4, '0')}`,
              r.garantia_ate && `garantia até ${dataBr(r.garantia_ate)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </div>
        <div className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-1">
          <p>
            <span className="text-zinc-400">Defeito relatado:</span> <span className="text-white">{r.defeito_relatado}</span>
          </p>
          {r.estado_entrada && (
            <p>
              <span className="text-zinc-400">Estado na entrada:</span> <span className="text-zinc-200">{r.estado_entrada}</span>
            </p>
          )}
          {r.acessorios_entrada && (
            <p>
              <span className="text-zinc-400">Deixou junto:</span> <span className="text-zinc-200">{r.acessorios_entrada}</span>
            </p>
          )}
          {r.solucao && (
            <p>
              <span className="text-zinc-400">Solução:</span> <span className="text-zinc-200">{r.solucao}</span>
            </p>
          )}
        </div>

        {r.tipo === 'TROCA' && (
          <div className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-1">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Troca</p>
            <p className="text-white font-bold">{r.troca_aparelho}</p>
            <p className="text-[11px] text-zinc-400">
              {[
                r.troca_imei && `IMEI ${r.troca_imei}`,
                r.troca_garantia_fabricante ? 'garantia do fabricante' : r.troca_garantia_ate ? `garantia até ${dataBr(r.troca_garantia_ate)}` : 'sem garantia da loja',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <Linha rotulo="Valor do aparelho novo" valor={formatarMoeda(r.troca_valor ?? 0)} />
            <Linha rotulo="Crédito do aparelho que voltou" valor={`− ${formatarMoeda(r.troca_credito ?? 0)}`} />
            {r.diferenca !== 0 && (
              <Linha
                rotulo={r.diferenca > 0 ? `Cliente pagou (${r.forma_pagamento || '—'})` : `Loja pagou ao cliente (${r.forma_pagamento || '—'})`}
                valor={formatarMoeda(Math.abs(r.diferenca))}
              />
            )}
            {r.valor_taxas > 0 && <Linha rotulo="Taxas" valor={`− ${formatarMoeda(r.valor_taxas)}`} />}
          </div>
        )}
        {r.tipo === 'DEVOLUCAO' && (
          <div className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl">
            <Linha rotulo={`Dinheiro devolvido (${r.forma_pagamento || '—'})`} valor={formatarMoeda(r.valor_devolvido)} />
          </div>
        )}
        {r.destino && (
          <p className="text-xs text-zinc-300">
            <span className="text-zinc-400">Destino do aparelho que voltou:</span> {ROTULO_DESTINO[r.destino]}
            {r.valor_destino != null && ` · ${formatarMoeda(r.valor_destino)}`}
            {r.defeito_destino && ` · defeito: ${r.defeito_destino}`}
          </p>
        )}

        {/* Custos */}
        {veCustos ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Custos do retorno</p>
              {r.status !== 'CANCELADO' && acao !== 'custos' && (
                <button type="button" onClick={() => abrir('custos')} className="text-xs font-bold text-blue-400 hover:underline">
                  Lançar ou alterar custos
                </button>
              )}
            </div>
            {acao !== 'custos' &&
              (r.custos.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum custo lançado.</p>
              ) : (
                r.custos.map((c) => (
                  <Linha
                    key={c.id}
                    rotulo={`${c.descricao} · ${dataBr(c.data)}`}
                    valor={c.valor == null ? 'Pendente' : `− ${formatarMoeda(c.valor)}`}
                  />
                ))
              ))}
            {acao === 'custos' && (
              <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
                <p className="text-xs text-zinc-400">
                  Peça, mão de obra, terceiro. Deixe o valor vazio se ainda não sabe: fica pendente. Cada custo abate o lucro da venda no mês da
                  data.
                </p>
                {custos.map((c) => (
                  <div key={c.chave} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                    <div className="col-span-2 sm:col-span-5">
                      <Campo label="Descrição">
                        <input
                          value={c.descricao}
                          onChange={(e) => setCustos((x) => x.map((y) => (y.chave === c.chave ? { ...y, descricao: e.target.value } : y)))}
                          maxLength={120}
                          placeholder="Ex.: Conector de carga"
                          className={inputCls()}
                        />
                      </Campo>
                    </div>
                    <div className="sm:col-span-3">
                      <Campo label="Valor (R$)">
                        <InputValor
                          value={c.valor}
                          onChange={(v) => setCustos((x) => x.map((y) => (y.chave === c.chave ? { ...y, valor: v } : y)))}
                          placeholder="Pendente"
                          className={inputCls()}
                        />
                      </Campo>
                    </div>
                    <div className="sm:col-span-3">
                      <Campo label="Data">
                        <input
                          type="date"
                          value={c.data}
                          max={hojeLocal()}
                          onChange={(e) => setCustos((x) => x.map((y) => (y.chave === c.chave ? { ...y, data: e.target.value } : y)))}
                          className={inputCls()}
                        />
                      </Campo>
                    </div>
                    <button
                      type="button"
                      aria-label="Remover custo"
                      onClick={() => setCustos((x) => x.filter((y) => y.chave !== c.chave))}
                      className="p-2 mb-0.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800/50 transition justify-self-start"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                {custos.length < 30 && (
                  <button
                    type="button"
                    onClick={() => setCustos((x) => [...x, { chave: novaChave(), descricao: '', valor: '', data: hojeLocal() }])}
                    className="px-3 py-2 rounded-xl border border-dashed border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Adicionar custo
                  </button>
                )}
                {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
                {rodapeAcao(confirmarCustos, 'Salvar custos')}
              </div>
            )}
            {movimentos.length > 0 && (
              <div className="flex justify-between gap-2 pt-1.5 border-t border-zinc-800/60">
                <span className="text-zinc-300 font-semibold">Efeito no lucro da venda</span>
                <span className={`font-extrabold tabular-nums ${impactoLucro >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {impactoLucro >= 0 ? '+ ' : '− '}
                  {formatarMoeda(Math.abs(impactoLucro))}
                </span>
              </div>
            )}
          </div>
        ) : (
          r.custos_pendentes && <p className="text-xs text-zinc-400">Há custos pendentes de valor (lançados por quem tem acesso ao financeiro).</p>
        )}

        {/* Ações */}
        {acao === 'pronto' && (
          <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
            <Campo label="O que foi feito">
              <textarea rows={2} maxLength={1000} value={texto} onChange={(e) => setTexto(e.target.value)} className={inputCls()} autoFocus />
            </Campo>
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(
              () =>
                executar(
                  () => avancarRetorno(r.id_retorno, 'PRONTO', { solucao: texto.trim() }),
                  r.tipo === 'CONSERTO' ? 'Conserto pronto. Avise o cliente para retirar.' : 'Conserto pronto. Escolha o destino do aparelho.'
                ),
              'Conserto pronto'
            )}
          </div>
        )}
        {acao === 'entregar' && (
          <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
            <p className="text-xs text-zinc-300">O aparelho volta ao cliente e o retorno é concluído. O comprovante de saída sai na impressão.</p>
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(
              () => executar(() => avancarRetorno(r.id_retorno, 'ENTREGAR'), `Retorno ${numeroRetorno(r)} concluído.`, 'SAIDA'),
              'Entregar ao cliente'
            )}
          </div>
        )}
        {acao === 'cancelar' && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl space-y-3">
            <p className="text-xs text-zinc-300">Para retorno aberto por engano. O aparelho volta a constar como vendido.</p>
            <textarea rows={2} maxLength={300} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Motivo" className={inputCls()} />
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(
              () => executar(() => avancarRetorno(r.id_retorno, 'CANCELAR', { motivo: texto.trim() }), `Retorno ${numeroRetorno(r)} cancelado.`),
              'Cancelar retorno'
            )}
          </div>
        )}
        {acao === 'observacao' && (
          <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
            <textarea rows={2} maxLength={500} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Observação" className={inputCls()} autoFocus />
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(() => executar(() => avancarRetorno(r.id_retorno, 'OBSERVACAO', { texto: texto.trim() }), 'Observação registrada.'), 'Registrar')}
          </div>
        )}

        {acao === 'troca' && (
          <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Trocar por outro aparelho</p>
            {unidadeNova && anuncioNovo ? (
              <div className="flex items-start justify-between gap-2 p-3 border border-zinc-800 rounded-xl">
                <div>
                  <p className="font-bold text-white">{nomeAparelho(anuncioNovo)}</p>
                  <p className="text-[11px] text-zinc-400">
                    {[unidadeNova.imei && `IMEI ${unidadeNova.imei}`, unidadeNova.bateria != null && `Bateria ${unidadeNova.bateria}%`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button type="button" onClick={() => setIdNovo('')} className="text-xs font-bold text-blue-400 hover:underline">
                  Trocar
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="search"
                    value={buscaNovo}
                    onChange={(e) => setBuscaNovo(e.target.value)}
                    placeholder="Buscar aparelho no estoque (modelo ou IMEI)"
                    className={`${inputCls()} pl-9`}
                  />
                </div>
                {encontrados.length === 0 && <p className="text-xs text-zinc-500">Nenhum aparelho disponível.</p>}
                {encontrados.map((u) => {
                  const a = anuncioPorId.get(u.id_anuncio);
                  return (
                    <button
                      key={u.id_unidade}
                      type="button"
                      onClick={() => escolherNovo(u)}
                      className="w-full text-left p-2.5 border border-zinc-800 rounded-xl hover:border-blue-500/50 transition flex justify-between gap-2"
                    >
                      <span className="min-w-0">
                        <span className="block font-bold text-white">{a ? nomeAparelho(a) : 'Aparelho'}</span>
                        <span className="block text-[11px] text-zinc-400">
                          {[u.imei && `IMEI ${u.imei}`, u.bateria != null && `Bateria ${u.bateria}%`].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {a && <span className="text-xs font-bold text-zinc-300 tabular-nums shrink-0">{formatarMoeda(a.valor_cliente)}</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {unidadeNova && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Campo label="Valor do aparelho novo (R$)">
                    <InputValor value={valorNovo} onChange={setValorNovo} className={inputCls()} />
                  </Campo>
                  <Campo label="Crédito do aparelho que voltou (R$)" dica="Já vem com o valor pago na venda.">
                    <InputValor value={credito} onChange={setCredito} className={inputCls()} />
                  </Campo>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <Campo label="Garantia do aparelho novo (dias)" dica="Garantia nova, contando a partir de hoje.">
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={fabricante ? '' : garantiaDias}
                      disabled={fabricante}
                      onChange={(e) => setGarantiaDias(e.target.value)}
                      className={inputCls()}
                    />
                  </Campo>
                  <Toggle checked={fabricante} onChange={setFabricante} label="Garantia do fabricante" />
                </div>
                <p className={`text-sm font-bold ${diferenca > 0 ? 'text-emerald-400' : diferenca < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>
                  {diferenca > 0
                    ? `Cliente paga a diferença: ${formatarMoeda(diferenca)}`
                    : diferenca < 0
                      ? `Loja devolve a diferença: ${formatarMoeda(-diferenca)}`
                      : 'Sem diferença a pagar'}
                </p>
                {diferenca > 0 &&
                  calculo.map((p) => {
                    const opcao = opcaoDe(p.forma);
                    const maxParcelas = parcelasMaximas(opcao, p.maquininhaId);
                    return (
                      <div key={p.chave} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-4">
                          <Campo label="Forma">{seletorForma(p.forma, (v) => alterarPagamento(p.chave, { forma: v, parcelas: 1 }))}</Campo>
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
                              </span>
                            )}
                          </div>
                        )}
                        {pagamentos.length > 1 && (
                          <button
                            type="button"
                            aria-label="Remover pagamento"
                            onClick={() => setPagamentos((x) => x.filter((y) => y.chave !== p.chave))}
                            className="p-2 mb-0.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800/50 transition justify-self-start"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                {diferenca > 0 && (
                  <div className="flex flex-wrap items-center gap-3">
                    {pagamentos.length < 4 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPagamentoEditado(true);
                          setPagamentos((x) => [
                            ...x,
                            { chave: novaChave(), forma: 'Dinheiro', valor: falta > 0 ? formatarValor(falta) : '', parcelas: 1, maquininhaId: cfg.maquininhaPadraoId, repassar: false },
                          ]);
                        }}
                        className="px-3 py-2 rounded-xl border border-dashed border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <Plus size={14} /> Dividir em outra forma
                      </button>
                    )}
                    {Math.abs(falta) > 0.009 && (
                      <span className="text-xs font-bold text-rose-400">{falta > 0 ? `Falta ${formatarMoeda(falta)}` : `Passou ${formatarMoeda(-falta)}`}</span>
                    )}
                  </div>
                )}
                {diferenca < 0 && (
                  <div className="max-w-xs">
                    <Campo label="A loja paga a diferença por">{seletorForma(formaDiferenca, setFormaDiferenca)}</Campo>
                  </div>
                )}
              </>
            )}
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(confirmarTroca, 'Confirmar troca')}
          </div>
        )}

        {acao === 'devolucao' && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl space-y-3">
            <p className="text-xs text-zinc-300">O valor sai do caixa hoje. Depois, escolha o destino do aparelho que voltou.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Campo label="Valor devolvido (R$)" dica="Já vem com o valor pago na venda.">
                <InputValor value={valorDevolvido} onChange={setValorDevolvido} className={inputCls()} />
              </Campo>
              <Campo label="Devolvido em">{seletorForma(formaDevolucao, setFormaDevolucao)}</Campo>
            </div>
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {ehAdmin ? (
              rodapeAcao(() => confirmarDevolucao(null), 'Confirmar devolução')
            ) : (
              <AutorizacaoAdministrativa
                variante="compacta"
                recurso="devolver dinheiro de aparelho em garantia"
                textoBotao={enviando ? 'Salvando…' : 'Autorizar e devolver'}
                onAutorizado={(admin) => confirmarDevolucao(admin.token)}
                onVoltar={() => abrir(null)}
              />
            )}
          </div>
        )}

        {acao === 'destino' && (
          <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-3">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Destino do aparelho que voltou</p>
            <FiltroSegmentado<DestinoRetorno>
              valor={destino}
              onChange={setDestino}
              opcoes={[
                { valor: 'ESTOQUE', label: 'Estoque' },
                { valor: 'REVITRINE', label: 'Vitrine com defeito' },
                { valor: 'REPASSE', label: 'Repasse' },
              ]}
            />
            <p className="text-xs text-zinc-400">
              {destino === 'ESTOQUE'
                ? 'Volta ao mesmo anúncio, disponível, pelo preço de antes.'
                : destino === 'REVITRINE'
                  ? 'Vira um anúncio novo com preço menor. O defeito aparece na vitrine (cliente e lojista) e no termo da próxima venda.'
                  : 'Vira um anúncio só da vitrine de lojista, na categoria Repasse, com o defeito informado.'}
            </p>
            {destino !== 'ESTOQUE' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Campo label={destino === 'REPASSE' ? 'Valor de repasse (R$)' : 'Novo valor na vitrine (R$)'}>
                  <InputValor value={valorDestino} onChange={setValorDestino} className={inputCls()} />
                </Campo>
                <Campo label="Defeito informado" className="sm:col-span-2">
                  <input value={defeitoDestino} onChange={(e) => setDefeitoDestino(e.target.value)} maxLength={500} className={inputCls()} />
                </Campo>
              </div>
            )}
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {rodapeAcao(confirmarDestino, 'Salvar destino e concluir')}
          </div>
        )}

        {/* Histórico */}
        {r.historico.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Histórico</p>
            {[...r.historico].reverse().map((h, n) => (
              <p key={n} className="text-[11px] text-zinc-400">
                <span className="text-zinc-500">{formatarDataHora(h.em)}</span> · {h.por || '—'} · <span className="text-zinc-200">{h.texto}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {!acao && (
        <div className="p-4 sm:p-5 border-t border-zinc-800/60 flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center">
          <button type="button" onClick={() => onImprimir('ENTRADA')} className={botaoContorno}>
            <Printer size={14} /> Entrada
          </button>
          {temSaida && (
            <button type="button" onClick={() => onImprimir('SAIDA')} className={botaoContorno}>
              <Printer size={14} /> Saída
            </button>
          )}
          {andamento && (
            <button type="button" onClick={() => abrir('observacao')} className={botaoContorno}>
              Observação
            </button>
          )}
          {r.status === 'ABERTO' && (
            <button
              type="button"
              onClick={() => abrir('cancelar')}
              className="px-4 py-2.5 rounded-xl border border-zinc-700 text-red-400 hover:bg-zinc-800 text-xs font-bold transition"
            >
              Cancelar retorno
            </button>
          )}
          {podeResolver && (
            <>
              <button type="button" onClick={() => abrir('devolucao')} className={botaoContorno}>
                Devolver dinheiro
              </button>
              <button type="button" onClick={() => abrir('troca')} className={botaoContorno}>
                Trocar por outro
              </button>
            </>
          )}
          {(r.status === 'ABERTO' || r.status === 'AGUARDANDO_DESTINO') && (
            <button
              type="button"
              disabled={enviando}
              onClick={() =>
                executar(
                  () => avancarRetorno(r.id_retorno, 'CONSERTO'),
                  r.status === 'ABERTO' ? 'Aparelho em conserto. O cliente aguarda.' : 'Aparelho da loja em conserto.'
                )
              }
              className={r.status === 'ABERTO' ? botaoPrincipal : botaoContorno}
            >
              Enviar para conserto
            </button>
          )}
          {r.status === 'EM_CONSERTO' && (
            <button type="button" onClick={() => abrir('pronto')} className={ficouComLoja ? botaoContorno : botaoPrincipal}>
              Conserto pronto
            </button>
          )}
          {r.status === 'AGUARDANDO_RETIRADA' && (
            <button type="button" onClick={() => abrir('entregar')} className={botaoPrincipal}>
              Entregar ao cliente
            </button>
          )}
          {ficouComLoja && (r.status === 'AGUARDANDO_DESTINO' || r.status === 'EM_CONSERTO') && (
            <button type="button" onClick={() => abrir('destino')} className={botaoPrincipal}>
              Escolher destino
            </button>
          )}
        </div>
      )}
    </Modal>
  );
};

const Info: React.FC<{ rotulo: string; valor: string; extra?: string }> = ({ rotulo, valor, extra }) => (
  <div>
    <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">{rotulo}</p>
    <p className="text-white">{valor}</p>
    {extra && <p className="text-[11px] text-zinc-500">{extra}</p>}
  </div>
);

const Linha: React.FC<{ rotulo: string; valor: string }> = ({ rotulo, valor }) => (
  <div className="flex justify-between gap-2">
    <span className="text-zinc-400">{rotulo}</span>
    <span className="tabular-nums text-zinc-300 shrink-0 whitespace-nowrap">{valor}</span>
  </div>
);
