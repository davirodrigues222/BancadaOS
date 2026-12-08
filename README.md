# ⚡ BancadaOS — Software de Gestão para Assistência Técnica

**BancadaOS** é uma plataforma web *Full-Stack* (SaaS) moderna e especializada no gerenciamento completo de assistências técnicas e laboratórios de manutenção de smartphones e eletrônicos (Apple, Samsung, Xiaomi, Motorola, etc.).

Desenvolvido para atender desde a recepção no balcão até a bancada do técnico, o sistema reúne controle de ordens de serviço (OS), checklist de entrada, gestão financeira com cálculo de lucro real (descontando peças, fretes e garantias), simulador de taxas de maquineta e emissão formal de comprovantes e certidões de garantia para impressão térmica ou A4.

---

## 🚀 Tecnologias Utilizadas

### Frontend
- **React 19** (Vite + TypeScript)
- **Tailwind CSS** (Design System escuro nativo no padrão Figma com temas *Escuro*, *Meia-noite* e *Claro*)
- **Lucide** (Iconografia vetorial moderna)
- **Supabase Client JS** (Integração direta com autenticação e banco)
- **CSS Print** (`print:hidden` e `print:block` para emissão limpa de documentos)

### Backend & Nuvem (sem servidor próprio)
- **Supabase (PostgreSQL)** (Banco relacional com JSONB e Row Level Security)
- **Supabase Auth** (Login, código de verificação por e-mail e sessões persistentes)
- **Row Level Security (RLS)** (Isolamento total de dados por loja, permissões por funcionário e assinatura exigida para gravar)
- **Edge Functions** (`cakto-webhook`: pagamentos da Cakto; `login-funcionario`: login próprio dos funcionários; `assistente`: assistente de IA com Google Gemini)
- **Vercel** (Hospedagem do frontend, com cabeçalhos de segurança em `frontend/vercel.json`)

---

## ✨ Principais Funcionalidades

### 1. Autenticação & Arquitetura Multi-Tenant (SaaS)
- **Acesso Restrito:** Fluxo completo de login, cadastro de novas oficinas e recuperação de senha.
- **Isolamento de Dados (RLS):** Cada assistência técnica possui ambiente exclusivo no banco de dados. Um lojista nunca visualiza ordens, clientes ou faturamento de outra loja.

### 2. Painel Operacional em Tempo Real (Dashboard)
- **Métricas da Bancada:** Contadores dinâmicos de aparelhos *Na bancada*, *Prontos para retirada*, *Aguardando peça* e *Faturamento do mês*.
- **Tabela de Acompanhamento:** Ordens em andamento com badges estilizados de status (*Em bancada*, *Em diagnóstico*, *Aguardando peça*, *Pronto*).
- **Hoje na Loja & Meta Mensal:** Monitoramento de entradas, finalizações, entregas e barra de progresso da meta de faturamento.

### 3. Análises Financeiras & Relatórios
- **Métricas Consolidadas:** Faturamento bruto, custos operacionais, lucro líquido real e ticket médio por atendimento.
- **Composição de Custos:** Distribuição percentual automatizada entre *Peças*, *Fretes* e *Garantias*.
- **Receita por Semana:** Visualizador da evolução semanal do faturamento no mês.
- **Exportação de Dados:** Exportação completa de relatórios financeiros em formato `.csv`.

### 4. Gestão Completa de Ordens de Serviço
- **Busca Rápida e Filtros:** Pesquisa em tempo real por cliente, modelo do aparelho, IMEI ou número da OS.
- **Visualização Detalhada em 3 Abas:** Consulta rápida de dados do cliente/aparelho, checklist de entrada e histórico/linha do tempo.
- **Edição em 3 Etapas:** Atualização ágil de dados gerais, recálculo financeiro e checklist.
- **Exclusão Segura:** Modal de confirmação para evitar perdas acidentais.

### 5. Abertura de Nova OS & Simulador de Custos
- **Cobertura Configurável:** Alternância instantânea entre serviços *Com garantia* ou *Sem garantia*.
- **Vínculo Rápido:** Seleção de clientes e serviços previamente cadastrados com autopreenchimento.
- **Simulador Financeiro Inteligente:** Cálculo automático de valor com desconto, retenção da taxa de maquineta e projeção do lucro líquido na hora.
- **Checklist Interativo:** Avaliação de 12 itens do aparelho no recebimento do dispositivo.
- **Modal de Conclusão:** Emissão e impressão imediata do comprovante logo após o cadastro.

