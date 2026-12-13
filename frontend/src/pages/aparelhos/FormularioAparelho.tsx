import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { Campo, FiltroSegmentado, Modal, Secao, Toggle, inputCls } from '../../components/cadastros/ui';
import { CampoModeloAparelho } from '../../components/CampoModeloAparelho';
import type { Fornecedor, Loja } from '../../services/cadastros';
import {
  ARMAZENAMENTOS,
  MAX_FOTOS_ANUNCIO,
  ROTULO_STATUS_UNIDADE,
  type AnuncioVitrine,
  type CondicaoAparelho,
  type DadosUnidade,
  type FotoFormulario,
  type UnidadeVitrine,
  listarFotosAnuncio,
  salvarAnuncio,
  sincronizarFotos,
} from '../../services/vitrine';
import { formatarValor } from '../../utils/formatadores';
import { InputValor } from '../../components/InputValor';
import { definirDefeitoAnuncio } from '../../services/retornosVitrine';

// Marcas sugeridas enquanto digita (o texto livre continua valendo)
const MARCAS = ['Apple', 'Samsung', 'Motorola', 'Xiaomi', 'Realme', 'Poco', 'Redmi', 'LG', 'Asus', 'Google', 'OnePlus', 'Nokia', 'Infinix', 'Huawei', 'Oppo', 'Honor'];
const OUTRO = '__outro__';

