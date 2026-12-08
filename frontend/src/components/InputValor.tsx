import React from 'react';

/**
 * Máscara de dinheiro enquanto digita: só números e uma vírgula, com ponto de milhar automático
 * ("4850" vira "4.850"; "4850,5" vira "4.850,5"). Pontos digitados são ignorados.
 */
export function mascaraValor(texto: string): string {
  const limpo = texto.replace(/[^\d,]/g, '');
  const virgula = limpo.indexOf(',');
  const inteiroBruto = (virgula >= 0 ? limpo.slice(0, virgula) : limpo).replace(/^0+(?=\d)/, '');
  const decimais = virgula >= 0 ? limpo.slice(virgula + 1).replace(/,/g, '').slice(0, 2) : null;
  const inteiro = inteiroBruto.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (decimais === null) return inteiro;
  return `${inteiro || '0'},${decimais}`;
}

/** Completa os centavos ao sair do campo ("4.850" vira "4.850,00"). */
export function completarValor(texto: string): string {
  const v = mascaraValor(texto);
  if (!v) return '';
  const [inteiro, decimais = ''] = v.split(',');
  return `${inteiro || '0'},${decimais.padEnd(2, '0')}`;
}

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onChange: (valor: string) => void;
};

/** Campo de valor em reais no padrão brasileiro (1.234,56), formatado enquanto digita. */
export function InputValor({ value, onChange, onBlur, placeholder = '0,00', ...resto }: Props) {
  return (
    <input
      {...resto}
      inputMode="decimal"
      autoComplete="off"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(mascaraValor(e.target.value))}
      onBlur={(e) => {
        const final = completarValor(value);
        if (final !== value) onChange(final);
        onBlur?.(e);
      }}
    />
  );
}