### 6. Controle de Garantias & Retornos
- **Validação de Prazos:** Identificação automática de ordens elegíveis à garantia legal (até 90 dias após a conclusão).
- **Abatimento no Lucro:** Lançamento de custos adicionais com peças de reposição e fretes de garantia, recalculando o lucro líquido real do serviço.

### 7. Central de Cadastros
- Layout em 3 colunas para administração ágil de:
  - **Serviços:** Cadastro de serviços com preços sugeridos de mão de obra.
  - **Fornecedores:** Registro de parceiros de peças com dados de contato.
  - **Clientes:** Base de clientes com WhatsApp, CPF/CNPJ e histórico.

### 8. Configurações & Certidão de Garantia
- **Identidade da Loja:** Configuração de nome, especialidade, CNPJ/CPF, WhatsApp comercial e endereço.
- **Aparência:** Upload de logotipo personalizado e alternância entre temas visuais.
- **Termos Legais Customizáveis:** Editor de termos e condições de garantia que alimenta automaticamente a via impressa do cliente.
- **Comprovante de Entrada / Certidão de Garantia:** Layout profissional com assinaturas do cliente e técnico, adaptado para impressão ou salvamento em PDF.

### 9. Link de acompanhamento para o cliente
- **Andamento sem login:** cada OS tem um link (`/acompanhar/<código>`) em que o cliente vê o status, as datas, o orçamento e a garantia. Não aparecem telefone, CPF, IMEI, senha, custos nem observações internas.
- **Aprovação do orçamento:** o cliente aprova pelo link; a OS registra a data e a forma "Link de acompanhamento".
- **Envio:** em Ordens de serviço › Detalhes (bloco "Acompanhamento online") ou pela variável `{link_acompanhamento}` nas mensagens de WhatsApp. "Gerar link novo" invalida o anterior; o link vence 30 dias depois da entrega.
- **Banco:** migração `20261102090000_link_acompanhamento.sql`.

### 10. Fotos do aparelho
- **Na entrada:** a Nova OS tem o card "Fotos do aparelho" ("Tirar foto" abre a câmera no celular); as fotos sobem logo depois que a OS é criada.
- **Depois:** em Ordens de serviço › Detalhes › "Checklist e fotos" as fotos só são vistas e ampliadas; enviar mais e excluir fica no "Editar OS" (aba "Checklist e fotos"), gravando ao salvar (até 15 por OS).
- **Leves e privadas:** cada foto é reduzida no aparelho (lado maior de 1600 px, ~300 KB) e fica no bucket privado `fotos-os`; só a própria loja vê.
- **Banco:** migração `20261102120000_fotos_os.sql` (cria o bucket e as regras do Storage).

### 11. Estoque de peças
- **Cadastro:** em Cadastros › Estoque de peças, com nome, modelos compatíveis, código, categoria, fornecedor (do cadastro de Fornecedores), estoque mínimo, custo e quantidade inicial.
- **Entrada e ajuste:** "+ Entrada" lança uma compra (quantidade, custo unitário e fornecedor) e recalcula o custo médio ponderado; "Ajustar" grava a contagem real (perda, defeito, inventário). Cada movimento fica no histórico da peça, com data e quem fez.
- **Baixa automática na OS:** na Nova OS e no Editar OS (bloco "Peças do estoque"), as peças escolhidas saem do estoque ao salvar. Tirar uma peça ou diminuir a quantidade devolve a diferença, e excluir a OS devolve tudo. O custo delas (custo médio do dia da baixa) entra no custo da OS e sai do lucro. O campo de custo digitado passa a ser "Outras peças (fora do estoque)".
- **Estoque baixo:** a peça fica marcada quando chega no mínimo definido (mínimo 0 desliga o aviso), e o Painel mostra o alerta com as peças a repor. O saldo pode ficar negativo se a peça for usada antes de a entrada ser lançada; a tela avisa.
- **Permissões:** cadastro, entrada e ajuste exigem "Cadastros"; a baixa na OS exige "Nova ordem" ou "Ordens de serviço". Custos só aparecem para quem tem "Análises e relatórios".
- **Banco:** migração `20261108090000_estoque_pecas.sql`. A quantidade só muda pelas funções do banco, nunca direto na tabela.

