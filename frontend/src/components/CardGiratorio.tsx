import React, { useEffect, useRef, useState } from 'react';

// ==========================================
// Quadrado do Painel que alterna entre várias informações (a cada 8 segundos).
// Para de girar com o mouse em cima (ou com o foco do teclado); as bolinhas escolhem a informação.
// ==========================================

export type CorCardGiratorio = 'azul' | 'verde' | 'vermelho';

export interface SlideCardGiratorio {
  chave: string;
  titulo: string;
  icone: React.ReactNode;
  cor?: CorCardGiratorio;
  valor: React.ReactNode;
  /** Valor longo (R$): fonte menor no celular para caber. */
  valorLongo?: boolean;
  detalhe: React.ReactNode;
  /** Texto completo do detalhe (aparece ao parar o mouse, quando a linha é cortada). */
  dica?: string;
}

const COR_ICONE: Record<CorCardGiratorio, string> = {
  azul: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  verde: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  vermelho: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
};

export const CardGiratorio: React.FC<{
  slides: SlideCardGiratorio[];
  /** Milissegundos entre uma informação e outra. */
  intervalo?: number;
  /** Atraso só na primeira troca (para dois quadrados não mudarem juntos). */
  atrasoInicial?: number;
}> = ({ slides, intervalo = 8000, atrasoInicial = 0 }) => {
  const [indice, setIndice] = useState(0);
  const [pausado, setPausado] = useState(false);
  const primeiraTroca = useRef(true);
  const total = slides.length;

  useEffect(() => {
    if (pausado || total < 2) return;
    const espera = intervalo + (primeiraTroca.current ? atrasoInicial : 0);
    const t = window.setTimeout(() => {
      primeiraTroca.current = false;
      setIndice((i) => (i + 1) % total);
    }, espera);
    return () => window.clearTimeout(t);
  }, [indice, pausado, total, intervalo, atrasoInicial]);

  if (total === 0) return null;
  const atual = slides[indice % total];
  const cor = COR_ICONE[atual.cor || 'azul'];

  return (
    <div
      className="bg-[#0c101a] border border-zinc-800/80 rounded-xl sm:rounded-2xl p-3 sm:p-5 relative overflow-hidden shadow-sm flex flex-col justify-between"
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
      aria-live="polite"
    >
      <div key={atual.chave} className="card-giratorio-entrar flex flex-col justify-between flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] sm:text-xs font-medium text-zinc-400 truncate">{atual.titulo}</span>
          <div className={`p-1 sm:p-2 rounded-md sm:rounded-lg border shrink-0 ${cor}`}>{atual.icone}</div>
        </div>
        <h3
          className={`${atual.valorLongo ? 'text-base' : 'text-xl'} sm:text-3xl font-extrabold text-white mt-1.5 sm:mt-3 tracking-tight truncate`}
        >
          {atual.valor}
        </h3>
        <p className="text-[10px] sm:text-[11px] text-zinc-400 mt-1 sm:mt-2 font-medium truncate pr-10" title={atual.dica}>
          {atual.detalhe}
        </p>
      </div>

      {total > 1 && (
        <div className="absolute bottom-2.5 right-3 sm:bottom-4 sm:right-5 flex items-center gap-1">
          {slides.map((s, i) => (
            <button
              key={s.chave}
              type="button"
              onClick={() => setIndice(i)}
              aria-label={`Mostrar ${s.titulo}`}
              aria-current={i === indice % total}
              className={`h-1.5 rounded-full transition-all ${i === indice % total ? 'w-3 bg-blue-400' : 'w-1.5 bg-zinc-700 hover:bg-blue-400/60'}`}
            />
          ))}
        </div>
      )}
    </div>
  );
};
