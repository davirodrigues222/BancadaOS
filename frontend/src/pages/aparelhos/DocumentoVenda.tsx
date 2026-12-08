import React from 'react';
import { CabecalhoLojaImpressao, DocumentoParaImpressao, TermosImpressos, ViasImpressao, classeFormato } from '../../components/impressao';
import { obterConfiguracoesContaSincrono } from '../../services/api';
import { useLojaAtiva } from '../../contexts/LojaAtivaContext';
import { configuracaoDaLoja, lojaDoRegistro } from '../../services/lojaAtiva';
import { ROTULO_CONDICAO, nomeAparelho } from '../../services/vitrine';
import { type VendaVitrine, numeroVenda, textoGarantiaItem } from '../../services/vendasVitrine';
import { formatarMoeda } from '../../utils/formatadores';

const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');

/**
 * Termo de garantia (a loja responde pela garantia de cada aparelho) ou recibo (só comprova o pagamento).
 * Fica no <body> e sai só na impressão (ver DocumentoParaImpressao).
 */
export const DocumentoVenda: React.FC<{ venda: VendaVitrine }> = ({ venda }) => {
  const { lojas } = useLojaAtiva();
  // Dados da loja em que a venda foi feita (a principal usa os de Configurações)
  const cfg = configuracaoDaLoja(obterConfiguracoesContaSincrono(), lojaDoRegistro(lojas, venda.id_loja));
  const formato = cfg.formatoImpressao;
  const termica = formato === 'TERMICA_80';
  const garantia = venda.documento === 'GARANTIA';
  const contatos = [
    cfg.telefone && `WhatsApp: ${cfg.telefone}`,
    cfg.emailAtendimento && `E-mail: ${cfg.emailAtendimento}`,
    cfg.endereco,
  ].filter(Boolean);

  return (
    <DocumentoParaImpressao formato={formato}>
      <ViasImpressao formato={formato}>
        {(via) => (
          <div className={`${classeFormato(formato)} mx-auto space-y-3 text-slate-800`}>
            <div className={`flex ${termica ? 'flex-col gap-2' : 'justify-between items-start'} border-b-2 border-slate-900 pb-3`}>
              <CabecalhoLojaImpressao cfg={cfg} formato={formato} />
              <div className={termica ? 'text-center' : 'text-right shrink-0'}>
                {via && <p className="text-[9px] font-bold uppercase text-slate-500">{via}</p>}
                <p className="text-[9px] uppercase font-bold text-slate-500">{garantia ? 'Termo de garantia' : 'Recibo de venda'}</p>
                <p className="text-base font-black">{numeroVenda(venda)}</p>
                <p className="text-slate-600">{dataBr(venda.data_venda)}</p>
                {venda.loja_nome && <p className="text-slate-600">{venda.loja_nome}</p>}
              </div>
            </div>

            {venda.status === 'CANCELADA' && (
              <p className="text-center font-black uppercase border-2 border-slate-900 py-1">Venda cancelada</p>
            )}

            <div>
              <p className="font-bold uppercase text-[9px] text-slate-500">Cliente</p>
              <p className="font-semibold">{venda.cliente_nome}</p>
              <p className="text-slate-600">
                {[venda.cliente_documento && `CPF/CNPJ: ${venda.cliente_documento}`, venda.cliente_whatsapp].filter(Boolean).join(' · ')}
              </p>
            </div>

            <div>
              <p className="font-bold uppercase text-[9px] text-slate-500 mb-1">Aparelhos</p>
              <div className="space-y-1.5">
                {venda.itens.map((i) => (
                  <div key={i.id_item} className="border-b border-slate-200 pb-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold">{nomeAparelho(i)}</span>
                      <span className="font-semibold whitespace-nowrap">{formatarMoeda(i.valor)}</span>
                    </div>
                    <p className="text-slate-600">
                      {[ROTULO_CONDICAO[i.condicao], i.imei && `IMEI/serial: ${i.imei}`, i.bateria != null && `Bateria: ${i.bateria}%`]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {i.defeito && (
                      <p>
                        <strong>Defeito informado ao cliente:</strong> {i.defeito}
                      </p>
                    )}
                    {garantia && <p className="text-slate-600">Garantia: {textoGarantiaItem(i)}</p>}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-0.5">
              {venda.desconto > 0 && (
                <>
                  <Linha rotulo="Subtotal" valor={formatarMoeda(venda.subtotal)} />
                  <Linha rotulo="Desconto" valor={`− ${formatarMoeda(venda.desconto)}`} />
                </>
              )}
              <Linha rotulo="Total" valor={formatarMoeda(venda.valor_venda)} forte />
              {venda.trocas.map((t) => (
                <Linha
                  key={t.id_troca}
                  rotulo={`Troca: ${nomeAparelho(t)}${t.imei ? ` (IMEI ${t.imei})` : ''}`}
                  valor={`− ${formatarMoeda(t.valor_abatido)}`}
                />
              ))}
              {venda.pagamentos.map((p, n) => (
                <Linha
                  key={n}
                  rotulo={`Pago em ${p.forma}${p.parcelas > 1 ? ` (${p.parcelas}x)` : ''}${
                    p.taxa_repassada > 0 ? ` · total cobrado ${formatarMoeda(p.valor + p.taxa_repassada)} com a taxa do cartão` : ''
                  }`}
                  valor={formatarMoeda(p.valor)}
                />
              ))}
              {venda.diferenca_cliente > 0 && (
                <Linha
                  rotulo={`Pago pela loja ao cliente${venda.forma_diferenca ? ` (${venda.forma_diferenca})` : ''}`}
                  valor={formatarMoeda(venda.diferenca_cliente)}
                />
              )}
            </div>

            {venda.observacoes && (
              <p>
                <strong>Observações:</strong> {venda.observacoes}
              </p>
            )}

            {garantia ? (
              <div className="space-y-1">
                <p className="font-bold uppercase text-[9px] text-slate-500">Termos da garantia</p>
                <p>
                  A garantia de cada aparelho conta a partir de {dataBr(venda.data_venda)}, pelo prazo indicado acima. Para usar,
                  apresente este termo e o aparelho na loja.
                </p>
                <TermosImpressos texto={cfg.termosGarantiaAparelhosTexto} />
              </div>
            ) : (
              <p>
                Recebemos de {venda.cliente_nome} o valor acima referente aos aparelhos descritos. Este recibo não é termo de garantia
                da loja.
              </p>
            )}

            <div className={`grid ${termica ? 'grid-cols-1 gap-6' : 'grid-cols-2 gap-10'} pt-8`}>
              <div className="border-t border-slate-500 pt-1 text-center">{cfg.nomeLoja || 'Loja'}</div>
              <div className="border-t border-slate-500 pt-1 text-center">{venda.cliente_nome}</div>
            </div>

            <div className="text-center text-slate-600 space-y-0.5">
              {venda.vendedor_nome && <p>Vendedor: {venda.vendedor_nome}</p>}
              {contatos.length > 0 && <p>{contatos.join(' | ')}</p>}
            </div>
          </div>
        )}
      </ViasImpressao>
    </DocumentoParaImpressao>
  );
};

const Linha: React.FC<{ rotulo: string; valor: string; forte?: boolean }> = ({ rotulo, valor, forte }) => (
  <div className={`flex justify-between gap-2 ${forte ? 'font-black text-[1.1em]' : ''}`}>
    <span>{rotulo}</span>
    <span className="whitespace-nowrap">{valor}</span>
  </div>
);
