import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Battery, Check, Package, Search, Smartphone, X } from 'lucide-react';
import { linkWhatsapp } from '../../services/api';
import {
  ROTULO_CONDICAO,
  type AnuncioPublico,
  type LojaVitrine,
  consultarVitrineLojista,
  mensagemInteresse,
  mensagemInteresseVarios,
  nomeAparelho,
  textoBateria,
  urlFotoVitrine,
  urlVitrineLojista,
} from '../../services/vitrine';
import { formatarDataHora, formatarMoeda } from '../../utils/formatadores';
import { CabecalhoLoja, EstadoVitrine, IconeWhatsapp, RodapeVitrine, VisualizadorFotos } from './comum';

// ==========================================
// Vitrine do lojista (/lojista/<código>), aberta sem login. Lista enxuta para consulta rápida, só com
// os aparelhos liberados para lojista e o valor de lojista. O link vale 24 horas e sai do ar com a
// assinatura da loja vencida (migração 20261208090000).
// ==========================================

export const VitrineLojista: React.FC<{ codigo: string }> = ({ codigo }) => {
  const [loja, setLoja] = useState<LojaVitrine | null>(null);
  const [anuncios, setAnuncios] = useState<AnuncioPublico[]>([]);
  const [expiraEm, setExpiraEm] = useState('');
  const [estado, setEstado] = useState<'carregando' | 'pronto' | 'inexistente' | 'erro'>('carregando');
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [condicao, setCondicao] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [aberto, setAberto] = useState<AnuncioPublico | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await consultarVitrineLojista(codigo);
      if (!r) return setEstado('inexistente');
      setLoja(r.loja);
      setAnuncios(r.anuncios);
      setExpiraEm(r.expiraEm);
      setEstado('pronto');
    } catch (e: any) {
      setErro(e.message);
      setEstado('erro');
    }
  }, [codigo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (loja) document.title = `${loja.nome} · Lista para lojistas`;
  }, [loja]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return anuncios.filter(
      (a) =>
        (!termo || `${nomeAparelho(a)} ${a.marca}`.toLowerCase().includes(termo)) &&
        (!condicao || (condicao === 'REPASSE' ? !!a.repasse : a.condicao === condicao && !a.repasse))
    );
  }, [anuncios, busca, condicao]);

  if (estado !== 'pronto' || !loja) {
    return (
      <EstadoVitrine
        estado={estado === 'pronto' ? 'carregando' : estado}
        titulo={estado === 'erro' ? 'Não foi possível carregar' : 'Link vencido'}
        mensagem={estado === 'erro' ? erro : 'Este link de lojista vale 24 horas. Peça um link novo para a loja.'}
        onTentar={
          estado === 'erro'
            ? () => {
                setEstado('carregando');
                carregar();
              }
            : undefined
        }
      />
    );
  }

  const urlPagina = urlVitrineLojista(codigo);
  const selecionados = anuncios.filter((a) => marcados.has(a.id));
  const totalSelecionado = selecionados.reduce((s, a) => s + a.valor, 0);
  const zapVarios = selecionados.length ? linkWhatsapp(loja.whatsapp, mensagemInteresseVarios(selecionados, urlPagina)) : null;
  const todosMarcados = filtrados.length > 0 && filtrados.every((a) => marcados.has(a.id));

  const alternar = (id: string) =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  const alternarTodos = () =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      filtrados.forEach((a) => (todosMarcados ? novo.delete(a.id) : novo.add(a.id)));
      return novo;
    });

  const miniatura = (a: AnuncioPublico) =>
    a.fotos[0] ? (
      <button type="button" onClick={() => setAberto(a)} aria-label={`Ver detalhes de ${nomeAparelho(a)}`} className="w-12 h-12 shrink-0 rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950">
        <img src={urlFotoVitrine(a.fotos[0])} alt="" loading="lazy" className="w-full h-full object-cover" />
      </button>
    ) : (
      <div className="w-12 h-12 shrink-0 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center text-zinc-700">
        <Smartphone size={18} />
      </div>
    );

  const botaoZap = (a: AnuncioPublico) => {
    const zap = linkWhatsapp(loja.whatsapp, mensagemInteresse(a, urlPagina, true));
    return zap ? (
      <a
        href={zap}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title="Falar no WhatsApp sobre este aparelho"
        aria-label="Falar no WhatsApp sobre este aparelho"
        className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex"
      >
        <IconeWhatsapp className="w-4 h-4" />
      </a>
    ) : null;
  };

  return (
    <div className="min-h-dvh bg-[#070a12] text-zinc-100 font-sans">
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-4 pb-28">
        <CabecalhoLoja loja={loja} subtitulo={`Lista para lojistas · válida até ${formatarDataHora(expiraEm)}`} compacto />

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar modelo"
              className="w-full pl-9 pr-3 py-2.5 bg-[#0b0f16] border border-zinc-800 rounded-xl text-sm text-white outline-none focus:border-blue-500 placeholder:text-zinc-500"
            />
          </div>
          <select
            value={condicao}
            onChange={(e) => setCondicao(e.target.value)}
            className="px-3 py-2.5 bg-[#0b0f16] border border-zinc-800 rounded-xl text-sm text-zinc-200 outline-none focus:border-blue-500"
          >
            <option value="">Lacrado e seminovo</option>
            <option value="LACRADO">Lacrado</option>
            <option value="SEMINOVO">Seminovo</option>
            {anuncios.some((a) => a.repasse) && <option value="REPASSE">Repasse</option>}
          </select>
        </div>

        <p className="text-xs text-zinc-500">
          {filtrados.length} {filtrados.length === 1 ? 'aparelho' : 'aparelhos'} · marque os que interessam e envie de uma vez pelo WhatsApp.
        </p>

        {filtrados.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-base font-bold text-white">Nenhum aparelho na lista</p>
          </div>
        ) : (
          <>
            {/* Celular: lista compacta */}
            <ul className="md:hidden divide-y divide-zinc-800/60 bg-[#0b0f16] border border-zinc-800 rounded-2xl">
              {filtrados.map((a) => {
                const bateria = textoBateria(a.bateria_min, a.bateria_max);
                return (
                  <li key={a.id} onClick={() => setAberto(a)} className="p-3 flex items-center gap-3 cursor-pointer hover:bg-zinc-900/50">
                    <input
                      onClick={(e) => e.stopPropagation()}
                      type="checkbox"
                      checked={marcados.has(a.id)}
                      onChange={() => alternar(a.id)}
                      aria-label={`Marcar ${nomeAparelho(a)}`}
                      className="w-5 h-5 accent-blue-600 shrink-0"
                    />
                    {miniatura(a)}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white leading-snug">{nomeAparelho({ ...a, cor: '', armazenamento: '' })}</p>
                      <p className="text-[11px] text-zinc-400">
                        {[a.armazenamento, a.cor, a.repasse ? 'Repasse' : ROTULO_CONDICAO[a.condicao], bateria && `bat. ${bateria}`].filter(Boolean).join(' · ')}
                      </p>
                      {a.defeito && <p className="text-[11px] text-amber-400 font-semibold">Defeito: {a.defeito}</p>}
                      <p className="text-sm font-extrabold text-white mt-0.5">{formatarMoeda(a.valor)}</p>
                    </div>
                    {botaoZap(a)}
                  </li>
                );
              })}
            </ul>

            {/* Computador: tabela */}
            <div className="hidden md:block bg-[#0b0f16] border border-zinc-800 rounded-2xl overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                    <th className="p-3 w-10">
                      <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} aria-label="Marcar todos" className="w-4 h-4 accent-blue-600" />
                    </th>
                    <th className="p-3 text-left">Aparelho</th>
                    <th className="p-3 text-left">Armaz.</th>
                    <th className="p-3 text-left">Cor</th>
                    <th className="p-3 text-left">Bateria</th>
                    <th className="p-3 text-left">Condição</th>
                    <th className="p-3 text-right">Preço</th>
                    <th className="p-3 w-14" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filtrados.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => setAberto(a)}
                      title="Ver detalhes"
                      className={`cursor-pointer hover:bg-zinc-900/50 ${marcados.has(a.id) ? 'bg-blue-500/5' : ''}`}
                    >
                      <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={marcados.has(a.id)}
                          onChange={() => alternar(a.id)}
                          aria-label={`Marcar ${nomeAparelho(a)}`}
                          className="w-4 h-4 accent-blue-600"
                        />
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          {miniatura(a)}
                          <div className="min-w-0">
                            <span className="font-bold text-white">{nomeAparelho({ ...a, cor: '', armazenamento: '' })}</span>
                            {a.defeito && <p className="text-[11px] text-amber-400 font-semibold">Defeito: {a.defeito}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-zinc-300">{a.armazenamento || '—'}</td>
                      <td className="p-3 text-zinc-300">{a.cor || '—'}</td>
                      <td className="p-3 text-zinc-300">{textoBateria(a.bateria_min, a.bateria_max) || '—'}</td>
                      <td className="p-3 text-zinc-300">
                        {a.repasse ? <span className="font-bold text-amber-400">Repasse</span> : ROTULO_CONDICAO[a.condicao]}
                      </td>
                      <td className="p-3 text-right font-extrabold text-white whitespace-nowrap">{formatarMoeda(a.valor)}</td>
                      <td className="p-3 text-right">
                        {botaoZap(a)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <RodapeVitrine />
      </div>

      {/* Barra dos marcados */}
      {selecionados.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 p-3 bg-[#0b0f16]/95 backdrop-blur border-t border-zinc-800">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-white">
                {selecionados.length} {selecionados.length === 1 ? 'marcado' : 'marcados'} · {formatarMoeda(totalSelecionado)}
              </p>
              <button type="button" onClick={() => setMarcados(new Set())} className="text-xs text-zinc-400 hover:text-white">
                Limpar seleção
              </button>
            </div>
            {zapVarios && (
              <a
                href={zapVarios}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition flex items-center gap-2 shrink-0"
              >
                <IconeWhatsapp className="w-5 h-5" /> Enviar no WhatsApp
              </a>
            )}
          </div>
        </div>
      )}

      {aberto && (
        <JanelaAparelho
          anuncio={aberto}
          linkZap={linkWhatsapp(loja.whatsapp, mensagemInteresse(aberto, urlPagina, true))}
          marcado={marcados.has(aberto.id)}
          onMarcar={() => alternar(aberto.id)}
          onFechar={() => setAberto(null)}
        />
      )}
    </div>
  );
};

