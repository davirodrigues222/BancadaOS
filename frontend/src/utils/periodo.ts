// Período das listas (vendas de aparelhos): um mês, o ano desse mês ou tudo
import { nomeMes } from './meses';

export type TipoPeriodo = 'MES' | 'ANO' | 'TUDO';

/** Período da lista: um mês (AAAA-MM), o ano desse mês ou tudo. */
export interface Periodo {
  tipo: TipoPeriodo;
  mes: string;
}

/** A venda (data AAAA-MM-DD) está no período? */
export const dentroDoPeriodo = (data: string, p: Periodo) =>
  p.tipo === 'TUDO' || (p.tipo === 'ANO' ? data.slice(0, 4) === p.mes.slice(0, 4) : data.slice(0, 7) === p.mes);

/** "Outubro de 2026", "Ano de 2026" ou "Todas as vendas" */
export const rotuloPeriodo = (p: Periodo) =>
  p.tipo === 'TUDO' ? 'Todas as vendas' : p.tipo === 'ANO' ? `Ano de ${p.mes.slice(0, 4)}` : nomeMes(p.mes);

/** Parte do nome de arquivo: 2026-10, 2026 ou todas */
export const chavePeriodo = (p: Periodo) => (p.tipo === 'TUDO' ? 'todas' : p.tipo === 'ANO' ? p.mes.slice(0, 4) : p.mes);
