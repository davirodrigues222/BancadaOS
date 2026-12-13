import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Battery, Eye, EyeOff, Link2, PackageCheck, PackageX, Pencil, Plus, Share2, ShoppingCart, Smartphone, Store, Trash2, X } from 'lucide-react';
import { imprimirDocumento } from '../components/impressao';
import { type VendaVitrine, listarVendas, numeroVenda } from '../services/vendasVitrine';
import { DocumentoVenda } from './aparelhos/DocumentoVenda';
import { JanelaVenda } from './aparelhos/JanelaVenda';
import { ListaVendas } from './aparelhos/ListaVendas';
import { Badge, Carregando, FiltroSegmentado, Modal, ModalConfirmacao, PaginaCadastro, inputCls, useFeedback } from '../components/cadastros/ui';
import { AvisoErroCarregamento } from '../components/AvisoErroCarregamento';
import { useOperador } from '../contexts/OperadorContext';
import { type Fornecedor, type Loja, listarFornecedores, listarLojas } from '../services/cadastros';
import { buscarModelosAparelhos } from '../services/api';
import {
  ROTULO_CONDICAO,
  type AnuncioVitrine,
  type UnidadeVitrine,
  alterarSemEstoque,
  alterarVisibilidade,
  excluirAnuncio,
  gerarLinkVitrineLojista,
  listarAnuncios,
  listarCapas,
  listarUnidades,
  nomeAparelho,
  obterLinkVitrineCliente,
  textoBateria,
  urlVitrineCliente,
} from '../services/vitrine';
import { formatarDataHora, formatarMoeda } from '../utils/formatadores';
import { abrirEmNovaAba } from '../utils/whatsapp';
import { FormularioAparelho } from './aparelhos/FormularioAparelho';
import { type RetornoVitrine, listarRetornos } from '../services/retornosVitrine';
import { ListaRetornos } from './aparelhos/retornos/ListaRetornos';
import { JanelaRetorno } from './aparelhos/retornos/JanelaRetorno';
import { JanelaNovoRetorno } from './aparelhos/retornos/JanelaNovoRetorno';
import type { CandidatoRetorno } from './aparelhos/retornos/candidatos';
import { DocumentoRetorno, type ViaRetorno } from './aparelhos/retornos/DocumentoRetorno';

type Aba = 'estoque' | 'vendas' | 'retornos';
type FiltroEstoque = 'disponiveis' | 'esgotados' | 'todos';
type FiltroCondicao = 'todas' | 'LACRADO' | 'SEMINOVO';

const botaoContorno =
  'px-3 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center justify-center gap-1.5';

// ------------------------------------------
// Janela com um link pronto para copiar, enviar ou abrir.
// O link já vem gerado: copiar acontece direto no clique (o Safari bloqueia a cópia depois de uma espera).
// ------------------------------------------
const JanelaLink: React.FC<{ titulo: string; descricao: string; url: string; onFechar: () => void }> = ({ titulo, descricao, url, onFechar }) => {
  const [aviso, setAviso] = useState('');
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setAviso('Link copiado.');
    } catch {
      setAviso('Não foi possível copiar: selecione o link acima e copie.');
    }
  };
  return (
    <Modal onFechar={onFechar}>
      <div className="p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">{titulo}</h3>
            <p className="text-xs text-zinc-400 mt-0.5">{descricao}</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
            <X size={18} />
          </button>
        </div>
        <input readOnly value={url} onFocus={(e) => e.target.select()} className={inputCls()} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button type="button" onClick={copiar} className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition">
            Copiar link
          </button>
          <button
            type="button"
            onClick={() => abrirEmNovaAba(`https://wa.me/?text=${encodeURIComponent(url)}`)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition"
          >
            Enviar no WhatsApp
          </button>
          <button type="button" onClick={() => abrirEmNovaAba(url)} className={botaoContorno}>
            Abrir
          </button>
        </div>
        {aviso && <p className="text-xs text-emerald-400 font-semibold">{aviso}</p>}
      </div>
    </Modal>
  );
};

