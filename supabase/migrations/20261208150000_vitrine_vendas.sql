-- =====================================================================
-- Aparelhos à venda: venda, troca, cancelamento e comissão de vendedor (fase 2)
--
-- Requer 20261208090000_vitrine_aparelhos.sql e 20261208120000_lojas_conectadas.sql (e as anteriores:
-- conta_atual(), operador_pode(), operador_e_admin(), pode_ver_custos(), assinatura_ativa(),
-- nome_operador_atual()). Pode ser executada de novo sem perder dados.
--
--   vitrine_vendas         a venda: cliente, loja, data, desconto, pagamentos, custos e lucro
--   vitrine_venda_itens    cada unidade vendida (com os dados do aparelho e a garantia na data da venda)
--   vitrine_venda_trocas   aparelhos recebidos como parte do pagamento (entram no estoque escondidos)
--
-- Gravar: registrar_venda_vitrine(), editar_venda_vitrine() e cancelar_venda_vitrine(). Ler: vitrine_vendas_lista,
-- vitrine_venda_itens_lista e vitrine_venda_trocas_lista (custo e lucro vazios para quem não tem
-- acesso financeiro).
--
-- Regras:
--   * venda com data passada, edição e cancelamento: só administrador (ou com a liberação de um administrador);
--     data futura nunca. A venda conta no mês da data escolhida; criado_em/criado_por guardam quem lançou.
--   * a venda entra no caixa da loja informada (lojas conectadas dividem o caixa). As unidades vendidas
--     precisam ser de uma loja do mesmo caixa.
--   * troca: o aparelho recebido entra escondido da vitrine, com custo e preço iguais ao valor abatido e
--     a marca "revisar". Se a troca vale mais que a venda, a loja paga a diferença ao cliente.
--   * cancelamento: as unidades vendidas voltam a ficar disponíveis e os aparelhos da troca saem do
--     estoque (se ainda não foram vendidos). A venda cancelada sai do caixa e dos relatórios.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cliente lojista (Cadastros › Clientes)
-- ---------------------------------------------------------------------
alter table public.clientes add column if not exists lojista boolean not null default false;

-- ---------------------------------------------------------------------
-- 2. Anúncio "revisar" (aparelho recebido na troca) e IMEI de aparelho vendido que volta na troca
-- ---------------------------------------------------------------------
alter table public.vitrine_anuncios add column if not exists revisar boolean not null default false;

-- Sai do "revisar" quando o anúncio é editado ou mostrado na vitrine
create or replace function public.tg_vitrine_anuncio_revisado()
returns trigger
language plpgsql
as $$
begin
  if old.revisar and new.revisar is not distinct from old.revisar and (
       (new.visivel and not old.visivel)
    or (new.marca, new.modelo, new.armazenamento, new.cor, new.condicao, new.descricao, new.acessorios,
        new.observacao_interna, new.valor_cliente, new.venda_lojista, new.valor_lojista)
       is distinct from
       (old.marca, old.modelo, old.armazenamento, old.cor, old.condicao, old.descricao, old.acessorios,
        old.observacao_interna, old.valor_cliente, old.venda_lojista, old.valor_lojista)) then
    new.revisar := false;
  end if;
  return new;
end;
$$;
drop trigger if exists vitrine_anuncios_revisado on public.vitrine_anuncios;
create trigger vitrine_anuncios_revisado before update on public.vitrine_anuncios
  for each row execute function public.tg_vitrine_anuncio_revisado();

-- O IMEI só não pode repetir entre os aparelhos em estoque: um aparelho vendido pode voltar numa troca
drop index if exists public.vitrine_unidades_imei_unico;
create unique index if not exists vitrine_unidades_imei_estoque
  on public.vitrine_unidades (user_id, imei) where imei is not null and status <> 'VENDIDO';

-- Lista de anúncios com a marca "revisar" (mesma visão da fase 1 + a coluna nova)
drop view if exists public.vitrine_anuncios_lista;
create view public.vitrine_anuncios_lista with (security_barrier = true) as
  select a.id_anuncio, a.id_loja, l.nome as loja_nome,
         a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.descricao, a.acessorios, a.observacao_interna,
         a.valor_cliente, a.venda_lojista, a.valor_lojista, a.visivel, a.criado_em, a.atualizado_em,
         coalesce(u.disponiveis, 0) as disponiveis,
         coalesce(u.vendidas, 0)    as vendidas,
         coalesce(u.em_garantia, 0) as em_garantia,
         u.bateria_min, u.bateria_max,
         case when public.pode_ver_custos() then u.custo_disponiveis end as custo_disponiveis,
         a.revisar
    from public.vitrine_anuncios a
    left join public.lojas l on l.id_loja = a.id_loja
    left join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL') as disponiveis,
             count(*) filter (where x.status = 'VENDIDO')    as vendidas,
             count(*) filter (where x.status = 'GARANTIA')   as em_garantia,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max,
             sum(x.custo) filter (where x.status = 'DISPONIVEL')   as custo_disponiveis
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u on true
   where a.user_id = public.conta_atual();
revoke all on public.vitrine_anuncios_lista from anon;
grant select on public.vitrine_anuncios_lista to authenticated;