const lerValor = (s: string): number | null => {
  const t = s.trim().replace(/^R\$\s*/i, '');
  if (t === '') return null;
  // Padrão brasileiro: ponto é separador de milhar e vírgula é o decimal ("1.234,50")
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const valorParaCampo = (v: number | null | undefined) => (v == null ? '' : formatarValor(v));
const limparImei = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

interface LinhaUnidade {
  chave: string;
  id_unidade?: string;
  imei: string;
  bateria: string;
  custo: string;
  id_fornecedor: string;
  observacao: string;
}

let contador = 0;
const novaChave = () => `u${Date.now()}_${contador++}`;
const unidadeVazia = (base?: Partial<LinhaUnidade>): LinhaUnidade => ({
  chave: novaChave(),
  imei: '',
  bateria: '',
  custo: base?.custo ?? '',
  id_fornecedor: base?.id_fornecedor ?? '',
  observacao: '',
});

interface Props {
  anuncio: AnuncioVitrine | null; // null = novo
  unidades: UnidadeVitrine[]; // todas as unidades do anúncio em edição
  lojas: Loja[];
  fornecedores: Fornecedor[];
  modelosDaLoja: string[];
  veCustos: boolean;
  onFechar: () => void;
  onSalvo: (mensagem: string) => void;
}

export const FormularioAparelho: React.FC<Props> = ({ anuncio, unidades, lojas, fornecedores, modelosDaLoja, veCustos, onFechar, onSalvo }) => {
  const editando = !!anuncio;
  const lojaPadrao = lojas.find((l) => l.principal)?.id_loja || lojas[0]?.id_loja || '';
  const armazenamentoInicial = anuncio?.armazenamento || '';
  const ehListado = !armazenamentoInicial || ARMAZENAMENTOS.includes(armazenamentoInicial);

  const [idLoja, setIdLoja] = useState(anuncio ? anuncio.id_loja || '' : lojaPadrao);
  const [marca, setMarca] = useState(anuncio?.marca || '');
  const [modelo, setModelo] = useState(anuncio?.modelo || '');
  const [armazenamento, setArmazenamento] = useState(ehListado ? armazenamentoInicial : OUTRO);
  const [armazenamentoOutro, setArmazenamentoOutro] = useState(ehListado ? '' : armazenamentoInicial);
  const [cor, setCor] = useState(anuncio?.cor || '');
  const [condicao, setCondicao] = useState<CondicaoAparelho | ''>(anuncio?.condicao || '');
  const [valorCliente, setValorCliente] = useState(valorParaCampo(anuncio?.valor_cliente));
  const [vendaLojista, setVendaLojista] = useState(anuncio?.venda_lojista || false);
  const [valorLojista, setValorLojista] = useState(valorParaCampo(anuncio?.valor_lojista));
  const [visivel, setVisivel] = useState(anuncio?.visivel ?? true);
  const [descricao, setDescricao] = useState(anuncio?.descricao || '');
  const [acessorios, setAcessorios] = useState(anuncio?.acessorios || '');
  const [observacaoInterna, setObservacaoInterna] = useState(anuncio?.observacao_interna || '');
  const [defeito, setDefeito] = useState(anuncio?.defeito || '');
  const [repasse, setRepasse] = useState(anuncio?.repasse || false);

  const disponiveis = unidades.filter((u) => u.status === 'DISPONIVEL');
  const outras = unidades.filter((u) => u.status !== 'DISPONIVEL');
  const [linhas, setLinhas] = useState<LinhaUnidade[]>(() =>
    editando
      ? disponiveis.map((u) => ({
          chave: u.id_unidade,
          id_unidade: u.id_unidade,
          imei: u.imei || '',
          bateria: u.bateria == null ? '' : String(u.bateria),
          custo: valorParaCampo(u.custo),
          id_fornecedor: u.id_fornecedor || '',
          observacao: u.observacao || '',
        }))
      : [unidadeVazia()]
  );

  // Modo "só a quantidade": o usuário informa o total e os dados comuns; as unidades são montadas ao salvar
  // Na edição, abre neste modo quando todas as unidades disponíveis são iguais e sem IMEI
  const primeiraDisp = disponiveis[0];
  const iguaisSemImei =
    editando &&
    !!primeiraDisp &&
    disponiveis.every(
      (u) =>
        !u.imei &&
        !u.observacao &&
        u.custo === primeiraDisp.custo &&
        (u.id_fornecedor || '') === (primeiraDisp.id_fornecedor || '') &&
        u.bateria === primeiraDisp.bateria
    );
  const [modo, setModo] = useState<'unidades' | 'quantidade'>(iguaisSemImei ? 'quantidade' : 'unidades');
  const [qtd, setQtd] = useState(iguaisSemImei ? String(disponiveis.length) : '1');
  const [custoQtd, setCustoQtd] = useState(iguaisSemImei ? valorParaCampo(primeiraDisp.custo) : '');
  const [fornecedorQtd, setFornecedorQtd] = useState(iguaisSemImei ? primeiraDisp.id_fornecedor || '' : '');
  const [bateriaQtd, setBateriaQtd] = useState(iguaisSemImei && primeiraDisp.bateria != null ? String(primeiraDisp.bateria) : '');

  /** Unidades resultantes do modo quantidade: mantém as já gravadas (as com IMEI por último a sair). */
  const materializar = (base: LinhaUnidade[], n: number): LinhaUnidade[] => {
    let rows = [...base];
    while (rows.length > n) {
      const semImei = rows.map((r) => !r.imei.trim()).lastIndexOf(true);
      rows.splice(semImei >= 0 ? semImei : rows.length - 1, 1);
    }
    while (rows.length < n) rows.push(unidadeVazia());
    rows = rows.map((r) => ({ ...r, custo: custoQtd, id_fornecedor: fornecedorQtd, bateria: bateriaQtd }));
    return rows;
  };

  const trocarModo = (novo: 'unidades' | 'quantidade') => {
    if (novo === modo) return;
    if (novo === 'quantidade') {
      const primeira = linhas[0];
      setQtd(String(Math.max(1, linhas.length)));
      setCustoQtd(primeira?.custo || '');
      setFornecedorQtd(primeira?.id_fornecedor || '');
      setBateriaQtd(primeira?.bateria || '');
    } else {
      const n = Number(qtd);
      setLinhas(materializar(linhas, Number.isInteger(n) && n >= 1 && n <= 200 ? n : Math.max(1, linhas.length)));
    }
    setErros({});
    setModo(novo);
  };

  // Fotos: as já gravadas (caminho) e as novas (arquivo), na ordem da tela. A primeira é a capa.
  const [fotos, setFotos] = useState<FotoFormulario[]>([]);
  const [removidas, setRemovidas] = useState<string[]>([]);
  const [carregandoFotos, setCarregandoFotos] = useState(editando);
  const inputFotos = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!anuncio) return;
    listarFotosAnuncio(anuncio.id_anuncio)
      .then(setFotos)
      .catch(() => setFotos([]))
      .finally(() => setCarregandoFotos(false));
  }, [anuncio]);
  // Libera as prévias das fotos novas ao fechar
  const fotosRef = useRef(fotos);
  useEffect(() => {
    fotosRef.current = fotos;
  }, [fotos]);
  useEffect(() => () => fotosRef.current.forEach((f) => 'arquivo' in f && URL.revokeObjectURL(f.url)), []);

  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState('');
  const [salvando, setSalvando] = useState(false);
  const salvandoRef = useRef(false);

  const seminovo = condicao === 'SEMINOVO';
  const vCliente = lerValor(valorCliente);
  const vLojista = lerValor(valorLojista);
  const lojistaMaisCaro = vendaLojista && vCliente != null && vLojista != null && vLojista >= vCliente;

  const custoTotal = useMemo(
    () =>
      linhas.reduce((s, l) => {
        const c = lerValor(l.custo);
        return s + (c != null && c >= 0 ? c : 0);
      }, 0),
    [linhas]
  );

  const alterarLinha = (chave: string, parcial: Partial<LinhaUnidade>) =>
    setLinhas((atual) => atual.map((l) => (l.chave === chave ? { ...l, ...parcial } : l)));

  const adicionarFotos = (lista: FileList | null) => {
    if (!lista?.length) return;
    const espaco = MAX_FOTOS_ANUNCIO - fotos.length;
    const arquivos = Array.from(lista).filter((a) => a.type.startsWith('image/')).slice(0, Math.max(0, espaco));
    if (lista.length > espaco) setErroGeral(`Cada aparelho pode ter até ${MAX_FOTOS_ANUNCIO} fotos.`);
    setFotos((atual) => [...atual, ...arquivos.map((arquivo) => ({ arquivo, url: URL.createObjectURL(arquivo) }))]);
  };
  const moverFoto = (i: number, direcao: -1 | 1) =>
    setFotos((atual) => {
      const j = i + direcao;
      if (j < 0 || j >= atual.length) return atual;
      const copia = [...atual];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });
  const removerFoto = (i: number) =>
    setFotos((atual) => {
      const f = atual[i];
      if ('caminho' in f) setRemovidas((r) => [...r, f.caminho]);
      else URL.revokeObjectURL(f.url);
      return atual.filter((_, k) => k !== i);
    });

  const validar = (linhas: LinhaUnidade[]): Record<string, string> => {
    const e: Record<string, string> = {};
    if (modo === 'quantidade') {
      const n = Number(qtd);
      if (!Number.isInteger(n) || n < 1 || n > 200) e.qtd = 'De 1 a 200.';
      const b = Number(bateriaQtd);
      if (seminovo && (!bateriaQtd.trim() || !Number.isInteger(b) || b < 1 || b > 100)) e.bateriaQtd = 'De 1 a 100.';
      const c = lerValor(custoQtd);
      if (c != null && !(c >= 0)) e.custoQtd = 'Custo inválido.';
      if (Object.keys(e).length) return e;
    }
    if (modelo.trim().length < 2) e.modelo = 'Informe o modelo.';
    if (!condicao) e.condicao = 'Escolha lacrado ou seminovo.';
    if (vCliente == null || !(vCliente > 0)) e.valorCliente = 'Informe o valor para o cliente.';
    if (vendaLojista && (vLojista == null || !(vLojista > 0))) e.valorLojista = 'Informe o valor para lojista.';
    if (armazenamento === OUTRO && !armazenamentoOutro.trim()) e.armazenamento = 'Digite o armazenamento.';
    if (linhas.length === 0 && outras.length === 0) e.unidades = 'Cadastre pelo menos uma unidade.';
    const imeis = new Set<string>();
    linhas.forEach((l) => {
      const imei = limparImei(l.imei);
      if (imei && !/^[A-Z0-9]{5,30}$/.test(imei)) e[`imei_${l.chave}`] = 'De 5 a 30 letras ou números.';
      if (imei && imeis.has(imei)) e[`imei_${l.chave}`] = 'IMEI repetido neste cadastro.';
      if (imei) imeis.add(imei);
      if (seminovo) {
        const b = Number(l.bateria);
        if (!l.bateria.trim() || !Number.isInteger(b) || b < 1 || b > 100) e[`bateria_${l.chave}`] = 'De 1 a 100.';
      }
      const c = lerValor(l.custo);
      if (c != null && !(c >= 0)) e[`custo_${l.chave}`] = 'Custo inválido.';
    });
    return e;
  };

  const salvar = async () => {
    if (salvandoRef.current) return;
    const finais = modo === 'quantidade' && Number.isInteger(Number(qtd)) ? materializar(linhas, Number(qtd)) : linhas;
    const e = validar(finais);
    setErros(e);
    setErroGeral('');
    if (Object.keys(e).length) {
      setErroGeral('Confira os campos destacados.');
      return;
    }
    salvandoRef.current = true;
    setSalvando(true);
    try {
      const unidadesEnvio: DadosUnidade[] = finais.map((l) => ({
        id_unidade: l.id_unidade,
        imei: limparImei(l.imei),
        bateria: seminovo ? Number(l.bateria) : null,
        custo: veCustos ? lerValor(l.custo) ?? 0 : null,
        id_fornecedor: l.id_fornecedor,
        observacao: l.observacao.trim(),
      }));
      const id = await salvarAnuncio(
        anuncio?.id_anuncio || null,
        {
          id_loja: idLoja || null,
          marca: marca.trim(),
          modelo: modelo.trim(),
          armazenamento: armazenamento === OUTRO ? armazenamentoOutro.trim() : armazenamento,
          cor: cor.trim(),
          condicao: condicao as CondicaoAparelho,
          descricao: descricao.trim(),
          acessorios: acessorios.trim(),
          observacao_interna: observacaoInterna.trim(),
          valor_cliente: vCliente as number,
          venda_lojista: vendaLojista,
          valor_lojista: vendaLojista ? (vLojista as number) : null,
          visivel,
        },
        unidadesEnvio
      );
      if (defeito.trim() !== (anuncio?.defeito || '') || repasse !== (anuncio?.repasse || false)) {
        await definirDefeitoAnuncio(id, defeito.trim(), repasse);
      }
      const falhas = await sincronizarFotos(id, fotos, removidas);
      onSalvo(
        falhas.length
          ? `Aparelho salvo, mas ${falhas.length === 1 ? 'uma foto não foi enviada' : `${falhas.length} fotos não foram enviadas`}: ${falhas[0]}`
          : editando
            ? 'Aparelho atualizado.'
            : 'Aparelho cadastrado.'
      );
    } catch (err: any) {
      setErroGeral(err?.message || 'Não foi possível salvar o aparelho.');
    } finally {
      salvandoRef.current = false;
      setSalvando(false);
    }
  };

  return (
    <Modal onFechar={salvando ? () => undefined : onFechar} largura="max-w-4xl">
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">{editando ? 'Editar aparelho' : 'Novo aparelho à venda'}</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            O anúncio aparece na vitrine enquanto houver unidade disponível. Campos com * são obrigatórios.
          </p>
        </div>
        <button type="button" onClick={onFechar} disabled={salvando} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>

      <form
        noValidate
        onSubmit={(ev) => {
          ev.preventDefault();
          salvar();
        }}
      >
        <div className="p-5 max-h-[70dvh] overflow-y-auto space-y-6">
          {/* Aparelho */}
          <Secao titulo="Aparelho">
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
              {lojas.length > 0 && (
                <Campo label="Loja" className="sm:col-span-6" dica="Cada loja tem a própria vitrine.">
                  <select value={idLoja} onChange={(e) => setIdLoja(e.target.value)} className={inputCls()}>
                    {/* Aparelho antigo, sem loja: mostra isso em vez de parecer que já está na primeira loja */}
                    {!idLoja && <option value="">Sem loja definida (escolha a loja)</option>}
                    {idLoja && !lojas.some((l) => l.id_loja === idLoja) && (
                      <option value={idLoja}>{anuncio?.loja_nome || 'Loja'} (desativada)</option>
                    )}
                    {lojas.map((l) => (
                      <option key={l.id_loja} value={l.id_loja}>
                        {l.nome}
                      </option>
                    ))}
                  </select>
                </Campo>
              )}
              <Campo label="Marca" className="sm:col-span-2">
                <input list="marcas-aparelho" value={marca} onChange={(e) => setMarca(e.target.value)} placeholder="Ex.: Apple" className={inputCls()} />
                <datalist id="marcas-aparelho">
                  {MARCAS.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </Campo>
              <Campo label="Modelo" obrigatorio erro={erros.modelo} className="sm:col-span-4">
                <CampoModeloAparelho valor={modelo} onChange={setModelo} modelosDaLoja={modelosDaLoja} placeholder="Ex.: iPhone 13 Pro" className={inputCls(erros.modelo)} />
              </Campo>
              <Campo label="Armazenamento" erro={erros.armazenamento} className="sm:col-span-2">
                <select value={armazenamento} onChange={(e) => setArmazenamento(e.target.value)} className={inputCls()}>
                  <option value="">Não informar</option>
                  {ARMAZENAMENTOS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                  <option value={OUTRO}>Outro…</option>
                </select>
                {armazenamento === OUTRO && (
                  <input
                    value={armazenamentoOutro}
                    onChange={(e) => setArmazenamentoOutro(e.target.value)}
                    maxLength={30}
                    placeholder="Ex.: 8 GB + 256 GB"
                    className={`${inputCls(erros.armazenamento)} mt-2`}
                  />
                )}
              </Campo>
              <Campo label="Cor" className="sm:col-span-2">
                <input value={cor} onChange={(e) => setCor(e.target.value)} maxLength={40} placeholder="Ex.: Azul-sierra" className={inputCls()} />
              </Campo>
              <Campo label="Condição" obrigatorio erro={erros.condicao} className="sm:col-span-2">
                <div className="grid grid-cols-2 gap-2">
                  {(['LACRADO', 'SEMINOVO'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCondicao(c)}
                      className={`py-2.5 rounded-xl border text-xs font-bold transition ${
                        condicao === c ? 'bg-blue-600 border-blue-600 text-white' : 'bg-[#080c14] border-zinc-800/80 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {c === 'LACRADO' ? 'Lacrado' : 'Seminovo'}
                    </button>
                  ))}
                </div>
              </Campo>
            </div>
          </Secao>

          {/* Preços */}
          <Secao titulo="Preços">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Campo label="Valor para o cliente (R$)" obrigatorio erro={erros.valorCliente}>
                <InputValor value={valorCliente} onChange={(v) => setValorCliente(v)} className={inputCls(erros.valorCliente)} />
              </Campo>
              <div className="space-y-2">
                <Toggle
                  checked={vendaLojista}
                  onChange={setVendaLojista}
                  label="Vender também para lojista"
                  descricao="Aparece na vitrine do lojista com o valor de lojista."
                />
                {vendaLojista && (
                  <Campo
                    label="Valor para lojista (R$)"
                    obrigatorio
                    erro={erros.valorLojista}
                    dica={lojistaMaisCaro ? 'Atenção: o valor de lojista não está menor que o do cliente.' : undefined}
                  >
                    <InputValor value={valorLojista} onChange={(v) => setValorLojista(v)} className={inputCls(erros.valorLojista)} />
                  </Campo>
                )}
              </div>
            </div>
          </Secao>

          {/* Unidades */}
          <Secao titulo={`Unidades em estoque (${modo === 'quantidade' ? Number(qtd) || 0 : linhas.length})`}>
            <FiltroSegmentado<'unidades' | 'quantidade'>
              valor={modo}
              onChange={trocarModo}
              opcoes={[
                { valor: 'unidades', label: 'Uma por uma (com IMEI)' },
                { valor: 'quantidade', label: 'Só a quantidade' },
              ]}
            />
            <p className="text-[11px] text-zinc-500">
              {modo === 'unidades'
                ? 'Cada unidade física do aparelho. O IMEI é opcional, mas recomendado, e nunca aparece na vitrine.'
                : 'Informe o total em estoque sem digitar o IMEI de cada uma. Custo, fornecedor e bateria valem para todas.'}
              {seminovo && ' A saúde da bateria é obrigatória nos seminovos.'}
            </p>
            {erros.unidades && <p className="text-[11px] text-red-400 font-semibold">{erros.unidades}</p>}
            {modo === 'quantidade' ? (
              <div className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl grid grid-cols-2 sm:grid-cols-12 gap-2">
                <Campo label="Quantidade" obrigatorio erro={erros.qtd} className="col-span-1 sm:col-span-2">
                  <input
                    inputMode="numeric"
                    value={qtd}
                    onChange={(e) => setQtd(e.target.value.replace(/\D/g, '').slice(0, 3))}
                    className={inputCls(erros.qtd)}
                  />
                </Campo>
                {seminovo && (
                  <Campo label="Bateria (%)" obrigatorio erro={erros.bateriaQtd} className="col-span-1 sm:col-span-2">
                    <input
                      inputMode="numeric"
                      value={bateriaQtd}
                      onChange={(e) => setBateriaQtd(e.target.value.replace(/\D/g, '').slice(0, 3))}
                      placeholder="Ex.: 87"
                      className={inputCls(erros.bateriaQtd)}
                    />
                  </Campo>
                )}
                {veCustos && (
                  <Campo label="Custo por unidade (R$)" erro={erros.custoQtd} className="col-span-1 sm:col-span-3">
                    <InputValor value={custoQtd} onChange={(v) => setCustoQtd(v)} className={inputCls(erros.custoQtd)} />
                  </Campo>
                )}
                <Campo label="Fornecedor" className={`col-span-2 ${seminovo && veCustos ? 'sm:col-span-5' : seminovo || veCustos ? 'sm:col-span-7' : 'sm:col-span-10'}`}>
                  <select value={fornecedorQtd} onChange={(e) => setFornecedorQtd(e.target.value)} className={inputCls()}>
                    <option value="">Sem fornecedor</option>
                    {fornecedores.map((f) => (
                      <option key={f.id_fornecedor} value={f.id_fornecedor}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </Campo>
                {veCustos && (
                  <p className="col-span-2 sm:col-span-12 text-[11px] text-zinc-500 text-right">
                    Custo total: R$ {formatarValor((Number(qtd) || 0) * Math.max(0, lerValor(custoQtd) || 0))}
                  </p>
                )}
              </div>
            ) : (
            <>
            <div className="space-y-2">
              {linhas.map((l, i) => (
                <div key={l.chave} className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-zinc-400">Unidade {i + 1}</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        title="Adicionar outra igual (mesmo custo e fornecedor)"
                        onClick={() => setLinhas((atual) => [...atual.slice(0, i + 1), unidadeVazia(l), ...atual.slice(i + 1)])}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-blue-400 hover:bg-zinc-800/50 transition"
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        title="Remover unidade"
                        onClick={() => setLinhas((atual) => atual.filter((x) => x.chave !== l.chave))}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800/50 transition"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                    <Campo label="IMEI / serial" erro={erros[`imei_${l.chave}`]} className="col-span-2 sm:col-span-4">
                      <input
                        value={l.imei}
                        onChange={(e) => alterarLinha(l.chave, { imei: e.target.value })}
                        maxLength={40}
                        placeholder="Recomendado"
                        className={inputCls(erros[`imei_${l.chave}`])}
                      />
                    </Campo>
                    {seminovo && (
                      <Campo label="Bateria (%)" obrigatorio erro={erros[`bateria_${l.chave}`]} className="col-span-1 sm:col-span-2">
                        <input
                          inputMode="numeric"
                          value={l.bateria}
                          onChange={(e) => alterarLinha(l.chave, { bateria: e.target.value.replace(/\D/g, '').slice(0, 3) })}
                          placeholder="Ex.: 87"
                          className={inputCls(erros[`bateria_${l.chave}`])}
                        />
                      </Campo>
                    )}
                    {veCustos && (
                      <Campo label="Custo (R$)" erro={erros[`custo_${l.chave}`]} className="col-span-1 sm:col-span-2">
                        <InputValor
                          value={l.custo}
                          onChange={(v) => alterarLinha(l.chave, { custo: v })}
                          className={inputCls(erros[`custo_${l.chave}`])}
                        />
                      </Campo>
                    )}
                    <Campo label="Fornecedor" className={`col-span-2 ${seminovo || veCustos ? 'sm:col-span-4' : 'sm:col-span-8'}`}>
                      <select value={l.id_fornecedor} onChange={(e) => alterarLinha(l.chave, { id_fornecedor: e.target.value })} className={inputCls()}>
                        <option value="">Sem fornecedor</option>
                        {fornecedores.map((f) => (
                          <option key={f.id_fornecedor} value={f.id_fornecedor}>
                            {f.nome}
                          </option>
                        ))}
                      </select>
                    </Campo>
                    <Campo label="Observação da unidade" className="col-span-2 sm:col-span-12">
                      <input
                        value={l.observacao}
                        onChange={(e) => alterarLinha(l.chave, { observacao: e.target.value })}
                        maxLength={500}
                        placeholder="Só aparece no sistema. Ex.: pequeno risco na lateral"
                        className={inputCls()}
                      />
                    </Campo>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLinhas((atual) => [...atual, unidadeVazia(atual[atual.length - 1])])}
                className="px-3 py-2 rounded-xl border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-xs font-bold transition flex items-center gap-1.5"
              >
                <Plus size={14} /> Adicionar unidade
              </button>
              {veCustos && linhas.length > 0 && <span className="text-[11px] text-zinc-500">Custo das unidades: R$ {formatarValor(custoTotal)}</span>}
            </div>
            </>
            )}
            {fornecedores.length === 0 && <p className="text-[11px] text-zinc-500">Para escolher o fornecedor, cadastre-o em Cadastros › Fornecedores.</p>}
            {outras.length > 0 && (
              <div className="p-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 text-[11px] text-zinc-400 space-y-1">
                <p className="font-bold text-zinc-300">Unidades que já saíram do estoque (não mudam por aqui)</p>
                {outras.map((u) => (
                  <p key={u.id_unidade}>
                    {ROTULO_STATUS_UNIDADE[u.status]} · {u.imei || 'sem IMEI'}
                    {u.bateria != null && ` · bateria ${u.bateria}%`}
                  </p>
                ))}
              </div>
            )}
          </Secao>

          {/* Fotos */}
          <Secao titulo={`Fotos (${fotos.length} de ${MAX_FOTOS_ANUNCIO})`}>
            <p className="text-[11px] text-zinc-500 -mt-1">A primeira foto é a capa na vitrine. Use as setas para mudar a ordem.</p>
            {carregandoFotos ? (
              <p className="text-xs text-zinc-500">Carregando fotos…</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {fotos.map((f, i) => (
                  <div key={f.url} className="relative aspect-square rounded-xl overflow-hidden border border-zinc-800 bg-[#080c14] group">
                    <img src={f.url} alt={`Foto ${i + 1}`} className="w-full h-full object-cover" />
                    {i === 0 && (
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[9px] font-bold uppercase">Capa</span>
                    )}
                    <button
                      type="button"
                      onClick={() => removerFoto(i)}
                      aria-label="Remover foto"
                      className="absolute top-1 right-1 p-1.5 sm:p-1 rounded-md bg-black/70 text-white hover:bg-red-600 transition"
                    >
                      <X size={12} />
                    </button>
                    <div className="absolute bottom-1 inset-x-1 flex justify-between">
                      <button
                        type="button"
                        onClick={() => moverFoto(i, -1)}
                        disabled={i === 0}
                        aria-label="Mover para a esquerda"
                        className="p-1.5 sm:p-1 rounded-md bg-black/70 text-white disabled:opacity-0 transition"
                      >
                        <ArrowLeft size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moverFoto(i, 1)}
                        disabled={i === fotos.length - 1}
                        aria-label="Mover para a direita"
                        className="p-1.5 sm:p-1 rounded-md bg-black/70 text-white disabled:opacity-0 transition"
                      >
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                ))}
                {fotos.length < MAX_FOTOS_ANUNCIO && (
                  <button
                    type="button"
                    onClick={() => inputFotos.current?.click()}
                    className="aspect-square rounded-xl border-2 border-dashed border-zinc-700 text-zinc-500 hover:text-blue-400 hover:border-blue-500/50 transition flex flex-col items-center justify-center gap-1 text-[10px] font-bold"
                  >
                    <ImagePlus size={20} />
                    Adicionar
                  </button>
                )}
              </div>
            )}
            <input
              ref={inputFotos}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => {
                adicionarFotos(e.target.files);
                e.target.value = '';
              }}
            />
          </Secao>

          {/* Detalhes */}
          <Secao titulo="Detalhes">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Campo label="Descrição e detalhes técnicos" className="sm:col-span-2" dica="Aparece na página do aparelho na vitrine.">
                <textarea
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  maxLength={3000}
                  rows={4}
                  placeholder="Ex.: Face ID funcionando, câmera tripla de 12 MP, sem marcas de uso."
                  className={inputCls()}
                />
              </Campo>
              <Campo label="Acessórios inclusos" dica="Aparece na vitrine.">
                <input value={acessorios} onChange={(e) => setAcessorios(e.target.value)} maxLength={300} placeholder="Ex.: Caixa original e cabo" className={inputCls()} />
              </Campo>
              <Campo label="Observação interna" dica="Só aparece no sistema, nunca na vitrine.">
                <input value={observacaoInterna} onChange={(e) => setObservacaoInterna(e.target.value)} maxLength={1000} className={inputCls()} />
              </Campo>
              <Campo
                label="Defeito informado"
                className="sm:col-span-2"
                dica="Deixe vazio se o aparelho não tem defeito. Aparece na vitrine (cliente e lojista) e no termo da venda."
              >
                <input
                  value={defeito}
                  onChange={(e) => setDefeito(e.target.value)}
                  maxLength={500}
                  placeholder="Ex.: Face ID não funciona"
                  className={inputCls()}
                />
              </Campo>
              <div className="sm:col-span-2">
                <Toggle
                  checked={repasse}
                  onChange={(v) => {
                    setRepasse(v);
                    if (v) setVendaLojista(true);
                  }}
                  label="Repasse"
                  descricao="Aparece só na vitrine do lojista, na categoria Repasse, com o valor de lojista. Some da vitrine do cliente."
                />
              </div>
              <div className="sm:col-span-2">
                <Toggle
                  checked={visivel}
                  onChange={setVisivel}
                  label="Mostrar na vitrine"
                  descricao="Desligue para esconder o aparelho sem tirá-lo do estoque (ex.: ainda em revisão)."
                />
              </div>
            </div>
          </Secao>
        </div>

        <div className="p-4 border-t border-zinc-800/60 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className={`text-xs ${erroGeral ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>{erroGeral || ' '}</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onFechar} disabled={salvando} className="px-4 py-2.5 text-xs font-semibold text-zinc-400 hover:text-white transition">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold rounded-xl text-xs transition"
            >
              {salvando ? 'Salvando…' : editando ? 'Salvar alterações' : 'Cadastrar aparelho'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
