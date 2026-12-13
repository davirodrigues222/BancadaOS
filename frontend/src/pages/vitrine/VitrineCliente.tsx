import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Battery, Check, Package, Search, Share2, Smartphone } from 'lucide-react';
import { linkWhatsapp } from '../../services/api';
import {
  ARMAZENAMENTOS,
  ROTULO_CONDICAO,
  type AnuncioPublico,
  type LojaVitrine,
  consultarAnuncioVitrine,
  consultarVitrine,
  mensagemInteresse,
  nomeAparelho,
  parcelamentoVitrine,
  textoBateria,
  urlFotoVitrine,
  urlVitrineCliente,
} from '../../services/vitrine';
import { formatarMoeda } from '../../utils/formatadores';
import { CabecalhoLoja, EstadoVitrine, IconeWhatsapp, RodapeVitrine, VisualizadorFotos } from './comum';

// ==========================================
// Vitrine do cliente (/vitrine/<código> e /vitrine/<código>/<aparelho>), aberta sem login.
// Os dados vêm só das funções públicas do banco (migração 20261208090000): sem IMEI, custo nem
// observação interna. O link é fixo e continua no ar mesmo com a assinatura da loja vencida.
// ==========================================

type Ordem = 'recentes' | 'menor' | 'maior';

const caminhoLista = (codigo: string) => `/vitrine/${codigo}`;
const caminhoAparelho = (codigo: string, id: string) => `/vitrine/${codigo}/${id}`;

const Preco: React.FC<{ valor: number; loja: LojaVitrine; grande?: boolean }> = ({ valor, loja, grande }) => {
  const parcelas = parcelamentoVitrine(valor, loja.parcelamento);
  return (
    <div>
      <p className={`${grande ? 'text-3xl' : 'text-lg'} font-extrabold text-white`}>{formatarMoeda(valor)}</p>
      {parcelas && (
        <p className={`${grande ? 'text-sm' : 'text-[11px]'} text-zinc-400`}>
          ou {parcelas.parcelas}x de {formatarMoeda(parcelas.valorParcela)}
          {parcelas.semJuros ? ' sem juros' : ' no cartão'}
        </p>
      )}
    </div>
  );
};