-- ---------------------------------------------------------------------
-- 3. Tabelas da venda
-- ---------------------------------------------------------------------
create table if not exists public.vitrine_vendas (
  id_venda           uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  numero             integer not null,
  id_loja            uuid references public.lojas (id_loja) on delete set null,
  id_cliente         text,
  cliente_nome       text not null,
  cliente_whatsapp   text,
  cliente_documento  text,
  lojista            boolean not null default false,
  id_vendedor        uuid,
  vendedor_nome      text,
  data_venda         date not null,
  retroativa         boolean not null default false,
  subtotal           numeric(12, 2) not null,
  desconto           numeric(12, 2) not null default 0,
  valor_venda        numeric(12, 2) not null, -- subtotal − desconto (o que entra no faturamento)
  valor_troca        numeric(12, 2) not null default 0,
  diferenca_cliente  numeric(12, 2) not null default 0, -- troca maior que a venda: a loja paga ao cliente
  forma_diferenca    text,
  pagamentos         jsonb not null default '[]'::jsonb,
  forma_pagamento    text,
  valor_taxas        numeric(12, 2) not null default 0,
  valor_liquido      numeric(12, 2) not null,
  custo_aparelhos    numeric(12, 2) not null default 0,
  custos_extras      jsonb not null default '[]'::jsonb, -- brindes e custos extras [{descricao, valor}]
  valor_custos_extras numeric(12, 2) not null default 0,
  documento          text not null default 'GARANTIA' check (documento in ('GARANTIA', 'RECIBO')),
  observacoes        text,
  status             text not null default 'CONCLUIDA' check (status in ('CONCLUIDA', 'CANCELADA')),
  criado_em          timestamptz not null default now(),
  criado_por         text,
  cancelada_em       timestamptz,
  cancelada_por      text,
  motivo_cancelamento text,
  unique (user_id, numero)
);
-- Edição da venda (quem editou por último e quantas vezes)
alter table public.vitrine_vendas add column if not exists editada_em timestamptz;
alter table public.vitrine_vendas add column if not exists editada_por text;
alter table public.vitrine_vendas add column if not exists edicoes integer not null default 0;

create index if not exists vitrine_vendas_por_data on public.vitrine_vendas (user_id, data_venda desc);
create index if not exists vitrine_vendas_por_loja on public.vitrine_vendas (id_loja);

create table if not exists public.vitrine_venda_itens (
  id_item             uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  id_venda            uuid not null references public.vitrine_vendas (id_venda) on delete cascade,
  id_unidade          uuid references public.vitrine_unidades (id_unidade) on delete set null,
  id_anuncio          uuid references public.vitrine_anuncios (id_anuncio) on delete set null,
  marca               text,
  modelo              text not null,
  armazenamento       text,
  cor                 text,
  condicao            text not null,
  imei                text,
  bateria             smallint,
  valor               numeric(12, 2) not null check (valor > 0),
  custo               numeric(12, 2) not null default 0,
  garantia_dias       integer not null default 0 check (garantia_dias between 0 and 3650),
  garantia_fabricante boolean not null default false,
  garantia_ate        date
);
create index if not exists vitrine_venda_itens_por_venda on public.vitrine_venda_itens (id_venda);
create index if not exists vitrine_venda_itens_por_unidade on public.vitrine_venda_itens (id_unidade);

create table if not exists public.vitrine_venda_trocas (
  id_troca      uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  id_venda      uuid not null references public.vitrine_vendas (id_venda) on delete cascade,
  id_unidade    uuid references public.vitrine_unidades (id_unidade) on delete set null,
  id_anuncio    uuid references public.vitrine_anuncios (id_anuncio) on delete set null,
  marca         text,
  modelo        text not null,
  armazenamento text,
  cor           text,
  condicao      text not null,
  imei          text,
  bateria       smallint,
  valor_abatido numeric(12, 2) not null check (valor_abatido > 0)
);
create index if not exists vitrine_venda_trocas_por_venda on public.vitrine_venda_trocas (id_venda);

create table if not exists public.contador_vendas_vitrine (
  user_id uuid primary key references auth.users (id) on delete cascade,
  ultimo  integer not null default 0
);

alter table public.vitrine_vendas enable row level security;
alter table public.vitrine_venda_itens enable row level security;
alter table public.vitrine_venda_trocas enable row level security;
alter table public.contador_vendas_vitrine enable row level security;
revoke all on public.vitrine_vendas from anon, authenticated;
revoke all on public.vitrine_venda_itens from anon, authenticated;
revoke all on public.vitrine_venda_trocas from anon, authenticated;
revoke all on public.contador_vendas_vitrine from anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Comissão de vendedor (Comissões › Regras › Venda de aparelhos)
-- ---------------------------------------------------------------------
alter table public.comissao_config add column if not exists venda_base text not null default 'LUCRO';
alter table public.comissao_config add column if not exists por_vendedor jsonb not null default '{}'::jsonb;
alter table public.comissao_config drop constraint if exists comissao_venda_base_valida;
alter table public.comissao_config add constraint comissao_venda_base_valida check (venda_base in ('VALOR', 'LUCRO'));
alter table public.comissao_config drop constraint if exists comissao_por_vendedor_valido;
alter table public.comissao_config add constraint comissao_por_vendedor_valido
  check (jsonb_typeof(por_vendedor) = 'object' and public.percentuais_validos(por_vendedor));

-- ---------------------------------------------------------------------
-- 5. Leitura (Aparelhos à venda, Relatórios, Painel e Comissões). Custo e lucro só com acesso financeiro.
-- ---------------------------------------------------------------------
create or replace function public.pode_ver_vendas_vitrine()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.operador_pode('tela_aparelhos') or public.operador_pode('tela_relatorios') or public.operador_pode('tela_painel')
$$;
revoke all on function public.pode_ver_vendas_vitrine() from public, anon;
grant execute on function public.pode_ver_vendas_vitrine() to authenticated;