### 12. Despesas da loja e resultado do mês
- **Lançamento:** menu Despesas. Cada conta tem descrição, categoria (aluguel, energia, salários, impostos...), valor, vencimento, forma de pagamento e fornecedor. "Repetir" lança a mesma conta nos próximos 2 a 24 meses. Na exclusão, dá para apagar só uma ou ela e as seguintes.
- **Paga ou a pagar:** cada despesa é marcada como paga (com a data) ou fica em aberto. As vencidas aparecem em vermelho, e o Painel avisa quem tem acesso financeiro.
- **Resultado da loja:** a tela mostra, mês a mês, lucro das OS − despesas = resultado da loja, além de quanto falta pagar e para onde foi o dinheiro (por categoria). Em Análises e relatórios, o mesmo resultado aparece no período escolhido e na listagem "Taxas e descontos (fluxo de caixa)".
- **Regra do mês:** a despesa entra no mês do vencimento, paga ou não; a OS entra no mês de abertura (a mesma regra dos relatórios).
- **Permissão:** ver e lançar despesas exige "Análises, relatórios e despesas" (antes "Análises e relatórios"). Exportação em CSV por mês.
- **Banco:** migração `20261108120000_despesas.sql` (requer a do estoque).

### 13. Comissão por técnico
- **Técnico na OS:** campo "Técnico responsável" na Nova OS (quem entra com cargo Técnico já vem escolhido), no Editar OS e nos Detalhes. Usa os funcionários de Cadastros › Funcionários.
- **Regras:** menu Comissões › Regras. Escolha a base (lucro da OS ou valor cobrado) e o percentual de cada técnico e, se quiser, de cada serviço do catálogo. O percentual do serviço vale mais que o do técnico, e lucro negativo não gera comissão.
- **Relatório do mês:** total por técnico com o detalhe de cada OS (base, percentual e comissão) e CSV. Entram as OS com status Entregue no mês da entrega; as entregues sem técnico aparecem listadas para corrigir.
- **Pagamento:** "Lançar como despesa" cria a despesa "Comissão <técnico> (<mês>)" na categoria Comissões, a pagar no último dia do mês, e o resultado da loja já desconta.
- **Permissão:** regras e relatório exigem "Análises, relatórios e despesas".
- **Banco:** migração `20261108150000_comissoes.sql`.

