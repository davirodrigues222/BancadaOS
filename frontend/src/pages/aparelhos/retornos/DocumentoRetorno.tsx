import React from 'react';
import { CabecalhoLojaImpressao, DocumentoParaImpressao, ViasImpressao, classeFormato } from '../../../components/impressao';
import { obterConfiguracoesContaSincrono } from '../../../services/api';
import { useLojaAtiva } from '../../../contexts/LojaAtivaContext';
import { configuracaoDaLoja, lojaDoRegistro } from '../../../services/lojaAtiva';
import { ROTULO_TIPO_RETORNO, type RetornoVitrine, numeroRetorno } from '../../../services/retornosVitrine';
import { formatarMoeda } from '../../../utils/formatadores';

const dataBr = (d: string) => new Date(`${d.substring(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');
const dataHoraBr = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export type ViaRetorno = 'ENTRADA' | 'SAIDA';

/**
 * Comprovante do retorno em garantia: entrada (o aparelho ficou na loja) ou saída (conserto entregue,
 * troca ou devolução do dinheiro). Fica no <body> e sai só na impressão.
 */
export const DocumentoRetorno: React.FC<{ retorno: RetornoVitrine; via: ViaRetorno }> = ({ retorno: r, via: tipoVia }) => {
  const { lojas } = useLojaAtiva();
  const cfg = configuracaoDaLoja(obterConfiguracoesContaSincrono(), lojaDoRegistro(lojas, r.id_loja));
  const formato = cfg.formatoImpressao;
  const termica = formato === 'TERMICA_80';
  const entrada = tipoVia === 'ENTRADA';
  const contatos = [cfg.telefone && `WhatsApp: ${cfg.telefone}`, cfg.emailAtendimento && `E-mail: ${cfg.emailAtendimento}`, cfg.endereco].filter(Boolean);

  return (
    <DocumentoParaImpressao formato={formato}>
      <ViasImpressao formato={formato}>
        {(via) => (
          <div className={`${classeFormato(formato)} mx-auto space-y-3 text-slate-800`}>
            <div className={`flex ${termica ? 'flex-col gap-2' : 'justify-between items-start'} border-b-2 border-slate-900 pb-3`}>
              <CabecalhoLojaImpressao cfg={cfg} formato={formato} />
              <div className={termica ? 'text-center' : 'text-right shrink-0'}>
                {via && <p className="text-[9px] font-bold uppercase text-slate-500">{via}</p>}
                <p className="text-[9px] uppercase font-bold text-slate-500">
                  {entrada ? 'Entrada em garantia' : 'Saída da garantia'}
                </p>
                <p className="text-base font-black">{numeroRetorno(r)}</p>
                <p className="text-slate-600">{entrada ? dataHoraBr(r.criado_em) : dataHoraBr(r.concluido_em || new Date().toISOString())}</p>
                {r.loja_nome && <p className="text-slate-600">{r.loja_nome}</p>}
              </div>
            </div>

            <div>
              <p className="font-bold uppercase text-[9px] text-slate-500">Cliente</p>
              <p className="font-semibold">{r.cliente_nome}</p>
              {r.cliente_whatsapp && <p className="text-slate-600">{r.cliente_whatsapp}</p>}
            </div>

            <div>
              <p className="font-bold uppercase text-[9px] text-slate-500">Aparelho</p>
              <p className="font-semibold">{r.aparelho}</p>
              <p className="text-slate-600">
                {[
                  r.imei && `IMEI/serial: ${r.imei}`,
                  r.venda_numero && `Venda V${String(r.venda_numero).padStart(4, '0')}${r.data_venda ? ` de ${dataBr(r.data_venda)}` : ''}`,
                  r.garantia_ate && `Garantia até ${dataBr(r.garantia_ate)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            <div className="space-y-1">
              <p>
                <strong>Defeito relatado:</strong> {r.defeito_relatado}
              </p>
              {r.estado_entrada && (
                <p>
                  <strong>Estado na entrada:</strong> {r.estado_entrada}
                </p>
              )}
              {r.acessorios_entrada && (
                <p>
                  <strong>Deixou junto:</strong> {r.acessorios_entrada}
                </p>
              )}
            </div>

            {entrada ? (
              <p>
                O aparelho acima ficou na loja para análise dentro da garantia. Apresente este comprovante para retirar o aparelho
                ou acompanhar o atendimento.
              </p>
            ) : (
              <div className="space-y-1">
                {r.tipo && (
                  <p>
                    <strong>Solução:</strong> {ROTULO_TIPO_RETORNO[r.tipo]}
                    {r.solucao ? ` · ${r.solucao}` : ''}
                  </p>
                )}
                {r.tipo === 'CONSERTO' && <p>O cliente recebeu o aparelho consertado e conferido.</p>}
                {r.tipo === 'TROCA' && (
                  <>
                    <p>
                      <strong>Aparelho entregue no lugar:</strong> {r.troca_aparelho}
                      {r.troca_imei ? ` (IMEI/serial ${r.troca_imei})` : ''}
                    </p>
                    <Linha rotulo="Valor do aparelho novo" valor={formatarMoeda(r.troca_valor ?? 0)} />
                    <Linha rotulo="Crédito do aparelho devolvido" valor={`− ${formatarMoeda(r.troca_credito ?? 0)}`} />
                    {r.diferenca > 0 &&
                      r.pagamentos.map((p, n) => (
                        <Linha key={n} rotulo={`Cliente pagou em ${p.forma}${p.parcelas > 1 ? ` (${p.parcelas}x)` : ''}`} valor={formatarMoeda(p.valor)} />
                      ))}
                    {r.diferenca < 0 && (
                      <Linha rotulo={`Loja pagou ao cliente${r.forma_pagamento ? ` (${r.forma_pagamento})` : ''}`} valor={formatarMoeda(-r.diferenca)} />
                    )}
                    <p>
                      <strong>Garantia do aparelho novo:</strong>{' '}
                      {r.troca_garantia_fabricante
                        ? 'garantia do fabricante'
                        : r.troca_garantia_dias
                          ? `${r.troca_garantia_dias} dias, até ${r.troca_garantia_ate ? dataBr(r.troca_garantia_ate) : '—'}`
                          : 'sem garantia da loja'}
                      {r.data_resolucao ? `, a partir de ${dataBr(r.data_resolucao)}` : ''}.
                    </p>
                  </>
                )}
                {r.tipo === 'DEVOLUCAO' && (
                  <Linha
                    rotulo={`Valor devolvido ao cliente${r.forma_pagamento ? ` (${r.forma_pagamento})` : ''}`}
                    valor={formatarMoeda(r.valor_devolvido)}
                  />
                )}
              </div>
            )}

            <div className={`grid ${termica ? 'grid-cols-1 gap-6' : 'grid-cols-2 gap-10'} pt-8`}>
              <div className="border-t border-slate-500 pt-1 text-center">{cfg.nomeLoja || 'Loja'}</div>
              <div className="border-t border-slate-500 pt-1 text-center">{r.cliente_nome}</div>
            </div>

            {contatos.length > 0 && <p className="text-center text-slate-600">{contatos.join(' | ')}</p>}
          </div>
        )}
      </ViasImpressao>
    </DocumentoParaImpressao>
  );
};

const Linha: React.FC<{ rotulo: string; valor: string }> = ({ rotulo, valor }) => (
  <div className="flex justify-between gap-2">
    <span>{rotulo}</span>
    <span className="whitespace-nowrap">{valor}</span>
  </div>
);