drop view if exists public.vitrine_vendas_lista;
create view public.vitrine_vendas_lista with (security_barrier = true) as
  select v.id_venda, v.numero, v.id_loja, l.nome as loja_nome, v.id_cliente, v.cliente_nome, v.cliente_whatsapp,
         v.cliente_documento, v.lojista, v.id_vendedor, v.vendedor_nome, v.data_venda, v.retroativa,
         v.subtotal, v.desconto, v.valor_venda, v.valor_troca, v.diferenca_cliente, v.forma_diferenca,
         v.pagamentos, v.forma_pagamento, v.valor_taxas, v.valor_liquido,
         case when public.pode_ver_custos() then v.custo_aparelhos end as custo_aparelhos,
         case when public.pode_ver_custos() then v.custos_extras else '[]'::jsonb end as custos_extras,
         case when public.pode_ver_custos() then v.valor_custos_extras end as valor_custos_extras,
         v.documento, v.observacoes, v.status, v.criado_em, v.criado_por,
         v.cancelada_em, v.cancelada_por, v.motivo_cancelamento, v.editada_em, v.editada_por, v.edicoes
    from public.vitrine_vendas v
    left join public.lojas l on l.id_loja = v.id_loja
   where v.user_id = public.conta_atual() and public.pode_ver_vendas_vitrine();

drop view if exists public.vitrine_venda_itens_lista;
create view public.vitrine_venda_itens_lista with (security_barrier = true) as
  select i.id_item, i.id_venda, i.id_unidade, i.id_anuncio, i.marca, i.modelo, i.armazenamento, i.cor, i.condicao,
         i.imei, i.bateria, i.valor,
         case when public.pode_ver_custos() then i.custo end as custo,
         i.garantia_dias, i.garantia_fabricante, i.garantia_ate
    from public.vitrine_venda_itens i
   where i.user_id = public.conta_atual() and public.pode_ver_vendas_vitrine();

drop view if exists public.vitrine_venda_trocas_lista;
create view public.vitrine_venda_trocas_lista with (security_barrier = true) as
  select t.id_troca, t.id_venda, t.id_unidade, t.id_anuncio, t.marca, t.modelo, t.armazenamento, t.cor, t.condicao,
         t.imei, t.bateria, t.valor_abatido
    from public.vitrine_venda_trocas t
   where t.user_id = public.conta_atual() and public.pode_ver_vendas_vitrine();

revoke all on public.vitrine_vendas_lista from anon;
revoke all on public.vitrine_venda_itens_lista from anon;
revoke all on public.vitrine_venda_trocas_lista from anon;
grant select on public.vitrine_vendas_lista to authenticated;
grant select on public.vitrine_venda_itens_lista to authenticated;
grant select on public.vitrine_venda_trocas_lista to authenticated;

