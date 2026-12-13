import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, CreditCard, MessageCircle, ShieldCheck } from 'lucide-react';
import { TERMOS_GARANTIA_APARELHOS_PADRAO } from '../../services/api';
import { GARANTIA_LEGAL_DIAS } from '../../utils/conformidade';
import { Toggle, inputCls } from '../../components/cadastros/ui';
import { useOperador } from '../../contexts/OperadorContext';
import { type Loja, listarLojas } from '../../services/cadastros';
import { type AnuncioVitrine, listarAnuncios, nomeAparelho, parcelamentoVitrine, transferirAnuncios } from '../../services/vitrine';
import { formatarMoeda, mascaraTelefone, validarTelefone } from '../../utils/formatadores';
import { type PropsAba, cardCls } from './tipos';

const TituloCard: React.FC<{ Icone: React.ElementType; titulo: string; descricao: string }> = ({ Icone, titulo, descricao }) => (
  <div className="flex items-start gap-3">
    <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
      <Icone size={18} />
    </div>
    <div>
      <h3 className="text-sm font-bold text-white">{titulo}</h3>
      <p className="text-xs text-zinc-400 mt-0.5">{descricao}</p>
    </div>
  </div>
);

const rotuloCls = 'block text-[11px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5';

/** Campo de prazo em dias: aceita digitar livre e corrige o mínimo ao sair do campo. */
const CampoDias: React.FC<{ rotulo: string; valor: number; minimo: number; ajuda: string; onChange: (n: number) => void }> = ({
  rotulo,
  valor,
  minimo,
  ajuda,
  onChange,
}) => (
  <div>
    <label className={rotuloCls}>{rotulo}</label>
    <input
      type="number"
      inputMode="numeric"
      min={minimo}
      max={3650}
      value={Number.isFinite(valor) ? valor : ''}
      onChange={(e) => onChange(Math.floor(Number(e.target.value)))}
      onBlur={() => onChange(Math.min(3650, Math.max(minimo, Number.isFinite(valor) ? valor : minimo)))}
      className={inputCls()}
    />
    <p className="text-[11px] mt-1 text-zinc-500">{ajuda}</p>
  </div>
);

