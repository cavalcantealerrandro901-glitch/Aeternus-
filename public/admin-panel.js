document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const loading = $('loading-state');
  const content = $('admin-content');
  const errors = $('error-state');
  const id = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
  let shopEnabled = true;

  async function api(url, options) {
    const r = await fetch(url, options);
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(b.error || 'Falha na solicitação.');
    return b;
  }

  function languageName(code) {
    return ({'pt-BR':'Português (Brasil)',en:'English',es:'Español',fr:'Français',de:'Deutsch'})[code] || code || 'Português (Brasil)';
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  }

  async function load() {
    try {
      const me = await api('/api/me');
      if (!me.authenticated) {
        location.href = '/login?returnTo=' + encodeURIComponent(location.pathname);
        return;
      }

      $('admin-user').textContent = '👤 ' + (me.user.global_name || me.user.username);
      const guild = await api('/api/guild/' + encodeURIComponent(id));

      // Seletor de servidores disponíveis para esta conta.
      const serverSelect = $('menu-server-select');
      const menuServerIcon = $('menu-server-icon');
      const serverList = await api('/api/dashboard/guilds');
      serverSelect.innerHTML = '';
      (serverList.guilds || []).forEach((server) => {
        const option = document.createElement('option');
        option.value = server.id;
        option.textContent = server.name;
        serverSelect.appendChild(option);
      });
      serverSelect.value = id;
      serverSelect.disabled = !(serverList.guilds || []).length;
      serverSelect.addEventListener('change', () => {
        if (serverSelect.value && serverSelect.value !== id) {
          location.href = '/admin/' + encodeURIComponent(serverSelect.value);
        }
      });
      const selectedServer = (serverList.guilds || []).find((server) => server.id === id);
      const iconHash = (selectedServer && selectedServer.icon) || guild.icon;
      function setServerImage(img, hash, guildId) {
        if (!img) return;
        img.onerror = () => {
          img.onerror = null;
          img.classList.add('hidden');
        };
        if (!hash) {
          img.removeAttribute('src');
          img.classList.add('hidden');
          return;
        }
        const imageUrl = /^https?:\/\//i.test(hash)
          ? hash
          : 'https://cdn.discordapp.com/icons/' + encodeURIComponent(guildId) + '/' + encodeURIComponent(hash) + '.png?size=128';
        img.src = imageUrl;
        img.classList.remove('hidden');
      }
      setServerImage(menuServerIcon, iconHash, id);

      $('selected-server-name').textContent = guild.name;
      $('selected-server-description').textContent = guild.description || 'Painel de administração do servidor selecionado.';
      $('server-members').textContent = guild.memberCount ?? '—';
      $('server-channels').textContent = guild.channelCount ?? '—';
      $('server-roles').textContent = guild.roleCount ?? '—';
      $('server-boost').textContent = guild.premiumTierLabel || 'Nenhum';
      $('prefix-value').textContent = guild.prefix || 'O.';
      $('prefix-input').value = guild.prefix || 'O.';
      const savedLanguages = guild.settings?.languages || {};
      $('command-language').value = savedLanguages.commands || 'pt-BR';
      $('command-language-current').textContent = languageName($('command-language').value);

      if (guild.icon) {
        setServerImage($('server-icon'), guild.icon, id);
      } else {
        $('server-icon').classList.add('hidden');
      }

      const daily = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/daily');
      $('daily-min').value = daily.dailyMin;
      $('daily-max').value = daily.dailyMax;

      const drops = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/drops').catch(() => null);
      if (drops) { dropData = drops; }

      const shop = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/shop');
      shopEnabled = shop.enabled;
      $('shop-status').textContent = shopEnabled ? '🟢 Loja ativa' : '🔴 Loja desativada';
      $('shop-vips').textContent = shop.vipCount + ' VIP(s) cadastrados';
      $('toggle-shop').textContent = shopEnabled ? 'Desativar loja' : 'Ativar loja';
      $('open-shop-panel').href = '/itens?guild=' + encodeURIComponent(id);
      await loadDrops();

      loading.classList.add('hidden');
      content.classList.remove('hidden');
    } catch (e) {
      loading.classList.add('hidden');
      $('error-message').textContent = e.message;
      errors.classList.remove('hidden');
    }
  }

  async function openPrefixEditor() {
    const button = $('prefix-edit');
    button.disabled = true;
    $('prefix-feedback').textContent = 'Carregando prefixo salvo...';
    try {
      const guild = await api('/api/guild/' + encodeURIComponent(id));
      const savedPrefix = String(guild.prefix || 'O.');
      $('prefix-value').textContent = savedPrefix;
      $('prefix-input').value = savedPrefix;
      $('prefix-editor').classList.remove('hidden');
      $('prefix-value').classList.add('hidden');
      button.classList.add('hidden');
      $('prefix-feedback').textContent = '';
      $('prefix-input').focus();
      $('prefix-input').select();
    } catch (e) {
      $('prefix-feedback').textContent = 'Não foi possível carregar o prefixo: ' + e.message;
    } finally {
      button.disabled = false;
    }
  }

  function closePrefixEditor() {
    $('prefix-editor').classList.add('hidden');
    $('prefix-value').classList.remove('hidden');
    $('prefix-edit').classList.remove('hidden');
    $('prefix-input').value = $('prefix-value').textContent || 'O.';
    $('prefix-feedback').textContent = '';
  }

  $('prefix-edit').addEventListener('click', openPrefixEditor);
  $('prefix-cancel').addEventListener('click', closePrefixEditor);

  $('prefix-save').addEventListener('click', async () => {
    const value = $('prefix-input').value.trim();
    const feedback = $('prefix-feedback');
    if (!value) {
      feedback.textContent = 'Digite um prefixo antes de salvar.';
      $('prefix-input').focus();
      return;
    }
    if (/\\s/.test(value)) {
      feedback.textContent = 'O prefixo não pode conter espaços.';
      $('prefix-input').focus();
      return;
    }
    const button = $('prefix-save');
    button.disabled = true;
    feedback.textContent = 'Salvando prefixo...';
    try {
      const result = await api('/api/guild/' + encodeURIComponent(id) + '/prefix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix: value })
      });
      $('prefix-value').textContent = result.prefix;
      closePrefixEditor();
      feedback.textContent = 'Prefixo salvo com sucesso.';
    } catch (e) {
      feedback.textContent = 'Não foi possível salvar: ' + e.message;
    } finally {
      button.disabled = false;
    }
  });

  $('save-languages').addEventListener('click', async () => {
    const button = $('save-languages');
    const feedback = $('language-feedback');
    button.disabled = true;
    feedback.textContent = 'Salvando idioma dos comandos...';
    try {
      const result = await api('/api/guild/' + encodeURIComponent(id) + '/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ languages: { commands: $('command-language').value } })
      });
      $('command-language-current').textContent = languageName(result.languages?.commands || $('command-language').value);
      feedback.textContent = 'Idioma dos comandos salvo.';
    } catch (e) {
      feedback.textContent = 'Não foi possível salvar: ' + e.message;
    } finally {
      button.disabled = false;
    }
  });

  $('save-daily').addEventListener('click', async () => {
    try {
      const r = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyMin: Number($('daily-min').value), dailyMax: Number($('daily-max').value) })
      });
      $('daily-min').value = r.dailyMin;
      $('daily-max').value = r.dailyMax;
      $('daily-status').textContent = '✓ Alterações salvas';
      setTimeout(() => $('daily-status').textContent = '', 2500);
    } catch (e) {
      $('daily-status').textContent = '✕ ' + e.message;
    }
  });

  $('toggle-shop').addEventListener('click', async () => {
    try {
      const r = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !shopEnabled })
      });
      shopEnabled = r.enabled;
      $('shop-status').textContent = shopEnabled ? '🟢 Loja ativa' : '🔴 Loja desativada';
      $('toggle-shop').textContent = shopEnabled ? 'Desativar loja' : 'Ativar loja';
      $('shop-feedback').textContent = '✓ Alterações salvas';
      setTimeout(() => $('shop-feedback').textContent = '', 2500);
    } catch (e) {
      $('shop-feedback').textContent = '✕ ' + e.message;
    }
  });

  let dropData = null;

  function fillMultiSelect(id, roles, selected) {
    const el = $(id);
    el.innerHTML = '';
    const set = new Set((selected || []).map(String));
    roles.forEach((role) => {
      const opt = document.createElement('option');
      opt.value = role.id;
      opt.textContent = '@' + role.name;
      opt.selected = set.has(String(role.id));
      el.appendChild(opt);
    });
  }

  function selectedValues(id) {
    return Array.from($(id).selectedOptions).map((o) => o.value);
  }

  function renderExtraEntries(items) {
    const wrap = $('drop-extra-entries');
    wrap.innerHTML = '';
    $('drop-entry-empty').style.display = items.length ? 'none' : 'block';
    items.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'repeat-row';
      row.innerHTML = '<select class="entry-role"></select><input class="entry-count" type="number" min="1" max="100" value="' + Math.max(1, Number(item.entries) || 1) + '" aria-label="Quantidade de entradas"><input class="entry-label" maxlength="60" placeholder="Nome opcional" value="' + String(item.label || '').replace(/"/g, '&quot;') + '"><button type="button" class="btn btn-danger entry-remove">Remover</button>';
      const select = row.querySelector('.entry-role');
      (dropData.roles || []).forEach((role) => {
        const opt = document.createElement('option');
        opt.value = role.id;
        opt.textContent = '@' + role.name;
        opt.selected = String(role.id) === String(item.roleId);
        select.appendChild(opt);
      });
      row.querySelector('.entry-remove').addEventListener('click', () => {
        row.remove();
        if (!wrap.children.length) $('drop-entry-empty').style.display = 'block';
      });
      wrap.appendChild(row);
    });
  }

  function renderTemplates(items) {
    const wrap = $('drop-templates');
    wrap.innerHTML = '';
    items.forEach((template, index) => {
      const card = document.createElement('div');
      card.className = 'template-editor';
      card.dataset.id = template.id;
      card.innerHTML = '<div class="template-editor-top"><input class="template-name" maxlength="60" value="' + String(template.name || '').replace(/"/g, '&quot;') + '"><button type="button" class="btn btn-danger template-remove">Excluir</button></div>' +
        '<div class="form-grid"><label>Título<input class="template-title" maxlength="256" value="' + String(template.title || '').replace(/"/g, '&quot;') + '"></label>' +
        '<label>Cor<input class="template-color" type="color" value="' + (/^#[0-9a-fA-F]{6}$/.test(template.color || '') ? template.color : '#8B5CF6') + '"></label></div>' +
        '<label>Descrição<textarea class="template-description" rows="4" maxlength="4000">' + String(template.description || '') + '</textarea></label>' +
        '<label>Rodapé<input class="template-footer" maxlength="2048" value="' + String(template.footer || '').replace(/"/g, '&quot;') + '"></label>';
      card.querySelector('.template-remove').addEventListener('click', () => {
        if (wrap.children.length <= 1) return;
        card.remove();
        syncTemplateSelector();
      });
      wrap.appendChild(card);
    });
    syncTemplateSelector();
  }

  function collectTemplates() {
    return Array.from(document.querySelectorAll('.template-editor')).map((card, i) => ({
      id: card.dataset.id || 'template-' + (i + 1),
      name: card.querySelector('.template-name').value.trim() || 'Modelo ' + (i + 1),
      title: card.querySelector('.template-title').value,
      description: card.querySelector('.template-description').value,
      footer: card.querySelector('.template-footer').value,
      color: card.querySelector('.template-color').value
    }));
  }

  function syncTemplateSelector() {
    const selector = $('drop-template');
    const current = selector.value || (dropData && dropData.templateId);
    selector.innerHTML = '';
    Array.from(document.querySelectorAll('.template-editor')).forEach((card) => {
      const opt = document.createElement('option');
      opt.value = card.dataset.id;
      opt.textContent = card.querySelector('.template-name').value || 'Modelo';
      selector.appendChild(opt);
    });
    if (current && Array.from(selector.options).some((o) => o.value === current)) selector.value = current;
  }

  function resetSorteioModelForm() {
    $('sorteio-model-form').reset();
    $('sorteio-model-id').value = '';
    $('sorteio-model-description').value = '';
    $('sorteio-model-default').checked = false;
    $('sorteio-model-feedback').textContent = '';
    $('sorteio-model-save').textContent = 'Salvar modelo';
    $('sorteio-extra-enabled').checked = false;
    $('sorteio-extra-config').classList.add('hidden');
    $('sorteio-extra-rows').innerHTML = '';
    ['sorteio-bypass-roles', 'sorteio-blocked-roles'].forEach(id => {
      const select = $(id);
      if (select) Array.from(select.options).forEach(option => { option.selected = false; });
    });
  }

  function addSorteioExtraRow(entry = {}) {
    const wrap = $('sorteio-extra-rows');
    const row = document.createElement('div');
    row.className = 'sorteio-extra-row';
    const roleInput = document.createElement('input');
    roleInput.type = 'text';
    roleInput.className = 'sorteio-extra-role';
    roleInput.setAttribute('list', 'sorteio-role-options');
    roleInput.placeholder = 'Digite o nome do cargo';
    roleInput.autocomplete = 'off';
    roleInput.value = entry.roleName || (dropData?.roles || []).find(role => role.id === entry.roleId)?.name || '';
    const roleId = document.createElement('input');
    roleId.type = 'hidden';
    roleId.className = 'sorteio-extra-role-id';
    roleId.value = entry.roleId || '';
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.className = 'sorteio-extra-amount';
    amount.min = '1';
    amount.max = '100';
    amount.step = '1';
    amount.value = String(Math.max(1, Math.min(100, Number(entry.entries) || 1)));
    amount.setAttribute('aria-label', 'Quantidade de entradas extras');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-danger';
    remove.textContent = 'Remover';
    roleInput.addEventListener('input', () => {
      const match = (dropData?.roles || []).find(role => role.name.toLocaleLowerCase('pt-BR') === roleInput.value.trim().toLocaleLowerCase('pt-BR'));
      roleId.value = match?.id || '';
    });
    remove.addEventListener('click', () => row.remove());
    row.append(roleInput, roleId, amount, remove);
    wrap.appendChild(row);
  }

  function fillSorteioRoleOptions() {
    const list = $('sorteio-role-options');
    if (!list) return;
    list.innerHTML = '';
    (dropData?.roles || []).forEach(role => {
      const option = document.createElement('option');
      option.value = role.name;
      list.appendChild(option);
    });
  }

  function collectSorteioExtraEntries() {
    return Array.from(document.querySelectorAll('.sorteio-extra-row')).map(row => ({
      roleId: row.querySelector('.sorteio-extra-role-id').value,
      entries: Math.max(1, Math.min(100, Math.floor(Number(row.querySelector('.sorteio-extra-amount').value) || 1)))
    }));
  }

  function renderSorteioModels(models) {
    const wrap = $('sorteio-model-summary');
    const count = $('sorteio-model-count');
    if (!wrap || !count) return;
    const items = Array.isArray(models) ? models : [];
    count.textContent = items.length + (items.length === 1 ? ' modelo' : ' modelos');
    $('sorteio-model-list-count').textContent = items.length + ' cadastrados';
    wrap.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-config';
      empty.textContent = 'Nenhum modelo salvo ainda. Use o botão “Criar modelo” para começar.';
      wrap.appendChild(empty);
      return;
    }
    items.forEach(model => {
      const card = document.createElement('article');
      card.className = 'template-editor';
      const top = document.createElement('div');
      top.className = 'template-editor-top';
      const name = document.createElement('strong');
      name.textContent = model.name || 'Modelo sem nome';
      top.append(name);
      const details = document.createElement('p');
      details.textContent = model.description || 'Sem descrição.';
      if (model.isDefault) {
        const defaultTag = document.createElement('small');
        defaultTag.className = 'setting-current-value';
        defaultTag.textContent = '★ Modelo padrão de todos os sorteios';
        card.append(top, details, defaultTag);
      } else {
        card.append(top, details);
      }
      const meta = document.createElement('small');
      meta.textContent = 'Criado em ' + formatDate(model.createdAt);
      const actions = document.createElement('div');
      actions.className = 'sorteio-model-actions';
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'btn btn-secondary'; edit.textContent = 'Editar';
      edit.addEventListener('click', () => openSorteioModelEditor(model));
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'btn btn-danger'; remove.textContent = 'Excluir';
      remove.addEventListener('click', () => deleteSorteioModel(model.id));
      actions.append(edit, remove);
      card.append(meta, actions);
      wrap.appendChild(card);
    });
  }

  function openSorteioModelEditor(model) {
    resetSorteioModelForm();
    $('sorteio-model-id').value = model.id || '';
    $('sorteio-model-name').value = model.name || '';
    $('sorteio-model-description').value = model.description || '';
    $('sorteio-model-default').checked = model.isDefault === true;
    fillMultiSelect('sorteio-bypass-roles', dropData?.roles || [], model.bypassRoleIds || []);
    fillMultiSelect('sorteio-blocked-roles', dropData?.roles || [], model.blockedRoleIds || []);
    const extraEntries = Array.isArray(model.extraEntries) ? model.extraEntries : [];
    $('sorteio-extra-enabled').checked = extraEntries.length > 0;
    $('sorteio-extra-config').classList.toggle('hidden', extraEntries.length === 0);
    fillSorteioRoleOptions();
    $('sorteio-extra-rows').innerHTML = '';
    extraEntries.forEach(entry => addSorteioExtraRow(entry));
    $('sorteio-model-save').textContent = 'Salvar alterações';
    $('sorteio-model-form').classList.remove('hidden');
    $('sorteio-model-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function deleteSorteioModel(modelId) {
    if (!confirm('Deseja realmente excluir este modelo de sorteio?')) return;
    try {
      const result = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/sorteio-models/' + encodeURIComponent(modelId), { method: 'DELETE' });
      dropData.sorteioModels = result.sorteioModels || [];
      renderSorteioModels(dropData.sorteioModels);
    } catch (error) {
      alert('Não foi possível excluir o modelo: ' + error.message);
    }
  }

  $('sorteio-create-toggle').addEventListener('click', () => {
    const form = $('sorteio-model-form');
    if (form.classList.contains('hidden')) {
      resetSorteioModelForm();
      form.classList.remove('hidden');
      $('sorteio-model-name').focus();
    } else form.classList.add('hidden');
  });
  $('sorteio-model-cancel').addEventListener('click', () => {
    $('sorteio-model-form').classList.add('hidden');
    resetSorteioModelForm();
  });
  $('sorteio-extra-enabled').addEventListener('change', event => {
    $('sorteio-extra-config').classList.toggle('hidden', !event.target.checked);
    if (event.target.checked) fillSorteioRoleOptions();
  });
  $('sorteio-extra-add').addEventListener('click', () => {
    fillSorteioRoleOptions();
    addSorteioExtraRow();
  });
  $('sorteio-model-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('sorteio-model-save');
    const feedback = $('sorteio-model-feedback');
    button.disabled = true;
    feedback.textContent = 'Salvando modelo...';
    const payload = {
      id: $('sorteio-model-id').value || undefined,
      name: $('sorteio-model-name').value.trim(),
      description: $('sorteio-model-description').value.trim(),
      isDefault: $('sorteio-model-default').checked,
      extraEntries: $('sorteio-extra-enabled').checked ? collectSorteioExtraEntries() : [],
      bypassRoleIds: selectedValues('sorteio-bypass-roles'),
      blockedRoleIds: selectedValues('sorteio-blocked-roles')
    };
    if (payload.extraEntries.some(entry => !entry.roleId)) {
      feedback.textContent = 'Selecione um cargo válido da lista para cada entrada extra.';
      button.disabled = false;
      return;
    }
    try {
      const result = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/sorteio-models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      dropData.sorteioModels = result.sorteioModels || [];
      renderSorteioModels(dropData.sorteioModels);
      $('sorteio-model-form').classList.add('hidden');
      resetSorteioModelForm();
    } catch (error) {
      feedback.textContent = 'Não foi possível salvar: ' + error.message;
    } finally {
      button.disabled = false;
    }
  });

  async function loadDrops() {
    const d = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/drops');
    dropData = d;
    $('drop-enabled').checked = d.enabled !== false;
    $('drop-prefix').value = d.activationPrefix || 'O.';
    $('drop-channel').innerHTML = '<option value="">Usar o canal onde o comando foi executado</option>' + (d.channels || []).map(ch => '<option value="' + ch.id + '">' + ch.name.replace(/</g, '&lt;') + '</option>').join('');
    $('drop-channel').value = d.channelId || '';
    $('drop-color').value = /^#[0-9a-fA-F]{6}$/.test(d.embedColor || '') ? d.embedColor : '#8B5CF6';
    const r = d.requirements || {};
    $('drop-min-day').value = r.minMessagesDay || 0;
    $('drop-min-week').value = r.minMessagesWeek || 0;
    $('drop-min-month').value = r.minMessagesMonth || 0;
    $('drop-min-level').value = r.minLevel || 0;
    $('drop-account-age').value = r.accountAgeDays || 0;
    $('drop-min-invites').value = r.minInvites || 0;
    $('drop-min-flocos').value = r.minFlocos || 0;
    $('drop-min-cristais').value = r.minCristais || 0;
    fillMultiSelect('drop-required-roles', d.roles, r.requiredRoleIds);
    fillMultiSelect('drop-bypass-roles', d.roles, r.bypassRoleIds);
    fillMultiSelect('drop-blocked-roles', d.roles, r.blockedRoleIds);
    renderExtraEntries(d.extraEntries || []);
    renderTemplates(d.templates || []);
    renderSorteioModels(d.sorteioModels || []);
    fillSorteioRoleOptions();
    $('drop-template').value = d.templateId || 'default';
    $('drop-winner-title').value = d.winnerTitle || '';
    $('drop-winner-result-color').value = /^#[0-9a-fA-F]{6}$/.test(d.winnerResultColor || '') ? d.winnerResultColor : (d.embedColor || '#8B5CF6');
    $('drop-winner-image').value = d.winnerImage || '';
    $('drop-winner-banner').value = d.winnerBanner || '';
    $('drop-winner-message').value = d.winnerMessage || '';
    $('drop-winner-mention').checked = d.winnerMention !== false;
    $('drop-winner-dm').checked = d.winnerDm !== false;
    $('drop-result-separate').checked = d.resultSeparate !== false;
    $('drop-reroll-enabled').checked = d.rerollEnabled !== false;
    $('drop-max-rerolls').value = Number.isFinite(Number(d.maxRerolls)) ? Math.max(0, Number(d.maxRerolls)) : 3;
    $('drop-delivery-failure').value = d.deliveryFailureMessage || '';
  }

  $('add-drop-entry').addEventListener('click', () => {
    $('drop-entry-empty').style.display = 'none';
    const wrap = $('drop-extra-entries');
    const row = document.createElement('div');
    row.className = 'repeat-row';
    row.innerHTML = '<select class="entry-role"></select><input class="entry-count" type="number" min="1" max="100" value="1" aria-label="Quantidade de entradas"><input class="entry-label" maxlength="60" placeholder="Nome opcional"><button type="button" class="btn btn-danger entry-remove">Remover</button>';
    (dropData.roles || []).forEach(role => {
      const opt = document.createElement('option');
      opt.value = role.id;
      opt.textContent = '@' + role.name;
      row.querySelector('.entry-role').appendChild(opt);
    });
    row.querySelector('.entry-remove').addEventListener('click', () => { row.remove(); if (!wrap.children.length) $('drop-entry-empty').style.display = 'block'; });
    wrap.appendChild(row);
  });

  $('add-drop-template').addEventListener('click', () => {
    const templates = collectTemplates();
    const idNew = 'template-' + Date.now();
    templates.push({ id: idNew, name: 'Novo modelo', title: '🎁 DROP EM ANDAMENTO', description: '**Prêmio:** {prize}\n**Vencedores:** {winners_count}\n**Termina:** {ends}\n\nClique em **Participar** para entrar.', footer: 'Aeternus · {participants} participante(s)', color: $('drop-color').value });
    renderTemplates(templates);
    $('drop-template').value = idNew;
  });

  $('save-drops').addEventListener('click', async () => {
    try {
      const templates = collectTemplates();
      const payload = {
        enabled: $('drop-enabled').checked,
        activationPrefix: $('drop-prefix').value,
        channelId: $('drop-channel').value || null,
        embedColor: $('drop-color').value,
        templateId: $('drop-template').value,
        templates,
        winnerTitle: $('drop-winner-title').value,
        winnerResultColor: $('drop-winner-result-color').value,
        winnerImage: $('drop-winner-image').value.trim(),
        winnerBanner: $('drop-winner-banner').value.trim(),
        winnerMessage: $('drop-winner-message').value,
        winnerMention: $('drop-winner-mention').checked,
        winnerDm: $('drop-winner-dm').checked,
        resultSeparate: $('drop-result-separate').checked,
        rerollEnabled: $('drop-reroll-enabled').checked,
        maxRerolls: Number($('drop-max-rerolls').value) || 0,
        deliveryFailureMessage: $('drop-delivery-failure').value,
        requirements: {
          minMessagesDay: Number($('drop-min-day').value) || 0,
          minMessagesWeek: Number($('drop-min-week').value) || 0,
          minMessagesMonth: Number($('drop-min-month').value) || 0,
          minLevel: Number($('drop-min-level').value) || 0,
          accountAgeDays: Number($('drop-account-age').value) || 0,
          minInvites: Number($('drop-min-invites').value) || 0,
          minFlocos: Number($('drop-min-flocos').value) || 0,
          minCristais: Number($('drop-min-cristais').value) || 0,
          requiredRoleIds: selectedValues('drop-required-roles'),
          bypassRoleIds: selectedValues('drop-bypass-roles'),
          blockedRoleIds: selectedValues('drop-blocked-roles')
        },
        extraEntries: Array.from(document.querySelectorAll('.repeat-row')).map(row => ({
          roleId: row.querySelector('.entry-role').value,
          entries: Number(row.querySelector('.entry-count').value) || 0,
          label: row.querySelector('.entry-label').value.trim()
        })).filter(x => x.roleId && x.entries > 0)
      };
      const result = await api('/api/dashboard/guild/' + encodeURIComponent(id) + '/drops', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
      });
      dropData = {...dropData, ...result.drops};
      $('drop-prefix').value = result.prefix || payload.activationPrefix;
      $('drop-status').textContent = '✓ Configurações de Drops salvas com sucesso';
      setTimeout(() => $('drop-status').textContent = '', 3000);
    } catch (e) {
      $('drop-status').textContent = '✕ ' + e.message;
    }
  });

  // Menu de sistemas: troca de painel tratada no script inline do admin.html

  load();
});
