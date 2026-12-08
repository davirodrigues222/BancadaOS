import React from 'react';

/** Escolha do caixa (lojas conectadas) em Painel e Relatórios. Não aparece com um caixa só. */
export const SeletorCaixa: React.FC<{
  opcoes: { valor: string; rotulo: string }[];
  valor: string | null;
  onChange: (valor: string) => void;
  className?: string;
}> = ({ opcoes, valor, onChange, className = '' }) => {
  if (opcoes.length < 2) return null;
  return (
    <label className={`inline-flex items-center gap-2 text-xs font-bold text-zinc-400 ${className}`}>
      <span className="shrink-0">Caixa</span>
      <select
        value={valor || ''}
        onChange={(e) => onChange(e.target.value)}
        className="bg-[#080c14] border border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold text-zinc-100 focus:outline-none focus:border-blue-500 max-w-[260px]"
      >
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
    </label>
  );
};
