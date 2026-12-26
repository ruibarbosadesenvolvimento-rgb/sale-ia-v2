(() => {
  'use strict';

  window.__rbFactoryMainReady = true;

  const API = '/api';
  const $ = (id) => document.getElementById(id);
  const key = () => sessionStorage.getItem('saleIaAdminKey') || '';

  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.style.display = 'block';
    window.clearTimeout(window.__rbFactoryToastTimer);
    window.__rbFactoryToastTimer = window.setTimeout(() => { el.style.display = 'none'; }, 2600);
  }

  let adminAuthPromise = null;

  async function ensureAdminKey(forcePrompt = false) {
    if (adminAuthPromise) return adminAuthPromise;

    adminAuthPromise = (async () => {
      let current = key();

      if (!forcePrompt && current) {
        const check = await fetch(API + '/rb-factory-sales-autonomy/status', {
          headers: { 'x-sale-ia-admin-key': current },
          cache: 'no-store'
        });
        if (check.ok) return current;
        if (check.status !== 401) throw new Error('ADMIN_AUTH_CHECK_' + check.status);
      }

      const entered = window.prompt('Chave administrativa do SALE-IA:', current || '');
      if (entered === null || !entered.trim()) {
        sessionStorage.removeItem('saleIaAdminKey');
        throw new Error('ADMIN_UNAUTHORIZED');
      }

      current = entered.trim();
      sessionStorage.setItem('saleIaAdminKey', current);

      const verify = await fetch(API + '/rb-factory-sales-autonomy/status', {
        headers: { 'x-sale-ia-admin-key': current },
        cache: 'no-store'
      });
      if (!verify.ok) {
        sessionStorage.removeItem('saleIaAdminKey');
        throw new Error('ADMIN_UNAUTHORIZED');
      }

      return current;
    })().finally(() => {
      adminAuthPromise = null;
    });

    return adminAuthPromise;
  }

  async function apiFetch(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    let k = key();

    if (!k) {
      k = await ensureAdminKey(false);
    }

    headers['x-sale-ia-admin-key'] = k;

    let response = await fetch(path, Object.assign({}, options, { headers }));

    if (response.status === 401) {
      // Invalidate the browser copy and re-authenticate through the single
      // shared promise. Never force a second prompt for concurrent 401s.
      sessionStorage.removeItem('saleIaAdminKey');
      k = await ensureAdminKey(false);
      headers['x-sale-ia-admin-key'] = k;
      response = await fetch(path, Object.assign({}, options, {
        headers,
        cache: 'no-store'
      }));
    }

    return response;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function setAdminKey() {
    const value = window.prompt('Chave administrativa do SALE-IA:', key());
    if (value === null) return;
    if (value.trim()) sessionStorage.setItem('saleIaAdminKey', value.trim());
    else sessionStorage.removeItem('saleIaAdminKey');
    refreshAll();
  }

  function startProspecting() {
    const modal = $('prospectModal');
    if (!modal) return;
    modal.classList.add('open');
    const result = $('prospectResult');
    if (result) {
      result.className = 'prospect-result';
      result.textContent = '';
    }
    window.setTimeout(() => { if ($('pfNiche')) $('pfNiche').focus(); }, 0);
  }

  function closeProspecting() {
    const modal = $('prospectModal');
    if (modal) modal.classList.remove('open');
  }

  function startHunterProspector() {
    const modal = $('hunterProspectorModal');
    if (!modal) return;
    modal.classList.add('open');
    const output = $('hpResult');
    if (output) {
      output.className = 'prospect-result';
      output.textContent = '';
    }
    toggleHunterSegment();
  }

  function closeHunterProspector() {
    const modal = $('hunterProspectorModal');
    if (modal) modal.classList.remove('open');
  }

  function toggleHunterSegment() {
    const mode = $('hpMode')?.value || 'WEBSITE_CLIENTS';
    const field = $('hpSegmentField');
    const input = $('hpSegment');
    const label = field?.querySelector('label');
    if (!field || !input || !label) return;
    const required = mode === 'SEGMENT_REGION';
    input.required = required;
    label.textContent = required ? 'Segmento obrigatório' : 'Segmento (opcional no modo clientes para sites)';
    input.placeholder = required
      ? 'Ex.: clínicas, cosméticos, contabilidades'
      : 'Opcional: limitar a busca a um segmento';
  }

  async function runHunterProspector(event) {
    if (event) event.preventDefault();
    const button = $('hpSubmit');
    const output = $('hpResult');
    if (!button || !output) return;

    const mode = $('hpMode')?.value || 'WEBSITE_CLIENTS';
    const segment = $('hpSegment')?.value.trim() || '';
    if (mode === 'SEGMENT_REGION' && !segment) {
      output.className = 'prospect-result show err';
      output.textContent = 'Informe o segmento que deseja pesquisar.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Pesquisando empresas…';
    output.className = 'prospect-result show';
    output.textContent = 'Consultando provedores configurados, removendo duplicidades e qualificando oportunidades…';

    try {
      const payload = {
        mode,
        city: $('hpCity')?.value.trim() || '',
        state: $('hpState')?.value.trim().toUpperCase() || '',
        region: $('hpRegion')?.value.trim() || '',
        country: $('hpCountry')?.value.trim().toUpperCase() || 'BR',
        segment,
        maxResults: Number($('hpMax')?.value || 25),
      };
      const response = await apiFetch(API + '/hunter/prospect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('HTTP ' + response.status));
      const result = data.data || {};
      const failures = Number(result.failedNichesCount || 0);
      output.className = failures ? 'prospect-result show' : 'prospect-result show ok';
      const summary = mode === 'WEBSITE_CLIENTS'
        ? 'Oportunidades qualificadas para sites: ' + escapeHtml(result.totalQualified ?? 0) + '<br>' +
          'Novos prospects: ' + escapeHtml(result.totalCreated ?? 0) +
          ' · Atualizados: ' + escapeHtml(result.totalUpdated ?? 0) +
          ' · Duplicados: ' + escapeHtml(result.totalDuplicates ?? 0) + '<br>' +
          'Auditorias realizadas: ' + escapeHtml(result.totalAudited ?? 0)
        : 'Novos leads: ' + escapeHtml(result.totalCreated ?? 0) +
          ' · Atualizados: ' + escapeHtml(result.totalUpdated ?? 0) +
          ' · Duplicados: ' + escapeHtml(result.totalDuplicates ?? 0);
      const leadRows = mode === 'SEGMENT_REGION' && Array.isArray(result.businesses)
        ? result.businesses.slice(0, 10).map(item =>
          '<li>' + escapeHtml(item.name || 'Empresa') + ' — ' +
          escapeHtml(item.city || '') + (item.phone ? ' · ' + escapeHtml(item.phone) : '') + '</li>'
        ).join('')
        : '';
      output.innerHTML = '<b>Pesquisa concluída.</b><br>' +
        'Empresas encontradas: ' + escapeHtml(result.totalFound ?? 0) + '<br>' +
        summary +
        (leadRows ? '<br><br><b>Leads encontrados:</b><ul>' + leadRows + '</ul>' : '') +
        (failures ? '<br><b>Atenção:</b> ' + escapeHtml(failures) + ' nichos tiveram falha parcial.' : '') +
        '<br><br>Os registros foram salvos no banco do SALE-IA.';
      toast('Hunter Prospector concluiu a pesquisa');
      await refreshAll();
    } catch (error) {
      output.className = 'prospect-result show err';
      const code = error?.message || 'HUNTER_PROSPECTING_ERROR';
      output.textContent = code === 'PROSPECTING_NOT_CONFIGURED'
        ? 'Nenhum provedor de prospecção está configurado. Configure OPEN_PLACES_API_KEY + OPEN_PLACES_ENABLED=true ou GOOGLE_PLACES_API_KEY + GOOGLE_PLACES_ENABLED=true no servidor.'
        : 'Não foi possível concluir: ' + code;
      toast('Falha no Hunter Prospector');
    } finally {
      button.disabled = false;
      button.textContent = 'Iniciar prospecção';
    }
  }

  async function loadHunterLeads() {
    const button = $('hpLoadLeads');
    const output = $('hpSavedLeads');
    if (!button || !output) return;
    button.disabled = true;
    output.textContent = 'Carregando leads salvos…';
    try {
      const params = new URLSearchParams();
      const segment = $('hpSegment')?.value.trim() || '';
      const city = $('hpCity')?.value.trim() || '';
      const state = $('hpState')?.value.trim().toUpperCase() || '';
      if (segment) params.set('segment', segment);
      if (city) params.set('city', city);
      if (state) params.set('state', state);
      params.set('page', '1');
      params.set('limit', '50');

      const response = await apiFetch(API + '/hunter/businesses?' + params.toString(), { method: 'GET' });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('HTTP ' + response.status));
      const result = data.data || {};
      const items = Array.isArray(result.businesses) ? result.businesses : [];
      if (!items.length) {
        output.innerHTML = '<div class="empty">Nenhum lead genérico encontrado com esses filtros.</div>';
        return;
      }
      output.innerHTML = '<div style="font-size:11px;margin-bottom:8px;color:#68707d">' +
        escapeHtml(result.total) + ' leads encontrados · exibindo até ' + escapeHtml(items.length) + '</div>' +
        '<table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:6px">Empresa</th><th style="text-align:left;padding:6px">Segmento</th><th style="text-align:left;padding:6px">Local</th><th style="text-align:left;padding:6px">Contato</th></tr></thead><tbody>' +
        items.map(item => '<tr><td style="padding:6px;border-top:1px solid #e5e7eb">' + escapeHtml(item.name || '') + '</td>' +
          '<td style="padding:6px;border-top:1px solid #e5e7eb">' + escapeHtml(item.segment || item.category || '') + '</td>' +
          '<td style="padding:6px;border-top:1px solid #e5e7eb">' + escapeHtml([item.city, item.state].filter(Boolean).join('/')) + '</td>' +
          '<td style="padding:6px;border-top:1px solid #e5e7eb">' + escapeHtml(item.phone || item.email || '—') + '</td></tr>').join('') +
        '</tbody></table>';
    } catch (error) {
      output.textContent = 'Não foi possível carregar os leads: ' + (error?.message || 'HUNTER_LEADS_LIST_FAILED');
    } finally {
      button.disabled = false;
    }
  }

  async function runProspecting(event) {
    if (event) event.preventDefault();
    const button = $('prospectSubmit');
    const output = $('prospectResult');
    if (!button || !output) return;

    button.disabled = true;
    button.textContent = 'Prospectando e gerando demo…';
    output.className = 'prospect-result show';
    output.textContent = 'Pesquisando empresas, identificando negócios sem site, pontuando oportunidades e gerando a primeira demo…';

    try {
      const payload = {
        city: $('pfCity').value.trim(),
        state: $('pfState').value.trim().toUpperCase(),
        segment: $('pfNiche').value.trim(),
        maxResults: Number($('pfMax').value)
      };

      const response = await apiFetch(API + '/rb-factory-sites/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('HTTP ' + response.status));

      if (data.status === 'NO_NO_WEBSITE_PROSPECT') {
        output.className = 'prospect-result show';
        output.textContent = 'Pesquisa concluída. Nenhuma empresa sem site foi identificada nesta busca.';
      } else if (data.status === 'QUALITY_REVIEW_REQUIRED') {
        output.className = 'prospect-result show err';
        output.innerHTML = '<b>Demo retida pelo controle de qualidade.</b><br>Empresa: ' +
          escapeHtml(data.prospect.companyName) + '<br>Score: ' + escapeHtml(data.demo.qualityScore) +
          '/10<br>Problemas: ' + escapeHtml((data.demo.criticalIssues || []).join(' · ') || 'Revisão necessária');
      } else {
        output.className = 'prospect-result show ok';
        output.innerHTML = '<b>Demo pronta para sua aprovação.</b><br>Empresa: ' +
          escapeHtml(data.prospect.companyName) + '<br>Oportunidade: ' +
          escapeHtml(data.prospect.opportunityScore) + '/100 · Qualidade: ' +
          escapeHtml(data.demo.qualityScore) + '/10<br><a target="_blank" rel="noopener" href="' +
          escapeHtml(data.demo.previewUrl) + '">Abrir demonstração</a><br><br>' +
          '<button class="btn primary" type="button" data-rb-action="approve-publish" data-id="' +
          escapeHtml(data.demo.id) + '">Aprovar e publicar no Netlify</button>';
      }

      toast(data.status === 'PENDING_OWNER_APPROVAL' ? 'Demo aguardando sua aprovação' : 'Pipeline concluído');
      await refreshAll();
    } catch (error) {
      output.className = 'prospect-result show err';
      output.textContent = 'Não foi possível concluir: ' + error.message;
      toast('Falha no pipeline RB Factory');
    } finally {
      button.disabled = false;
      button.textContent = 'Executar pipeline';
    }
  }

  async function approveAndPublishDemo(demoId) {
    const output = $('prospectResult');
    if (output) {
      output.className = 'prospect-result show';
      output.textContent = 'Aprovando a demo, gerando a proposta, registrando lead/projeto e publicando no Netlify…';
    }
    try {
      const response = await apiFetch(API + '/rb-factory-sites/demos/' + encodeURIComponent(demoId) + '/approve-publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (data.error === 'NETLIFY_NOT_CONFIGURED' && output) {
          output.className = 'prospect-result show err';
          output.innerHTML = 'Aprovação, proposta, lead e projeto foram registrados. Configure NETLIFY_AUTH_TOKEN no servidor e tente novamente.<br><br>' +
            '<button class="btn primary" type="button" data-rb-action="approve-publish" data-id="' +
            escapeHtml(demoId) + '">Tentar publicação novamente</button>';
          return;
        }
        throw new Error(data.error || ('HTTP ' + response.status));
      }
      if (output) {
        output.className = 'prospect-result show ok';
        output.innerHTML = '<b>Site publicado e verificado no ar.</b><br><a target="_blank" rel="noopener" href="' +
          escapeHtml(data.publicUrl) + '">' + escapeHtml(data.publicUrl) + '</a><br>Proposta: ' +
          escapeHtml(data.proposalId) + ' · Lead: ' + escapeHtml(data.leadId) +
          ' · Projeto: ' + escapeHtml(data.project.id);
      }
      toast('Site publicado no Netlify');
      await refreshAll();
    } catch (error) {
      if (output) {
        output.className = 'prospect-result show err';
        output.textContent = 'Publicação não concluída: ' + error.message;
      }
      toast('Falha ao publicar no Netlify');
    }
  }

  function openProspects() {
    const modal = $('prospectsBrowser');
    if (!modal) return;
    modal.classList.add('open');
    loadProspectBrowser();
  }

  function closeProspects() {
    const modal = $('prospectsBrowser');
    if (modal) modal.classList.remove('open');
  }

  async function loadProspectBrowser() {
    const box = $('prospectBrowserTable');
    if (!box) return;
    box.innerHTML = '<div class="empty">Carregando…</div>';

    try {
      const response = await apiFetch(API + '/websites/prospecting/prospects?limit=50');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));

      const rows = Array.isArray(data.prospects) ? data.prospects : [];
      if (!rows.length) {
        box.innerHTML = '<div class="empty">Nenhum prospect encontrado.</div>';
        return;
      }

      box.innerHTML =
        '<table><thead><tr><th>Empresa</th><th>Cidade</th><th>Segmento</th><th>Score</th><th>Oportunidade</th><th>Ação</th></tr></thead><tbody>' +
        rows.map((p) =>
          '<tr>' +
          '<td><b>' + escapeHtml(p.companyName || '—') + '</b><br><span style="color:#9299a3">' + escapeHtml(p.phone || p.whatsapp || '') + '</span></td>' +
          '<td>' + escapeHtml(p.city || '—') + '</td>' +
          '<td>' + escapeHtml(p.segment || p.category || '—') + '</td>' +
          '<td>' + escapeHtml(p.websiteOpportunityScore == null ? (p.websiteScore == null ? (p.score == null ? '—' : p.score) : p.websiteScore) : p.websiteOpportunityScore) + '</td>' +
          '<td><span class="badge">' + escapeHtml(p.websiteOpportunityStatus || p.status || '—') + '</span></td>' +
          '<td><button class="btn" data-rb-action="process-prospect" data-id="' + escapeHtml(p.id) + '" style="padding:6px 8px;font-size:9px">âš™ Processar</button></td>' +
          '</tr>'
        ).join('') +
        '</tbody></table>';
    } catch (error) {
      box.innerHTML = '<div class="empty">Falha ao carregar prospects: ' + escapeHtml(error.message) + '</div>';
    }
  }

  function openDemos() {
    const table = $('demosTable');
    if (table) table.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function overview() {
    try {
      const response = await apiFetch(API + '/site-factory-dashboard/overview');
      const json = await response.json();
      const data = json.data || {};
      if ($('kProspects')) $('kProspects').textContent = data.totalProspects == null ? 0 : data.totalProspects;
      if ($('kDemos')) $('kDemos').textContent = data.totalDemos == null ? 0 : data.totalDemos;
      if ($('kProposals')) $('kProposals').textContent = data.totalProposals == null ? 0 : data.totalProposals;
      if ($('kSales')) $('kSales').textContent = data.totalSales == null ? 0 : data.totalSales;
      if ($('kModels')) $('kModels').textContent = data.totalModels == null ? 0 : data.totalModels;
      if ($('sProspects')) $('sProspects').textContent = (data.totalProspects == null ? 0 : data.totalProspects) + ' cadastrados';
      if ($('sDemos')) $('sDemos').textContent = (data.totalDemos == null ? 0 : data.totalDemos) + ' prontos';
    } catch (error) {
      if ($('sProspects')) $('sProspects').textContent = 'API indisponível';
      if ($('sDemos')) $('sDemos').textContent = 'verifique a chave';
    }
  }

  async function prospects() {
    try {
      const [prospectsResponse, pipelineResponse] = await Promise.all([
        apiFetch(API + '/websites/prospecting/prospects?limit=50'),
        apiFetch(API + '/rb-factory-sales/pipeline')
      ]);
      const pd = await prospectsResponse.json();
      const pl = await pipelineResponse.json();
      const rows = Array.isArray(pd.prospects) ? pd.prospects : [];
      const pipelines = Array.isArray(pl.pipelines) ? pl.pipelines : [];
      const stages = ['DISCOVERED','AUDITED','DEMO_READY','PROPOSAL_READY','CONTACTED','NEGOTIATION','WON','LOST'];
      const counts = {};
      stages.forEach((stage) => { counts[stage] = 0; });
      pipelines.forEach((item) => {
        const stage = String(item.stage || '').toUpperCase();
        if (Object.prototype.hasOwnProperty.call(counts, stage)) counts[stage] += 1;
      });

      if ($('prospectState')) $('prospectState').textContent = rows.length + ' encontrados';
      if ($('pipeline')) {
        $('pipeline').innerHTML = stages.map((stage) => {
          const count = counts[stage];
          const pct = pipelines.length ? Math.max(count ? 4 : 0, Math.round(count / pipelines.length * 100)) : 0;
          return '<div class="stage"><span class="stage-name">' + stage.replaceAll('_', ' ') + '</span><div class="bar"><div class="fill" style="width:' + pct + '%"></div></div><span class="count">' + count + '</span></div>';
        }).join('');
      }

      const recent = rows.slice(0, 8);
      if ($('prospectsTable')) {
        $('prospectsTable').innerHTML = recent.length
          ? '<table><thead><tr><th>Empresa</th><th>Cidade</th><th>Segmento</th><th>Score</th><th>Status</th><th>Ações</th></tr></thead><tbody>' +
            recent.map((p) =>
              '<tr><td><b>' + escapeHtml(p.companyName || '—') + '</b></td>' +
              '<td>' + escapeHtml(p.city || '—') + '</td>' +
              '<td>' + escapeHtml(p.segment || p.category || '—') + '</td>' +
              '<td>' + escapeHtml(p.websiteScore == null ? (p.score == null ? '—' : p.score) : p.websiteScore) + '</td>' +
              '<td><span class="badge">' + escapeHtml(p.websiteOpportunityStatus || p.status || '—') + '</span></td>' +
              '<td><button class="btn" data-rb-action="process-prospect" data-id="' + escapeHtml(p.id) + '" style="padding:6px 8px;font-size:9px">âš™ Processar</button></td></tr>'
            ).join('') +
            '</tbody></table>'
          : '<div class="empty">Nenhum prospect encontrado.</div>';
      }
    } catch (error) {
      if ($('prospectState')) $('prospectState').textContent = 'indisponível';
      if ($('pipeline')) $('pipeline').innerHTML = '<div class="empty">Não foi possível carregar o funil.</div>';
      if ($('prospectsTable')) $('prospectsTable').innerHTML = '<div class="empty">Não foi possível carregar os prospects.</div>';
    }
  }

  async function processProspect(id) {
    try {
      for (const step of ['enrich', 'audit', 'score']) {
        const response = await apiFetch(API + '/websites/prospecting/prospects/' + encodeURIComponent(id) + '/' + step, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        if (!response.ok) throw new Error(step + ' HTTP ' + response.status);
      }

      const response = await apiFetch(API + '/websites/prospecting/prospects/' + encodeURIComponent(id) + '/generate-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useAI: true })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('demo HTTP ' + response.status));

      toast('Demo enviada para geração');
      await refreshAll();
    } catch (error) {
      toast('Falha: ' + error.message);
    }
  }

  async function sellerStatus() {
    try {
      const response = await apiFetch(API + '/rb-factory-sales-autonomy/status');
      const data = await response.json();
      const state = data.result || {};
      const running = state.status === 'RUNNING';

      if ($('sellerStatus')) $('sellerStatus').textContent = running ? 'TRABALHANDO' : 'PARADO';
      if ($('sellerToggle')) $('sellerToggle').textContent = running ? 'â–  DESLIGAR VENDEDOR IA' : 'â–¶ VENDEDOR IA';
      if ($('sellerCommandTitle')) $('sellerCommandTitle').textContent = running ? 'Vendedor IA está LIGADO' : 'Vendedor IA está DESLIGADO';
      if ($('sellerCommandText')) $('sellerCommandText').textContent = running ? 'O vendedor está trabalhando a fila comercial.' : 'Clique em LIGAR para iniciar o trabalho comercial da Factory.';
      if ($('sellerCommandStatus')) $('sellerCommandStatus').textContent = running ? 'â— LIGADO' : 'â— DESLIGADO';
      if ($('sellerCommandToggle')) {
        $('sellerCommandToggle').textContent = running ? 'â–  DESLIGAR VENDEDOR IA' : 'â–¶ LIGAR VENDEDOR IA';
        $('sellerCommandToggle').className = running ? 'btn seller-off' : 'btn seller-on';
      }
      if ($('sellerStart')) $('sellerStart').style.display = running ? 'none' : 'inline-block';
      if ($('sellerStop')) $('sellerStop').style.display = running ? 'inline-block' : 'none';
    } catch (error) {
      if ($('sellerStatus')) $('sellerStatus').textContent = 'INDISPONÍVEL';
    }
  }

  async function toggleSeller() {
    try {
      const statusResponse = await apiFetch(API + '/rb-factory-sales-autonomy/status');
      const statusData = await statusResponse.json();
      if (statusData.result && statusData.result.status === 'RUNNING') {
        return stopSeller();
      }

      const response = await apiFetch(API + '/rb-factory-sales-autonomy/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: 'Poços de Caldas',
          state: 'MG',
          niches: ['clínicas', 'hamburguerias', 'restaurantes', 'advogados', 'odontologia'],
          maxResults: 10,
          batchSize: 10
        })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('HTTP ' + response.status));
      toast('Vendedor IA iniciado');
      await sellerStatus();
    } catch (error) {
      toast('Não foi possível iniciar: ' + error.message);
    }
  }

  async function stopSeller() {
    try {
      const response = await apiFetch(API + '/rb-factory-sales-autonomy/stop', { method: 'POST' });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || ('HTTP ' + response.status));
      toast('Vendedor IA parado');
      await sellerStatus();
    } catch (error) {
      toast('Não foi possível parar: ' + error.message);
    }
  }

  async function refreshAll() {
    if ($('updated')) $('updated').textContent = 'Atualizando…';
    await Promise.allSettled([overview(), prospects(), sellerStatus()]);
    if ($('updated')) $('updated').textContent = 'Atualizado em ' + new Date().toLocaleString('pt-BR');
    toast('Dashboard atualizado');
  }

  function bind(id, handler) {
    const element = $(id);
    if (element) {
      element.addEventListener('click', handler);
    }
  }

  document.addEventListener('click', (event) => {
    const target = event.target.closest ? event.target.closest('[data-rb-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-rb-action');
    const id = target.getAttribute('data-id');
    if (action === 'process-prospect' && id) processProspect(id);
    if (action === 'approve-publish' && id) approveAndPublishDemo(id);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeProspecting();
      closeProspects();
    }
  });

  bind('btnAdminKey', setAdminKey);
  bind('btnProspect', startProspecting);
  bind('btnHunterProspector', startHunterProspector);
  bind('hpLoadLeads', loadHunterLeads);
  bind('btnRefresh', refreshAll);
  bind('sellerToggle', toggleSeller);
  bind('sellerCommandToggle', toggleSeller);
  bind('sellerStart', toggleSeller);
  bind('sellerStop', stopSeller);
  bind('navProspects', (event) => { event.preventDefault(); openProspects(); });
  bind('navDemos', (event) => { event.preventDefault(); openDemos(); });

  window.setAdminKey = setAdminKey;
  window.startProspecting = startProspecting;
  window.startHunterProspector = startHunterProspector;
  window.closeHunterProspector = closeHunterProspector;
  window.toggleHunterSegment = toggleHunterSegment;
  window.runHunterProspector = runHunterProspector;
  window.loadHunterLeads = loadHunterLeads;
  window.closeProspecting = closeProspecting;
  window.runProspecting = runProspecting;
  window.openProspects = openProspects;
  window.closeProspects = closeProspects;
  window.loadProspectBrowser = loadProspectBrowser;
  window.processProspect = processProspect;
  window.openDemos = openDemos;
  window.toggleSeller = toggleSeller;
  window.stopSeller = stopSeller;
  window.refreshAll = refreshAll;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshAll, { once: true });
  } else {
    refreshAll();
  }
})();