// ------------------------------------------
// Links das vitrines de cada loja
// ------------------------------------------
const JanelaLinksVitrine: React.FC<{
  lojas: Loja[];
  onAbrirLink: (link: { titulo: string; descricao: string; url: string }) => void;
  onFechar: () => void;
}> = ({ lojas, onAbrirLink, onFechar }) => {
  const opcoes: { id: string | null; nome: string }[] = lojas.length ? lojas.map((l) => ({ id: l.id_loja, nome: l.nome })) : [{ id: null, nome: 'Sua loja' }];
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');

  const gerar = async (tipo: 'cliente' | 'lojista', loja: { id: string | null; nome: string }) => {
    setOcupado(`${tipo}:${loja.id}`);
    setErro('');
    try {
      if (tipo === 'cliente') {
        const token = await obterLinkVitrineCliente(loja.id);
        onAbrirLink({
          titulo: `Vitrine do cliente${lojas.length > 1 ? ` · ${loja.nome}` : ''}`,
          descricao: 'Link fixo: pode colocar na bio do Instagram. Mostra os aparelhos disponíveis com o valor para o cliente.',
          url: urlVitrineCliente(token),
        });
      } else {
        const { url, expiraEm } = await gerarLinkVitrineLojista(loja.id);
        onAbrirLink({
          titulo: `Vitrine do lojista${lojas.length > 1 ? ` · ${loja.nome}` : ''}`,
          descricao: `Válido até ${formatarDataHora(expiraEm)} (24 horas). Mostra só os aparelhos liberados para lojista, com o valor de lojista.`,
          url,
        });
      }
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado('');
    }
  };

  return (
    <Modal onFechar={onFechar}>
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">Links da vitrine</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            O link do cliente é fixo. O do lojista vale 24 horas: depois, gere outro aqui.
          </p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>
      <div className="p-5 space-y-3">
        {opcoes.map((loja) => (
          <div key={loja.id || 'conta'} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl space-y-2">
            {lojas.length > 0 && (
              <p className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                <Store size={14} className="text-blue-400" /> {loja.nome}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!!ocupado}
                onClick={() => gerar('cliente', loja)}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold rounded-xl text-xs transition"
              >
                {ocupado === `cliente:${loja.id}` ? 'Gerando…' : 'Vitrine do cliente'}
              </button>
              <button type="button" disabled={!!ocupado} onClick={() => gerar('lojista', loja)} className={`${botaoContorno} disabled:opacity-60`}>
                {ocupado === `lojista:${loja.id}` ? 'Gerando…' : 'Vitrine do lojista (24 h)'}
              </button>
            </div>
          </div>
        ))}
        {erro && <p className="text-xs text-red-400 font-semibold">{erro}</p>}
      </div>
    </Modal>
  );
};

// ------------------------------------------
// Tela
// ------------------------------------------
export const Aparelhos: React.FC = () => {
  const { pode } = useOperador();
  const veCustos = pode('tela_relatorios');
  const feedback = useFeedback();

  const [anuncios, setAnuncios] = useState<AnuncioVitrine[]>([]);
  const [unidades, setUnidades] = useState<UnidadeVitrine[]>([]);
  const [capas, setCapas] = useState<Record<string, string>>({});
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [modelos, setModelos] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erroCarregamento, setErroCarregamento] = useState('');

  const [busca, setBusca] = useState('');
  const [filtroEstoque, setFiltroEstoque] = useState<FiltroEstoque>('disponiveis');
  const [filtroCondicao, setFiltroCondicao] = useState<FiltroCondicao>('todas');
  const [filtroLoja, setFiltroLoja] = useState('');

  const [formulario, setFormulario] = useState<{ anuncio: AnuncioVitrine | null } | null>(null);
  const [paraExcluir, setParaExcluir] = useState<AnuncioVitrine | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [linksAbertos, setLinksAbertos] = useState(false);
  const [link, setLink] = useState<{ titulo: string; descricao: string; url: string } | null>(null);
  const [ocupado, setOcupado] = useState('');

  const [aba, setAba] = useState<Aba>('estoque');
  const [vendas, setVendas] = useState<VendaVitrine[]>([]);
  const [erroVendas, setErroVendas] = useState('');
  const [venda, setVenda] = useState<{ anuncio: AnuncioVitrine | null; editar?: VendaVitrine } | null>(null);
  const [paraImprimir, setParaImprimir] = useState<VendaVitrine | null>(null);

  const [retornos, setRetornos] = useState<RetornoVitrine[]>([]);
  const [erroRetornos, setErroRetornos] = useState('');
  const [idRetornoAberto, setIdRetornoAberto] = useState<string | null>(null);
  const [novoRetorno, setNovoRetorno] = useState<{ inicial: CandidatoRetorno | null } | null>(null);
  const [retornoImprimir, setRetornoImprimir] = useState<{ retorno: RetornoVitrine; via: ViaRetorno } | null>(null);

  const carregarRetornos = useCallback(async () => {
    setErroRetornos('');
    try {
      const lista = await listarRetornos();
      setRetornos(lista);
      return lista;
    } catch (e: any) {
      setErroRetornos(e.message);
      return [];
    }
  }, []);

  const carregarVendas = useCallback(async () => {
    setErroVendas('');
    carregarRetornos();
    try {
      const lista = await listarVendas();
      setVendas(lista);
      return lista;
    } catch (e: any) {
      setErroVendas(e.message);
      return [];
    }
  }, [carregarRetornos]);

  const carregar = useCallback(async () => {
    setErroCarregamento('');
    try {
      const [lista, todasUnidades, fotosCapa] = await Promise.all([listarAnuncios(), listarUnidades(), listarCapas()]);
      setAnuncios(lista);
      setUnidades(todasUnidades);
      setCapas(fotosCapa);
    } catch (e: any) {
      setErroCarregamento(e.message);
    } finally {
      setCarregando(false);
    }
    carregarVendas();
  }, [carregarVendas]);

  const imprimir = (v: VendaVitrine) => {
    setRetornoImprimir(null);
    setParaImprimir(v);
    setTimeout(imprimirDocumento, 300);
  };

  const imprimirRetorno = (retorno: RetornoVitrine, via: ViaRetorno) => {
    setParaImprimir(null);
    setRetornoImprimir({ retorno, via });
    setTimeout(imprimirDocumento, 300);
  };

  /** Depois de mexer num retorno: recarrega estoque, vendas e retornos e, se pedido, imprime o comprovante. */
  const aposRetorno = async (mensagem: string, idRetorno: string, via?: ViaRetorno) => {
    feedback.sucesso(mensagem);
    carregar();
    const lista = await carregarRetornos();
    const atual = lista.find((x) => x.id_retorno === idRetorno);
    if (atual && via) imprimirRetorno(atual, via);
  };

  const retornoAberto = idRetornoAberto ? retornos.find((r) => r.id_retorno === idRetornoAberto) || null : null;

  useEffect(() => {
    carregar();
    listarLojas()
      .then((l) => setLojas(l.filter((x) => x.ativo)))
      .catch(() => setLojas([]));
    listarFornecedores()
      .then(setFornecedores)
      .catch(() => setFornecedores([]));
    buscarModelosAparelhos()
      .then(setModelos)
      .catch(() => setModelos([]));
  }, [carregar]);

  const unidadesPorAnuncio = useMemo(() => {
    const mapa = new Map<string, UnidadeVitrine[]>();
    for (const u of unidades) mapa.set(u.id_anuncio, [...(mapa.get(u.id_anuncio) || []), u]);
    return mapa;
  }, [unidades]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const termoImei = termo.replace(/[^a-z0-9]/g, '');
    return anuncios.filter((a) => {
      if (filtroEstoque === 'disponiveis' && a.disponiveis === 0) return false;
      if (filtroEstoque === 'esgotados' && a.disponiveis > 0) return false;
      if (filtroCondicao !== 'todas' && a.condicao !== filtroCondicao) return false;
      if (filtroLoja && a.id_loja !== filtroLoja) return false;
      if (!termo) return true;
      const texto = `${nomeAparelho(a)} ${a.marca || ''}`.toLowerCase();
      if (texto.includes(termo)) return true;
      return termoImei.length >= 4 && (unidadesPorAnuncio.get(a.id_anuncio) || []).some((u) => (u.imei || '').toLowerCase().includes(termoImei));
    });
  }, [anuncios, busca, filtroEstoque, filtroCondicao, filtroLoja, unidadesPorAnuncio]);

  const resumo = useMemo(() => {
    const comEstoque = anuncios.filter((a) => a.disponiveis > 0);
    return {
      unidades: comEstoque.reduce((s, a) => s + a.disponiveis, 0),
      valorVitrine: comEstoque.reduce((s, a) => s + a.valor_cliente * a.disponiveis, 0),
      custo: comEstoque.reduce((s, a) => s + (a.custo_disponiveis || 0), 0),
      ocultos: comEstoque.filter((a) => !a.visivel).length,
    };
  }, [anuncios]);

  const alternarVisivel = async (a: AnuncioVitrine) => {
    setOcupado(a.id_anuncio);
    try {
      await alterarVisibilidade(a.id_anuncio, !a.visivel);
      setAnuncios((atual) => atual.map((x) => (x.id_anuncio === a.id_anuncio ? { ...x, visivel: !a.visivel } : x)));
      feedback.sucesso(a.visivel ? 'Aparelho escondido da vitrine.' : 'Aparelho de volta na vitrine.');
    } catch (e: any) {
      feedback.erro(e.message);
    } finally {
      setOcupado('');
    }
  };

  // "Sem estoque" pausa as unidades disponíveis (vai para Esgotados); "Voltar ao estoque" reativa
  const alternarSemEstoque = async (a: AnuncioVitrine, semEstoque: boolean) => {
    setOcupado(a.id_anuncio);
    try {
      const qtd = await alterarSemEstoque(a.id_anuncio, semEstoque);
      feedback.sucesso(
        semEstoque
          ? `${nomeAparelho(a)} marcado como sem estoque (${qtd} ${qtd === 1 ? 'unidade guardada' : 'unidades guardadas'}).`
          : `${nomeAparelho(a)} de volta ao estoque (${qtd} ${qtd === 1 ? 'unidade' : 'unidades'}).`
      );
      carregar();
    } catch (e: any) {
      feedback.erro(e.message);
    } finally {
      setOcupado('');
    }
  };

  const linkIndividual = async (a: AnuncioVitrine) => {
    setOcupado(a.id_anuncio);
    try {
      const token = await obterLinkVitrineCliente(a.id_loja);
      setLink({
        titulo: nomeAparelho(a),
        descricao: a.visivel
          ? 'Link direto deste aparelho na vitrine do cliente.'
          : 'Este aparelho está escondido da vitrine: o link só funciona depois de mostrá-lo de novo.',
        url: urlVitrineCliente(token, a.id_anuncio),
      });
    } catch (e: any) {
      feedback.erro(e.message);
    } finally {
      setOcupado('');
    }
  };

  const confirmarExclusao = async () => {
    if (!paraExcluir) return;
    setExcluindo(true);
    try {
      await excluirAnuncio(paraExcluir.id_anuncio);
      feedback.sucesso('Aparelho excluído.');
      setParaExcluir(null);
      carregar();
    } catch (e: any) {
      feedback.erro(e.message);
      setParaExcluir(null);
    } finally {
      setExcluindo(false);
    }
  };

  if (carregando) return <Carregando />;

  return (
    <PaginaCadastro
      titulo="Aparelhos à venda"
      descricao="Estoque de celulares e as vitrines que você manda para clientes e lojistas."
      acoes={
        <>
          <button type="button" onClick={() => setLinksAbertos(true)} className={`${botaoContorno} flex-1 sm:flex-none whitespace-nowrap`}>
            <Link2 size={14} /> Links da vitrine
          </button>
          <button type="button" onClick={() => setFormulario({ anuncio: null })} className={`${botaoContorno} flex-1 sm:flex-none whitespace-nowrap`}>
            <Plus size={14} /> Novo aparelho
          </button>
          <button
            type="button"
            onClick={() => setVenda({ anuncio: null })}
            className="flex-1 sm:flex-none whitespace-nowrap px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-2"
          >
            <ShoppingCart size={14} /> Nova venda
          </button>
        </>
      }
    >
      <feedback.Feedback />
      {erroCarregamento && <AvisoErroCarregamento mensagem={erroCarregamento} onTentarNovamente={carregar} />}

      <FiltroSegmentado<Aba>
        valor={aba}
        onChange={setAba}
        opcoes={[
          { valor: 'estoque', label: 'Estoque' },
          { valor: 'vendas', label: 'Vendas' },
          { valor: 'retornos', label: 'Retornos em garantia' },
        ]}
      />

      {aba === 'retornos' ? (
        erroRetornos ? (
          <AvisoErroCarregamento mensagem={erroRetornos} onTentarNovamente={carregarRetornos} />
        ) : (
          <ListaRetornos
            retornos={retornos}
            onAbrir={(r) => setIdRetornoAberto(r.id_retorno)}
            onNovo={() => setNovoRetorno({ inicial: null })}
          />
        )
      ) : aba === 'vendas' ? (
        erroVendas ? (
          <AvisoErroCarregamento mensagem={erroVendas} onTentarNovamente={carregarVendas} />
        ) : (
          <ListaVendas
            vendas={vendas}
            veCustos={veCustos}
            onImprimir={imprimir}
            onAlterado={(mensagem) => {
              feedback.sucesso(mensagem);
              carregar();
            }}
            onEditar={(v) => setVenda({ anuncio: null, editar: v })}
            onNovoRetorno={(c) => setNovoRetorno({ inicial: c })}
            onVerRetorno={(id) => {
              setAba('retornos');
              setIdRetornoAberto(id);
            }}
          />
        )
      ) : (
        <>

      {/* Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { rotulo: 'Unidades disponíveis', valor: String(resumo.unidades) },
          { rotulo: 'Valor em vitrine (cliente)', valor: formatarMoeda(resumo.valorVitrine) },
          ...(veCustos ? [{ rotulo: 'Custo do estoque', valor: formatarMoeda(resumo.custo) }] : []),
          { rotulo: 'Escondidos da vitrine', valor: String(resumo.ocultos) },
        ].map((c) => (
          <div key={c.rotulo} className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4">
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">{c.rotulo}</p>
            <p className="text-lg font-extrabold text-white mt-1 truncate">{c.valor}</p>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4 flex flex-col lg:flex-row gap-2 lg:items-center">
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por modelo, cor ou IMEI"
          className={`${inputCls()} lg:max-w-xs`}
        />
        <div className="flex flex-wrap gap-2">
          <FiltroSegmentado<FiltroEstoque>
            valor={filtroEstoque}
            onChange={setFiltroEstoque}
            opcoes={[
              { valor: 'disponiveis', label: 'Disponíveis' },
              { valor: 'esgotados', label: 'Esgotados' },
              { valor: 'todos', label: 'Todos' },
            ]}
          />
          <FiltroSegmentado<FiltroCondicao>
            valor={filtroCondicao}
            onChange={setFiltroCondicao}
            opcoes={[
              { valor: 'todas', label: 'Todas' },
              { valor: 'LACRADO', label: 'Lacrados' },
              { valor: 'SEMINOVO', label: 'Seminovos' },
            ]}
          />
          {lojas.length > 1 && (
            <select value={filtroLoja} onChange={(e) => setFiltroLoja(e.target.value)} className={`${inputCls()} w-auto`}>
              <option value="">Todas as lojas</option>
              {lojas.map((l) => (
                <option key={l.id_loja} value={l.id_loja}>
                  {l.nome}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Lista */}
      {filtrados.length === 0 ? (
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-12 text-center space-y-3">
          <Smartphone className="w-10 h-10 text-zinc-600 mx-auto" />
          <p className="text-sm font-bold text-white">{anuncios.length === 0 ? 'Nenhum aparelho cadastrado' : 'Nenhum aparelho encontrado'}</p>
          <p className="text-xs text-zinc-400">
            {anuncios.length === 0 ? 'Cadastre o primeiro aparelho para montar a sua vitrine.' : 'Mude a busca ou os filtros.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {filtrados.map((a) => {
            const bateria = textoBateria(a.bateria_min, a.bateria_max);
            return (
              <div key={a.id_anuncio} className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl overflow-hidden flex flex-col">
                <div className="relative aspect-[4/3] bg-[#080c14]">
                  {capas[a.id_anuncio] ? (
                    <img src={capas[a.id_anuncio]} alt={nomeAparelho(a)} loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-700">
                      <Smartphone size={40} />
                    </div>
                  )}
                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    <Badge cor={a.condicao === 'LACRADO' ? 'azul' : 'branco'}>{ROTULO_CONDICAO[a.condicao]}</Badge>
                    {a.revisar && <Badge cor="azulForte">Revisar</Badge>}
                    {a.repasse && <Badge cor="azulForte">Repasse</Badge>}
                    {a.defeito && <Badge cor="vermelho">Com defeito</Badge>}
                    {!a.visivel && <Badge cor="cinza">Escondido</Badge>}
                    {a.disponiveis === 0 &&
                      (a.sem_estoque ? <Badge cor="cinza">Sem estoque</Badge> : <Badge cor="vermelho">Esgotado</Badge>)}
                  </div>
                </div>
                <div className="p-4 flex-1 flex flex-col gap-2">
                  <div>
                    <p className="text-sm font-bold text-white leading-snug">{nomeAparelho(a)}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {a.disponiveis} {a.disponiveis === 1 ? 'unidade disponível' : 'unidades disponíveis'}
                      {a.vendidas > 0 && ` · ${a.vendidas} vendida${a.vendidas > 1 ? 's' : ''}`}
                      {a.em_garantia > 0 && ` · ${a.em_garantia} em garantia`}
                      {!!a.sem_estoque && ` · ${a.sem_estoque} sem estoque (guardada${a.sem_estoque > 1 ? 's' : ''})`}
                      {lojas.length > 1 && ` · ${a.loja_nome || 'sem loja definida'}`}
                    </p>
                  </div>
                  {bateria && (
                    <p className="text-[11px] text-zinc-400 flex items-center gap-1">
                      <Battery size={12} /> Bateria {bateria}
                    </p>
                  )}
                  <div className="flex items-end justify-between gap-2 mt-auto pt-2">
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase font-bold">Cliente</p>
                      <p className="text-base font-extrabold text-white">{formatarMoeda(a.valor_cliente)}</p>
                    </div>
                    {a.venda_lojista && a.valor_lojista != null && (
                      <div className="text-right">
                        <p className="text-[10px] text-zinc-500 uppercase font-bold">Lojista</p>
                        <p className="text-sm font-bold text-blue-400">{formatarMoeda(a.valor_lojista)}</p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-2 border-t border-zinc-800/60">
                    <button
                      type="button"
                      onClick={() => setFormulario({ anuncio: a })}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-blue-400 hover:bg-blue-500/10 transition flex items-center gap-1.5"
                    >
                      <Pencil size={13} /> Editar
                    </button>
                    {a.disponiveis > 0 && (
                      <button
                        type="button"
                        onClick={() => setVenda({ anuncio: a })}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-400 hover:bg-emerald-500/10 transition flex items-center gap-1.5"
                      >
                        <ShoppingCart size={13} /> Vender
                      </button>
                    )}
                    {a.disponiveis === 0 && !!a.sem_estoque && (
                      <button
                        type="button"
                        disabled={ocupado === a.id_anuncio}
                        onClick={() => alternarSemEstoque(a, false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-400 hover:bg-emerald-500/10 transition flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <PackageCheck size={13} /> Voltar ao estoque
                      </button>
                    )}
                    <div className="flex items-center gap-0.5 ml-auto">
                      {a.disponiveis > 0 && (
                        <button
                          type="button"
                          title="Marcar sem estoque (as unidades ficam guardadas e o aparelho vai para Esgotados)"
                          aria-label="Marcar sem estoque"
                          disabled={ocupado === a.id_anuncio}
                          onClick={() => alternarSemEstoque(a, true)}
                          className="p-2 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800/50 transition disabled:opacity-50"
                        >
                          <PackageX size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        title="Link deste aparelho"
                        aria-label="Link deste aparelho"
                        disabled={ocupado === a.id_anuncio}
                        onClick={() => linkIndividual(a)}
                        className="p-2 rounded-lg text-zinc-500 hover:text-blue-400 hover:bg-zinc-800/50 transition disabled:opacity-50"
                      >
                        <Share2 size={15} />
                      </button>
                      <button
                        type="button"
                        title={a.visivel ? 'Esconder da vitrine' : 'Mostrar na vitrine'}
                        aria-label={a.visivel ? 'Esconder da vitrine' : 'Mostrar na vitrine'}
                        disabled={ocupado === a.id_anuncio}
                        onClick={() => alternarVisivel(a)}
                        className="p-2 rounded-lg text-zinc-500 hover:text-blue-400 hover:bg-zinc-800/50 transition disabled:opacity-50"
                      >
                        {a.visivel ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                      <button
                        type="button"
                        title="Excluir"
                        aria-label="Excluir"
                        onClick={() => setParaExcluir(a)}
                        className="p-2 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800/50 transition"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {venda && (
        <JanelaVenda
          anuncios={anuncios}
          unidades={unidades}
          fornecedores={fornecedores}
          anuncioInicial={venda.anuncio}
          vendaEditar={venda.editar}
          veCustos={veCustos}
          onFechar={() => setVenda(null)}
          onVendido={async (r) => {
            const editada = !!venda.editar;
            setVenda(null);
            if (editada) {
              feedback.sucesso(`Venda V${String(r.numero).padStart(4, '0')} atualizada. Reimprima o documento se precisar.`);
              carregar();
              return;
            }
            feedback.sucesso(`Venda V${String(r.numero).padStart(4, '0')} registrada.`);
            carregar();
            const lista = await carregarVendas();
            const nova = lista.find((v) => v.id_venda === r.id_venda);
            setAba('vendas');
            if (nova) imprimir(nova);
          }}
        />
      )}
      {paraImprimir && <DocumentoVenda key={numeroVenda(paraImprimir)} venda={paraImprimir} />}
      {retornoImprimir && (
        <DocumentoRetorno
          key={`${retornoImprimir.retorno.id_retorno}-${retornoImprimir.via}-${retornoImprimir.retorno.historico.length}`}
          retorno={retornoImprimir.retorno}
          via={retornoImprimir.via}
        />
      )}

      {novoRetorno && (
        <JanelaNovoRetorno
          vendas={vendas}
          inicial={novoRetorno.inicial}
          onFechar={() => setNovoRetorno(null)}
          onAberto={(r) => {
            setNovoRetorno(null);
            setAba('retornos');
            setIdRetornoAberto(r.id_retorno);
            aposRetorno(`Retorno R${String(r.numero).padStart(4, '0')} aberto.`, r.id_retorno, 'ENTRADA');
          }}
        />
      )}
      {retornoAberto && (
        <JanelaRetorno
          key={`${retornoAberto.id_retorno}-${retornoAberto.historico.length}-${retornoAberto.status}`}
          retorno={retornoAberto}
          lojista={!!vendas.find((v) => v.id_venda === retornoAberto.id_venda)?.lojista}
          anuncios={anuncios}
          unidades={unidades}
          veCustos={veCustos}
          onFechar={() => setIdRetornoAberto(null)}
          onAlterado={(mensagem, via) => aposRetorno(mensagem, retornoAberto.id_retorno, via)}
          onImprimir={(via) => imprimirRetorno(retornoAberto, via)}
        />
      )}

      {formulario && (
        <FormularioAparelho
          anuncio={formulario.anuncio}
          unidades={formulario.anuncio ? unidadesPorAnuncio.get(formulario.anuncio.id_anuncio) || [] : []}
          lojas={lojas}
          fornecedores={fornecedores}
          modelosDaLoja={modelos}
          veCustos={veCustos}
          onFechar={() => setFormulario(null)}
          onSalvo={(mensagem) => {
            setFormulario(null);
            if (/não foi enviada|não foram enviadas/.test(mensagem)) feedback.erro(mensagem);
            else feedback.sucesso(mensagem);
            carregar();
          }}
        />
      )}

      {paraExcluir && (
        <ModalConfirmacao
          titulo="Excluir aparelho"
          mensagem={
            <>
              <strong className="text-white">{nomeAparelho(paraExcluir)}</strong> sai do estoque e da vitrine, com as fotos e as{' '}
              {paraExcluir.disponiveis} unidade(s). Só dá para excluir aparelho que nunca teve unidade vendida.
            </>
          }
          rotuloConfirmar="Excluir"
          carregando={excluindo}
          onConfirmar={confirmarExclusao}
          onCancelar={() => setParaExcluir(null)}
        />
      )}

      {linksAbertos && (
        <JanelaLinksVitrine
          lojas={lojas}
          onAbrirLink={(l) => {
            setLinksAbertos(false);
            setLink(l);
          }}
          onFechar={() => setLinksAbertos(false)}
        />
      )}
      {link && <JanelaLink {...link} onFechar={() => setLink(null)} />}
    </PaginaCadastro>
  );
};
