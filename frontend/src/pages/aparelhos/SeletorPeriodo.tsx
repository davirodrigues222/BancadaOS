import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { FiltroSegmentado } from '../../components/cadastros/ui';
import { nomeMes, somarMes } from '../../utils/meses';
import type { Periodo, TipoPeriodo } from '../../utils/periodo';

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/**
 * Escolha do período: Mês / Ano / Tudo, setas para andar e, no mês, um quadro com os 12 meses
 * (no lugar do calendário do navegador, que não segue o visual do sistema).
 */
export const SeletorPeriodo: React.FC<{ valor: Periodo; mesAtual: string; onChange: (p: Periodo) => void }> = ({ valor, mesAtual, onChange }) => {
  const [aberto, setAberto] = useState(false);
  const [anoQuadro, setAnoQuadro] = useState(Number(valor.mes.slice(0, 4)));
  const caixa = useRef<HTMLDivElement>(null);

  // Fecha o quadro ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => !caixa.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    document.addEventListener('mousedown', fora);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      window.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  const andar = (n: number) => onChange({ ...valor, mes: somarMes(valor.mes, valor.tipo === 'ANO' ? 12 * n : n) });
  const abrirQuadro = () => {
    setAnoQuadro(Number(valor.mes.slice(0, 4)));
    setAberto((a) => !a);
  };
  const escolherMes = (indice: number) => {
    onChange({ tipo: 'MES', mes: `${anoQuadro}-${String(indice + 1).padStart(2, '0')}` });
    setAberto(false);
  };

  const botaoSeta = 'p-2.5 text-zinc-400 hover:text-white transition shrink-0';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FiltroSegmentado<TipoPeriodo>
        valor={valor.tipo}
        onChange={(tipo) => {
          setAberto(false);
          onChange({ ...valor, tipo });
        }}
        opcoes={[
          { valor: 'MES', label: 'Mês' },
          { valor: 'ANO', label: 'Ano' },
          { valor: 'TUDO', label: 'Tudo' },
        ]}
      />

      {valor.tipo !== 'TUDO' && (
        <div ref={caixa} className="relative w-full sm:w-auto">
          <div className="flex items-center bg-[#080c14] border border-zinc-800/80 rounded-xl">
            <button type="button" onClick={() => andar(-1)} aria-label={valor.tipo === 'ANO' ? 'Ano anterior' : 'Mês anterior'} className={botaoSeta}>
              <ChevronLeft className="w-4 h-4" />
            </button>
            {valor.tipo === 'MES' ? (
              <button
                type="button"
                onClick={abrirQuadro}
                aria-expanded={aberto}
                aria-label="Escolher o mês"
                className="flex-1 sm:min-w-[10.5rem] whitespace-nowrap flex items-center justify-center gap-1.5 px-1 py-1.5 rounded-lg text-xs font-bold text-white hover:bg-zinc-800 transition"
              >
                <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                {nomeMes(valor.mes)}
              </button>
            ) : (
              <span className="flex-1 sm:min-w-[10.5rem] text-center text-xs font-bold text-white">{valor.mes.slice(0, 4)}</span>
            )}
            <button type="button" onClick={() => andar(1)} aria-label={valor.tipo === 'ANO' ? 'Próximo ano' : 'Próximo mês'} className={botaoSeta}>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {aberto && (
            <div
              role="dialog"
              aria-label="Escolher o mês"
              className="absolute z-30 left-0 right-0 sm:right-auto sm:w-72 mt-2 p-3 bg-[#0c101a] border border-zinc-800 rounded-2xl shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setAnoQuadro((a) => a - 1)} aria-label="Ano anterior" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-extrabold text-white tabular-nums">{anoQuadro}</span>
                <button type="button" onClick={() => setAnoQuadro((a) => a + 1)} aria-label="Próximo ano" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {MESES_CURTOS.map((nome, i) => {
                  const chave = `${anoQuadro}-${String(i + 1).padStart(2, '0')}`;
                  const escolhido = chave === valor.mes;
                  const atual = chave === mesAtual;
                  return (
                    <button
                      key={nome}
                      type="button"
                      onClick={() => escolherMes(i)}
                      aria-pressed={escolhido}
                      className={`py-2 rounded-lg text-xs font-bold capitalize border transition ${
                        escolhido
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : atual
                            ? 'border-blue-500/25 bg-blue-500/10 text-blue-400 hover:bg-zinc-800'
                            : 'border-transparent text-zinc-300 hover:bg-zinc-800 hover:text-white'
                      }`}
                    >
                      {nome}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-zinc-800/60">
                <button
                  type="button"
                  onClick={() => {
                    onChange({ tipo: 'ANO', mes: `${anoQuadro}-01` });
                    setAberto(false);
                  }}
                  className="text-[11px] font-bold text-zinc-400 hover:text-white transition"
                >
                  Ver o ano todo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ tipo: 'MES', mes: mesAtual });
                    setAberto(false);
                  }}
                  className="text-[11px] font-bold text-blue-400 hover:text-blue-300 transition"
                >
                  Este mês
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