-- ---------------------------------------------------------------------
-- 6. Registrar a venda
-- ---------------------------------------------------------------------
-- Valor em reais (texto ou número) com 2 casas; null se vazio
create or replace function public.valor_reais(p jsonb)
returns numeric
language plpgsql
immutable
as $$
begin
  if p is null or p = 'null'::jsonb or btrim(p #>> '{}') = '' then
    return null;
  end if;
  return round((p #>> '{}')::numeric, 2);
exception when others then
  raise exception 'Valor inválido: %', p #>> '{}';
end;
$$;

-- Itens, desconto, brindes, troca e pagamentos de uma venda (usada ao registrar e ao editar).
-- A venda já existe em vitrine_vendas (número, cliente, loja e data). Os itens antigos já foram desfeitos.
-- p_itens:  [{id_unidade, valor, garantia_dias, garantia_fabricante}]
-- p_trocas: [{id_troca?, marca, modelo, armazenamento, cor, condicao, imei, bateria, valor_abatido}]
--           com id_troca: troca já registrada nesta venda (ajusta os dados); trocas da venda que não vierem saem do estoque.
-- Devolve os caminhos das fotos dos anúncios da troca que saíram do estoque (o sistema apaga os arquivos).
create or replace function public.aplicar_venda_vitrine(p_id uuid, p_dados jsonb, p_itens jsonb, p_trocas jsonb)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta     uuid := public.conta_atual();
  v_cab       record;
  v_caixa     uuid;
  v_subtotal  numeric := 0;
  v_desconto  numeric;
  v_venda     numeric;
  v_troca     numeric := 0;
  v_receber   numeric;
  v_pagos     numeric := 0;
  v_taxas     numeric := 0;
  v_custo     numeric := 0;
  v_extras    numeric := 0;
  v_pags      jsonb := '[]'::jsonb;
  v_extras_j  jsonb := '[]'::jsonb;
  v_formas    text[] := '{}';
  v_forma_dif text;
  v_fotos     text[] := '{}';
  it          jsonb;
  u           record;
  t           record;
  v_valor     numeric;
  v_dias      integer;
  v_fab       boolean;
  v_imei      text;
  v_bat       integer;
  v_cond      text;
  v_marca     text;
  v_modelo    text;
  v_arm       text;
  v_cor       text;
  v_anuncio   uuid;
  v_unid      uuid;
  v_id_troca  uuid;
  v_vistas    uuid[] := '{}';
  v_mantidas  uuid[] := '{}';
begin
  select v.numero, v.cliente_nome, v.id_loja, v.data_venda into v_cab
    from public.vitrine_vendas v where v.id_venda = p_id and v.user_id = v_conta;
  if not found then
    raise exception 'Venda não encontrada.';
  end if;
  if v_cab.id_loja is not null then
    select l.id_caixa into v_caixa from public.lojas l where l.id_loja = v_cab.id_loja;
  end if;

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um aparelho para vender.';
  end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'No máximo 50 aparelhos por venda.';
  end if;
  if p_trocas is null or jsonb_typeof(p_trocas) <> 'array' then
    p_trocas := '[]'::jsonb;
  end if;
  if jsonb_array_length(p_trocas) > 10 then
    raise exception 'No máximo 10 aparelhos na troca.';
  end if;

  -- Itens: unidades disponíveis de uma loja do mesmo caixa
  for it in select value from jsonb_array_elements(p_itens) loop
    select x.id_unidade, x.id_anuncio, x.imei, x.bateria, x.custo, x.status,
           a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.id_loja, la.id_caixa as caixa_anuncio
      into u
      from public.vitrine_unidades x
      join public.vitrine_anuncios a on a.id_anuncio = x.id_anuncio
      left join public.lojas la on la.id_loja = a.id_loja
     where x.id_unidade = nullif(it ->> 'id_unidade', '')::uuid and x.user_id = v_conta
       for update of x;
    if not found then
      raise exception 'Aparelho não encontrado no estoque.';
    end if;
    if u.status <> 'DISPONIVEL' or u.id_unidade = any(v_vistas) then
      raise exception 'O aparelho % não está mais disponível. Recarregue a tela.', u.modelo;
    end if;
    if v_caixa is not null and u.caixa_anuncio is not null and u.caixa_anuncio <> v_caixa then
      raise exception 'O aparelho % é de uma loja com caixa separado. Troque a loja no topo ou transfira o aparelho.', u.modelo;
    end if;
    v_vistas := v_vistas || u.id_unidade;

    v_valor := public.valor_reais(it -> 'valor');
    if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
      raise exception 'Informe o valor de venda de cada aparelho.';
    end if;
    begin
      v_dias := coalesce(nullif(it ->> 'garantia_dias', '')::integer, 0);
      v_fab := coalesce((it ->> 'garantia_fabricante')::boolean, false);
    exception when others then
      raise exception 'Garantia inválida.';
    end;
    if v_dias < 0 or v_dias > 3650 then
      raise exception 'Garantia inválida (de 0 a 3650 dias).';
    end if;

    insert into public.vitrine_venda_itens
      (user_id, id_venda, id_unidade, id_anuncio, marca, modelo, armazenamento, cor, condicao, imei, bateria, valor, custo,
       garantia_dias, garantia_fabricante, garantia_ate)
    values
      (v_conta, p_id, u.id_unidade, u.id_anuncio, u.marca, u.modelo, u.armazenamento, u.cor, u.condicao, u.imei, u.bateria,
       v_valor, u.custo, v_dias, v_fab, case when v_dias > 0 then v_cab.data_venda + v_dias end);

    update public.vitrine_unidades set status = 'VENDIDO', atualizado_em = now() where id_unidade = u.id_unidade;
    v_subtotal := v_subtotal + v_valor;
    v_custo := v_custo + u.custo;
  end loop;

  v_desconto := coalesce(public.valor_reais(p_dados -> 'desconto'), 0);
  if v_desconto < 0 or v_desconto >= v_subtotal then
    raise exception 'O desconto precisa ser menor que o valor dos aparelhos.';
  end if;
  v_venda := v_subtotal - v_desconto;

  -- Brindes e custos extras (só o valor digitado)
  if jsonb_typeof(p_dados -> 'custos_extras') = 'array' then
    if jsonb_array_length(p_dados -> 'custos_extras') > 20 then
      raise exception 'No máximo 20 brindes ou custos extras.';
    end if;
    for it in select value from jsonb_array_elements(p_dados -> 'custos_extras') loop
      v_valor := public.valor_reais(it -> 'valor');
      if coalesce(length(btrim(it ->> 'descricao')), 0) not between 1 and 80 or v_valor is null or v_valor <= 0 or v_valor > 999999 then
        raise exception 'Informe a descrição e o valor de cada brinde ou custo extra.';
      end if;
      v_extras := v_extras + v_valor;
      v_extras_j := v_extras_j || jsonb_build_object('descricao', btrim(it ->> 'descricao'), 'valor', v_valor);
    end loop;
  end if;

  -- Trocas já registradas que saíram da venda: o aparelho volta para o cliente (só se ainda estiver no estoque)
  for it in select value from jsonb_array_elements(p_trocas) loop
    if nullif(it ->> 'id_troca', '') is not null then
      v_mantidas := v_mantidas || (it ->> 'id_troca')::uuid;
    end if;
  end loop;
  for t in
    select tr.id_troca, tr.id_unidade, tr.id_anuncio, tr.modelo, x.status
      from public.vitrine_venda_trocas tr
      left join public.vitrine_unidades x on x.id_unidade = tr.id_unidade
     where tr.id_venda = p_id and not (tr.id_troca = any(v_mantidas))
  loop
    if t.status is not null and t.status <> 'DISPONIVEL' then
      raise exception 'O aparelho % recebido na troca já foi vendido ou está em garantia: não dá para tirar da venda.', t.modelo;
    end if;
    if t.id_unidade is not null then
      delete from public.vitrine_unidades where id_unidade = t.id_unidade and user_id = v_conta;
    end if;
    if t.id_anuncio is not null and not exists (select 1 from public.vitrine_unidades x where x.id_anuncio = t.id_anuncio) then
      v_fotos := v_fotos || coalesce((select array_agg(f.caminho) from public.vitrine_fotos f where f.id_anuncio = t.id_anuncio), '{}');
      delete from public.vitrine_anuncios where id_anuncio = t.id_anuncio and user_id = v_conta;
    end if;
    delete from public.vitrine_venda_trocas where id_troca = t.id_troca;
  end loop;

  -- Troca: entra no estoque escondida, com custo e preço iguais ao valor abatido
  for it in select value from jsonb_array_elements(p_trocas) loop
    v_valor := public.valor_reais(it -> 'valor_abatido');
    v_cond := upper(coalesce(it ->> 'condicao', ''));
    v_marca := left(nullif(btrim(it ->> 'marca'), ''), 60);
    v_modelo := btrim(coalesce(it ->> 'modelo', ''));
    v_arm := left(nullif(btrim(it ->> 'armazenamento'), ''), 30);
    v_cor := left(nullif(btrim(it ->> 'cor'), ''), 40);
    if length(v_modelo) not between 2 and 120 then
      raise exception 'Informe o modelo do aparelho recebido na troca.';
    end if;
    if v_cond not in ('LACRADO', 'SEMINOVO') then
      raise exception 'Informe a condição do aparelho recebido na troca.';
    end if;
    if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
      raise exception 'Informe o valor abatido do aparelho recebido na troca.';
    end if;
    v_imei := nullif(upper(regexp_replace(coalesce(it ->> 'imei', ''), '[^A-Za-z0-9]', '', 'g')), '');
    if v_imei is not null and v_imei !~ '^[A-Z0-9]{5,30}$' then
      raise exception 'IMEI/serial inválido no aparelho da troca: %', v_imei;
    end if;
    begin
      v_bat := nullif(it ->> 'bateria', '')::numeric::integer;
    exception when others then
      raise exception 'Bateria inválida no aparelho da troca.';
    end;
    if v_cond = 'SEMINOVO' and (v_bat is null or v_bat < 1 or v_bat > 100) then
      raise exception 'Informe a saúde da bateria (de 1 a 100%%) do aparelho seminovo recebido na troca.';
    end if;
    if v_cond = 'LACRADO' then
      v_bat := null;
    end if;

    v_id_troca := nullif(it ->> 'id_troca', '')::uuid;
    if v_id_troca is not null then
      -- Troca já registrada: ajusta os dados (o aparelho precisa estar no estoque para mudar)
      select tr.*, x.status as status_unidade, a.revisar as anuncio_revisar into t
        from public.vitrine_venda_trocas tr
        left join public.vitrine_unidades x on x.id_unidade = tr.id_unidade
        left join public.vitrine_anuncios a on a.id_anuncio = tr.id_anuncio
       where tr.id_troca = v_id_troca and tr.id_venda = p_id;
      if not found then
        raise exception 'Aparelho da troca não encontrado nesta venda.';
      end if;
      if (t.marca, t.modelo, t.armazenamento, t.cor, t.condicao, t.imei, t.bateria, t.valor_abatido)
         is distinct from (v_marca, v_modelo, v_arm, v_cor, v_cond, v_imei, v_bat, v_valor) then
        if t.status_unidade is not null and t.status_unidade <> 'DISPONIVEL' then
          raise exception 'O aparelho % recebido na troca já foi vendido ou está em garantia: os dados dele não podem mudar.', t.modelo;
        end if;
        if t.id_unidade is not null then
          begin
            update public.vitrine_unidades
               set imei = v_imei, bateria = v_bat, custo = v_valor, atualizado_em = now()
             where id_unidade = t.id_unidade;
          exception when unique_violation then
            raise exception 'O IMEI/serial % do aparelho da troca já está no estoque.', v_imei;
          end;
        end if;
        if t.id_anuncio is not null then
          update public.vitrine_anuncios
             set marca = v_marca, modelo = v_modelo, armazenamento = v_arm, cor = v_cor, condicao = v_cond,
                 valor_cliente = case when t.anuncio_revisar then v_valor else valor_cliente end
           where id_anuncio = t.id_anuncio;
          -- A edição do anúncio tira o "revisar"; o aparelho da troca continua para revisar
          if t.anuncio_revisar then
            update public.vitrine_anuncios set revisar = true where id_anuncio = t.id_anuncio;
          end if;
        end if;
        update public.vitrine_venda_trocas
           set marca = v_marca, modelo = v_modelo, armazenamento = v_arm, cor = v_cor, condicao = v_cond,
               imei = v_imei, bateria = v_bat, valor_abatido = v_valor
         where id_troca = v_id_troca;
      end if;
    else
      insert into public.vitrine_anuncios
        (user_id, id_loja, marca, modelo, armazenamento, cor, condicao, observacao_interna, valor_cliente, visivel, revisar)
      values
        (v_conta, v_cab.id_loja, v_marca, v_modelo, v_arm, v_cor, v_cond,
         format('Recebido na troca da venda nº %s (%s). Revise preço, fotos e dados antes de mostrar na vitrine.', v_cab.numero, v_cab.cliente_nome),
         v_valor, false, true)
      returning id_anuncio into v_anuncio;
      begin
        insert into public.vitrine_unidades (user_id, id_anuncio, imei, bateria, custo, observacao)
        values (v_conta, v_anuncio, v_imei, v_bat, v_valor, format('Troca da venda nº %s', v_cab.numero))
        returning id_unidade into v_unid;
      exception when unique_violation then
        raise exception 'O IMEI/serial % do aparelho da troca já está no estoque.', v_imei;
      end;
      insert into public.vitrine_venda_trocas
        (user_id, id_venda, id_unidade, id_anuncio, marca, modelo, armazenamento, cor, condicao, imei, bateria, valor_abatido)
      values
        (v_conta, p_id, v_unid, v_anuncio, v_marca, v_modelo, v_arm, v_cor, v_cond, v_imei, v_bat, v_valor);
    end if;
    v_troca := v_troca + v_valor;
  end loop;

  -- Pagamento do que sobra depois da troca (ou a diferença que a loja paga ao cliente)
  v_receber := v_venda - v_troca;
  if jsonb_typeof(p_dados -> 'pagamentos') = 'array' then
    if jsonb_array_length(p_dados -> 'pagamentos') > 4 then
      raise exception 'No máximo 4 formas de pagamento.';
    end if;
    for it in select value from jsonb_array_elements(p_dados -> 'pagamentos') loop
      v_valor := public.valor_reais(it -> 'valor');
      if v_valor is null or v_valor <= 0 then
        continue;
      end if;
      if coalesce(length(btrim(it ->> 'forma')), 0) not between 1 and 50 then
        raise exception 'Informe a forma de cada pagamento.';
      end if;
      declare
        v_tx  numeric := coalesce(public.valor_reais(it -> 'valor_taxa'), 0);
        v_par integer := coalesce(nullif(it ->> 'parcelas', '')::integer, 1);
        v_pct numeric := coalesce(public.valor_reais(it -> 'taxa_percentual'), 0);
        v_rep numeric := coalesce(public.valor_reais(it -> 'taxa_repassada'), 0);
      begin
        if v_tx < 0 or v_tx > v_valor or v_par < 1 or v_par > 24 or v_pct < 0 or v_pct > 100
           or v_rep < 0 or v_rep > v_valor or (v_rep > 0 and v_tx > 0) then
          raise exception 'Taxa ou parcelas inválidas no pagamento.';
        end if;
        v_pagos := v_pagos + v_valor;
        v_taxas := v_taxas + v_tx;
        v_formas := v_formas || (btrim(it ->> 'forma') || case when v_par > 1 then format(' (%sx)', v_par) else '' end);
        v_pags := v_pags || jsonb_build_object(
          'forma', btrim(it ->> 'forma'), 'valor', v_valor, 'parcelas', v_par, 'taxa_percentual', v_pct,
          'valor_taxa', v_tx, 'valor_liquido', v_valor - v_tx, 'taxa_repassada', v_rep,
          'maquininha', left(nullif(btrim(it ->> 'maquininha'), ''), 60));
      end;
    end loop;
  end if;

  if v_receber > 0 then
    if abs(v_pagos - v_receber) > 0.01 then
      raise exception 'Os pagamentos (R$ %) precisam somar o valor a receber (R$ %).', to_char(v_pagos, 'FM999999990.00'), to_char(v_receber, 'FM999999990.00');
    end if;
  elsif v_pagos > 0 then
    raise exception 'A troca cobre o valor da venda: não há pagamento a receber.';
  else
    v_forma_dif := left(nullif(btrim(p_dados ->> 'forma_diferenca'), ''), 50);
    if v_receber < 0 and v_forma_dif is null then
      raise exception 'Informe como a loja vai pagar a diferença ao cliente.';
    end if;
  end if;

  update public.vitrine_vendas
     set subtotal = v_subtotal,
         desconto = v_desconto,
         valor_venda = v_venda,
         valor_troca = v_troca,
         diferenca_cliente = greatest(0, -v_receber),
         forma_diferenca = v_forma_dif,
         pagamentos = v_pags,
         forma_pagamento = left(nullif(array_to_string(v_formas, ' + '), ''), 120),
         valor_taxas = v_taxas,
         valor_liquido = v_venda - v_taxas,
         custo_aparelhos = v_custo,
         custos_extras = v_extras_j,
         valor_custos_extras = v_extras
   where id_venda = p_id;
  return v_fotos;
end;
$$;
-- Só é chamada de dentro de registrar_venda_vitrine() e editar_venda_vitrine()
revoke all on function public.aplicar_venda_vitrine(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;

-- Data da venda: hoje (em qualquer fuso do Brasil) ou passada; passada só com administrador. Devolve se é retroativa.
create or replace function public.validar_data_venda_vitrine(p_data date)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_data > (now() - interval '2 hours')::date then
    raise exception 'A data da venda não pode ser no futuro.';
  end if;
  if p_data < (now() - interval '5 hours')::date then
    if not public.operador_e_admin() then
      raise exception 'Venda com data passada só com a liberação de um administrador.' using errcode = '42501';
    end if;
    return true;
  end if;
  return false;
end;
$$;
revoke all on function public.validar_data_venda_vitrine(date) from public, anon, authenticated;

-- p_dados: id_loja, id_cliente, lojista, id_vendedor, data_venda (AAAA-MM-DD), desconto, documento (GARANTIA|RECIBO),
--          observacoes, forma_diferenca, pagamentos [{forma, valor, parcelas, taxa_percentual, valor_taxa, taxa_repassada, maquininha}],
--          (taxa_repassada: taxa da maquininha paga pelo cliente por cima do valor; a loja recebe o valor cheio)
--          custos_extras [{descricao, valor}]
-- p_itens / p_trocas: ver aplicar_venda_vitrine()
create or replace function public.registrar_venda_vitrine(p_dados jsonb, p_itens jsonb, p_trocas jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta     uuid := public.conta_atual();
  v_autor     text := public.nome_operador_atual();
  v_id        uuid := gen_random_uuid();
  v_numero    integer;
  v_loja      uuid;
  v_cliente   record;
  v_lojista   boolean;
  v_vendedor  uuid;
  v_vend_nome text;
  v_data      date;
  v_retro     boolean;
  v_doc       text := coalesce(nullif(p_dados ->> 'documento', ''), 'GARANTIA');
begin
  perform public.exigir_permissao_aparelhos();
  if v_doc not in ('GARANTIA', 'RECIBO') then
    raise exception 'Documento inválido.';
  end if;

  begin
    v_data := coalesce(nullif(p_dados ->> 'data_venda', '')::date, (now() - interval '3 hours')::date);
  exception when others then
    raise exception 'Data da venda inválida.';
  end;
  v_retro := public.validar_data_venda_vitrine(v_data);

  -- Loja (o caixa dela é conferido nos itens)
  v_loja := coalesce(nullif(p_dados ->> 'id_loja', '')::uuid, public.loja_principal_da_conta(v_conta));
  if v_loja is not null and not exists (select 1 from public.lojas l where l.id_loja = v_loja and l.user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;

  -- Cliente
  select c.id_cliente, c.nome, c.whatsapp, c.cpf_cnpj, coalesce(c.lojista, false) as lojista into v_cliente
    from public.clientes c
   where c.id_cliente::text = nullif(p_dados ->> 'id_cliente', '') and c.user_id::text = v_conta::text;
  if not found then
    raise exception 'Escolha o cliente da venda.';
  end if;
  v_lojista := coalesce((p_dados ->> 'lojista')::boolean, v_cliente.lojista);

  -- Vendedor (funcionário da conta; sem funcionário, quem lançou)
  v_vendedor := nullif(p_dados ->> 'id_vendedor', '')::uuid;
  if v_vendedor is not null then
    select f.nome into v_vend_nome from public.funcionarios f where f.id_funcionario = v_vendedor and f.user_id = v_conta;
    if not found then
      raise exception 'Vendedor não encontrado.';
    end if;
  else
    v_vend_nome := v_autor;
  end if;

  update public.contador_vendas_vitrine set ultimo = ultimo + 1 where user_id = v_conta returning ultimo into v_numero;
  if v_numero is null then
    insert into public.contador_vendas_vitrine (user_id, ultimo)
    values (v_conta, coalesce((select max(numero) from public.vitrine_vendas where user_id = v_conta), 0) + 1)
    on conflict (user_id) do update set ultimo = public.contador_vendas_vitrine.ultimo + 1
    returning ultimo into v_numero;
  end if;

  insert into public.vitrine_vendas
    (id_venda, user_id, numero, id_loja, id_cliente, cliente_nome, cliente_whatsapp, cliente_documento, lojista,
     id_vendedor, vendedor_nome, data_venda, retroativa, subtotal, valor_venda, valor_liquido, documento,
     observacoes, criado_por)
  values
    (v_id, v_conta, v_numero, v_loja, v_cliente.id_cliente::text, v_cliente.nome, v_cliente.whatsapp, v_cliente.cpf_cnpj,
     v_lojista, v_vendedor, v_vend_nome, v_data, v_retro, 0, 0, 0, v_doc,
     left(nullif(btrim(p_dados ->> 'observacoes'), ''), 500), v_autor);

  perform public.aplicar_venda_vitrine(v_id, p_dados, p_itens, p_trocas);
  return jsonb_build_object('id_venda', v_id, 'numero', v_numero);
end;
$$;
revoke all on function public.registrar_venda_vitrine(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.registrar_venda_vitrine(jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 6b. Editar a venda (só administrador ou com a liberação dele). Mesmos dados do registro; a loja não muda.
--     Aparelho que saiu da venda volta ao estoque; aparelho novo sai do estoque; troca com id_troca é ajustada
--     e troca que saiu volta para o cliente. Devolve {id_venda, numero, fotos} (fotos dos anúncios removidos).
-- ---------------------------------------------------------------------
create or replace function public.editar_venda_vitrine(p_id_venda uuid, p_dados jsonb, p_itens jsonb, p_trocas jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta     uuid := public.conta_atual();
  v_autor     text := public.nome_operador_atual();
  v_atual     record;
  v_cliente   record;
  v_lojista   boolean;
  v_vendedor  uuid;
  v_vend_nome text;
  v_data      date;
  v_retro     boolean;
  v_doc       text := coalesce(nullif(p_dados ->> 'documento', ''), 'GARANTIA');
  v_fotos     text[];
begin
  perform public.exigir_permissao_aparelhos();
  if not public.operador_e_admin() then
    raise exception 'Editar venda só com a liberação de um administrador.' using errcode = '42501';
  end if;
  if v_doc not in ('GARANTIA', 'RECIBO') then
    raise exception 'Documento inválido.';
  end if;

  select * into v_atual from public.vitrine_vendas where id_venda = p_id_venda and user_id = v_conta for update;
  if not found then
    raise exception 'Venda não encontrada.';
  end if;
  if v_atual.status = 'CANCELADA' then
    raise exception 'Venda cancelada não pode ser editada.';
  end if;

  begin
    v_data := coalesce(nullif(p_dados ->> 'data_venda', '')::date, v_atual.data_venda);
  exception when others then
    raise exception 'Data da venda inválida.';
  end;
  v_retro := v_atual.retroativa;
  if v_data <> v_atual.data_venda then
    v_retro := public.validar_data_venda_vitrine(v_data) or v_atual.retroativa;
  end if;

  select c.id_cliente, c.nome, c.whatsapp, c.cpf_cnpj, coalesce(c.lojista, false) as lojista into v_cliente
    from public.clientes c
   where c.id_cliente::text = nullif(p_dados ->> 'id_cliente', '') and c.user_id::text = v_conta::text;
  if not found then
    raise exception 'Escolha o cliente da venda.';
  end if;
  v_lojista := coalesce((p_dados ->> 'lojista')::boolean, v_cliente.lojista);

  v_vendedor := nullif(p_dados ->> 'id_vendedor', '')::uuid;
  if v_vendedor is not null then
    select f.nome into v_vend_nome from public.funcionarios f where f.id_funcionario = v_vendedor and f.user_id = v_conta;
    if not found then
      raise exception 'Vendedor não encontrado.';
    end if;
  elsif v_atual.id_vendedor is null then
    v_vend_nome := v_atual.vendedor_nome;
  else
    v_vend_nome := v_autor;
  end if;

  -- Desfaz os itens: as unidades voltam a ficar disponíveis (as que continuarem na venda saem de novo)
  if exists (
    select 1 from public.vitrine_venda_itens i
      join public.vitrine_unidades x on x.id_unidade = i.id_unidade
     where i.id_venda = p_id_venda and x.status = 'GARANTIA'
  ) then
    raise exception 'Um dos aparelhos desta venda está em garantia/retorno. Resolva o retorno antes de editar.';
  end if;
  begin
    update public.vitrine_unidades x
       set status = 'DISPONIVEL', atualizado_em = now()
      from public.vitrine_venda_itens i
     where i.id_venda = p_id_venda and x.id_unidade = i.id_unidade and x.status = 'VENDIDO';
  exception when unique_violation then
    raise exception 'O IMEI de um dos aparelhos desta venda já foi cadastrado de novo no estoque. Ajuste esse cadastro antes de editar.';
  end;
  delete from public.vitrine_venda_itens where id_venda = p_id_venda;

  update public.vitrine_vendas
     set id_cliente = v_cliente.id_cliente::text,
         cliente_nome = v_cliente.nome,
         cliente_whatsapp = v_cliente.whatsapp,
         cliente_documento = v_cliente.cpf_cnpj,
         lojista = v_lojista,
         id_vendedor = v_vendedor,
         vendedor_nome = v_vend_nome,
         data_venda = v_data,
         retroativa = v_retro,
         documento = v_doc,
         observacoes = left(nullif(btrim(p_dados ->> 'observacoes'), ''), 500),
         editada_em = now(),
         editada_por = v_autor,
         edicoes = coalesce(edicoes, 0) + 1
   where id_venda = p_id_venda;

  -- Quem não vê custos não vê os brindes: eles continuam como estavam
  if not public.pode_ver_custos() then
    p_dados := jsonb_set(coalesce(p_dados, '{}'::jsonb), '{custos_extras}', coalesce(v_atual.custos_extras, '[]'::jsonb));
  end if;

  v_fotos := public.aplicar_venda_vitrine(p_id_venda, p_dados, p_itens, p_trocas);
  return jsonb_build_object('id_venda', p_id_venda, 'numero', v_atual.numero, 'fotos', to_jsonb(v_fotos));
end;
$$;
revoke all on function public.editar_venda_vitrine(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.editar_venda_vitrine(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Cancelar a venda (só administrador ou com a liberação dele)
--    Devolve os caminhos das fotos dos anúncios da troca que saíram do estoque (o sistema apaga os arquivos).
-- ---------------------------------------------------------------------
create or replace function public.cancelar_venda_vitrine(p_id_venda uuid, p_motivo text)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta  uuid := public.conta_atual();
  v_venda  record;
  v_fotos  text[] := '{}';
  t        record;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform public.exigir_permissao_aparelhos();
  if not public.operador_e_admin() then
    raise exception 'Cancelar venda só com a liberação de um administrador.' using errcode = '42501';
  end if;
  if length(v_motivo) < 3 or length(v_motivo) > 300 then
    raise exception 'Informe o motivo do cancelamento (de 3 a 300 caracteres).';
  end if;

  select * into v_venda from public.vitrine_vendas where id_venda = p_id_venda and user_id = v_conta for update;
  if not found then
    raise exception 'Venda não encontrada.';
  end if;
  if v_venda.status = 'CANCELADA' then
    raise exception 'Esta venda já foi cancelada.';
  end if;

  -- Aparelhos da troca voltam para o cliente: só se ainda estiverem disponíveis no estoque
  if exists (
    select 1 from public.vitrine_venda_trocas tr
      join public.vitrine_unidades x on x.id_unidade = tr.id_unidade
     where tr.id_venda = p_id_venda and x.status <> 'DISPONIVEL'
  ) then
    raise exception 'O aparelho recebido na troca já foi vendido ou está em garantia. Cancele aquela venda antes.';
  end if;
  if exists (
    select 1 from public.vitrine_venda_itens i
      join public.vitrine_unidades x on x.id_unidade = i.id_unidade
     where i.id_venda = p_id_venda and x.status = 'GARANTIA'
  ) then
    raise exception 'Um dos aparelhos desta venda está em garantia/retorno. Resolva o retorno antes de cancelar.';
  end if;

  -- Unidades vendidas voltam a ficar disponíveis
  begin
    update public.vitrine_unidades x
       set status = 'DISPONIVEL', atualizado_em = now()
      from public.vitrine_venda_itens i
     where i.id_venda = p_id_venda and x.id_unidade = i.id_unidade and x.status = 'VENDIDO';
  exception when unique_violation then
    raise exception 'O IMEI de um dos aparelhos já foi cadastrado de novo no estoque. Ajuste esse cadastro antes de cancelar.';
  end;

  -- Aparelhos da troca saem do estoque (o anúncio sai junto quando fica sem unidades)
  for t in select tr.id_unidade, tr.id_anuncio from public.vitrine_venda_trocas tr where tr.id_venda = p_id_venda loop
    if t.id_unidade is not null then
      delete from public.vitrine_unidades where id_unidade = t.id_unidade and user_id = v_conta;
    end if;
    if t.id_anuncio is not null and not exists (select 1 from public.vitrine_unidades x where x.id_anuncio = t.id_anuncio) then
      v_fotos := v_fotos || coalesce((select array_agg(f.caminho) from public.vitrine_fotos f where f.id_anuncio = t.id_anuncio), '{}');
      delete from public.vitrine_anuncios where id_anuncio = t.id_anuncio and user_id = v_conta;
    end if;
  end loop;

  update public.vitrine_vendas
     set status = 'CANCELADA', cancelada_em = now(), cancelada_por = public.nome_operador_atual(), motivo_cancelamento = v_motivo
   where id_venda = p_id_venda;
  return v_fotos;
end;
$$;
revoke all on function public.cancelar_venda_vitrine(uuid, text) from public, anon;
grant execute on function public.cancelar_venda_vitrine(uuid, text) to authenticated;