export const AbaVitrine: React.FC<PropsAba> = ({ config, alterar }) => {
  const maquininha = config.maquininhas.find((m) => m.id === config.vitrineMaquininhaId) || config.maquininhas[0];
  const exemplo = useMemo(
    () =>
      parcelamentoVitrine(1000, {
        ativo: config.vitrineParcelamentoAtivo,
        max: config.vitrineParcelasMax,
        sem_juros: config.vitrineParcelasSemJuros,
        taxas: maquininha?.taxas.credito || [],
      }),
    [config.vitrineParcelamentoAtivo, config.vitrineParcelasMax, config.vitrineParcelasSemJuros, maquininha]
  );
  const numeroInvalido = !config.vitrineUsarTelefoneLoja && !!config.vitrineWhatsapp && !validarTelefone(config.vitrineWhatsapp);

  return (
    <div className="space-y-6">
      {/* WhatsApp */}
      <section className={cardCls}>
        <TituloCard
          Icone={MessageCircle}
          titulo="WhatsApp da vitrine"
          descricao="Número que recebe as mensagens de quem clica em “Tenho interesse” nas vitrines do cliente e do lojista."
        />
        <Toggle
          checked={config.vitrineUsarTelefoneLoja}
          onChange={(v) => alterar({ vitrineUsarTelefoneLoja: v })}
          label="Usar o telefone da loja"
          descricao="O telefone de Configurações › Impressão ou, com lojas cadastradas, o telefone de cada loja em Cadastros › Lojas."
        />
        {!config.vitrineUsarTelefoneLoja && (
          <div className="max-w-xs">
            <label className={rotuloCls}>Número da vitrine (com DDD)</label>
            <input
              inputMode="tel"
              value={config.vitrineWhatsapp}
              onChange={(e) => alterar({ vitrineWhatsapp: mascaraTelefone(e.target.value) })}
              placeholder="(11) 91234-5678"
              className={inputCls(numeroInvalido ? 'erro' : null)}
            />
            <p className={`text-[11px] mt-1 ${numeroInvalido ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>
              {numeroInvalido ? 'Número inválido.' : 'Vale para todas as lojas.'}
            </p>
          </div>
        )}
      </section>

      {/* Parcelamento */}
      <section className={cardCls}>
        <TituloCard
          Icone={CreditCard}
          titulo="Parcelamento na vitrine do cliente"
          descricao="Mostra “ou em até Nx” embaixo do preço. Na vitrine do lojista só aparece o valor à vista."
        />
        <Toggle
          checked={config.vitrineParcelamentoAtivo}
          onChange={(v) => alterar({ vitrineParcelamentoAtivo: v })}
          label="Mostrar parcelamento"
        />
        {config.vitrineParcelamentoAtivo && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={rotuloCls}>Parcelas no máximo</label>
                <select
                  value={config.vitrineParcelasMax}
                  onChange={(e) => alterar({ vitrineParcelasMax: Number(e.target.value) })}
                  className={inputCls()}
                >
                  {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {n}x
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={rotuloCls}>Sem juros até</label>
                <select
                  value={config.vitrineParcelasSemJuros}
                  onChange={(e) => alterar({ vitrineParcelasSemJuros: Number(e.target.value) })}
                  className={inputCls()}
                >
                  <option value={1}>Sempre com juros (só à vista sem juros)</option>
                  {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {n}x sem juros
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={rotuloCls}>Taxas repassadas da maquininha</label>
                <select
                  value={config.vitrineMaquininhaId}
                  onChange={(e) => alterar({ vitrineMaquininhaId: e.target.value })}
                  className={inputCls()}
                >
                  {config.maquininhas.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-[11px] text-zinc-500">
              Acima das parcelas sem juros, o valor é calculado com a taxa de crédito da maquininha escolhida (Configurações › Taxas), para a
              loja receber o preço anunciado.
            </p>
            {exemplo && (
              <div className="px-4 py-2.5 bg-blue-500/10 border border-blue-500/25 rounded-xl text-xs text-zinc-300">
                Exemplo para um aparelho de {formatarMoeda(1000)}:{' '}
                <strong className="text-white">
                  ou {exemplo.parcelas}x de {formatarMoeda(exemplo.valorParcela)}
                  {exemplo.semJuros ? ' sem juros' : ' no cartão'}
                </strong>
              </div>
            )}
          </>
        )}
      </section>

      {/* Garantia na venda de aparelhos */}
      <section className={cardCls}>
        <TituloCard
          Icone={ShieldCheck}
          titulo="Garantia na venda de aparelhos"
          descricao="Prazos que já vêm preenchidos ao vender. Dá para mudar em cada venda."
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
          <CampoDias
            rotulo="Seminovo: cliente final (dias)"
            valor={config.garantiaSeminovoClienteDias}
            minimo={GARANTIA_LEGAL_DIAS}
            ajuda={`Mínimo de ${GARANTIA_LEGAL_DIAS} dias (garantia legal do CDC).`}
            onChange={(n) => alterar({ garantiaSeminovoClienteDias: n })}
          />
          <CampoDias
            rotulo="Seminovo: lojista (dias)"
            valor={config.garantiaSeminovoLojistaDias}
            minimo={0}
            ajuda="Para clientes marcados como lojista."
            onChange={(n) => alterar({ garantiaSeminovoLojistaDias: n })}
          />
        </div>
        <Toggle
          checked={config.garantiaLacradoFabricante}
          onChange={(v) => alterar({ garantiaLacradoFabricante: v })}
          label="Lacrado: garantia do fabricante"
          descricao="O termo informa a garantia do fabricante (ex.: Apple). Desligado, vale a garantia da loja em dias."
        />
        {!config.garantiaLacradoFabricante && (
          <div className="max-w-xs">
            <CampoDias
              rotulo="Lacrado: garantia da loja (dias)"
              valor={config.garantiaLacradoDias}
              minimo={GARANTIA_LEGAL_DIAS}
              ajuda={`Mínimo de ${GARANTIA_LEGAL_DIAS} dias.`}
              onChange={(n) => alterar({ garantiaLacradoDias: n })}
            />
          </div>
        )}
        <div>
          <div className="flex flex-wrap items-end justify-between gap-2 mb-1.5">
            <label className={`${rotuloCls} mb-0`}>Termos do termo de garantia</label>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Restaurar os termos padrão da venda de aparelhos?')) {
                  alterar({ termosGarantiaAparelhosTexto: TERMOS_GARANTIA_APARELHOS_PADRAO });
                }
              }}
              className="text-[11px] text-blue-400 hover:text-blue-300 font-semibold transition"
            >
              Restaurar termos padrão
            </button>
          </div>
          <textarea
            rows={8}
            value={config.termosGarantiaAparelhosTexto}
            onChange={(e) => alterar({ termosGarantiaAparelhosTexto: e.target.value })}
            className="w-full p-4 bg-[#080c14] border border-zinc-800/80 rounded-xl text-xs text-zinc-200 leading-relaxed outline-none focus:border-blue-500"
          />
          <p className="text-[11px] mt-1 text-zinc-500">
            Impressos no termo de garantia da venda. Cada linha vira um parágrafo. O recibo não leva estes termos.
          </p>
        </div>
      </section>

      <TransferenciaLojas />
    </div>
  );
};

// ------------------------------------------
// Transferência de aparelhos entre lojas (salva na hora, fora do "Salvar configurações")
// ------------------------------------------
const TransferenciaLojas: React.FC = () => {
  const { pode } = useOperador();
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [anuncios, setAnuncios] = useState<AnuncioVitrine[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [origem, setOrigem] = useState('');
  const [destino, setDestino] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const permitido = pode('tela_aparelhos');

  const carregar = () =>
    Promise.all([listarLojas().catch(() => []), permitido ? listarAnuncios().catch(() => []) : Promise.resolve([])]).then(([l, a]) => {
      setLojas((l as Loja[]).filter((x) => x.ativo));
      setAnuncios(a as AnuncioVitrine[]);
      setCarregado(true);
    });
  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permitido]);

  const daOrigem = anuncios.filter((a) => (a.id_loja || '') === origem && a.disponiveis > 0);
  // Quantos aparelhos disponíveis em cada origem ('' = sem loja definida). Aparelho de loja desativada
  // também aparece, para poder tirá-lo de lá.
  const qtdPorOrigem = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const a of anuncios) if (a.disponiveis > 0) mapa.set(a.id_loja || '', (mapa.get(a.id_loja || '') || 0) + 1);
    return mapa;
  }, [anuncios]);
  const lojasInativas = useMemo(() => {
    const ativas = new Set(lojas.map((l) => l.id_loja));
    const mapa = new Map<string, string>();
    for (const a of anuncios) if (a.disponiveis > 0 && a.id_loja && !ativas.has(a.id_loja)) mapa.set(a.id_loja, a.loja_nome || 'Loja');
    return [...mapa].map(([id, nome]) => ({ id, nome: `${nome} (desativada)` }));
  }, [anuncios, lojas]);
  const nomeOrigem = (id: string) =>
    id === '' ? 'Sem loja definida' : lojas.find((l) => l.id_loja === id)?.nome || lojasInativas.find((l) => l.id === id)?.nome || 'Loja';
  const comQtd = (id: string, nome: string) => `${nome} (${qtdPorOrigem.get(id) || 0})`;
  const outrasOrigens = [...qtdPorOrigem].filter(([id]) => id !== origem);

  const transferir = async () => {
    if (!destino || marcados.size === 0) return;
    setEnviando(true);
    setMensagem(null);
    try {
      const n = await transferirAnuncios([...marcados], destino);
      setMensagem({ tipo: 'ok', texto: `${n} ${n === 1 ? 'aparelho transferido' : 'aparelhos transferidos'}.` });
      setMarcados(new Set());
      await carregar();
    } catch (e: any) {
      setMensagem({ tipo: 'erro', texto: e.message });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className={cardCls}>
      <TituloCard
        Icone={ArrowRightLeft}
        titulo="Transferir aparelhos entre lojas"
        descricao="Leva o aparelho, com todas as unidades, para o estoque e a vitrine de outra loja. Salva na hora."
      />
      {!carregado ? (
        <p className="text-xs text-zinc-500">Carregando…</p>
      ) : !permitido ? (
        <p className="text-xs text-zinc-400">Para transferir, você precisa da permissão “Aparelhos à venda”.</p>
      ) : lojas.length < 2 ? (
        <p className="text-xs text-zinc-400">Cadastre pelo menos duas lojas em Cadastros › Lojas para transferir aparelhos entre elas.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={rotuloCls}>De</label>
              <select
                value={origem}
                onChange={(e) => {
                  setOrigem(e.target.value);
                  setMarcados(new Set());
                }}
                className={inputCls()}
              >
                <option value="">{comQtd('', 'Sem loja definida')}</option>
                {lojas.map((l) => (
                  <option key={l.id_loja} value={l.id_loja}>
                    {comQtd(l.id_loja, l.nome)}
                  </option>
                ))}
                {lojasInativas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {comQtd(l.id, l.nome)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={rotuloCls}>Para</label>
              <select value={destino} onChange={(e) => setDestino(e.target.value)} className={inputCls()}>
                <option value="">Escolha a loja</option>
                {lojas
                  .filter((l) => l.id_loja !== origem)
                  .map((l) => (
                    <option key={l.id_loja} value={l.id_loja}>
                      {l.nome}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {daOrigem.length === 0 ? (
            <div className="text-xs text-zinc-500 space-y-1">
              <p>Nenhum aparelho disponível em {nomeOrigem(origem)}.</p>
              {outrasOrigens.length > 0 && (
                <p>
                  Os aparelhos disponíveis estão em:{' '}
                  {outrasOrigens.map(([id, n], i) => (
                    <React.Fragment key={id || 'sem-loja'}>
                      {i > 0 && ', '}
                      <button
                        type="button"
                        onClick={() => {
                          setOrigem(id);
                          setMarcados(new Set());
                        }}
                        className="font-bold text-blue-400 hover:underline"
                      >
                        {nomeOrigem(id)} ({n})
                      </button>
                    </React.Fragment>
                  ))}
                  .
                </p>
              )}
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800/60 border border-zinc-800/80 rounded-xl bg-[#080c14]">
              {daOrigem.map((a) => (
                <label key={a.id_anuncio} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-zinc-800/30">
                  <input
                    type="checkbox"
                    checked={marcados.has(a.id_anuncio)}
                    onChange={() =>
                      setMarcados((atual) => {
                        const novo = new Set(atual);
                        if (novo.has(a.id_anuncio)) novo.delete(a.id_anuncio);
                        else novo.add(a.id_anuncio);
                        return novo;
                      })
                    }
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="text-xs text-zinc-200 flex-1 min-w-0 truncate">{nomeAparelho(a)}</span>
                  <span className="text-[11px] text-zinc-500 shrink-0">
                    {a.disponiveis} un.
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {mensagem ? (
              <p className={`text-xs font-semibold ${mensagem.tipo === 'ok' ? 'text-emerald-400' : 'text-red-400'}`}>{mensagem.texto}</p>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={transferir}
              disabled={enviando || !destino || marcados.size === 0}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition"
            >
              {enviando ? 'Transferindo…' : `Transferir ${marcados.size || ''}`.trim()}
            </button>
          </div>
        </>
      )}
    </section>
  );
};
