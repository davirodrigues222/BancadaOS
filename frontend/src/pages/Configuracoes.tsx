import React, { useEffect, useRef, useState } from 'react';
import {
  aplicarTemaVisualNoDOM,
  carregarConfiguracoesLoja,
  normalizarLinkAvaliacao,
  obterConfiguracoesLojaSincrono,
  obterMetaFinanceiraConta,
  obterUsuarioAtivoSincrono,
  parsearValorMonetarioBR,
  salvarConfiguracoesLoja,
  salvarMetaFinanceiraConta,
  type ConfiguracoesLojaIsolada,
  type TemaVisual,
} from '../services/api';
import { useFeedback } from '../components/cadastros/ui';
import { AvisoErroCarregamento } from '../components/AvisoErroCarregamento';
import { formatarValor, validarTelefone } from '../utils/formatadores';
import { prepararLogoAnimacao } from '../utils/logoAnimacao';
import type { SecaoCadastro, SecaoConfiguracao } from '../types';
import { SECOES_CONFIGURACAO } from './configuracoes/secoes';
import { AbaDadosLoja } from './configuracoes/AbaDadosLoja';
import { AbaFinanceiro } from './configuracoes/AbaFinanceiro';
import { AbaOperacional } from './configuracoes/AbaOperacional';
import { AbaWhatsapp } from './configuracoes/AbaWhatsapp';
import { AbaAvaliacoes } from './configuracoes/AbaAvaliacoes';
import { AbaVitrine } from './configuracoes/AbaVitrine';
import { AbaEquipe } from './configuracoes/AbaEquipe';
import { AbaAparenciaConta } from './configuracoes/AbaAparenciaConta';
import { AbaLeisTermos } from './configuracoes/AbaLeisTermos';
import { AbaAssinatura } from './configuracoes/AbaAssinatura';
import { useOperador } from '../contexts/OperadorContext';
import { useLojaAtiva } from '../contexts/LojaAtivaContext';
import { chaveMetaDoCaixa, separarConfiguracaoDaLoja } from '../services/lojaAtiva';
import { EVENTO_LOJAS_ATUALIZADAS, salvarConfiguracoesDaLoja } from '../services/cadastros';

interface Props {
  /** Seção escolhida nos subitens de Configurações do menu lateral. */
  secao: SecaoConfiguracao;
  /** Abre um submódulo de Cadastros (usado pela seção Equipe). */
  onAbrirCadastro?: (secao: SecaoCadastro) => void;
}

