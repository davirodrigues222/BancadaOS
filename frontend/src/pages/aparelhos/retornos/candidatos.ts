import { nomeAparelho } from '../../../services/vitrine';
import { type VendaVitrine, numeroVenda } from '../../../services/vendasVitrine';
import { type RetornoVitrine, garantiaAteDoItem, hojeLocal, numeroRetorno, retornoEmAndamento } from '../../../services/retornosVitrine';

const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');

/** Aparelho que pode voltar em garantia: item vendido ou aparelho entregue numa troca de garantia. */
export interface CandidatoRetorno {
  chave: string;
  id_item?: string;
  id_retorno_origem?: string;
  aparelho: string;
  imei: string | null;
  cliente: string;
  origem: string;
  garantiaAte: string | null;
  /** Motivo de não poder abrir (garantia vencida, já trocado, retorno em andamento). */
  bloqueio: string | null;
  id_loja: string | null;
}

/** Monta a lista de aparelhos que podem voltar em garantia, com o motivo quando não podem. */
export function candidatosRetorno(vendas: VendaVitrine[]): CandidatoRetorno[] {
  const hoje = hojeLocal();
  const lista: CandidatoRetorno[] = [];
  const bloqueioPor = (retornos: RetornoVitrine[], garantiaAte: string | null): string | null => {
    const andamento = retornos.find(retornoEmAndamento);
    if (andamento) return `Retorno ${numeroRetorno(andamento)} em andamento`;
    const resolvido = retornos.find((r) => r.status !== 'CANCELADO' && (r.tipo === 'TROCA' || r.tipo === 'DEVOLUCAO'));
    if (resolvido) return `Já ${resolvido.tipo === 'TROCA' ? 'trocado' : 'devolvido'} no retorno ${numeroRetorno(resolvido)}`;
    if (!garantiaAte) return 'Vendido sem garantia da loja';
    if (garantiaAte < hoje) return `Garantia venceu em ${dataBr(garantiaAte)}`;
    return null;
  };
  for (const v of vendas) {
    if (v.status !== 'CONCLUIDA') continue;
    for (const i of v.itens) {
      if (!i.id_unidade) continue;
      const ate = garantiaAteDoItem(i, v.data_venda);
      lista.push({
        chave: `i-${i.id_item}`,
        id_item: i.id_item,
        aparelho: nomeAparelho(i),
        imei: i.imei,
        cliente: v.cliente_nome,
        origem: `Venda ${numeroVenda(v)} de ${dataBr(v.data_venda)}`,
        garantiaAte: ate,
        bloqueio: bloqueioPor(
          v.retornos.filter((r) => r.id_item === i.id_item),
          ate
        ),
        id_loja: v.id_loja,
      });
    }
    // Aparelhos entregues em trocas de garantia desta venda
    for (const t of v.retornos) {
      if (t.tipo !== 'TROCA' || t.status === 'CANCELADO' || !t.id_unidade_nova) continue;
      const ate = t.troca_garantia_ate || garantiaAteDoItem({ garantia_ate: null, garantia_fabricante: !!t.troca_garantia_fabricante }, t.data_resolucao);
      lista.push({
        chave: `t-${t.id_retorno}`,
        id_retorno_origem: t.id_retorno,
        aparelho: t.troca_aparelho || 'Aparelho da troca',
        imei: t.troca_imei,
        cliente: v.cliente_nome,
        origem: `Troca do retorno ${numeroRetorno(t)}${t.data_resolucao ? ` de ${dataBr(t.data_resolucao)}` : ''}`,
        garantiaAte: ate,
        bloqueio: bloqueioPor(
          v.retornos.filter((r) => r.id_retorno_origem === t.id_retorno),
          ate
        ),
        id_loja: v.id_loja,
      });
    }
  }
  return lista;
}