### 14. Assistente de IA
- **Dúvidas sobre o sistema:** Botão **Assistente** no cabeçalho, com um chat que explica telas e fluxos e abre a tela certa.
- **Tarefas de configuração:** Cria e altera formas de pagamento (taxas, parcelamento, taxa por parcela), cria as formas padrão e cadastra ou altera serviços. Antes de gravar, mostra um resumo para o usuário confirmar.
- **Permissões respeitadas:** As ações rodam no navegador com o login e as permissões do funcionário identificado.
- **Privacidade:** Nenhum dado de cliente ou de OS é enviado ao Gemini (no plano gratuito o Google pode usar as conversas).
- **Configuração:** crie uma chave grátis em [Google AI Studio](https://aistudio.google.com/apikey) e publique a função:
  ```bash
  supabase secrets set GEMINI_API_KEY=sua_chave
  supabase functions deploy assistente
  ```
  Opcional: `GEMINI_MODELO` troca o modelo (padrão `gemini-3.6-flash`; reservas em `GEMINI_MODELOS_RESERVA`).

### 15. Aparelhos à venda (estoque e vitrine)
- **Cadastro:** menu **Aparelhos à venda**. Cada anúncio (marca, modelo, armazenamento, cor, lacrado/seminovo, fotos, descrição, acessórios) tem uma ou mais unidades, cada uma com IMEI opcional, bateria (obrigatória no seminovo), custo e fornecedor. Valor para o cliente obrigatório; venda para lojista opcional, com valor próprio. "Mostrar na vitrine" esconde o aparelho sem tirá-lo do estoque.
- **Sem estoque:** o botão da caixa com X no card pausa as unidades disponíveis (ficam guardadas com IMEI, custo e bateria): o aparelho vai para Esgotados, sai das vitrines e não aparece para vender nem para troca. "Voltar ao estoque" reativa. Migração `20261209150000_vitrine_sem_estoque.sql`.
- **Lista do lojista:** clicar no aparelho abre uma janela com fotos, especificações, defeito, acessórios e descrição.
- **Vitrine do cliente:** link fixo por loja (/vitrine/<código>), com busca, filtros, parcelamento, página de cada aparelho e link individual. O aparelho sai da lista quando acabam as unidades; o link individual passa a mostrar "Vendido". Continua no ar com a assinatura vencida.
- **Vitrine do lojista:** link de 24 horas (/lojista/<código>) com a lista enxuta e o valor de lojista; dá para marcar vários e mandar uma mensagem só. Sai do ar com a assinatura vencida.
- **WhatsApp e parcelamento:** Configurações › Vitrine de aparelhos (número próprio ou o da loja; parcelas sem juros e taxa da maquininha repassada acima disso). Lá também fica a transferência de aparelhos entre lojas.
- **Segurança:** IMEI, custo, fornecedor e observação interna nunca saem nas páginas públicas. Custo só para quem tem acesso financeiro. Permissão nova "Aparelhos à venda: estoque e vitrine" (gerente tem por padrão).
- **Banco:** migração `20261208090000_vitrine_aparelhos.sql` (cria o bucket público "fotos-vitrine").

### 16. Lojas conectadas ou separadas
- **Ao cadastrar uma loja** (Cadastros › Lojas) o sistema pergunta se ela vai ser conectada com uma loja existente. **Conectadas** dividem o mesmo caixa; **separadas** têm caixa próprio. Dá para conectar ou desconectar depois, editando a loja: os lançamentos dela vão junto para o novo caixa.
- **Por caixa:** Relatórios, Painel, meta do mês, despesas, comissões, numeração das OS e estoque de peças. **Da conta toda:** clientes, serviços, fornecedores, formas de pagamento, maquininhas e configurações.
- **Loja ativa:** escolhida no topo do sistema (quando há mais de uma loja). OS, despesas e peças novas entram nela; o funcionário começa na loja dele. Dono e administradores escolhem o caixa em Painel e Relatórios, inclusive todos somados.
- **Lojas que já existiam** começam todas conectadas; OS, despesas e peças antigas ficam com a loja principal. Com uma loja só, nada muda.
- **Dados de cada loja:** a loja principal usa Configurações; as outras têm dados próprios: nome, CNPJ, telefone, e-mail, endereço, subtítulo, inscrição, Instagram, logo (ao cadastrar, o sistema pergunta se mantém a logo da principal), link de avaliação do Google, WhatsApp da vitrine, mensagens de WhatsApp e termos de garantia. Com uma loja dessas ativa no topo, Configurações edita os dados dela; PIX, horário, taxas, prazos e o resto valem para todas as lojas. Documentos, mensagens e a vitrine pública saem com os dados da loja do registro.
- **Banco:** migrações `20261208120000_lojas_conectadas.sql` e `20261209090000_lojas_dados_proprios.sql`.

### 17. Venda de aparelhos
- **Vender:** Aparelhos à venda › **Nova venda** (ou **Vender** no card). Uma venda tem um ou mais aparelhos das lojas do caixa da loja ativa, um cliente (busca ou cadastro rápido), desconto, aparelho na troca, brindes e custos extras, pagamento dividido em até 4 formas (com as taxas da maquininha ou do cadastro) e o vendedor (padrão: quem está usando o sistema).
- **Cliente lojista:** marcado em Cadastros › Clientes. Na venda já vêm o valor de lojista e a garantia de lojista; dá para mudar.
- **Garantia e documento:** prazos padrão em Configurações › Vitrine de aparelhos (seminovo cliente/lojista; lacrado com garantia do fabricante ou da loja) e termos próprios. Cada venda imprime **termo de garantia** (a loja responde) ou **recibo** (sem garantia da loja), com IMEI de cada aparelho.
- **Troca:** o aparelho recebido entra no estoque escondido da vitrine, marcado **Revisar**, com custo e preço iguais ao valor abatido. Se a troca vale mais que a venda, a loja paga a diferença ao cliente.
- **Data passada e cancelamento:** só administrador ou com a liberação de um administrador. A venda com data passada conta no mês dessa data e a garantia começa nela; fica registrado quem lançou e quando. Cancelar devolve os aparelhos ao estoque e tira o valor do caixa.
- **Editar venda:** mesma regra do cancelamento (administrador ou liberação). A janela da venda abre preenchida e permite mudar tudo, inclusive aparelhos e troca: aparelho que sai volta ao estoque, aparelho da troca que sai volta ao cliente (se ainda não foi vendido). Fica registrado quem editou por último. Se a comissão do mês já foi lançada como despesa, aparece um aviso para ajustar a despesa.
- **Taxa repassada:** em cada pagamento com taxa dá para marcar que o cliente paga a taxa da maquininha; a loja recebe o valor cheio e a taxa não sai do lucro.
- **Números:** a aba **Vendas** lista, filtra, reimprime, cancela e exporta CSV. As vendas entram na meta e no financeiro do Painel (não nos indicadores de ordens), em Relatórios (filtro de origem: OS, aparelhos ou os dois) e em Comissões › Regras › Venda de aparelhos (base lucro ou valor, % por vendedor).
- **Banco:** migração `20261208150000_vitrine_vendas.sql`.

### 18. Retorno em garantia de aparelho vendido
- **Onde:** Aparelhos à venda › **Retornos em garantia** (ou "Abrir retorno em garantia" no aparelho, dentro do detalhe da venda). Numeração R0001 por conta. Só abre dentro da garantia da loja; garantia do fabricante conta como 90 dias (garantia legal). Imprime comprovante de **entrada** e de **saída**.
- **Desfechos:** conserto (cliente aguarda: em conserto › pronto › entregue), **troca por outro aparelho** do estoque (garantia nova a partir da troca; cliente paga ou recebe a diferença, com forma de pagamento) ou **devolução do dinheiro** (só administrador ou com liberação). O aparelho levado na troca também pode voltar em garantia.
- **Destino do aparelho que ficou com a loja:** volta ao estoque, **vitrine com defeito** (anúncio novo, preço menor, defeito na vitrine e no termo da próxima venda) ou **repasse** (só na vitrine do lojista, categoria Repasse). O defeito e o repasse também podem ser marcados à mão no cadastro do aparelho.
- **Financeiro:** custos (peça, mão de obra, terceiro; podem ficar pendentes) e o dinheiro da troca/devolução entram no mês em que acontecem, como ajuste da venda: Relatórios, Painel, meta e comissão do vendedor. Não contam como venda nem atendimento. Venda com retorno não pode ser editada nem cancelada.
- **Banco:** migração `20261209120000_vitrine_retornos.sql`.

---

## 🗄️ Estrutura do Banco de Dados (Supabase / PostgreSQL)

O sistema opera com o **Row Level Security (RLS)** ativo em todas as tabelas, validando o `auth.uid()` em cada operação:

| Tabela | Descrição | Isolamento RLS |
| :--- | :--- | :--- |
| `ordens_servico` | Ordens de serviço, valores, status, custos e JSON de garantia/checklist | `user_id = auth.uid()` |
| `clientes` | Base de clientes vinculados à assistência | `user_id = auth.uid()` |
| `aparelhos_cliente` | Dispositivos dos clientes (modelo, IMEI, senha de desbloqueio) | `user_id = auth.uid()` |
| `cad_servicos` | Catálogo de serviços e preços sugeridos | `user_id = auth.uid()` |
| `cad_fornecedores` | Cadastro de fornecedores de componentes e peças | `user_id = auth.uid()` |
| `despesas` | Despesas da loja (aluguel, salários, contas) | `user_id = conta_atual()` e permissão "Análises e relatórios" |
| `estoque_pecas` / `estoque_movimentos` / `os_pecas` | Estoque de peças, histórico de movimentos e peças usadas em cada OS | Leitura pelas views `*_lista` da loja; gravação só pelas funções do banco |

---

## 📁 Estrutura de Pastas

```text
BancadaOS/
├── supabase/
│   ├── migrations/             # Banco: tabelas, regras de acesso (RLS) e funções (rodar em ordem)
│   ├── functions/              # Edge Functions: cakto-webhook, login-funcionario e assistente
│   └── templates/              # Modelos dos e-mails de código de verificação
└── frontend/
    ├── public/
    │   └── marca-bancadaos.svg # Símbolo da marca (ícones do app: icone-*.png)
    ├── src/
    │   ├── components/
    │   │   ├── CertidaoGarantia.tsx  # Documento para impressão/PDF
    │   │   ├── Layout.tsx            # Sidebar BancadaOS e cabeçalho da oficina
    │   │   └── StatusBadge.tsx       # Badges de status da bancada
    │   ├── pages/
    │   │   ├── Auth.tsx              # Login, cadastro e códigos de verificação
    │   │   ├── Dashboard.tsx         # Painel operacional principal
    │   │   ├── Relatorios.tsx        # Análises financeiras e gráficos
    │   │   ├── HistoricoServicos.tsx # Listagem e modais de OS
    │   │   ├── NovaOS.tsx            # Abertura de ordens com simulador
    │   │   ├── Garantiaretorno.tsx   # Gestão de retornos e prejuízos
    │   │   ├── cadastros/            # Clientes, serviços, fornecedores, lojas, funcionários e pagamentos
    │   │   └── Configuracoes.tsx     # Dados da loja, logo e termos legais
    │   ├── services/
    │   │   ├── api.ts                # Camada de serviços e regras de negócio
    │   │   ├── paginacao.ts          # Busca paginada (o Supabase limita 1.000 linhas por consulta)
    │   │   └── supabaseClient.ts     # Instância do cliente Supabase
    │   ├── types/
    │   │   └── index.ts              # Tipagens TypeScript do sistema
    │   ├── App.tsx                   # Guarda de autenticação e controle de abas
    │   ├── index.css                 # Estilos globais e fontes
    │   └── main.tsx
    ├── index.html
    └── package.json
