import React, { useEffect, useState } from 'react';
import { AtSign, ChevronLeft, ChevronRight, CircleX, Clock, LoaderCircle, MapPin, X } from 'lucide-react';
import { NomeBancadaOS, SimboloBancadaOS } from '../../components/Marca';
import type { LojaVitrine } from '../../services/vitrine';

// Partes comuns das vitrines públicas (cliente e lojista), abertas sem login.

export const EstadoVitrine: React.FC<{ estado: 'carregando' | 'inexistente' | 'erro'; titulo?: string; mensagem?: string; onTentar?: () => void }> = ({
  estado,
  titulo,
  mensagem,
  onTentar,
}) => (
  <div className="min-h-dvh bg-[#070a12] text-zinc-100 flex items-center justify-center p-6">
    <div className="max-w-sm text-center space-y-3">
      {estado === 'carregando' ? (
        <LoaderCircle className="w-8 h-8 text-blue-400 animate-spin mx-auto" />
      ) : (
        <>
          <CircleX className="w-10 h-10 text-zinc-500 mx-auto" />
          <h1 className="text-lg font-bold text-white">{titulo}</h1>
          <p className="text-sm text-zinc-400">{mensagem}</p>
          {onTentar && (
            <button type="button" onClick={onTentar} className="text-sm font-bold text-blue-400 hover:underline">
              Tentar de novo
            </button>
          )}
        </>
      )}
    </div>
  </div>
);

export const CabecalhoLoja: React.FC<{ loja: LojaVitrine; subtitulo: string; compacto?: boolean }> = ({ loja, subtitulo, compacto }) => {
  const instagram = loja.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  return (
    <header className="space-y-3">
      <div className="flex items-center gap-3">
        {loja.logo ? (
          <img src={loja.logo} alt={loja.nome} className="w-14 h-14 object-contain rounded-xl bg-zinc-950 border border-zinc-800 p-1 shrink-0" />
        ) : (
          <div className="w-14 h-14 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 font-extrabold text-xl shrink-0">
            {loja.nome.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold text-white truncate">{loja.nome}</h1>
          <p className="text-xs text-zinc-400">{subtitulo}</p>
        </div>
      </div>
      {!compacto && (loja.endereco || loja.horario || instagram) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-zinc-400">
          {loja.endereco && (
            <span className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-zinc-500" /> {loja.endereco}
            </span>
          )}
          {loja.horario && (
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 shrink-0 text-zinc-500" /> {loja.horario}
            </span>
          )}
          {instagram && (
            <a
              href={`https://instagram.com/${encodeURIComponent(instagram)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-blue-400 hover:underline"
            >
              <AtSign className="w-3.5 h-3.5 shrink-0" /> {instagram}
            </a>
          )}
        </div>
      )}
    </header>
  );
};

export const RodapeVitrine: React.FC = () => (
  <footer className="pt-6 pb-4 flex items-center justify-center gap-2 text-xs text-zinc-600">
    <span className="w-5 h-5 inline-block">
      <SimboloBancadaOS className="w-full h-full" />
    </span>
    <span>
      Vitrine por <NomeBancadaOS />
    </span>
  </footer>
);

/** Fotos em tela cheia, com setas e teclado. */
export const VisualizadorFotos: React.FC<{ fotos: string[]; inicial?: number; titulo: string; onFechar: () => void }> = ({
  fotos,
  inicial = 0,
  titulo,
  onFechar,
}) => {
  const [i, setI] = useState(inicial);
  const total = fotos.length;
  useEffect(() => {
    const teclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
      if (e.key === 'ArrowRight') setI((x) => (x + 1) % total);
      if (e.key === 'ArrowLeft') setI((x) => (x - 1 + total) % total);
    };
    window.addEventListener('keydown', teclar);
    return () => window.removeEventListener('keydown', teclar);
  }, [onFechar, total]);
  if (!total) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex flex-col" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="flex items-center justify-between p-3 text-white">
        <span className="text-sm font-semibold truncate pr-3">{titulo}</span>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="p-2 rounded-lg hover:bg-white/10">
          <X size={20} />
        </button>
      </div>
      <div className="relative flex-1 flex items-center justify-center min-h-0 px-2">
        <img src={fotos[i]} alt={`${titulo} – foto ${i + 1}`} className="max-w-full max-h-full object-contain" />
        {total > 1 && (
          <>
            <button
              type="button"
              onClick={() => setI((x) => (x - 1 + total) % total)}
              aria-label="Foto anterior"
              className="absolute left-2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              onClick={() => setI((x) => (x + 1) % total)}
              aria-label="Próxima foto"
              className="absolute right-2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <ChevronRight size={22} />
            </button>
          </>
        )}
      </div>
      <p className="text-center text-xs text-zinc-400 py-3">
        {i + 1} de {total}
      </p>
    </div>
  );
};

/** Ícone do WhatsApp (o lucide não tem logotipos de marcas). */
export const IconeWhatsapp: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
    <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.04 21.5h-.01a9.45 9.45 0 01-4.82-1.32l-.35-.21-3.58.94.96-3.49-.23-.36a9.43 9.43 0 01-1.45-5.03c0-5.22 4.25-9.47 9.48-9.47 2.53 0 4.91.99 6.7 2.78a9.4 9.4 0 012.77 6.7c0 5.22-4.25 9.46-9.47 9.46zm8.06-17.53A11.33 11.33 0 0012.04.62C5.76.62.65 5.73.65 12.01c0 2 .52 3.96 1.52 5.69L.55 23.6l6.04-1.58a11.36 11.36 0 005.44 1.39h.01c6.28 0 11.39-5.11 11.39-11.39 0-3.04-1.19-5.9-3.33-8.05z" />
  </svg>
);
