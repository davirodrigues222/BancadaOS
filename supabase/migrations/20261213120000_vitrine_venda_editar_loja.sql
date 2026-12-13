-- =====================================================================
-- Venda de aparelhos: a loja da venda pode ser trocada na edição
-- ---------------------------------------------------------------------
-- Antes, editar_venda_vitrine mantinha sempre a loja original. Agora aceita "id_loja" em p_dados:
--   * a loja precisa ser da conta e estar ativa;
--   * a venda passa para o caixa da nova loja (aplicar_venda_vitrine recusa aparelho de outro caixa);
--   * sem id_loja, a loja atual continua.
-- Só muda a função editar_venda_vitrine. Continua exigindo administrador (ou a liberação dele).
-- =====================================================================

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
  v_loja      uuid;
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

  -- Loja: pode mudar na edição. A venda passa para o caixa da nova loja; aplicar_venda_vitrine confere
  -- se os aparelhos são desse caixa. Sem id_loja, fica a loja atual.
  begin
    v_loja := coalesce(nullif(p_dados ->> 'id_loja', '')::uuid, v_atual.id_loja);
  exception when others then
    raise exception 'Loja inválida.';
  end;
  if v_loja is distinct from v_atual.id_loja and not exists (
    select 1 from public.lojas l where l.id_loja = v_loja and l.user_id = v_conta and l.ativo
  ) then
    raise exception 'Loja não encontrada.';
  end if;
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
     set id_loja = v_loja,
         id_cliente = v_cliente.id_cliente::text,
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
