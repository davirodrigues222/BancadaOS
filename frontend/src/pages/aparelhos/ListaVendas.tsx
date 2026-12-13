import React, { useMemo, useState } from 'react';
import { Ban, Download, Pencil, Printer, Receipt, X } from 'lucide-react';
import { Badge, FiltroSegmentado, Modal, inputCls } from '../../components/cadastros/ui';
import { AutorizacaoAdministrativa } from '../../components/AutorizacaoAdministrativa';
import { useOperador } from '../../contexts/OperadorContext';
import { useLojaAtiva } from '../../contexts/LojaAtivaContext';
import { comAutorizacaoAdmin } from '../../services/acesso';
import { diaLocalDaData } from '../../services/api';
import { ROTULO_CONDICAO, nomeAparelho } from '../../services/vitrine';
import {
  ROTULO_DOCUMENTO,
  type VendaVitrine,
  cancelarVenda,
  custoTotalVenda,
  descricaoItensVenda,
  lucroVenda,
  numeroVenda,
  textoGarantiaItem,
} from '../../services/vendasVitrine';
import { baixarCsv } from '../../utils/csv';
import { ROTULO_STATUS_RETORNO, lucroMovimento, movimentosRetorno, numeroRetorno } from '../../services/retornosVitrine';
import { type CandidatoRetorno, candidatosRetorno } from './retornos/candidatos';
import { SeletorPeriodo } from './SeletorPeriodo';
import { type Periodo, chavePeriodo, dentroDoPeriodo, rotuloPeriodo } from '../../utils/periodo';
import { formatarDataHora, formatarMoeda } from '../../utils/formatadores';

type FiltroStatus = 'CONCLUIDA' | 'CANCELADA' | 'TODAS';

const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');