export const Configuracoes: React.FC<Props> = ({ secao, onAbrirCadastro }) => {
  const [config, setConfig] = useState<ConfiguracoesLojaIsolada>(() => {
    const inicial = obterConfiguracoesLojaSincrono();
    aplicarTemaVisualNoDOM(inicial.temaVisual);
    return inicial;
  });
  const aba = secao;
  const { pode } = useOperador();
  const [salvando, setSalvando] = useState(false);
  // Configurações do banco ainda não carregadas (falha de rede): salvar agora gravaria dados antigos por cima
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);
  const [tentativaCarga, setTentativaCarga] = useState(0);
  const feedback = useFeedback();

  // Meta mensal: editada como texto em R$ e gravada pela mesma função usada em Relatórios.
  // Lojas separadas: é a meta do caixa da loja ativa.
  const { grupos, caixaAtivo, variosCaixas, lojaAtiva } = useLojaAtiva();
  // Loja ativa que não é a principal: dados cadastrais, logo, Instagram, avaliação, WhatsApp da vitrine,
  // mensagens e termos são dela; o resto (PIX, horário, taxas...) vale para todas as lojas
  const lojaPropria = lojaAtiva && !lojaAtiva.principal ? lojaAtiva : null;
  const grupoAtivo = grupos.find((g) => g.id === caixaAtivo) || null;
  const chaveCaixa = chaveMetaDoCaixa(grupoAtivo);
  const metaDoCaixa = () => formatarValor(obterMetaFinanceiraConta({ chaveCaixa }));
  const metaSalva = useRef(metaDoCaixa());
  const [metaInput, setMetaInput] = useState(metaDoCaixa);
  const [erroMeta, setErroMeta] = useState<string | null>(null);

  // Alterações ainda não salvas: atualizações vindas de outras telas não podem apagá-las
  const [alterado, setAlterado] = useState(false);
  const alteradoRef = useRef(false);
  const marcarAlterado = (valor: boolean) => {
    alteradoRef.current = valor;
    setAlterado(valor);
  };

  // Trocou a loja ativa para outro caixa: mostra a meta dele (se a meta não estiver sendo editada)
  const chaveCarregada = useRef(chaveCaixa);
  useEffect(() => {
    if (chaveCarregada.current === chaveCaixa) return;
    chaveCarregada.current = chaveCaixa;
    if (metaInput.trim() !== metaSalva.current) return;
    metaSalva.current = metaDoCaixa();
    setMetaInput(metaSalva.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveCaixa]);

  const alterar = (parcial: Partial<ConfiguracoesLojaIsolada>) => {
    setConfig((atual) => ({ ...atual, ...parcial }));
    marcarAlterado(true);
  };

  useEffect(() => {
    let ativo = true;
    const sincronizar = (cfg: ConfiguracoesLojaIsolada) => {
      if (!ativo) return;
      // Tema e logotipo são salvos na hora; o resto só é recarregado se não houver edição pendente
      setConfig((atual) =>
        alteradoRef.current
          ? { ...atual, temaVisual: cfg.temaVisual, logoUrl: cfg.logoUrl, logoAnimacaoUrl: cfg.logoAnimacaoUrl }
          : cfg,
      );
      aplicarTemaVisualNoDOM(cfg.temaVisual);
    };
    // Configurações da conta vindas do banco, com os dados da loja ativa por cima
    carregarConfiguracoesLoja()
      .then(() => {
        if (ativo) setErroCarregamento(null);
        sincronizar(obterConfiguracoesLojaSincrono());
      })
      .catch((err) => {
        if (ativo) setErroCarregamento(err instanceof Error ? err.message : 'Não foi possível carregar as configurações da loja.');
      });

    const aoAtualizar = () => sincronizar(obterConfiguracoesLojaSincrono());
    window.addEventListener('storage_configs_updated', aoAtualizar);
    return () => {
      ativo = false;
      window.removeEventListener('storage_configs_updated', aoAtualizar);
    };
  }, [tentativaCarga]);

  const handleSalvar = async () => {
    if (erroCarregamento) {
      feedback.erro('As configurações da loja não foram carregadas. Tente carregar de novo antes de salvar.');
      return;
    }
    // Os erros indicam a seção em vez de trocar de seção: cada seção pode exigir autorização própria
    if (!config.nomeLoja.trim()) {
      feedback.erro('Informe o nome fantasia em Configurações › Impressão.');
      return;
    }
    // Link inválido seria descartado ao salvar: avisa em vez de apagar sem o usuário perceber
    if (config.linkAvaliacaoGoogle.trim() && !normalizarLinkAvaliacao(config.linkAvaliacaoGoogle)) {
      feedback.erro('Link de avaliação inválido em Configurações › Avaliações no Google: cole o endereço completo, começando com https://');
      return;
    }
    if (!config.vitrineUsarTelefoneLoja && config.vitrineWhatsapp.trim() && !validarTelefone(config.vitrineWhatsapp)) {
      feedback.erro('Número de WhatsApp inválido em Configurações › Vitrine de aparelhos.');
      return;
    }
    const metaAlterada = metaInput.trim() !== metaSalva.current;
    const validacaoMeta = metaAlterada ? parsearValorMonetarioBR(metaInput) : null;
    if (validacaoMeta && !validacaoMeta.valido) {
      const erro = validacaoMeta.erro || 'Valor de meta inválido.';
      setErroMeta(erro);
      if (aba !== 'financeiro') feedback.erro(`Meta mensal em Configurações › Taxas: ${erro}`);
      return;
    }

    setSalvando(true);
    setErroMeta(null);
    try {
      // Tema e logotipo já foram salvos na hora; a meta é gravada à parte (com o histórico do mês)
      const {
        metaFaturamentoMensal: _meta,
        historicoMetasMensais: _historico,
        metasPorCaixa: _metasCaixas,
        temaVisual: _tema,
        logoUrl: _logo,
        logoAnimacaoUrl: _logoAnimacao,
        ...resto
      } = config;
      if (lojaPropria) {
        // Loja que não é a principal: o que é dela vai para o cadastro dela, o resto para a conta
        const { identidade, propria, conta } = separarConfiguracaoDaLoja(config);
        await salvarConfiguracoesDaLoja(lojaPropria.id_loja, identidade, propria);
        const { metaFaturamentoMensal: _m, historicoMetasMensais: _h, metasPorCaixa: _c, temaVisual: _t, ...restoConta } = conta;
        await salvarConfiguracoesLoja(restoConta);
      } else {
        await salvarConfiguracoesLoja(resto);
        // Loja principal: o cadastro dela acompanha os dados daqui (vitrine e lista de lojas)
        if (lojaAtiva?.principal) {
          await salvarConfiguracoesDaLoja(
            lojaAtiva.id_loja,
            { nome: resto.nomeLoja.trim(), cnpj: resto.cnpj.trim(), telefone: resto.telefone.trim(), email: resto.emailAtendimento.trim() },
            {}
          ).catch(() => undefined);
        }
      }
      if (validacaoMeta?.valido) {
        await salvarMetaFinanceiraConta(validacaoMeta.valor, { chaveCaixa });
      }
      if (lojaAtiva) window.dispatchEvent(new Event(EVENTO_LOJAS_ATUALIZADAS));
      setConfig(lojaPropria ? config : obterConfiguracoesLojaSincrono());
      metaSalva.current = metaDoCaixa();
      setMetaInput(metaSalva.current);
      marcarAlterado(false);
      feedback.sucesso('Configurações salvas e aplicadas no sistema.');
    } catch (err: any) {
      feedback.erro(err?.message || 'Não foi possível salvar as configurações.');
    } finally {
      setSalvando(false);
    }
  };

  const descartar = () => {
    setConfig(obterConfiguracoesLojaSincrono());
    metaSalva.current = metaDoCaixa();
    setMetaInput(metaSalva.current);
    setErroMeta(null);
    marcarAlterado(false);
  };

  const handleSelecionarTema = async (tema: TemaVisual) => {
    setConfig((atual) => ({ ...atual, temaVisual: tema }));
    aplicarTemaVisualNoDOM(tema);
    try {
      await salvarConfiguracoesLoja({ temaVisual: tema });
      feedback.sucesso('Tema aplicado e salvo na sua conta.');
    } catch (err: any) {
      feedback.erro(err?.message || 'Não foi possível salvar o tema.');
    }
  };

  const salvarLogo = async (logoUrl: string, mensagem: string) => {
    setConfig((atual) => ({ ...atual, logoUrl }));
    try {
      if (lojaPropria) {
        await salvarConfiguracoesDaLoja(lojaPropria.id_loja, {}, { logoUrl, usarLogoPrincipal: false });
        window.dispatchEvent(new Event(EVENTO_LOJAS_ATUALIZADAS));
      } else {
        await salvarConfiguracoesLoja({ logoUrl });
      }
      feedback.sucesso(mensagem);
    } catch (err: any) {
      feedback.erro(err?.message || 'Não foi possível salvar o logotipo.');
    }
  };

  // Loja que não é a principal: mesma logo da principal ou logo própria (salva na hora)
  const usarLogoPrincipal = async (usar: boolean) => {
    if (!lojaPropria) return;
    try {
      await salvarConfiguracoesDaLoja(lojaPropria.id_loja, {}, { usarLogoPrincipal: usar });
      window.dispatchEvent(new Event(EVENTO_LOJAS_ATUALIZADAS));
      feedback.sucesso(usar ? 'Esta loja passou a usar a logo da loja principal.' : 'Envie a logo desta loja.');
    } catch (err: any) {
      feedback.erro(err?.message || 'Não foi possível salvar a escolha da logo.');
    }
  };

  // Logo da animação do Painel: salva na hora, como o logotipo
  const salvarLogoAnimacao = async (logoAnimacaoUrl: string, mensagem: string) => {
    const anterior = config.logoAnimacaoUrl || '';
    setConfig((atual) => ({ ...atual, logoAnimacaoUrl }));
    try {
      await salvarConfiguracoesLoja({ logoAnimacaoUrl });
      feedback.sucesso(mensagem);
    } catch (err: any) {
      setConfig((atual) => ({ ...atual, logoAnimacaoUrl: anterior }));
      feedback.erro(err?.message || 'Não foi possível salvar a logo da animação.');
    }
  };

  const enviarLogoAnimacao = async (arquivo: File) => {
    try {
      const dados = await prepararLogoAnimacao(arquivo);
      await salvarLogoAnimacao(dados, 'Logo da animação atualizada. Ela já aparece no Painel.');
    } catch (err: any) {
      feedback.erro(err?.message || 'Não foi possível usar esta imagem.');
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      feedback.erro('O arquivo selecionado ultrapassa o limite de 2 MB.');
      return;
    }
    // Reduz o logo para no máximo 400 px antes de salvar: fica com poucos KB e não estoura
    // o armazenamento do navegador (um logo de 2 MB ocupava quase todo o espaço disponível)
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 400 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      // PNG preserva transparência; JPG vira JPEG comprimido
      const dados = file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
      salvarLogo(dados, 'Logotipo atualizado na sua conta.');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      feedback.erro('Não foi possível ler a imagem. Use um arquivo PNG ou JPG.');
    };
    img.src = url;
  };

  const secaoAtual = SECOES_CONFIGURACAO.find((s) => s.id === aba) || SECOES_CONFIGURACAO[0];

  // Abas que editam a configuração (as demais têm ações próprias)
  const abaComFormulario = aba !== 'equipe' && aba !== 'conta' && aba !== 'assinatura' && aba !== 'leis';

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto font-sans pb-24">
      {/* Cabeçalho da seção (as seções ficam como subitens de Configurações no menu lateral) */}
      <div>
        <span className="text-[10px] sm:text-[11px] font-bold tracking-widest text-blue-400 uppercase">Configurações</span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-0.5">{secaoAtual.rotulo}</h2>
        <p className="text-xs text-zinc-400 mt-1">
          {secaoAtual.descricao}
          {aba !== 'assinatura' && ' Tudo é salvo só nesta conta.'}
        </p>
      </div>

      <feedback.Feedback />

      {erroCarregamento && (
        <AvisoErroCarregamento mensagem={erroCarregamento} onTentarNovamente={() => setTentativaCarga((n) => n + 1)} />
      )}

      {lojaPropria && ['loja', 'whatsapp', 'vitrine', 'avaliacoes', 'operacional', 'conta'].includes(aba) && (
        <p className="text-xs text-blue-400 p-3 rounded-xl bg-blue-500/10 border border-blue-500/25">
          Loja ativa: <strong>{lojaPropria.nome}</strong>. Dados cadastrais, logo, Instagram, link de avaliação, WhatsApp da vitrine,
          mensagens de WhatsApp e termos de garantia são só desta loja. O resto (PIX, horário, taxas, prazos...) vale para todas as lojas.
        </p>
      )}
      {aba === 'loja' && <AbaDadosLoja config={config} alterar={alterar} lojaPropria={lojaPropria?.nome} />}
      {aba === 'financeiro' && (
        <AbaFinanceiro
          config={config}
          alterar={alterar}
          metaInput={metaInput}
          setMetaInput={(v) => {
            setMetaInput(v);
            setErroMeta(null);
            marcarAlterado(true);
          }}
          erroMeta={erroMeta}
          caixaMeta={variosCaixas ? grupoAtivo?.nome : undefined}
        />
      )}
      {aba === 'operacional' && <AbaOperacional config={config} alterar={alterar} />}
      {aba === 'whatsapp' && <AbaWhatsapp config={config} alterar={alterar} />}
      {aba === 'vitrine' && <AbaVitrine config={config} alterar={alterar} />}
      {aba === 'avaliacoes' && <AbaAvaliacoes config={config} alterar={alterar} />}
      {aba === 'equipe' && <AbaEquipe onAbrirCadastro={onAbrirCadastro} />}
      {aba === 'assinatura' && <AbaAssinatura />}
      {aba === 'leis' && <AbaLeisTermos config={config} alterar={alterar} podeEditar={pode('tela_configuracoes')} />}
      {aba === 'conta' && (
        <AbaAparenciaConta
          config={config}
          emailConta={obterUsuarioAtivoSincrono()?.email || ''}
          onSelecionarTema={handleSelecionarTema}
          onLogoUpload={handleLogoUpload}
          onRemoverLogo={() => salvarLogo('', 'Logotipo removido da sua conta.')}
          onEnviarLogoAnimacao={enviarLogoAnimacao}
          onRemoverLogoAnimacao={() => salvarLogoAnimacao('', 'A animação do Painel voltou a usar a logo do BancadaOS.')}
          lojaPropria={
            lojaPropria
              ? { nome: lojaPropria.nome, usarLogoPrincipal: lojaPropria.configuracoes?.usarLogoPrincipal !== false, onUsarLogoPrincipal: usarLogoPrincipal }
              : null
          }
        />
      )}

      {/* Barra de salvamento: aparece nas abas de formulário ou sempre que houver alteração pendente */}
      {/* No celular fica fixa logo acima da barra inferior ("sticky" ficava solta no meio no iPhone);
          o espaço reservado embaixo evita que ela cubra o fim da página */}
      {(abaComFormulario || alterado) && <div aria-hidden className="md:hidden h-28" />}
      {(abaComFormulario || alterado) && (
        <div className="sticky bottom-0 z-20 -mx-1 px-1 max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:mx-0 max-md:px-3 max-md:pb-2">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#0c101a]/95 backdrop-blur border border-zinc-800/80 rounded-2xl shadow-lg">
            <span className={`text-xs font-semibold ${alterado ? 'text-blue-400' : 'text-zinc-500'}`}>
              {alterado ? 'Há alterações não salvas.' : 'Nenhuma alteração pendente.'}
            </span>
            <div className="flex gap-2">
              {alterado && (
                <button
                  type="button"
                  onClick={descartar}
                  disabled={salvando}
                  className="px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-semibold transition"
                >
                  Descartar
                </button>
              )}
              <button
                type="button"
                onClick={handleSalvar}
                disabled={salvando || !alterado || !!erroCarregamento}
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition shadow-md shadow-blue-600/20"
              >
                {salvando ? 'Salvando...' : 'Salvar configurações'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
