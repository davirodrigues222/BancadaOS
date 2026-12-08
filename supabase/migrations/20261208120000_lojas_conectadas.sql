-- =====================================================================
-- Lojas conectadas (mesmo caixa) ou separadas (caixa próprio)
--
-- Requer as migrações anteriores (usa conta_atual(), operador_pode(), assinatura_ativa(),
-- pode_ver_custos() e nome_operador_atual()). Pode ser executada de novo sem perder dados.
--
--   * lojas.id_caixa: lojas com o mesmo id_caixa dividem o caixa (relatórios, painel, meta, despesas,
--     comissões, numeração das OS e estoque de peças). As lojas que já existem começam todas
--     conectadas, no mesmo caixa (é o comportamento de antes). Loja nova sem id_caixa tem caixa próprio.
--   * id_loja em ordens_servico, despesas e estoque_pecas: a loja onde foi lançado. Registros antigos
--     (e os gravados sem loja) ficam com a loja principal da conta.
--   * proximo_numero_os(p_id_loja, p_prefixo): número da OS em sequência por caixa.
--   * Clientes, serviços, fornecedores, formas de pagamento, maquininhas e configurações continuam
--     da conta inteira.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Caixa de cada loja
-- ---------------------------------------------------------------------
alter table public.lojas add column if not exists id_caixa uuid;

-- Lojas existentes: um caixa só por conta (todas conectadas)
with por_conta as (
  select user_id, gen_random_uuid() as caixa
    from public.lojas
   where id_caixa is null
   group by user_id
)
update public.lojas l
   set id_caixa = coalesce(
         (select l2.id_caixa from public.lojas l2 where l2.user_id = l.user_id and l2.id_caixa is not null limit 1),
         p.caixa)
  from por_conta p
 where p.user_id = l.user_id
   and l.id_caixa is null;

alter table public.lojas alter column id_caixa set default gen_random_uuid();
alter table public.lojas alter column id_caixa set not null;
create index if not exists lojas_por_caixa on public.lojas (user_id, id_caixa);

-- O caixa informado precisa ser novo ou de uma loja da mesma conta (não dá para "entrar" no caixa de outra conta)
create or replace function public.tg_conferir_caixa_loja()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.id_caixa is null then
    new.id_caixa := gen_random_uuid();
  end if;
  if exists (select 1 from public.lojas l where l.id_caixa = new.id_caixa and l.user_id <> new.user_id) then
    raise exception 'Caixa inválido para esta loja.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists lojas_conferir_caixa on public.lojas;
create trigger lojas_conferir_caixa before insert or update of id_caixa on public.lojas
  for each row execute function public.tg_conferir_caixa_loja();