export const ListaVendas: React.FC<{
  vendas: VendaVitrine[];
  veCustos: boolean;
  onImprimir: (venda: VendaVitrine) => void;
  onAlterado: (mensagem: string) => void;
  onEditar: (venda: VendaVitrine) => void;
  onNovoRetorno: (aparelho: CandidatoRetorno) => void;
  onVerRetorno: (idRetorno: string) => void;
}> = ({ vendas: todas, veCustos, onImprimir, onAlterado, onEditar, onNovoRetorno, onVerRetorno }) => {
  const { filtrarCaixa } = useLojaAtiva();
  const mesAtual = useMemo(() => diaLocalDaData(new Date().toISOString()).slice(0, 7), []);
  const [periodo, setPeriodo] = useState<Periodo>({ tipo: 'MES', mes: mesAtual });
  const [status, setStatus] = useState<FiltroStatus>('CONCLUIDA');
  const [busca, setBusca] = useState('');
  const [detalhe, setDetalhe] = useState<VendaVitrine | null>(null);

  const vendas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const termoImei = termo.replace(/[^a-z0-9]/g, '');
    return filtrarCaixa(todas).filter((v) => {
      if (!dentroDoPeriodo(v.data_venda, periodo)) return false;
      if (status !== 'TODAS' && v.status !== status) return false;
      if (!termo) return true;
      return (
        `${numeroVenda(v)} ${v.numero} ${v.cliente_nome} ${v.vendedor_nome || ''} ${descricaoItensVenda(v)}`.toLowerCase().includes(termo) ||
        (termoImei.length >= 4 && v.itens.some((i) => (i.imei || '').toLowerCase().includes(termoImei)))
      );
    });
  }, [todas, filtrarCaixa, periodo, status, busca]);

  const resumo = useMemo(() => {
    const concluidas = vendas.filter((v) => v.status === 'CONCLUIDA');
    return {
      vendas: concluidas.length,
      aparelhos: concluidas.reduce((s, v) => s + v.itens.length, 0),
      faturamento: concluidas.reduce((s, v) => s + v.valor_venda, 0),
      lucro: concluidas.reduce((s, v) => s + lucroVenda(v), 0),
    };
  }, [vendas]);

  const exportar = () => {
    baixarCsv(
      `vendas_aparelhos_${chavePeriodo(periodo)}.csv`,
      [
        'Numero', 'Data', 'Status', 'Loja', 'Cliente', 'Lojista', 'Vendedor', 'Aparelhos', 'IMEIs', 'Subtotal', 'Desconto', 'Valor venda',
        'Troca', 'Forma pagamento', 'Taxas', 'Valor liquido', ...(veCustos ? ['Custo aparelhos', 'Brindes e extras', 'Lucro'] : []),
        'Documento', 'Retroativa', 'Lancada por', 'Lancada em',
      ],
      vendas.map((v) => [
        numeroVenda(v),
        dataBr(v.data_venda),
        v.status === 'CONCLUIDA' ? 'Concluída' : 'Cancelada',
        v.loja_nome || '',
        v.cliente_nome,
        v.lojista ? 'Sim' : 'Não',
        v.vendedor_nome || '',
        descricaoItensVenda(v),
        v.itens.map((i) => i.imei).filter(Boolean).join(' / '),
        v.subtotal,
        v.desconto,
        v.valor_venda,
        v.valor_troca,
        v.forma_pagamento || (v.valor_troca > 0 ? 'Troca' : ''),
        v.valor_taxas,
        v.valor_liquido,
        ...(veCustos ? [v.custo_aparelhos ?? 0, v.valor_custos_extras ?? 0, lucroVenda(v)] : []),
        ROTULO_DOCUMENTO[v.documento],
        v.retroativa ? 'Sim' : 'Não',
        v.criado_por || '',
        formatarDataHora(v.criado_em),
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { rotulo: 'Vendas', valor: String(resumo.vendas) },
          { rotulo: 'Aparelhos vendidos', valor: String(resumo.aparelhos) },
          { rotulo: 'Faturamento', valor: formatarMoeda(resumo.faturamento) },
          ...(veCustos ? [{ rotulo: 'Lucro', valor: formatarMoeda(resumo.lucro) }] : []),
        ].map((c) => (
          <div key={c.rotulo} className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{c.rotulo}</p>
            <p className="text-lg font-extrabold text-white mt-1 truncate">{c.valor}</p>
          </div>
        ))}
      </div>

      <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4 flex flex-col lg:flex-row gap-2 lg:items-center">
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nº, cliente, modelo ou IMEI"
          className={`${inputCls()} lg:max-w-xs`}
        />
        <SeletorPeriodo valor={periodo} mesAtual={mesAtual} onChange={setPeriodo} />
        <FiltroSegmentado<FiltroStatus>
          valor={status}
          onChange={setStatus}
          opcoes={[
            { valor: 'CONCLUIDA', label: 'Concluídas' },
            { valor: 'CANCELADA', label: 'Canceladas' },
            { valor: 'TODAS', label: 'Todas' },
          ]}
        />
        <button
          type="button"
          onClick={exportar}
          disabled={vendas.length === 0}
          className="lg:ml-auto px-3 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Download size={14} /> CSV
        </button>
      </div>

      {vendas.length === 0 ? (
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-12 text-center space-y-3">
          <Receipt className="w-10 h-10 text-zinc-600 mx-auto" />
          <p className="text-sm font-bold text-white">Nenhuma venda encontrada</p>
          <p className="text-xs text-zinc-400">
            {rotuloPeriodo(periodo)}: mude o período, a busca ou os filtros.
          </p>
        </div>
      ) : (
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl divide-y divide-zinc-800/60 overflow-hidden">
          {vendas.map((v) => (
            <button
              key={v.id_venda}
              type="button"
              onClick={() => setDetalhe(v)}
              className="w-full text-left p-4 hover:bg-zinc-800/30 transition flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-bold text-blue-400">{numeroVenda(v)}</span>
                  <span className="text-sm font-bold text-white truncate min-w-0 max-w-full">{v.cliente_nome}</span>
                  {v.lojista && <Badge cor="azul">Lojista</Badge>}
                  {v.status === 'CANCELADA' && <Badge cor="vermelho">Cancelada</Badge>}
                  {v.retroativa && <Badge cor="cinza">Data passada</Badge>}
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
                  {dataBr(v.data_venda)} · {descricaoItensVenda(v)}
                  {v.vendedor_nome && ` · ${v.vendedor_nome}`}
                </p>
              </div>
              <div className="sm:text-right shrink-0">
                <p className={`text-sm font-extrabold tabular-nums ${v.status === 'CANCELADA' ? 'text-zinc-500 line-through' : 'text-white'}`}>
                  {formatarMoeda(v.valor_venda)}
                </p>
                <p className="text-[11px] text-zinc-500">{v.forma_pagamento || (v.valor_troca > 0 ? 'Troca' : '—')}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {detalhe && (
        <DetalheVenda
          venda={detalhe}
          veCustos={veCustos}
          onFechar={() => setDetalhe(null)}
          onImprimir={() => onImprimir(detalhe)}
          onEditar={() => {
            setDetalhe(null);
            onEditar(detalhe);
          }}
          onCancelada={() => {
            setDetalhe(null);
            onAlterado(`Venda ${numeroVenda(detalhe)} cancelada. Os aparelhos voltaram ao estoque.`);
          }}
          onNovoRetorno={(c) => {
            setDetalhe(null);
            onNovoRetorno(c);
          }}
          onVerRetorno={(id) => {
            setDetalhe(null);
            onVerRetorno(id);
          }}
        />
      )}
    </div>
  );
};

const DetalheVenda: React.FC<{
  venda: VendaVitrine;
  veCustos: boolean;
  onFechar: () => void;
  onImprimir: () => void;
  onEditar: () => void;
  onCancelada: () => void;
  onNovoRetorno: (aparelho: CandidatoRetorno) => void;
  onVerRetorno: (idRetorno: string) => void;
}> = ({ venda: v, veCustos, onFechar, onImprimir, onEditar, onCancelada, onNovoRetorno, onVerRetorno }) => {
  const { operador } = useOperador();
  const ehAdmin = !!operador && (operador.proprietario || operador.cargo === 'ADMIN');
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const candidatos = useMemo(() => candidatosRetorno([v]), [v]);
  // Venda com retorno em garantia não pode ser editada nem cancelada (cancele o retorno aberto por engano)
  const comRetorno = v.retornos.some((r) => r.status !== 'CANCELADO');
  const movimentos = useMemo(() => v.retornos.flatMap(movimentosRetorno), [v]);
  const efeitoRetornos = movimentos.reduce((s, m) => s + lucroMovimento(m), 0);

  const cancelar = async (token: string | null) => {
    if (motivo.trim().length < 3) {
      setErro('Informe o motivo do cancelamento.');
      return;
    }
    setEnviando(true);
    setErro('');
    try {
      await comAutorizacaoAdmin(token, () => cancelarVenda(v.id_venda, motivo.trim()));
      onCancelada();
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível cancelar a venda.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal onFechar={enviando ? () => undefined : onFechar} largura="max-w-2xl">
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            Venda {numeroVenda(v)}
            {v.status === 'CANCELADA' && <Badge cor="vermelho">Cancelada</Badge>}
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {dataBr(v.data_venda)}
            {v.loja_nome && ` · ${v.loja_nome}`} · {ROTULO_DOCUMENTO[v.documento]}
          </p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>

      <div className="p-5 max-h-[65dvh] overflow-y-auto space-y-5 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Info rotulo="Cliente" valor={`${v.cliente_nome}${v.lojista ? ' (lojista)' : ''}`} extra={[v.cliente_whatsapp, v.cliente_documento].filter(Boolean).join(' · ')} />
          <Info rotulo="Vendedor" valor={v.vendedor_nome || '—'} extra={`Lançada por ${v.criado_por || '—'} em ${formatarDataHora(v.criado_em)}`} />
        </div>
        {v.retroativa && <p className="text-[11px] text-zinc-400">Venda lançada com data passada (liberada por administrador).</p>}
        {v.editada_em && (
          <p className="text-[11px] text-zinc-400">
            Editada por {v.editada_por || '—'} em {formatarDataHora(v.editada_em)}
            {v.edicoes > 1 ? ` (${v.edicoes} edições)` : ''}.
          </p>
        )}

        <div className="space-y-2">
          <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Aparelhos</p>
          {v.itens.map((i) => (
            <div key={i.id_item} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl flex justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-white">{nomeAparelho(i)}</p>
                <p className="text-[11px] text-zinc-500">
                  {[ROTULO_CONDICAO[i.condicao], i.imei && `IMEI ${i.imei}`, i.bateria != null && `Bateria ${i.bateria}%`].filter(Boolean).join(' · ')}
                </p>
                <p className="text-[11px] text-zinc-400">Garantia: {textoGarantiaItem(i)}</p>
                {i.defeito && <p className="text-[11px] text-rose-400">Defeito informado: {i.defeito}</p>}
                {(() => {
                  const c = candidatos.find((x) => x.id_item === i.id_item);
                  if (!c || v.status !== 'CONCLUIDA') return null;
                  return c.bloqueio ? (
                    <p className="text-[11px] text-zinc-500 mt-1">{c.bloqueio}</p>
                  ) : (
                    <button type="button" onClick={() => onNovoRetorno(c)} className="mt-1 text-[11px] font-bold text-blue-400 hover:underline">
                      Abrir retorno em garantia
                    </button>
                  );
                })()}
              </div>
              <div className="text-right shrink-0">
                <p className="font-bold text-white tabular-nums">{formatarMoeda(i.valor)}</p>
                {veCustos && i.custo != null && <p className="text-[11px] text-zinc-500">Custo {formatarMoeda(i.custo)}</p>}
              </div>
            </div>
          ))}
        </div>

        {v.retornos.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Retornos em garantia</p>
            {v.retornos.map((r) => (
              <button
                key={r.id_retorno}
                type="button"
                onClick={() => onVerRetorno(r.id_retorno)}
                className="w-full text-left p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl hover:border-blue-500/40 transition flex justify-between gap-3"
              >
                <span className="min-w-0">
                  <span className="block font-bold text-white">
                    {numeroRetorno(r)} · {r.aparelho}
                  </span>
                  <span className="block text-[11px] text-zinc-400 truncate">{r.defeito_relatado}</span>
                </span>
                <Badge cor={r.status === 'CANCELADO' ? 'vermelho' : r.status === 'CONCLUIDO' ? 'cinza' : 'azul'}>{ROTULO_STATUS_RETORNO[r.status]}</Badge>
              </button>
            ))}
            {candidatos
              .filter((c) => c.id_retorno_origem && !c.bloqueio)
              .map((c) => (
                <button key={c.chave} type="button" onClick={() => onNovoRetorno(c)} className="text-[11px] font-bold text-blue-400 hover:underline">
                  Abrir retorno do aparelho da troca: {c.aparelho}
                </button>
              ))}
          </div>
        )}

        {v.trocas.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Recebido na troca</p>
            {v.trocas.map((t) => (
              <div key={t.id_troca} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-white">{nomeAparelho(t)}</p>
                  <p className="text-[11px] text-zinc-500">
                    {[ROTULO_CONDICAO[t.condicao], t.imei && `IMEI ${t.imei}`, t.bateria != null && `Bateria ${t.bateria}%`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <p className="font-bold text-zinc-300 tabular-nums shrink-0">− {formatarMoeda(t.valor_abatido)}</p>
              </div>
            ))}
          </div>
        )}

        <div className="p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-1.5">
          <Linha rotulo="Subtotal" valor={formatarMoeda(v.subtotal)} />
          {v.desconto > 0 && <Linha rotulo="Desconto" valor={`− ${formatarMoeda(v.desconto)}`} />}
          <Linha rotulo="Total da venda" valor={formatarMoeda(v.valor_venda)} forte />
          {v.valor_troca > 0 && <Linha rotulo="Troca" valor={`− ${formatarMoeda(v.valor_troca)}`} />}
          {v.pagamentos.map((p, n) => (
            <Linha
              key={n}
              rotulo={`${p.forma}${p.parcelas > 1 ? ` (${p.parcelas}x)` : ''}${p.maquininha ? ` · ${p.maquininha}` : ''}${
                p.taxa_repassada > 0 ? ` · cliente pagou ${formatarMoeda(p.valor + p.taxa_repassada)} com a taxa` : ''
              }`}
              valor={formatarMoeda(p.valor)}
            />
          ))}
          {v.diferenca_cliente > 0 && (
            <Linha rotulo={`Loja pagou ao cliente${v.forma_diferenca ? ` (${v.forma_diferenca})` : ''}`} valor={formatarMoeda(v.diferenca_cliente)} />
          )}
          {v.valor_taxas > 0 && <Linha rotulo="Taxas" valor={`− ${formatarMoeda(v.valor_taxas)}`} />}
          {veCustos && (
            <>
              <Linha rotulo="Custo dos aparelhos" valor={`− ${formatarMoeda(v.custo_aparelhos ?? 0)}`} />
              {v.custos_extras.map((c, n) => (
                <Linha key={n} rotulo={c.descricao} valor={`− ${formatarMoeda(c.valor)}`} />
              ))}
              <div className="flex justify-between gap-2 pt-1.5 border-t border-zinc-800/60">
                <span className="text-zinc-300 font-semibold">Lucro</span>
                <span className={`font-extrabold tabular-nums ${lucroVenda(v) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatarMoeda(v.valor_liquido - custoTotalVenda(v))}
                </span>
              </div>
              {movimentos.length > 0 && (
                <>
                  <Linha
                    rotulo="Retornos em garantia (no mês de cada lançamento)"
                    valor={`${efeitoRetornos >= 0 ? '+' : '−'} ${formatarMoeda(Math.abs(efeitoRetornos))}`}
                  />
                  <Linha rotulo="Lucro com os retornos" valor={formatarMoeda(lucroVenda(v) + efeitoRetornos)} forte />
                </>
              )}
            </>
          )}
        </div>

        {v.observacoes && <Info rotulo="Observações" valor={v.observacoes} />}
        {v.status === 'CANCELADA' && (
          <Info
            rotulo="Cancelamento"
            valor={v.motivo_cancelamento || '—'}
            extra={`Por ${v.cancelada_por || '—'}${v.cancelada_em ? ` em ${formatarDataHora(v.cancelada_em)}` : ''}`}
          />
        )}

        {cancelando && (
          <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl space-y-3">
            <p className="text-xs text-zinc-300">
              Os aparelhos vendidos voltam ao estoque como disponíveis, o valor sai do caixa e os aparelhos recebidos na troca saem do estoque.
            </p>
            <textarea
              rows={2}
              maxLength={300}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Motivo do cancelamento"
              className={inputCls()}
            />
            {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
            {ehAdmin ? (
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCancelando(false)} disabled={enviando} className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-semibold transition">
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={() => cancelar(null)}
                  disabled={enviando}
                  className="px-4 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition"
                >
                  {enviando ? 'Cancelando…' : 'Cancelar venda'}
                </button>
              </div>
            ) : (
              <AutorizacaoAdministrativa
                variante="compacta"
                recurso="cancelar vendas de aparelhos"
                textoBotao={enviando ? 'Cancelando…' : 'Autorizar e cancelar'}
                onAutorizado={(admin) => cancelar(admin.token)}
                onVoltar={() => setCancelando(false)}
              />
            )}
          </div>
        )}
      </div>

      {!cancelando && (
        <div className="p-4 sm:p-5 border-t border-zinc-800/60 flex flex-wrap justify-end gap-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center">
          {comRetorno && v.status === 'CONCLUIDA' && (
            <p className="text-[11px] text-zinc-500 self-center mr-auto basis-full sm:basis-auto">Venda com retorno em garantia: não pode ser editada nem cancelada.</p>
          )}
          {v.status === 'CONCLUIDA' && !comRetorno && (
            <button
              type="button"
              onClick={() => setCancelando(true)}
              className="px-4 py-2.5 rounded-xl border border-zinc-700 text-red-400 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5"
            >
              <Ban size={14} /> Cancelar venda
            </button>
          )}
          {v.status === 'CONCLUIDA' && !comRetorno && (
            <button
              type="button"
              onClick={onEditar}
              className="px-4 py-2.5 rounded-xl border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5"
            >
              <Pencil size={14} /> Editar venda
            </button>
          )}
          <button
            type="button"
            onClick={onImprimir}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5"
          >
            <Printer size={14} /> Imprimir {v.documento === 'GARANTIA' ? 'termo' : 'recibo'}
          </button>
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

const Linha: React.FC<{ rotulo: string; valor: string; forte?: boolean }> = ({ rotulo, valor, forte }) => (
  <div className="flex justify-between gap-2">
    <span className={forte ? 'text-zinc-200 font-semibold' : 'text-zinc-400'}>{rotulo}</span>
    <span className={`tabular-nums shrink-0 whitespace-nowrap ${forte ? 'text-white font-extrabold' : 'text-zinc-300'}`}>{valor}</span>
  </div>
);