// =========================================================
// FUNÇÃO INJETADA: Carregar Biblioteca de Modelos (Sites Salvos)
// =========================================================


        if (models.length === 0) {
            libraryContainer.innerHTML = '<p class="text-gray-500 text-center py-8">Nenhum modelo gerado ainda. Processe um prospect para vê-lo aqui.</p>';
            return;
        }

        libraryContainer.innerHTML = models.map(model =>
            <div class="bg-white rounded-lg shadow-md p-4 border border-gray-200 hover:shadow-lg transition">
                <h3 class="font-bold text-lg text-gray-800 mb-2">\</h3>
                <p class="text-sm text-gray-600 mb-3">\</p>
                <div class="flex gap-2">
                    <a href="\" target="_blank" class="flex-1 bg-blue-600 text-white text-center py-2 rounded hover:bg-blue-700 text-sm font-medium">
                        👁️ Visualizar Site
                    </a>
                    <button onclick="copyToClipboard('\')" class="px-3 py-2 bg-gray-200 rounded hover:bg-gray-300 text-sm" title="Copiar Link">
                        📋
                    </button>
                </div>
            <\/div>
        ).join('');

        console.log('✅ Biblioteca carregada com \ modelos.');
    } catch (error) {
        console.error('❌ Erro ao carregar biblioteca:', error);
    }
}


