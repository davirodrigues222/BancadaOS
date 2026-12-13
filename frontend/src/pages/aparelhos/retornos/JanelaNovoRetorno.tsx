import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck, X } from 'lucide-react';
import { Campo, Modal, inputCls } from '../../../components/cadastros/ui';
import { useLojaAtiva } from '../../../contexts/LojaAtivaContext';
import type { VendaVitrine } from '../../../services/vendasVitrine';
import { type CandidatoRetorno, candidatosRetorno } from './candidatos';
import { abrirRetorno } from '../../../services/retornosVitrine';

const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');

export const JanelaNovoRetorno: React.FC<{
  vendas: VendaVitrine[];
  /** Aparelho já escolhido (botão no detalhe da venda). */
  inicial?: CandidatoRetorno | null;
  onFechar: () => void;
  onAberto: (r: { id_retorno: string; numero: number }) => void;
}> = ({ vendas, inicial, onFechar, onAberto }) => {
  const { filtrarCaixa } = useLojaAtiva();
  const [escolhido, setEscolhido] = useState<CandidatoRetorno | null>(inicial || null);
  const [busca, setBusca] = useState('');
  const [defeito, setDefeito] = useState('');
  const [estado, setEstado] = useState('');
  const [acessorios, setAcessorios] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const candidatos = useMemo(() => candidatosRetorno(filtrarCaixa(vendas)), [vendas, filtrarCaixa]);
  const encontrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const termoImei = termo.replace(/[^a-z0-9]/g, '');
    if (termo.length < 2) return [];
    return candidatos
      .filter(
        (c) =>
          `${c.cliente} ${c.aparelho} ${c.origem}`.toLowerCase().includes(termo) ||
          (termoImei.length >= 4 && (c.imei || '').toLowerCase().includes(termoImei))
      )
      .sort((a, b) => Number(!!a.bloqueio) - Number(!!b.bloqueio))
      .slice(0, 15);
  }, [candidatos, busca]);

  const salvar = async () => {
    if (!escolhido) return;
    if (defeito.trim().length < 3) {
      setErro('Descreva o defeito relatado pelo cliente.');
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      const r = await abrirRetorno({
        id_item: escolhido.id_item,
        id_retorno_origem: escolhido.id_retorno_origem,
        defeito_relatado: defeito.trim(),
        estado_entrada: estado.trim(),
        acessorios_entrada: acessorios.trim(),
      });
      onAberto(r);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível abrir o retorno.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal onFechar={salvando ? () => undefined : onFechar} largura="max-w-2xl">
      <div className="p-5 border-b border-zinc-800/60 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">Novo retorno em garantia</h3>
          <p className="text-xs text-zinc-400 mt-0.5">Só abre dentro da garantia da loja. Fora dela, faça um atendimento normal (OS).</p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition">
          <X size={18} />
        </button>
      </div>

      <div className="p-5 max-h-[65dvh] overflow-y-auto space-y-4 text-sm">
        {escolhido ? (
          <div className="p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-bold text-white">{escolhido.aparelho}</p>
              <p className="text-[11px] text-zinc-400">
                {escolhido.cliente} · {escolhido.origem}
                {escolhido.imei && ` · IMEI ${escolhido.imei}`}
              </p>
              {escolhido.garantiaAte && (
                <p className="text-[11px] text-emerald-400 flex items-center gap-1 mt-0.5">
                  <ShieldCheck size={12} /> Garantia até {dataBr(escolhido.garantiaAte)}
                </p>
              )}
            </div>
            {!inicial && (
              <button type="button" onClick={() => setEscolhido(null)} className="text-xs font-bold text-blue-400 hover:underline shrink-0">
                Trocar
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                autoFocus
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por cliente, aparelho, número da venda ou IMEI"
                className={`${inputCls()} pl-9`}
              />
            </div>
            {busca.trim().length >= 2 && encontrados.length === 0 && (
              <p className="text-xs text-zinc-500">Nenhum aparelho vendido encontrado.</p>
            )}
            {encontrados.map((c) => (
              <button
                key={c.chave}
                type="button"
                disabled={!!c.bloqueio}
                onClick={() => setEscolhido(c)}
                className="w-full text-left p-3 bg-[#080c14] border border-zinc-800/80 rounded-xl hover:border-blue-500/50 disabled:opacity-60 disabled:hover:border-zinc-800/80 transition"
              >
                <p className="font-bold text-white">{c.aparelho}</p>
                <p className="text-[11px] text-zinc-400">
                  {c.cliente} · {c.origem}
                  {c.imei && ` · IMEI ${c.imei}`}
                </p>
                {c.bloqueio ? (
                  <p className="text-[11px] text-rose-400 font-semibold mt-0.5">{c.bloqueio}</p>
                ) : (
                  c.garantiaAte && <p className="text-[11px] text-emerald-400 mt-0.5">Garantia até {dataBr(c.garantiaAte)}</p>
                )}
              </button>
            ))}
          </div>
        )}

        {escolhido && (
          <div className="space-y-3">
            <Campo label="Defeito relatado pelo cliente">
              <textarea rows={3} maxLength={1000} value={defeito} onChange={(e) => setDefeito(e.target.value)} className={inputCls()} autoFocus />
            </Campo>
            <Campo label="Estado do aparelho na entrada" dica="Riscos, trincas, marcas: sai no comprovante de entrada.">
              <input value={estado} onChange={(e) => setEstado(e.target.value)} maxLength={1000} className={inputCls()} />
            </Campo>
            <Campo label="O que o cliente deixou junto">
              <input value={acessorios} onChange={(e) => setAcessorios(e.target.value)} maxLength={300} placeholder="Ex.: capinha e carregador" className={inputCls()} />
            </Campo>
          </div>
        )}
      </div>

      <div className="p-4 border-t border-zinc-800/60 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-xs text-red-400 font-semibold">{erro}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onFechar} disabled={salvando} className="px-4 py-2.5 text-xs font-semibold text-zinc-400 hover:text-white transition">
            Cancelar
          </button>
          <button
            type="button"
            onClick={salvar}
            disabled={!escolhido || salvando}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition"
          >
            {salvando ? 'Abrindo…' : 'Abrir retorno e imprimir entrada'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