-- Loja principal da conta (ou a primeira cadastrada); null se a conta não tem lojas
create or replace function public.loja_principal_da_conta(p_conta uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select l.id_loja
    from public.lojas l
   where l.user_id = p_conta
   order by l.principal desc, l.created_at, l.id_loja
   limit 1
$$;
revoke all on function public.loja_principal_da_conta(uuid) from public, anon;

-- Loja usada no registro: a informada (se for da conta) ou a principal
create or replace function public.tg_loja_padrao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := nullif(new.user_id::text, '')::uuid;
begin
  if v_conta is null then
    return new;
  end if;
  if new.id_loja is not null and not exists (
    select 1 from public.lojas l where l.id_loja = new.id_loja and l.user_id = v_conta
  ) then
    raise exception 'Loja não encontrada nesta conta.' using errcode = '42501';
  end if;
  if new.id_loja is null then
    new.id_loja := public.loja_principal_da_conta(v_conta);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Loja nas OS, despesas e peças do estoque
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['ordens_servico', 'despesas', 'estoque_pecas'] loop
    execute format('alter table public.%I add column if not exists id_loja uuid references public.lojas (id_loja) on delete set null', t);
    execute format(
      'update public.%I x set id_loja = public.loja_principal_da_conta(nullif(x.user_id::text, '''')::uuid) where x.id_loja is null',
      t);
    execute format('drop trigger if exists %I on public.%I', t || '_loja_padrao', t);
    execute format(
      'create trigger %I before insert or update of id_loja on public.%I for each row execute function public.tg_loja_padrao()',
      t || '_loja_padrao', t);
    execute format('create index if not exists %I on public.%I (id_loja)', t || '_por_loja', t);
  end loop;
end $$;

-- Loja excluída: os registros dela passam para a loja principal (o "on delete set null" deixa sem loja)
create or replace function public.tg_reatribuir_registros_loja()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_destino uuid;
begin
  select l.id_loja into v_destino
    from public.lojas l
   where l.user_id = old.user_id and l.id_loja <> old.id_loja
   order by l.principal desc, (l.id_caixa = old.id_caixa) desc, l.created_at
   limit 1;
  if v_destino is not null then
    update public.ordens_servico set id_loja = v_destino where id_loja = old.id_loja;
    update public.despesas set id_loja = v_destino where id_loja = old.id_loja;
    -- Peça com o mesmo nome na loja de destino: a que vem ganha o nome da loja excluída
    update public.estoque_pecas p
       set id_loja = v_destino,
           nome = case when exists (
                    select 1 from public.estoque_pecas d
                     where d.user_id = p.user_id and d.id_loja = v_destino and lower(btrim(d.nome)) = lower(btrim(p.nome))
                  ) then left(btrim(p.nome), 90) || ' (' || left(btrim(old.nome), 25) || ')' else p.nome end
     where p.id_loja = old.id_loja;
  end if;
  return old;
end;
$$;

drop trigger if exists lojas_reatribuir_registros on public.lojas;
create trigger lojas_reatribuir_registros before delete on public.lojas
  for each row execute function public.tg_reatribuir_registros_loja();

-- Peça com o mesmo nome pode existir em lojas diferentes
drop index if exists public.estoque_pecas_nome_unico;
create unique index if not exists estoque_pecas_nome_unico_loja
  on public.estoque_pecas (user_id, coalesce(id_loja, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(nome)));

-- A coluna nova entra na leitura das OS (mesmo bloco da migração 20261026180000)
do $$
declare
  colunas text;
begin
  if not exists (select 1 from information_schema.views where table_schema = 'public' and table_name = 'ordens_servico_leitura') then
    return;
  end if;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into colunas
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'ordens_servico'
     and column_name not in ('custo_peca', 'frete_real', 'lucro_estimado_total', 'garantia_json');

  execute format('grant select (%s) on public.ordens_servico to authenticated', colunas);
  execute 'drop view if exists public.ordens_servico_leitura';
  execute format(
    'create view public.ordens_servico_leitura with (security_invoker = true) as select %s from public.ordens_servico',
    colunas
  );
  execute 'revoke all on public.ordens_servico_leitura from anon';
  execute 'grant select on public.ordens_servico_leitura to authenticated';
end $$;

-- ---------------------------------------------------------------------
-- 3. Numeração das OS por caixa
-- ---------------------------------------------------------------------
create table if not exists public.contador_os_caixa (
  user_id  uuid not null references auth.users (id) on delete cascade,
  id_caixa uuid not null,
  ultimo   bigint not null default 0,
  primary key (user_id, id_caixa)
);
alter table public.contador_os_caixa enable row level security; -- sem políticas: só a função acessa
revoke all on public.contador_os_caixa from anon, authenticated;

-- Próximo número livre do caixa da loja. Começa depois do maior número já usado nas OS do caixa
-- (as lojas que entram num caixa trazem os números delas) e pula números já existentes.
create or replace function public.proximo_numero_os(p_id_loja uuid, p_prefixo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta   uuid := public.conta_atual();
  v_loja    uuid;
  v_caixa   uuid;
  v_prefixo text := coalesce(btrim(p_prefixo), '');
  v_maior   bigint;
  v_seq     bigint;
  v_numero  text;
begin
  if v_conta is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;
  if not (public.operador_pode('tela_nova_os') or public.operador_pode('tela_ordens')) then
    raise exception 'Sem permissão para abrir OS.' using errcode = '42501';
  end if;
  if length(v_prefixo) > 10 then
    raise exception 'Prefixo da OS muito longo.';
  end if;

  select l.id_loja, l.id_caixa into v_loja, v_caixa
    from public.lojas l
   where l.user_id = v_conta
     and l.id_loja = coalesce(p_id_loja, public.loja_principal_da_conta(v_conta));
  if v_caixa is null then
    -- Conta sem lojas cadastradas: sequência única da conta
    v_caixa := '00000000-0000-0000-0000-000000000000'::uuid;
  end if;

  -- Trava o contador do caixa durante a geração
  insert into public.contador_os_caixa (user_id, id_caixa, ultimo)
  values (v_conta, v_caixa, 0)
  on conflict (user_id, id_caixa) do nothing;
  select c.ultimo into v_seq
    from public.contador_os_caixa c
   where c.user_id = v_conta and c.id_caixa = v_caixa
   for update;

  select coalesce(max(nullif(substring(os.numero_os from '(\d+)$'), '')::bigint), 0)
    into v_maior
    from public.ordens_servico os
   where os.user_id::text = v_conta::text
     and (v_loja is null or os.id_loja in (select l.id_loja from public.lojas l where l.user_id = v_conta and l.id_caixa = v_caixa))
     and length(coalesce(substring(os.numero_os from '(\d+)$'), '')) between 1 and 15;
  v_seq := greatest(v_seq, v_maior);

  loop
    v_seq := v_seq + 1;
    v_numero := v_prefixo || lpad(v_seq::text, 6, '0');
    exit when not exists (
      select 1 from public.ordens_servico os
       where os.user_id::text = v_conta::text
         and os.numero_os = v_numero
         and (v_loja is null or os.id_loja in (select l.id_loja from public.lojas l where l.user_id = v_conta and l.id_caixa = v_caixa))
    );
  end loop;

  update public.contador_os_caixa set ultimo = v_seq where user_id = v_conta and id_caixa = v_caixa;
  return v_numero;
end;
$$;
revoke all on function public.proximo_numero_os(uuid, text) from public, anon;
grant execute on function public.proximo_numero_os(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Peça do estoque gravada na loja informada
-- ---------------------------------------------------------------------
drop function if exists public.salvar_peca_estoque(uuid, text, text, text, text, text, integer, numeric, integer, text);
create or replace function public.salvar_peca_estoque(
  p_id_peca            uuid,
  p_nome               text,
  p_codigo             text,
  p_categoria          text,
  p_compatibilidade    text,
  p_id_fornecedor      text,
  p_estoque_minimo     integer,
  p_custo              numeric,
  p_quantidade_inicial integer,
  p_observacoes        text,
  p_id_loja            uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_id    uuid;
  v_nome  text := btrim(coalesce(p_nome, ''));
  v_qtd   integer := coalesce(p_quantidade_inicial, 0);
  v_forn  text := nullif(btrim(coalesce(p_id_fornecedor, '')), '');
  v_loja  uuid := coalesce(p_id_loja, public.loja_principal_da_conta(public.conta_atual()));
begin
  if not public.operador_pode('tela_cadastros') then
    raise exception 'new row violates row-level security policy for table "estoque_pecas"' using errcode = '42501';
  end if;
  if not public.assinatura_ativa() then
    raise exception 'Assinatura vencida: renove o plano para alterar o estoque.' using errcode = '42501';
  end if;
  if length(v_nome) < 2 or length(v_nome) > 120 then
    raise exception 'Informe o nome da peça (de 2 a 120 caracteres).';
  end if;
  if coalesce(p_estoque_minimo, 0) < 0 or coalesce(p_custo, 0) < 0 or v_qtd < 0 then
    raise exception 'Quantidade, estoque mínimo e custo não podem ser negativos.';
  end if;
  if v_forn is not null and not exists (
    select 1 from public.cad_fornecedores f where f.id_fornecedor::text = v_forn and f.user_id = v_conta
  ) then
    raise exception 'Fornecedor não encontrado.';
  end if;
  if v_loja is not null and not exists (select 1 from public.lojas l where l.id_loja = v_loja and l.user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;

  begin
    if p_id_peca is null then
      insert into public.estoque_pecas
        (user_id, id_loja, nome, codigo, categoria, compatibilidade, id_fornecedor, quantidade, estoque_minimo, custo_medio, observacoes)
      values
        (v_conta, v_loja, v_nome, nullif(btrim(p_codigo), ''), nullif(btrim(p_categoria), ''), nullif(btrim(p_compatibilidade), ''),
         v_forn, v_qtd, coalesce(p_estoque_minimo, 1), round(coalesce(p_custo, 0), 2), nullif(btrim(p_observacoes), ''))
      returning id_peca into v_id;

      if v_qtd > 0 then
        insert into public.estoque_movimentos
          (user_id, id_peca, tipo, quantidade, saldo, custo_unitario, id_fornecedor, observacao, autor)
        values
          (v_conta, v_id, 'ENTRADA', v_qtd, v_qtd, round(coalesce(p_custo, 0), 2), v_forn, 'Estoque inicial',
           public.nome_operador_atual());
      end if;
    else
      -- A quantidade só muda por movimento. O custo médio só é corrigido por quem vê custos. A loja não muda.
      update public.estoque_pecas
         set nome            = v_nome,
             codigo          = nullif(btrim(p_codigo), ''),
             categoria       = nullif(btrim(p_categoria), ''),
             compatibilidade = nullif(btrim(p_compatibilidade), ''),
             id_fornecedor   = v_forn,
             estoque_minimo  = coalesce(p_estoque_minimo, estoque_minimo),
             custo_medio     = case when p_custo is not null and public.pode_ver_custos() then round(p_custo, 2) else custo_medio end,
             observacoes     = nullif(btrim(p_observacoes), ''),
             atualizado_em   = now()
       where id_peca = p_id_peca and user_id = v_conta
      returning id_peca into v_id;
      if v_id is null then
        raise exception 'Peça não encontrada.';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'Já existe uma peça com este nome no estoque desta loja.';
  end;
  return v_id;
end;
$$;
revoke all on function public.salvar_peca_estoque(uuid, text, text, text, text, text, integer, numeric, integer, text, uuid) from public, anon;
grant execute on function public.salvar_peca_estoque(uuid, text, text, text, text, text, integer, numeric, integer, text, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Loja na lista do estoque (coluna nova no fim: mantém a visão e as permissões)
-- ---------------------------------------------------------------------
create or replace view public.estoque_pecas_lista with (security_barrier = true) as
  select p.id_peca, p.nome, p.codigo, p.categoria, p.compatibilidade, p.id_fornecedor,
         f.nome as fornecedor_nome,
         p.quantidade, p.estoque_minimo,
         case when public.pode_ver_custos() then p.custo_medio end as custo_medio,
         p.observacoes, p.criado_em, p.atualizado_em,
         p.id_loja
    from public.estoque_pecas p
    left join public.cad_fornecedores f on f.id_fornecedor::text = p.id_fornecedor and f.user_id = p.user_id
   where p.user_id = public.conta_atual();