// =========================================================
// FUNCAO CORRIGIDA: Carregar Biblioteca de Demos (do Banco)
// =========================================================
async function loadModelLibrary() {
    try {
        console.log('Carregando biblioteca de demos do banco...');

        const response = await apiFetch(API + '/demos/list');

        if (!response.success) {
            console.error('Erro ao carregar demos:', response.error);
            return;
        }

        const demos = response.demos || [];
        const libraryContainer = document.getElementById('library-container') || document.querySelector('.library-grid');

        if (!libraryContainer) {
            console.warn('Container da biblioteca nao encontrado');
            return;
        }

        if (demos.length === 0) {
            libraryContainer.innerHTML = '<p class="text-gray-500 text-center py-8">Nenhuma demo gerada ainda.</p>';
            return;
        }

        libraryContainer.innerHTML = demos.map(demo => {
            const companyName = demo.prospect && demo.prospect.companyName ? demo.prospect.companyName : 'Empresa Sem Nome';
            const segment = demo.prospect && demo.prospect.segment ? demo.prospect.segment : 'Segmento nao informado';
            const city = demo.prospect && demo.prospect.city ? demo.prospect.city : 'Cidade N/A';
            const statusClass = demo.status === 'APPROVED' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700';

            return `
                <div class="bg-white rounded-lg shadow-md p-4 border border-gray-200 hover:shadow-lg transition">
                    <h3 class="font-bold text-lg text-gray-800 mb-2">${companyName}</h3>
                    <p class="text-sm text-gray-600 mb-1">${segment}</p>
                    <p class="text-xs text-gray-500 mb-3">${city} | v${demo.version}</p>
                    <div class="flex gap-2">
                        <a href="/api/demos/preview/${demo.id}" target="_blank" class="flex-1 bg-blue-600 text-white text-center py-2 rounded hover:bg-blue-700 text-sm font-medium">
                            Visualizar Site
                        </a>
                        <span class="px-3 py-2 ${statusClass} rounded text-xs font-medium">
                            ${demo.status}
                        </span>
                    </div>
                </div>
            `;
        }).join('');

        console.log('Biblioteca carregada com ' + demos.length + ' demos.');
    } catch (error) {
        console.error('Erro ao carregar biblioteca:', error);
    }
}