/** Detalhes do aparelho para o lojista: fotos, especificações, defeito, acessórios e descrição. */
const JanelaAparelho: React.FC<{
  anuncio: AnuncioPublico;
  linkZap: string | null;
  marcado: boolean;
  onMarcar: () => void;
  onFechar: () => void;
}> = ({ anuncio: a, linkZap, marcado, onMarcar, onFechar }) => {
  const [foto, setFoto] = useState(0);
  const [telaCheia, setTelaCheia] = useState(false);
  const fotos = a.fotos.map(urlFotoVitrine);
  const bateria = textoBateria(a.bateria_min, a.bateria_max);
  const nome = nomeAparelho(a);

  // Esc fecha (enquanto a foto em tela cheia não está aberta) e a página por trás não rola
  useEffect(() => {
    if (telaCheia) return;
    const teclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    window.addEventListener('keydown', teclar);
    return () => window.removeEventListener('keydown', teclar);
  }, [onFechar, telaCheia]);
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  const especificacoes: [string, string][] = [
    ['Condição', a.repasse ? 'Repasse' : ROTULO_CONDICAO[a.condicao]],
    ...(a.marca ? [['Marca', a.marca] as [string, string]] : []),
    ...(a.armazenamento ? [['Armazenamento', a.armazenamento] as [string, string]] : []),
    ...(a.cor ? [['Cor', a.cor] as [string, string]] : []),
    ...(bateria ? [['Saúde da bateria', bateria] as [string, string]] : []),
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/70 flex items-end sm:items-center justify-center sm:p-4" onClick={onFechar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={nome}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto bg-[#0b0f16] border border-zinc-800 rounded-t-2xl sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-3 bg-[#0b0f16] border-b border-zinc-800">
          <h2 className="text-base font-extrabold text-white truncate">{nome}</h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
            <X size={18} />
          </button>
        </div>

        <div className="p-4 grid md:grid-cols-2 gap-5">
          {/* Fotos */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => fotos.length && setTelaCheia(true)}
              className="block w-full aspect-square rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800"
              aria-label="Ver foto em tela cheia"
            >
              {fotos[foto] ? (
                <img src={fotos[foto]} alt={nome} className="w-full h-full object-contain" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-zinc-700">
                  <Smartphone size={56} />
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
                    className={`w-14 h-14 shrink-0 rounded-lg overflow-hidden border-2 ${i === foto ? 'border-blue-500' : 'border-zinc-800'}`}
                    aria-label={`Foto ${i + 1}`}
                  >
                    <img src={f} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Informações */}
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-bold">Preço para lojista</p>
              <p className="text-2xl font-extrabold text-white">{formatarMoeda(a.valor)}</p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              {linkZap && (
                <a
                  href={linkZap}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition flex items-center justify-center gap-2"
                >
                  <IconeWhatsapp className="w-5 h-5" /> Falar no WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={onMarcar}
                className={`px-4 py-2.5 rounded-xl border font-bold transition flex items-center justify-center gap-2 ${
                  marcado ? 'border-blue-500/25 bg-blue-500/10 text-blue-400' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Check size={16} /> {marcado ? 'Marcado' : 'Marcar'}
              </button>
            </div>

            <section className="bg-[#080c14] border border-zinc-800 rounded-xl p-3">
              {especificacoes.map(([r, v]) => (
                <div key={r} className="flex justify-between gap-4 py-1.5 border-b border-zinc-800/60 last:border-0">
                  <span className="text-zinc-500">{r}</span>
                  <span className="text-zinc-200 text-right flex items-center gap-1.5">
                    {r === 'Saúde da bateria' && <Battery size={14} className="text-emerald-400" />}
                    {v}
                  </span>
                </div>
              ))}
            </section>

            {a.defeito && (
              <section className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                <h3 className="font-bold text-amber-400 mb-1">Defeito informado</h3>
                <p className="text-zinc-200 whitespace-pre-line break-words">{a.defeito}</p>
              </section>
            )}

            {a.acessorios && (
              <section className="bg-[#080c14] border border-zinc-800 rounded-xl p-3">
                <h3 className="font-bold text-white mb-1 flex items-center gap-2">
                  <Package size={15} className="text-blue-400" /> Acompanha
                </h3>
                <p className="text-zinc-300">{a.acessorios}</p>
              </section>
            )}

            {a.descricao && (
              <section className="bg-[#080c14] border border-zinc-800 rounded-xl p-3">
                <h3 className="font-bold text-white mb-1">Detalhes</h3>
                <p className="text-zinc-300 whitespace-pre-line break-words">{a.descricao}</p>
              </section>
            )}
          </div>
        </div>
      </div>

      {telaCheia && (
        <div onClick={(e) => e.stopPropagation()}>
          <VisualizadorFotos fotos={fotos} inicial={foto} titulo={nome} onFechar={() => setTelaCheia(false)} />
        </div>
      )}
    </div>
  );
};