const SeloCondicao: React.FC<{ condicao: AnuncioPublico['condicao'] }> = ({ condicao }) => (
  <span
    className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
      condicao === 'LACRADO' ? 'bg-blue-500/15 text-blue-300 border-blue-400/30' : 'bg-white/5 text-zinc-200 border-white/15'
    }`}
  >
    {ROTULO_CONDICAO[condicao]}
  </span>
);

export const VitrineCliente: React.FC<{ codigo: string; idAnuncio: string | null }> = ({ codigo, idAnuncio: idInicial }) => {
  const [idAberto, setIdAberto] = useState<string | null>(idInicial);
  const [loja, setLoja] = useState<LojaVitrine | null>(null);
  const [anuncios, setAnuncios] = useState<AnuncioPublico[] | null>(null); // null = lista ainda não carregada
  const [avulso, setAvulso] = useState<AnuncioPublico | null>(null); // aparelho aberto pelo link individual
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'inexistente' | 'erro'>('carregando');
  const [erro, setErro] = useState('');

  // Filtros da lista
  const [busca, setBusca] = useState('');
  const [marca, setMarca] = useState('');
  const [condicao, setCondicao] = useState('');
  const [armazenamento, setArmazenamento] = useState('');
  const [precoMax, setPrecoMax] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('recentes');

  const carregarLista = useCallback(async () => {
    try {
      const r = await consultarVitrine(codigo);
      if (!r) return setEstado('inexistente');
      setLoja(r.loja);
      setAnuncios(r.anuncios);
      setEstado('pronto');
    } catch (e: any) {
      setErro(e.message);
      setEstado('erro');
    }
  }, [codigo]);

  const carregarAparelho = useCallback(
    async (id: string) => {
      try {
        const r = await consultarAnuncioVitrine(codigo, id);
        if (!r) return setEstado('inexistente');
        setLoja(r.loja);
        setAvulso(r.anuncio);
        setEstado('pronto');
      } catch (e: any) {
        setErro(e.message);
        setEstado('erro');
      }
    },
    [codigo]
  );

  // Primeira carga: o link individual busca só o aparelho; a lista vem quando a pessoa pedir
  useEffect(() => {
    if (idInicial) carregarAparelho(idInicial);
    else carregarLista();
  }, [idInicial, carregarAparelho, carregarLista]);

  // Voltar/avançar do navegador entre a lista e um aparelho
  useEffect(() => {
    const aoNavegar = () => {
      const m = window.location.pathname.match(/^\/vitrine\/[A-Za-z0-9_-]{24}\/([0-9a-f-]{36})\/?$/i);
      setIdAberto(m ? m[1] : null);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', aoNavegar);
    return () => window.removeEventListener('popstate', aoNavegar);
  }, []);

  // Voltou para a lista sem ela estar carregada (entrou pelo link individual)
  useEffect(() => {
    if (!idAberto && anuncios === null && estado === 'pronto') carregarLista();
  }, [idAberto, anuncios, estado, carregarLista]);

  const abrir = (id: string) => {
    window.history.pushState(null, '', caminhoAparelho(codigo, id));
    setIdAberto(id);
    window.scrollTo(0, 0);
  };
  const voltarParaLista = () => {
    window.history.pushState(null, '', caminhoLista(codigo));
    setIdAberto(null);
    window.scrollTo(0, 0);
  };

  const aberto = idAberto ? anuncios?.find((a) => a.id === idAberto) || (avulso?.id === idAberto ? avulso : null) : null;

  useEffect(() => {
    if (!loja) return;
    document.title = aberto ? `${nomeAparelho(aberto)} · ${loja.nome}` : `${loja.nome} · Aparelhos à venda`;
  }, [loja, aberto]);

  // Aparelho que não veio na lista (ex.: vendido depois) é buscado sozinho
  useEffect(() => {
    if (idAberto && anuncios && !anuncios.some((a) => a.id === idAberto) && avulso?.id !== idAberto) carregarAparelho(idAberto);
  }, [idAberto, anuncios, avulso, carregarAparelho]);

  const marcas = useMemo(() => [...new Set((anuncios || []).map((a) => a.marca).filter(Boolean))].sort(), [anuncios]);
  const armazenamentos = useMemo(() => {
    const presentes = new Set((anuncios || []).map((a) => a.armazenamento).filter(Boolean));
    const ordenados = ARMAZENAMENTOS.filter((a) => presentes.has(a));
    return [...ordenados, ...[...presentes].filter((a) => !ARMAZENAMENTOS.includes(a)).sort()];
  }, [anuncios]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const max = Number(precoMax.replace(/\./g, '').replace(',', '.'));
    const lista = (anuncios || []).filter(
      (a) =>
        (!termo || `${nomeAparelho(a)} ${a.marca}`.toLowerCase().includes(termo)) &&
        (!marca || a.marca === marca) &&
        (!condicao || a.condicao === condicao) &&
        (!armazenamento || a.armazenamento === armazenamento) &&
        (!(max > 0) || a.valor <= max)
    );
    if (ordem === 'menor') return [...lista].sort((a, b) => a.valor - b.valor);
    if (ordem === 'maior') return [...lista].sort((a, b) => b.valor - a.valor);
    return lista;
  }, [anuncios, busca, marca, condicao, armazenamento, precoMax, ordem]);

  if (estado !== 'pronto' || !loja) {
    return (
      <EstadoVitrine
        estado={estado === 'pronto' ? 'carregando' : estado}
        titulo={estado === 'erro' ? 'Não foi possível carregar' : 'Vitrine não encontrada'}
        mensagem={estado === 'erro' ? erro : 'Este link não existe mais. Peça o link atualizado para a loja.'}
        onTentar={
          estado === 'erro'
            ? () => {
                setEstado('carregando');
                if (idAberto) carregarAparelho(idAberto);
                else carregarLista();
              }
            : undefined
        }
      />
    );
  }

  const interesse = (a: AnuncioPublico) => linkWhatsapp(loja.whatsapp, mensagemInteresse(a, urlVitrineCliente(codigo, a.id), false));

  return (
    <div className="min-h-dvh bg-[#070a12] text-zinc-100 font-sans">
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
        {idAberto ? (
          aberto ? (
            <DetalheAparelho anuncio={aberto} loja={loja} codigo={codigo} linkInteresse={interesse(aberto)} onVoltar={voltarParaLista} />
          ) : avulso === null && anuncios !== null ? (
            <div className="py-16 text-center space-y-3">
              <Smartphone className="w-10 h-10 text-zinc-600 mx-auto" />
              <p className="text-base font-bold text-white">Aparelho não encontrado</p>
              <p className="text-sm text-zinc-400">Ele pode ter saído da vitrine.</p>
              <button type="button" onClick={voltarParaLista} className="text-sm font-bold text-blue-400 hover:underline">
                Ver todos os aparelhos
              </button>
            </div>
          ) : avulso === null ? (
            <div className="py-16 text-center space-y-3">
              <Smartphone className="w-10 h-10 text-zinc-600 mx-auto" />
              <p className="text-base font-bold text-white">Aparelho não disponível</p>
              <p className="text-sm text-zinc-400">Este aparelho saiu da vitrine. Veja os outros que estão à venda.</p>
              <button type="button" onClick={voltarParaLista} className="text-sm font-bold text-blue-400 hover:underline">
                Ver todos os aparelhos
              </button>
            </div>
          ) : (
            <EstadoVitrine estado="carregando" />
          )
        ) : (
          <>
            <CabecalhoLoja loja={loja} subtitulo="Aparelhos à venda" />

            {/* Busca e filtros */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar aparelho"
                  className="w-full pl-9 pr-3 py-2.5 bg-[#0b0f16] border border-zinc-800 rounded-xl text-sm text-white outline-none focus:border-blue-500 placeholder:text-zinc-500"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { valor: marca, set: setMarca, vazio: 'Todas as marcas', opcoes: marcas.map((m) => [m, m]) },
                  { valor: condicao, set: setCondicao, vazio: 'Lacrado e seminovo', opcoes: [['LACRADO', 'Lacrado'], ['SEMINOVO', 'Seminovo']] },
                  { valor: armazenamento, set: setArmazenamento, vazio: 'Armazenamento', opcoes: armazenamentos.map((a) => [a, a]) },
                ].map((f) => (
                  <select
                    key={f.vazio}
                    value={f.valor}
                    onChange={(e) => f.set(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0b0f16] border border-zinc-800 rounded-xl text-xs text-zinc-200 outline-none focus:border-blue-500"
                  >
                    <option value="">{f.vazio}</option>
                    {f.opcoes.map(([v, r]) => (
                      <option key={v} value={v}>
                        {r}
                      </option>
                    ))}
                  </select>
                ))}
                <input
                  inputMode="decimal"
                  value={precoMax}
                  onChange={(e) => setPrecoMax(e.target.value)}
                  placeholder="Preço até R$"
                  className="w-full px-3 py-2 bg-[#0b0f16] border border-zinc-800 rounded-xl text-xs text-white outline-none focus:border-blue-500 placeholder:text-zinc-500"
                />
                <select
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value as Ordem)}
                  className="w-full col-span-2 sm:col-span-1 px-3 py-2 bg-[#0b0f16] border border-zinc-800 rounded-xl text-xs text-zinc-200 outline-none focus:border-blue-500"
                >
                  <option value="recentes">Mais recentes</option>
                  <option value="menor">Menor preço</option>
                  <option value="maior">Maior preço</option>
                </select>
              </div>
            </div>

            {anuncios === null ? (
              <EstadoVitrine estado="carregando" />
            ) : filtrados.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Smartphone className="w-10 h-10 text-zinc-600 mx-auto" />
                <p className="text-base font-bold text-white">{anuncios.length ? 'Nenhum aparelho com esses filtros' : 'Nenhum aparelho à venda agora'}</p>
                <p className="text-sm text-zinc-400">{anuncios.length ? 'Tente outra busca.' : 'Volte em breve ou fale com a loja.'}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {filtrados.map((a) => {
                  const zap = interesse(a);
                  return (
                    <article key={a.id} className="bg-[#0b0f16] border border-zinc-800 rounded-2xl overflow-hidden flex flex-col">
                      <button type="button" onClick={() => abrir(a.id)} className="text-left flex-1 flex flex-col">
                        <div className="aspect-square bg-zinc-950">
                          {a.fotos[0] ? (
                            <img src={urlFotoVitrine(a.fotos[0])} alt={nomeAparelho(a)} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-zinc-700">
                              <Smartphone size={40} />
                            </div>
                          )}
                        </div>
                        <div className="p-3 flex-1 flex flex-col gap-1.5">
                          <SeloCondicao condicao={a.condicao} />
                          <h2 className="text-sm font-bold text-white leading-snug">{nomeAparelho({ ...a, cor: '' })}</h2>
                          {a.cor && <p className="text-[11px] text-zinc-400">{a.cor}</p>}
                          {a.defeito && <p className="text-[11px] text-amber-400 font-semibold">Com defeito: {a.defeito}</p>}
                          <div className="mt-auto pt-1">
                            <Preco valor={a.valor} loja={loja} />
                          </div>
                        </div>
                      </button>
                      {zap && (
                        <a
                          href={zap}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="m-3 mt-0 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5"
                        >
                          <IconeWhatsapp className="w-4 h-4" /> Tenho interesse
                        </a>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
        <RodapeVitrine />
      </div>
    </div>
  );
};

// ------------------------------------------
// Página de um aparelho
// ------------------------------------------
const DetalheAparelho: React.FC<{
  anuncio: AnuncioPublico;
  loja: LojaVitrine;
  codigo: string;
  linkInteresse: string | null;
  onVoltar: () => void;
}> = ({ anuncio: a, loja, codigo, linkInteresse, onVoltar }) => {
  const [foto, setFoto] = useState(0);
  const [telaCheia, setTelaCheia] = useState(false);
  const [aviso, setAviso] = useState('');
  const fotos = a.fotos.map(urlFotoVitrine);
  const bateria = textoBateria(a.bateria_min, a.bateria_max);
  const nome = nomeAparelho(a);

  const compartilhar = async () => {
    const url = urlVitrineCliente(codigo, a.id);
    try {
      if (navigator.share) {
        await navigator.share({ title: nome, text: `${nome} · ${formatarMoeda(a.valor)}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setAviso('Link copiado.');
    } catch {
      /* compartilhamento cancelado */
    }
  };

  const especificacoes: [string, string][] = [
    ['Condição', ROTULO_CONDICAO[a.condicao]],
    ...(a.marca ? [['Marca', a.marca] as [string, string]] : []),
    ...(a.armazenamento ? [['Armazenamento', a.armazenamento] as [string, string]] : []),
    ...(a.cor ? [['Cor', a.cor] as [string, string]] : []),
    ...(bateria ? [['Saúde da bateria', bateria] as [string, string]] : []),
  ];

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onVoltar} className="flex items-center gap-1.5 text-sm font-semibold text-zinc-300 hover:text-white">
          <ArrowLeft size={16} /> Todos os aparelhos
        </button>
        <span className="text-xs text-zinc-500 truncate">{loja.nome}</span>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Fotos */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => fotos.length && setTelaCheia(true)}
            className="block w-full aspect-square rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800"
            aria-label="Ver foto em tela cheia"
          >
            {fotos[foto] ? (
              <img src={fotos[foto]} alt={nome} className="w-full h-full object-contain" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-zinc-700">
                <Smartphone size={64} />
              </div>
            )}
          </button>
          {fotos.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {fotos.map((f, i) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFoto(i)}
                  className={`w-16 h-16 shrink-0 rounded-xl overflow-hidden border-2 ${i === foto ? 'border-blue-500' : 'border-zinc-800'}`}
                  aria-label={`Foto ${i + 1}`}
                >
                  <img src={f} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Informações */}
        <div className="space-y-4">
          <div className="space-y-2">
            <SeloCondicao condicao={a.condicao} />
            <h1 className="text-2xl font-extrabold text-white leading-tight">{nome}</h1>
          </div>

          {a.disponivel ? (
            <Preco valor={a.valor} loja={loja} grande />
          ) : (
            <p className="inline-flex px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 font-bold">Vendido</p>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            {a.disponivel && linkInteresse && (
              <a
                href={linkInteresse}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition flex items-center justify-center gap-2"
              >
                <IconeWhatsapp className="w-5 h-5" /> Tenho interesse · Falar no WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={compartilhar}
              className="px-4 py-3 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 font-bold transition flex items-center justify-center gap-2"
            >
              <Share2 size={16} /> Compartilhar
            </button>
          </div>
          {aviso && <p className="text-xs text-emerald-400 font-semibold">{aviso}</p>}

          <section className="bg-[#0b0f16] border border-zinc-800 rounded-2xl p-4 text-sm">
            <h2 className="font-bold text-white mb-2">Especificações</h2>
            {especificacoes.map(([r, v]) => (
              <div key={r} className="flex justify-between gap-4 py-2 border-b border-zinc-800/60 last:border-0">
                <span className="text-zinc-500">{r}</span>
                <span className="text-zinc-200 text-right flex items-center gap-1.5">
                  {r === 'Saúde da bateria' && <Battery size={14} className="text-emerald-400" />}
                  {v}
                </span>
              </div>
            ))}
          </section>

          {a.defeito && (
            <section className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 text-sm">
              <h2 className="font-bold text-amber-400 mb-1">Defeito informado</h2>
              <p className="text-zinc-200 whitespace-pre-line break-words">{a.defeito}</p>
              <p className="text-[11px] text-zinc-400 mt-1">O preço já considera este defeito.</p>
            </section>
          )}

          {a.acessorios && (
            <section className="bg-[#0b0f16] border border-zinc-800 rounded-2xl p-4 text-sm">
              <h2 className="font-bold text-white mb-1 flex items-center gap-2">
                <Package size={16} className="text-blue-400" /> Acompanha
              </h2>
              <p className="text-zinc-300 flex items-start gap-1.5">
                <Check size={14} className="text-emerald-400 mt-0.5 shrink-0" /> {a.acessorios}
              </p>
            </section>
          )}

          {a.descricao && (
            <section className="bg-[#0b0f16] border border-zinc-800 rounded-2xl p-4 text-sm">
              <h2 className="font-bold text-white mb-1">Detalhes</h2>
              <p className="text-zinc-300 whitespace-pre-line break-words">{a.descricao}</p>
            </section>
          )}
        </div>
      </div>

      {telaCheia && <VisualizadorFotos fotos={fotos} inicial={foto} titulo={nome} onFechar={() => setTelaCheia(false)} />}
    </>
  );
};
