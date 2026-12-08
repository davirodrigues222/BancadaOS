import React, { useMemo, useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { Badge, FiltroSegmentado, inputCls } from '../../../components/cadastros/ui';
import { useLojaAtiva } from '../../../contexts/LojaAtivaContext';
import {
  COR_STATUS_RETORNO,
  ROTULO_STATUS_RETORNO,
  ROTULO_TIPO_RETORNO,
  type RetornoVitrine,
  numeroRetorno,
  retornoEmAndamento,
} from '../../../services/retornosVitrine';
import { formatarDataHora } from '../../../utils/formatadores';

type Filtro = 'andamento' | 'concluidos' | 'todos';

export const ListaRetornos: React.FC<{
  retornos: RetornoVitrine[];
  onAbrir: (r: RetornoVitrine) => void;
  onNovo: () => void;
}> = ({ retornos: todos, onAbrir, onNovo }) => {
  const { filtrarCaixa } = useLojaAtiva();
  const [filtro, setFiltro] = useState<Filtro>('andamento');
  const [busca, setBusca] = useState('');

  const retornos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const termoImei = termo.replace(/[^a-z0-9]/g, '');
    return filtrarCaixa(todos).filter((r) => {
      if (filtro === 'andamento' && !retornoEmAndamento(r)) return false;
      if (filtro === 'concluidos' && retornoEmAndamento(r)) return false;
      if (!termo) return true;
      return (
        `${numeroRetorno(r)} ${r.numero} ${r.cliente_nome} ${r.aparelho} ${r.troca_aparelho || ''}`.toLowerCase().includes(termo) ||
        (termoImei.length >= 4 && `${r.imei || ''} ${r.troca_imei || ''}`.toLowerCase().includes(termoImei))
      );
    });
  }, [todos, filtrarCaixa, filtro, busca]);

  const emAndamento = useMemo(() => filtrarCaixa(todos).filter(retornoEmAndamento).length, [todos, filtrarCaixa]);

  return (
    <div className="space-y-4">
      <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4 flex flex-col lg:flex-row gap-2 lg:items-center">
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por cliente, aparelho, número ou IMEI"
          className={`${inputCls()} lg:max-w-xs`}
        />
        <FiltroSegmentado<Filtro>
          valor={filtro}
          onChange={setFiltro}
          opcoes={[
            { valor: 'andamento', label: `Em andamento (${emAndamento})` },
            { valor: 'concluidos', label: 'Encerrados' },
            { valor: 'todos', label: 'Todos' },
          ]}
        />
        <button
          type="button"
          onClick={onNovo}
          className="lg:ml-auto px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5"
        >
          <Plus size={14} /> Novo retorno
        </button>
      </div>

      {retornos.length === 0 ? (
        <div className="bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-12 text-center space-y-3">
          <ShieldCheck className="w-10 h-10 text-zinc-600 mx-auto" />
          <p className="text-sm font-bold text-white">{todos.length === 0 ? 'Nenhum retorno em garantia' : 'Nenhum retorno encontrado'}</p>
          <p className="text-xs text-zinc-400">
            Quando um cliente voltar com um aparelho dentro da garantia, abra o retorno aqui ou no detalhe da venda.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {retornos.map((r) => (
            <button
              key={r.id_retorno}
              type="button"
              onClick={() => onAbrir(r)}
              className="text-left bg-[#0c101a] border border-zinc-800/80 rounded-2xl p-4 hover:border-blue-500/40 transition space-y-1.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-extrabold text-white">{numeroRetorno(r)}</span>
                <Badge cor={COR_STATUS_RETORNO[r.status]}>{ROTULO_STATUS_RETORNO[r.status]}</Badge>
                {r.tipo && <Badge cor="cinza">{ROTULO_TIPO_RETORNO[r.tipo]}</Badge>}
                {r.custos_pendentes && r.status !== 'CANCELADO' && <Badge cor="vermelho">Custo pendente</Badge>}
              </div>
              <p className="text-sm font-bold text-zinc-100">{r.aparelho}</p>
              <p className="text-[11px] text-zinc-400 truncate">
                {r.cliente_nome} · {r.defeito_relatado}
              </p>
              <p className="text-[11px] text-zinc-500">
                Aberto em {formatarDataHora(r.criado_em)}
                {r.venda_numero && ` · venda V${String(r.venda_numero).padStart(4, '0')}`}
                {r.loja_nome && ` · ${r.loja_nome}`}
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
